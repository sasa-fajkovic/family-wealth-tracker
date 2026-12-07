<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue'
import {
  getDataPointsPage, getAssets, getCategories, getPersons,
  deleteDataPoint, ApiError,
} from '../../api/client'
import type { DataPoint, Asset, Category, Person } from '../../types/index'
import DataTable from 'primevue/datatable'
import Column from 'primevue/column'
import Button from 'primevue/button'
import Select from 'primevue/select'
import Message from 'primevue/message'
import Skeleton from 'primevue/skeleton'
import { useConfirm } from 'primevue/useconfirm'
import { useDataRefresh } from '../../composables/useDataRefresh'
import { formatDateTime, formatEur, formatMonth } from '../../utils/format'
import EmptyState from '../ui/EmptyState.vue'

const confirm = useConfirm()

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
const totalCount = ref(0)
const { referenceDataVersion, dataPointsVersion, notifyDataPointsChanged } = useDataRefresh()

const filterPersonId = ref<string | null>(null)
const filterAssetId = ref<string | null>(null)
const filterCategoryId = ref<string | null>(null)

// ── Derived ───────────────────────────────────────────────────────────────────

const assetMap = computed(() => Object.fromEntries(assets.value.map(a => [a.id, a])))
const categoryMap = computed(() => Object.fromEntries(categories.value.map(c => [c.id, c])))
const personMap = computed(() => Object.fromEntries(persons.value.map(p => [p.id, p])))

const hasFilters = computed(() => !!(filterPersonId.value || filterCategoryId.value || filterAssetId.value))

const filteredAssetOptions = computed(() => assets.value.filter(a => {
  if (filterPersonId.value && a.person_id !== filterPersonId.value) return false
  if (filterCategoryId.value && a.category_id !== filterCategoryId.value) return false
  return true
}))

const totalPages = computed(() => Math.ceil(totalCount.value / PAGE_SIZE))
const startRow = computed(() => totalCount.value === 0 ? 0 : page.value * PAGE_SIZE + 1)
const endRow = computed(() => Math.min((page.value + 1) * PAGE_SIZE, totalCount.value))

const allRows = computed(() => rows.value.map(row => {
  const asset = assetMap.value[row.asset_id]
  return {
    ...row,
    assetName: asset?.name ?? row.asset_id,
    categoryId: asset?.category_id ?? null,
    categoryName: categoryMap.value[asset?.category_id ?? '']?.name ?? '—',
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
    categories.value = cats
    persons.value = ppl
    if (filterPersonId.value && !ppl.some(p => p.id === filterPersonId.value)) filterPersonId.value = null
    if (filterCategoryId.value && !cats.some(c => c.id === filterCategoryId.value)) filterCategoryId.value = null
    if (filterAssetId.value && !ast.some(a => a.id === filterAssetId.value)) filterAssetId.value = null
  } catch (e) {
    if (sequence === referenceSequence) referenceError.value = e instanceof ApiError ? e.message : 'Unexpected error'
  } finally {
    if (sequence === referenceSequence) referenceLoading.value = false
  }
}

onMounted(loadReferenceData)

let dataSequence = 0
async function loadDataPoints() {
  const sequence = ++dataSequence
  loading.value = true
  try {
    const fetchParams = {
      limit: PAGE_SIZE,
      offset: page.value * PAGE_SIZE,
      person_id: filterPersonId.value ?? undefined,
      asset_id: filterAssetId.value ?? undefined,
      category_id: filterCategoryId.value ?? undefined,
    }
    let result = await getDataPointsPage(fetchParams)
    if (sequence !== dataSequence) return
    // If current page is now empty but data still exists (e.g. deleted last item on page),
    // jump to the last available page.
    if (result.items.length === 0 && result.total > 0 && page.value > 0) {
      page.value = Math.max(0, Math.ceil(result.total / PAGE_SIZE) - 1)
      result = await getDataPointsPage({ ...fetchParams, offset: page.value * PAGE_SIZE })
    }
    if (sequence !== dataSequence) return
    error.value = null
    rows.value = result.items
    totalCount.value = result.total
  } catch (e) {
    if (sequence === dataSequence) error.value = e instanceof ApiError ? e.message : 'Unexpected error'
  } finally {
    if (sequence === dataSequence) loading.value = false
  }
}

// Reload current page when dataRetryCount changes (after CRUD)
watch(dataRetryCount, loadDataPoints, { immediate: true })
watch(referenceDataVersion, async () => {
  await loadReferenceData()
  page.value = 0
  await loadDataPoints()
})
watch(dataPointsVersion, loadDataPoints)

// ── Pagination ────────────────────────────────────────────────────────────────

function goToPage(newPage: number) {
  page.value = newPage
  loadDataPoints()
}

// ── Filters ───────────────────────────────────────────────────────────────────

function applyFilter() {
  page.value = 0
  loadDataPoints()
}

function clearFilters() {
  filterPersonId.value = null
  filterCategoryId.value = null
  filterAssetId.value = null
  page.value = 0
  loadDataPoints()
}

// ── Delete handler ─────────────────────────────────────────────────────────────

async function handleDelete(id: string) {
  await deleteDataPoint(id)
  notifyDataPointsChanged()
  loadDataPoints()
}

function openConfirm(id: string) {
  confirm.require({
    message: 'Delete this recorded entry? This cannot be undone.',
    header: 'Delete entry',
    icon: 'pi pi-exclamation-triangle',
    acceptProps: { severity: 'danger', label: 'Delete' },
    rejectProps: { outlined: true, severity: 'secondary', label: 'Cancel' },
    accept: () => handleDelete(id),
  })
}
</script>

<template>
  <div>
    <!-- Filters -->
    <div class="mb-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-3">
      <Select
        v-model="filterPersonId"
        :options="persons"
        option-label="name"
        option-value="id"
        placeholder="All people"
        aria-label="Filter by person"
        show-clear
        class="w-full min-w-0 sm:w-40"
        @update:model-value="() => { filterAssetId = null; applyFilter() }"
      />
      <Select
        v-model="filterCategoryId"
        :options="categories"
        option-label="name"
        option-value="id"
        placeholder="All categories"
        aria-label="Filter by category"
        show-clear
        class="w-full min-w-0 sm:w-44"
        @update:model-value="() => { filterAssetId = null; applyFilter() }"
      />
      <Select
        v-model="filterAssetId"
        :options="filteredAssetOptions"
        option-label="name"
        option-value="id"
        placeholder="All items"
        aria-label="Filter by item"
        show-clear
        class="w-full min-w-0 sm:w-44"
        @update:model-value="applyFilter"
      />
      <Button
        v-if="hasFilters"
        label="Clear"
        icon="pi pi-times"
        text
        size="small"
        severity="secondary"
        @click="clearFilters"
      />
    </div>

    <div v-if="referenceError" class="mb-4">
      <Message severity="warn" class="w-full">Could not load item names and filters: {{ referenceError }}</Message>
      <Button label="Retry" aria-label="Retry item names" text size="small" :disabled="referenceLoading" @click="loadReferenceData" />
    </div>

    <!-- Error -->
    <div v-if="error" class="mb-4">
      <Message severity="error" class="w-full">Could not load data: {{ error }}</Message>
      <div class="mt-2">
        <Button label="Retry" text size="small" :disabled="loading" @click="dataRetryCount++" />
      </div>
    </div>

    <!-- Loading skeleton -->
    <Skeleton v-if="loading" height="8rem" border-radius="8px" />

    <!-- Empty state: no data at all and no filters active -->
    <EmptyState v-else-if="!error && totalCount === 0 && !hasFilters" icon="pi pi-chart-line" title="No recorded entries yet" message="Use Balances › Update to record values, then review them here." />

    <!-- Content -->
    <template v-else-if="!loading && !error">
      <!-- ── Mobile card list (hidden on sm+) ──────────────────────────────── -->
      <div class="block sm:hidden">
        <EmptyState v-if="allRows.length === 0" icon="pi pi-filter-slash" title="No recorded entries match the current filters." />
        <template v-else>
          <section v-for="group in monthGroups" :key="group.key" class="mb-4" :aria-label="`Entries for ${group.label}`">
            <h2 class="mb-1.5 text-[.8125rem] font-medium text-[color:var(--wt-text-muted)]">{{ group.label }}</h2>
            <ul class="wt-card m-0 list-none divide-y divide-[color:var(--wt-surface-border)] p-0">
              <li
                v-for="row in group.rows"
                :key="row.id"
                data-testid="history-row"
                class="flex items-center gap-1 py-1.5 pl-3 pr-1"
                :class="row.isRecent ? 'border-l-4 border-l-amber-400 bg-amber-500/5' : ''"
              >
                <div class="min-w-0 flex-1">
                  <div class="flex items-baseline justify-between gap-2">
                    <p class="truncate text-sm font-medium text-gray-900 dark:text-zinc-100">{{ row.assetName }}</p>
                    <p class="shrink-0 text-sm font-semibold tabular-nums text-gray-900 dark:text-zinc-100">{{ row.valueFormatted }}</p>
                  </div>
                  <p class="truncate text-xs text-gray-500 dark:text-zinc-400">
                    <span v-if="row.isRecent" class="mr-1 rounded bg-amber-100 px-1 font-medium text-amber-700 dark:bg-amber-900/30 dark:text-amber-400">New</span>{{ [row.categoryName, row.personName, row.notes].filter(Boolean).join(' · ') }}
                  </p>
                </div>
                <div class="wt-admin-actions shrink-0">
                  <Button
                    icon="pi pi-trash"
                    text
                    severity="danger"
                    class="min-h-11 min-w-11"
                    :aria-label="`Delete recorded entry for ${row.assetName} in ${row.monthLabel}`"
                    @click="openConfirm(row.id)"
                  />
                </div>
              </li>
            </ul>
          </section>
        </template>
      </div>

      <!-- ── Desktop table (hidden below sm) ──────────────────────────────── -->
      <div class="hidden sm:block">
        <DataTable
          class="wt-admin-table"
          :value="allRows"
          :row-class="(row: typeof allRows[number]) => row.isRecent ? 'row-recent' : ''"
          :pt="{ table: { 'aria-label': 'Data points table' } }"
          size="small"
        >
          <template #empty>
            <EmptyState icon="pi pi-filter-slash" title="No recorded entries match the current filters." />
          </template>
          <Column field="year_month" header="Entry month" body-class="whitespace-nowrap">
            <template #body="{ data: row }">{{ row.monthLabel }}</template>
          </Column>
          <Column field="assetName" header="Item">
            <template #body="{ data: row }"><span class="font-medium">{{ row.assetName }}</span></template>
          </Column>
          <Column field="categoryName" header="Category">
            <template #body="{ data: row }">
              <span class="inline-flex items-center gap-2">
                <span class="wt-admin-dot" aria-hidden="true" :style="{ backgroundColor: categoryMap[row.categoryId ?? '']?.color ?? '#64748b' }" />
                {{ row.categoryName }}
              </span>
            </template>
          </Column>
          <Column field="personName" header="Person" />
          <Column field="value" header="Value" header-class="wt-col-num" body-class="wt-col-num font-semibold">
            <template #body="{ data: row }">{{ row.valueFormatted }}</template>
          </Column>
          <Column field="notes" header="Notes" body-class="wt-admin-muted">
            <template #body="{ data: row }">{{ row.notes ?? '—' }}</template>
          </Column>
          <Column field="addedAt" header="Created at (local time)" body-class="wt-admin-muted whitespace-nowrap" />
          <Column header="Actions" header-class="wt-col-actions" style="width: 3.5rem">
            <template #body="{ data: row }">
              <div class="wt-admin-actions">
                <Button
                  icon="pi pi-trash"
                  text
                  size="small"
                  severity="danger"
                  :aria-label="`Delete recorded entry for ${row.assetName} in ${row.monthLabel}`"
                  @click="openConfirm(row.id)"
                />
              </div>
            </template>
          </Column>
        </DataTable>
      </div>

      <!-- ── Pagination controls ───────────────────────────────────────────── -->
      <div class="flex items-center justify-between mt-4 text-sm text-gray-600 dark:text-zinc-400">
        <span v-if="totalCount > 0">
          Showing {{ startRow }}–{{ endRow }} of {{ totalCount }}
        </span>
        <span v-else>No results</span>
        <div class="flex items-center gap-1">
          <Button
            icon="pi pi-chevron-left"
            text
            class="min-h-11 min-w-11"
            :disabled="page === 0"
            aria-label="Previous page"
            @click="goToPage(page - 1)"
          />
          <span class="text-xs px-2 tabular-nums">{{ page + 1 }} / {{ Math.max(1, totalPages) }}</span>
          <Button
            icon="pi pi-chevron-right"
            text
            class="min-h-11 min-w-11"
            :disabled="page >= totalPages - 1"
            aria-label="Next page"
            @click="goToPage(page + 1)"
          />
        </div>
      </div>
    </template>
  </div>
</template>
