<script setup lang="ts">
import { tr } from '../../i18n'
import { useRoute } from 'vue-router'
import EarlierEntries from '../../design/family/EarlierEntries.vue'
import { householdMonth } from '../../design/month'
import MonthPicker from '../ui/MonthPicker.vue'
import { CalendarDays, X } from '@lucide/vue'
import HistoryList from '../../design/HistoryList.vue'
import { ref, computed, watch, onMounted } from 'vue'
import {
  getDataPointsPage, getAssets, getCategories, getPersons,
  deleteDataPoint, ApiError,
} from '../../api/client'
import type { DataPoint, Asset, Category, Person } from '../../types/index'
import Button from 'primevue/button'
import Select from 'primevue/select'
import Message from 'primevue/message'
import Skeleton from 'primevue/skeleton'
import { useDangerConfirm } from '../../composables/useDangerConfirm'
import { useDataRefresh } from '../../composables/useDataRefresh'
import { formatDateTime, formatEur, formatMonth } from '../../utils/format'
import EmptyState from '../ui/EmptyState.vue'

const confirmDanger = useDangerConfirm()

const PAGE_SIZE = 25
const TEN_MINUTES_MS = 10 * 60 * 1000

// ── State ─────────────────────────────────────────────────────────────────────

const rows = ref<DataPoint[]>([])
const assets = ref<Asset[]>([])
const categories = ref<Category[]>([])
const persons = ref<Person[]>([])
const loading = ref(true)
const error = ref<string | null>(null)
const referenceError = ref<string | null>(null)
const referenceLoading = ref(false)
let referenceSequence = 0
// Bump to reload data points after CRUD without resetting page
const dataRetryCount = ref(0)
const page = ref(0)
const extending = ref(false)
const historyError = ref<{ message: string; mode: HistoryRequest } | null>(null)
const historyFilters = ref<HTMLElement>()
const totalCount = ref(0)
const { referenceDataVersion, dataPointsVersion, notifyDataPointsChanged } = useDataRefresh()

const filterPersonId = ref<string | null>(null)
const filterMonth = ref('')
const route = useRoute()
const filterAssetId = ref<string | null>(typeof route.query.asset === 'string' ? route.query.asset : null)
const filterCategoryId = ref<string | null>(null)

// ── Derived ───────────────────────────────────────────────────────────────────

const assetMap = computed(() => Object.fromEntries(assets.value.map(a => [a.id, a])))
const categoryMap = computed(() => Object.fromEntries(categories.value.map(c => [c.id, c])))
const personMap = computed(() => Object.fromEntries(persons.value.map(p => [p.id, p])))

const hasItemFilters = computed(() => !!(filterPersonId.value || filterCategoryId.value || filterAssetId.value))
const hasFilters = computed(() => !!filterMonth.value || hasItemFilters.value)

const filteredAssetOptions = computed(() => assets.value.filter(a => {
  if (filterPersonId.value && a.person_id !== filterPersonId.value) return false
  if (filterCategoryId.value && a.category_id !== filterCategoryId.value) return false
  return true
}))

const allRows = computed(() => rows.value.map(row => {
  const asset = assetMap.value[row.asset_id]
  return {
    ...row,
    assetName: asset?.name ?? row.asset_id,
    icon: asset?.icon ?? categoryMap.value[asset?.category_id ?? '']?.icon,
    iconColor: asset?.icon_color,
    categoryId: asset?.category_id ?? null,
    kind: categoryMap.value[asset?.category_id ?? '']?.type ?? 'asset',
    categoryName: categoryMap.value[asset?.category_id ?? '']?.name ?? '—',
    categoryColor: categoryMap.value[asset?.category_id ?? '']?.color,
    personId: asset?.person_id ?? null,
    personName: personMap.value[asset?.person_id ?? '']?.name ?? '—',
    valueFormatted: formatEur(row.value),
    monthLabel: formatMonth(row.year_month, 'short'),
    addedAt: formatDateTime(row.created_at),
    isRecent: Date.now() - new Date(row.created_at).getTime() < TEN_MINUTES_MS,
  }
}))

const monthGroups = computed(() => {
  const groups: { key: string; label: string; rows: typeof allRows.value }[] = []
  for (const row of allRows.value) {
    const last = groups[groups.length - 1]
    if (last?.rows[0].year_month === row.year_month) last.rows.push(row)
    else groups.push({ key: `${groups.length}-${row.year_month}`, label: row.monthLabel, rows: [row] })
  }
  return groups
})

// ── Helpers ───────────────────────────────────────────────────────────────────

// ── Data loading ──────────────────────────────────────────────────────────────

async function loadReferenceData() {
  const sequence = ++referenceSequence
  referenceLoading.value = true
  try {
    const [ast, cats, ppl] = await Promise.all([getAssets(), getCategories(), getPersons()])
    if (sequence !== referenceSequence) return
    referenceError.value = null
    assets.value = ast
    categories.value = cats.filter(c => c.type !== 'expense')
    persons.value = ppl
    if (filterPersonId.value && !ppl.some(p => p.id === filterPersonId.value)) filterPersonId.value = null
    if (filterCategoryId.value && !cats.some(c => c.id === filterCategoryId.value)) filterCategoryId.value = null
    if (filterAssetId.value && !ast.some(a => a.id === filterAssetId.value)) filterAssetId.value = null
  } catch (e) {
    if (sequence === referenceSequence) referenceError.value = e instanceof ApiError ? e.message : tr('unexpectedError')
  } finally {
    if (sequence === referenceSequence) referenceLoading.value = false
  }
}

onMounted(loadReferenceData)

let dataSequence = 0
type HistoryRequest = 'reset' | 'append' | 'refresh'
async function loadDataPoints(mode: HistoryRequest = 'reset'): Promise<void> {
  if (mode === 'append' && (extending.value || loading.value || rows.value.length >= totalCount.value)) return
  const sequence = ++dataSequence
  const continuous = mode !== 'reset' && !loading.value && rows.value.length > 0
  const append = continuous && mode === 'append'
  loading.value = !continuous
  extending.value = !!continuous
  historyError.value = null
  try {
    const fetchParams = {
      limit: continuous && !append ? Math.max(PAGE_SIZE, rows.value.length) : PAGE_SIZE,
      year_month: filterMonth.value || undefined,
      offset: append ? rows.value.length : page.value * PAGE_SIZE,
      person_id: filterPersonId.value ?? undefined,
      asset_id: filterAssetId.value ?? undefined,
      category_id: filterCategoryId.value ?? undefined,
    }
    let result = await getDataPointsPage(fetchParams)
    if (sequence !== dataSequence) return
    if (append && (result.total !== totalCount.value || result.items.length === 0 || result.items.some(item => rows.value.some(row => row.id === item.id)))) {
      return loadDataPoints('refresh')
    }
    // If current page is now empty but data still exists (e.g. deleted last item on page),
    // jump to the last available page.
    if (result.items.length === 0 && result.total > 0 && page.value > 0) {
      page.value = Math.max(0, Math.ceil(result.total / PAGE_SIZE) - 1)
      result = await getDataPointsPage({ ...fetchParams, offset: page.value * PAGE_SIZE })
    }
    if (sequence !== dataSequence) return
    error.value = null
    rows.value = append ? rows.value.concat(result.items) : result.items
    totalCount.value = result.total
  } catch (e) {
    if (sequence !== dataSequence) return
    const message = e instanceof ApiError ? e.message : tr('unexpectedError')
    if (continuous) historyError.value = { message, mode }
    else error.value = message
  } finally {
    if (sequence === dataSequence) {
      loading.value = false
      extending.value = false
    }
  }
}

function returnToFilters() {
  historyFilters.value?.focus({ preventScroll: true })
  window.scrollTo({ top: 0 })
}

// Reload current page when dataRetryCount changes (after CRUD)
watch(dataRetryCount, () => loadDataPoints(), { immediate: true })
watch(referenceDataVersion, async () => {
  await loadReferenceData()
  page.value = 0
  await loadDataPoints()
})
watch(dataPointsVersion, () => loadDataPoints('refresh'))

// ── Pagination ────────────────────────────────────────────────────────────────

// ── Filters ───────────────────────────────────────────────────────────────────

function applyFilter() {
  page.value = 0
  loadDataPoints()
}

function selectMonth(value: string) {
  filterMonth.value = value
  applyFilter()
}

function clearFilters() {
  filterMonth.value = ''
  filterPersonId.value = null
  filterCategoryId.value = null
  filterAssetId.value = null
  page.value = 0
  loadDataPoints()
}

// ── Delete handler ─────────────────────────────────────────────────────────────

async function handleDelete(id: string) {
  try {
    await deleteDataPoint(id)
    notifyDataPointsChanged()
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : tr('couldNotDeleteTheEntry')
  }
}

async function openConfirm(id: string) {
  const row = allRows.value.find(entry => entry.id === id)
  if (!row) return
  if (await confirmDanger({
    title: tr('deleteNamedEntry', { name: row.assetName }),
    review: tr('deleteEntryReview', { value: row.valueFormatted, month: row.monthLabel }),
    message: tr('deleteEntryDetails', { value: row.valueFormatted, month: row.monthLabel }),
    action: tr('deletePermanently'),
  })) await handleDelete(id)
}
</script>

<template>
  <div>
    <!-- Filters -->
    <div ref="historyFilters" tabindex="-1" class="mb-4 grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-3 history-filters">
      <Select
        v-model="filterPersonId"
        :options="persons"
        option-label="name"
        option-value="id"
        :placeholder="$t('allPeople')"
        :aria-label="$t('filterByPerson')"
        show-clear
        class="w-full min-w-0 sm:w-40"
        @update:model-value="() => { filterAssetId = null; applyFilter() }"
      />
      <Select
        v-model="filterCategoryId"
        :options="categories"
        option-label="name"
        option-value="id"
        :placeholder="$t('allCategories')"
        :aria-label="$t('filterByCategory')"
        show-clear
        class="w-full min-w-0 sm:w-44"
        @update:model-value="() => { filterAssetId = null; applyFilter() }"
      />
      <Select
        v-model="filterAssetId"
        :options="filteredAssetOptions"
        option-label="name"
        option-value="id"
        :placeholder="$t('allItems')"
        :aria-label="$t('filterByItem')"
        show-clear
        class="w-full min-w-0 sm:w-44"
        @update:model-value="applyFilter"
      />
      <div class="history-period">
        <MonthPicker :month="filterMonth || householdMonth(undefined)" :unselected="!filterMonth" @select="selectMonth">
          <template #trigger="{toggle,open}">
            <button type="button" class="history-period-trigger" :aria-expanded="open" aria-haspopup="dialog"
              :aria-label="filterMonth ? $t('filterByMonth') + ' ' + formatMonth(filterMonth) : $t('filterByMonthLabel')" @click="toggle">
              <CalendarDays />{{ filterMonth ? formatMonth(filterMonth,'short') : $t('allMonths') }}
            </button>
          </template>
        </MonthPicker>
        <button v-if="filterMonth" type="button" :aria-label="$t('clearMonthFilter')" @click="selectMonth('')"><X /></button>
      </div>
      <Button
        v-if="hasItemFilters"
        :label="$t('clear')"
        icon="pi pi-times"
        text
        size="small"
        severity="secondary"
        @click="clearFilters"
      />
    </div>

    <div v-if="referenceError" class="mb-4">
      <Message severity="warn" class="w-full">{{ $t('couldNotLoadItemNamesAndFilters') }} {{ referenceError }}</Message>
      <Button :label="$t('retry')" :aria-label="$t('retryItemNames')" text size="small" :disabled="referenceLoading" @click="loadReferenceData" />
    </div>

    <!-- Error -->
    <div v-if="error" class="mb-4">
      <Message severity="error" class="w-full">{{ $t('couldNotLoadData') }} {{ error }}</Message>
      <div class="mt-2">
        <Button :label="$t('retry')" text size="small" :disabled="loading" @click="dataRetryCount++" />
      </div>
    </div>

    <!-- Loading skeleton -->
    <Skeleton v-if="loading" height="8rem" border-radius="8px" />

    <!-- Empty state: no data at all and no filters active -->
    <EmptyState v-else-if="!error && totalCount === 0 && !hasFilters" icon="pi pi-chart-line" :title="$t('noRecordedEntriesYet')" :message="$t('useBalancesUpdateToRecordValuesThenReview')" />

    <!-- Content -->
    <template v-else-if="!loading && !error">
      <!-- ── Mobile card list (hidden on sm+) ──────────────────────────────── -->
      <HistoryList :groups="monthGroups" @remove="openConfirm" />

      <!-- ── Desktop table (hidden below sm) ──────────────────────────────── -->

      <!-- ── Pagination controls ───────────────────────────────────────────── -->
      <EarlierEntries v-if="rows.length" :shown="rows.length" :total="totalCount" :loading="extending" :error="historyError?.message ?? null"
        @more="loadDataPoints(historyError?.mode ?? 'append')" @top="returnToFilters" />
    </template>
  </div>
</template>
