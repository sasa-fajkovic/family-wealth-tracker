<script setup lang="ts">
import { tr } from '../../i18n'
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { CalendarDays, X } from '@lucide/vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import Select from 'primevue/select'
import Skeleton from 'primevue/skeleton'
import { ApiError, deleteDataPoint, getAssets, getCategories, getDataPoints, getPersons } from '../../api/client'
import type { Asset, Category, DataPoint, Person } from '../../types/index'
import { useDangerConfirm } from '../../composables/useDangerConfirm'
import { useDataRefresh } from '../../composables/useDataRefresh'
import EarlierEntries from '../../design/family/EarlierEntries.vue'
import HistoryList from '../../design/HistoryList.vue'
import { householdMonth } from '../../design/month'
import { formatDateTime, formatEur, formatMonth } from '../../utils/format'
import EmptyState from '../ui/EmptyState.vue'
import MonthPicker from '../ui/MonthPicker.vue'

const PAGE_SIZE = 25
const confirmDanger = useDangerConfirm()
const { referenceDataVersion, dataPointsVersion, notifyDataPointsChanged } = useDataRefresh()
const route = useRoute()

const entries = ref<DataPoint[]>([])
const assets = ref<Asset[]>([])
const categories = ref<Category[]>([])
const persons = ref<Person[]>([])
const loading = ref(true)
const error = ref<string | null>(null)
const shown = ref(PAGE_SIZE)
const historyFilters = ref<HTMLElement>()

const filterPersonId = ref<string | null>(null)
const filterMonth = ref('')
const filterAssetId = ref<string | null>(typeof route.query.asset === 'string' ? route.query.asset : null)
const filterCategoryId = ref<string | null>(null)

const categoryMap = computed(() => new Map(categories.value.map(c => [c.id, c])))
const personMap = computed(() => new Map(persons.value.map(p => [p.id, p.name])))
const hasItemFilters = computed(() => !!(filterPersonId.value || filterCategoryId.value || filterAssetId.value))
const assetOptions = computed(() => assets.value.filter(asset =>
  (!filterPersonId.value || asset.person_id === filterPersonId.value)
  && (!filterCategoryId.value || asset.category_id === filterCategoryId.value)))
const matching = computed(() => {
  const visible = new Map(assetOptions.value.filter(asset => !filterAssetId.value || asset.id === filterAssetId.value).map(asset => [asset.id, asset]))
  return entries.value.flatMap(entry => {
    const asset = visible.get(entry.asset_id)
    return asset && (!filterMonth.value || entry.year_month === filterMonth.value) ? [{ entry, asset }] : []
  })
})

const rows = computed(() => matching.value.slice(0, shown.value).map(({ entry, asset }) => {
  const category = categoryMap.value.get(asset.category_id)
  return {
    ...entry,
    assetName: asset.name,
    icon: asset.icon ?? category?.icon,
    iconColor: asset.icon_color,
    kind: category?.type === 'liability' ? 'liability' as const : 'asset' as const,
    categoryName: category?.name ?? '—',
    categoryColor: category?.color,
    personName: personMap.value.get(asset.person_id) ?? '—',
    valueFormatted: formatEur(entry.value),
    monthLabel: formatMonth(entry.year_month, 'short'),
    addedAt: formatDateTime(entry.created_at),
  }
}))

const monthGroups = computed(() => {
  const groups: { key: string; label: string; rows: typeof rows.value }[] = []
  for (const row of rows.value) {
    const last = groups[groups.length - 1]
    if (last?.key === row.year_month) last.rows.push(row)
    else groups.push({ key: row.year_month, label: row.monthLabel, rows: [row] })
  }
  return groups
})

let sequence = 0
async function load() {
  const id = ++sequence
  loading.value = true
  try {
    const [points, ast, cats, ppl] = await Promise.all([getDataPoints(), getAssets(), getCategories(), getPersons()])
    if (id !== sequence) return
    entries.value = points
    categories.value = cats.filter(c => c.type === 'asset' || c.type === 'liability')
    assets.value = ast.filter(a => categoryMap.value.has(a.category_id))
    persons.value = ppl
    error.value = null
    if (!personMap.value.has(filterPersonId.value ?? '')) filterPersonId.value = null
    if (!categoryMap.value.has(filterCategoryId.value ?? '')) filterCategoryId.value = null
    if (!assets.value.some(a => a.id === filterAssetId.value)) filterAssetId.value = null
  } catch (e) {
    if (id === sequence) error.value = e instanceof ApiError ? e.message : tr('unexpectedError')
  } finally {
    if (id === sequence) loading.value = false
  }
}
watch([referenceDataVersion, dataPointsVersion], load, { immediate: true })
watch([filterPersonId, filterCategoryId], () => {
  if (!assetOptions.value.some(asset => asset.id === filterAssetId.value)) filterAssetId.value = null
})
watch([filterPersonId, filterCategoryId, filterAssetId, filterMonth], () => { shown.value = PAGE_SIZE })

function returnToFilters() {
  historyFilters.value?.focus({ preventScroll: true })
  window.scrollTo({ top: 0 })
}

function clearFilters() {
  filterMonth.value = ''
  filterPersonId.value = null
  filterCategoryId.value = null
  filterAssetId.value = null
}

async function remove(id: string) {
  const row = rows.value.find(entry => entry.id === id)
  if (!row || !await confirmDanger({
    title: tr('deleteNamedEntry', { name: row.assetName }),
    review: tr('deleteEntryReview', { value: row.valueFormatted, month: row.monthLabel }),
    message: tr('deleteEntryDetails', { value: row.valueFormatted, month: row.monthLabel }),
    action: tr('deletePermanently'),
  })) return
  try {
    await deleteDataPoint(id)
    notifyDataPointsChanged()
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : tr('couldNotDeleteTheEntry')
  }
}
</script>

<template>
  <div>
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
      />
      <Select
        v-model="filterAssetId"
        :options="assetOptions"
        option-label="name"
        option-value="id"
        :placeholder="$t('allItems')"
        :aria-label="$t('filterByItem')"
        show-clear
        class="w-full min-w-0 sm:w-44"
      />
      <div class="history-period">
        <MonthPicker :month="filterMonth || householdMonth(undefined)" :unselected="!filterMonth" @select="filterMonth = $event">
          <template #trigger="{toggle,open}">
            <button type="button" class="history-period-trigger" :aria-expanded="open" aria-haspopup="dialog"
              :aria-label="filterMonth ? $t('filterByMonth') + ' ' + formatMonth(filterMonth) : $t('filterByMonthLabel')" @click="toggle">
              <CalendarDays />{{ filterMonth ? formatMonth(filterMonth,'short') : $t('allMonths') }}
            </button>
          </template>
        </MonthPicker>
        <button v-if="filterMonth" type="button" :aria-label="$t('clearMonthFilter')" @click="filterMonth = ''"><X /></button>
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

    <div v-if="error" class="mb-4">
      <Message severity="error" class="w-full">{{ $t('couldNotLoadData') }} {{ error }}</Message>
      <Button class="mt-2" :label="$t('retry')" text size="small" :disabled="loading" @click="load" />
    </div>

    <Skeleton v-if="loading && !entries.length" height="8rem" border-radius="8px" />
    <EmptyState v-else-if="!error && !matching.length && !hasItemFilters && !filterMonth" icon="pi pi-chart-line" :title="$t('noRecordedEntriesYet')" :message="$t('useBalancesUpdateToRecordValuesThenReview')" />
    <template v-else-if="entries.length">
      <HistoryList :groups="monthGroups" @remove="remove" />
      <EarlierEntries v-if="rows.length" :shown="rows.length" :total="matching.length" @more="shown += PAGE_SIZE" @top="returnToFilters" />
    </template>
  </div>
</template>
