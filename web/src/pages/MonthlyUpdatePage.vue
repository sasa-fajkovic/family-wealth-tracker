<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { useRoute, useRouter, onBeforeRouteLeave } from 'vue-router'
import {
  getAssets, getCategories, getPersons, ApiError,
  getDataPointsForMonth, getAllDataPoints, batchUpsertDataPoints,
} from '../api/client'
import type { BatchUpsertResult } from '../api/client'
import type { Asset, Category, Person, DataPoint } from '../types/index'
import Select from 'primevue/select'
import Button from 'primevue/button'
import Message from 'primevue/message'
import Dialog from 'primevue/dialog'
import Skeleton from 'primevue/skeleton'
import Checkbox from 'primevue/checkbox'
import { useDataRefresh } from '../composables/useDataRefresh'
import EmptyState from '../components/ui/EmptyState.vue'
import MonthPicker from '../components/ui/MonthPicker.vue'
import PageHeader from '../components/ui/PageHeader.vue'
import PageShell from '../components/ui/PageShell.vue'
import SectionTabs from '../components/ui/SectionTabs.vue'
import { amountText, formatEur, formatMonth, parseAmount } from '../utils/format'

// ── Types ──────────────────────────────────────────────────────────────────────

interface MonthlyRow {
  assetId: string
  assetName: string
  categoryId: string
  categoryName: string
  categoryType: 'asset' | 'cash-inflow' | 'liability'
  personId: string
  personName: string
  prevMonth: string | null
  prevValue: number | null
  existingDpId: string | null
  existingValue: number | null
  inputValue: number | null
  inputText: string
  rowError: string | null
  showFrom: string | null
  showUntil: string | null
  closedAt: string | null
}

interface SaveSummary {
  created: number
  updated: number
  skipped: number
  failed: number
  errors: BatchUpsertResult['errors']
}

// ── Helpers ────────────────────────────────────────────────────────────────────

const assetNameSorter = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })
const MIN_JUMP_YEAR = 1900
const MAX_JUMP_YEAR = 2100

function formatValue(v: number | null): string {
  return v === null ? '—' : formatEur(v)
}

function currentMonthStr(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

function monthParts(ym: string): { year: number; month: number } {
  const [year, month] = ym.split('-').map(Number)
  return { year, month }
}

// ── State ──────────────────────────────────────────────────────────────────────

const selectedMonth = ref(currentMonthStr())
const assets = ref<Asset[]>([])
const categories = ref<Category[]>([])
const persons = ref<Person[]>([])
const rows = ref<MonthlyRow[]>([])
const rowsMonth = ref(selectedMonth.value)

const filterPersonId = ref<string | null>(null)
const filterCategoryId = ref<string | null>(null)
const filterType = ref<'asset' | 'cash-inflow' | 'liability' | null>(null)
const filterMissingOnly = ref(false)

const initLoading = ref(true)
const referenceReady = ref(false)
let queryApplied = false
const loading = ref(false)
const error = ref<string | null>(null)
const saving = ref(false)
const saveError = ref<string | null>(null)
const saveSummary = ref<SaveSummary | null>(null)
const { referenceDataVersion, dataPointsVersion, notifyDataPointsChanged } = useDataRefresh()
const route = useRoute()
const router = useRouter()

function isValidYearMonth(value: string): boolean {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return false
  const { year } = monthParts(value)
  return year >= MIN_JUMP_YEAR && year <= MAX_JUMP_YEAR
}

function readQueryString(key: string): string | null {
  const raw = route.query[key]
  if (Array.isArray(raw)) return raw[0] ?? null
  return typeof raw === 'string' && raw.length > 0 ? raw : null
}

// ── Derived ────────────────────────────────────────────────────────────────────

const categoryMap = computed(() => Object.fromEntries(categories.value.map(c => [c.id, c])))
const personMap = computed(() => Object.fromEntries(persons.value.map(p => [p.id, p])))
const visibleRows = computed(() => rows.value.filter(row =>
  (!row.showFrom || displayedMonth.value >= row.showFrom) && (!row.showUntil || displayedMonth.value <= row.showUntil) && (!row.closedAt || displayedMonth.value <= row.closedAt)
))
const filteredRows = computed(() => visibleRows.value.filter(row => {
  if (filterPersonId.value && row.personId !== filterPersonId.value) return false
  if (filterCategoryId.value && row.categoryId !== filterCategoryId.value) return false
  if (filterType.value && row.categoryType !== filterType.value) return false
  if (filterMissingOnly.value && row.existingDpId !== null) return false
  return true
}))

const hasFilters = computed(() =>
  !!(filterPersonId.value || filterCategoryId.value || filterType.value || filterMissingOnly.value)
)

const hasCopyForwardCandidates = computed(() =>
  visibleRows.value.some(r => r.inputValue === null && r.existingValue === null && r.prevValue !== null)
)

const itemsToSaveCount = computed(() =>
  rows.value.filter(r =>
    r.inputValue !== r.existingValue
  ).length
)

const displayedMonth = computed(() => rowsMonth.value)
const displayedMonthLabel = computed(() => formatMonth(displayedMonth.value, 'short'))
const isPlannedMonth = computed(() => displayedMonth.value > currentMonthStr())
const dirty = computed(() => rows.value.some(r => r.inputValue !== r.existingValue))
const pendingDecision = ref<((decision: 'save' | 'discard' | 'stay') => void) | null>(null)
function decide(value: 'save' | 'discard' | 'stay') { pendingDecision.value?.(value); pendingDecision.value = null }
async function allowLeave(): Promise<boolean> {
  if (saving.value) return false
  if (!dirty.value) return true
  const decision = await new Promise<'save' | 'discard' | 'stay'>(resolve => { pendingDecision.value = resolve })
  if (decision === 'stay') return false
  if (decision === 'discard') return true
  await saveAll()
  return !dirty.value
}
async function requestMonth(month: string) {
  if (month !== selectedMonth.value && await allowLeave()) selectedMonth.value = month
}
onBeforeRouteLeave(async () => allowLeave())
function beforeUnload(event: BeforeUnloadEvent) {
  if (dirty.value || saving.value) { event.preventDefault(); event.returnValue = '' }
}
onMounted(() => window.addEventListener('beforeunload', beforeUnload))
onUnmounted(() => window.removeEventListener('beforeunload', beforeUnload))
let monthLoadSeq = 0
let abandonMonthLoad: (() => void) | null = null

// ── Data loading ───────────────────────────────────────────────────────────────

async function loadMonthData(): Promise<void> {
  const loadSeq = ++monthLoadSeq
  const month = selectedMonth.value
  loading.value = true
  const abandoned = new Promise<null>(resolve => { abandonMonthLoad = () => resolve(null) })
  try {
    const loaded = await Promise.race([
      Promise.all([getDataPointsForMonth(month), getAllDataPoints()]),
      abandoned,
    ])
    if (!loaded || loadSeq !== monthLoadSeq || selectedMonth.value !== month || (rowsMonth.value === month && dirty.value)) return
    const [currDps, allDps] = loaded
    error.value = null
    buildRows(currDps, allDps.filter(dp => dp.year_month < month))
    rowsMonth.value = month
  } catch (e) {
    if (loadSeq !== monthLoadSeq) return
    error.value = e instanceof ApiError ? e.message : 'Unexpected error loading month data'
  } finally {
    if (loadSeq === monthLoadSeq) loading.value = false
  }
}

async function loadReferenceData(): Promise<void> {
  const [ast, cats, ppl] = await Promise.all([getAssets(), getCategories(), getPersons()])
  assets.value = ast
  categories.value = cats
  persons.value = ppl
}

function buildRows(currDps: DataPoint[], prevDps: DataPoint[]): void {
  const currIndex = new Map(currDps.map(dp => [dp.asset_id, dp]))
  const prevIndex = new Map<string, DataPoint>()
  for (const dp of prevDps) {
    const previous = prevIndex.get(dp.asset_id)
    if (!previous || dp.year_month > previous.year_month) prevIndex.set(dp.asset_id, dp)
  }

  rows.value = assets.value
    .map(asset => {
      const cat = categoryMap.value[asset.category_id] as Category | undefined
      const catType: 'asset' | 'cash-inflow' | 'liability' = cat?.type ?? 'asset'
      const person = personMap.value[asset.person_id] as Person | undefined
      const currDp = currIndex.get(asset.id)
      const prevDp = prevIndex.get(asset.id)

      return {
        assetId: asset.id,
        assetName: asset.name,
        categoryId: asset.category_id,
        categoryName: cat?.name ?? asset.category_id,
        categoryType: catType,
        personId: asset.person_id,
        personName: person?.name ?? asset.person_id,
        prevMonth: prevDp?.year_month ?? null,
        prevValue: prevDp?.value ?? null,
        existingDpId: currDp?.id ?? null,
        existingValue: currDp?.value ?? null,
        inputValue: currDp?.value ?? null,
        inputText: amountText(currDp?.value ?? null),
        rowError: null,
        showFrom: asset.show_from ?? null,
        showUntil: asset.show_until ?? null,
        closedAt: asset.closed_at ?? null,
      }
    })
    .sort((a, b) =>
      assetNameSorter.compare(a.assetName, b.assetName) ||
      assetNameSorter.compare(a.categoryName, b.categoryName) ||
      assetNameSorter.compare(a.personName, b.personName)
    )
}

async function initialize() {
  initLoading.value = true
  try {
    const queryMonth = queryApplied ? null : readQueryString('month')
    if (queryMonth && isValidYearMonth(queryMonth)) selectedMonth.value = queryMonth
    await loadReferenceData()
    referenceReady.value = true
    if (!queryApplied) {
      const queryPerson = readQueryString('person')
      if (queryPerson && persons.value.some(p => p.id === queryPerson)) {
        filterPersonId.value = queryPerson
      }
      const queryCategory = readQueryString('category')
      if (queryCategory && categories.value.some(c => c.id === queryCategory)) {
        filterCategoryId.value = queryCategory
      }
      const queryMissing = readQueryString('missing')
      filterMissingOnly.value = queryMissing === '1'
      const queryType = readQueryString('type')
      if (queryType === 'asset' || queryType === 'cash-inflow' || queryType === 'liability') {
        filterType.value = queryType
      }
      if (queryMonth || queryPerson || queryCategory || queryType || queryMissing) {
        // Strip query so a refresh doesn't re-apply (and a manual filter change isn't fought)
        router.replace({ path: route.path, query: {} }).catch(() => {})
      }
      queryApplied = true
    }
    let requestedMonth: string
    do {
      requestedMonth = selectedMonth.value
      await loadMonthData()
    } while (requestedMonth !== selectedMonth.value)
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : 'Unexpected error loading data'
  } finally {
    initLoading.value = false
  }
}
onMounted(() => {
  void initialize()
})

function retryLoad() {
  if (initLoading.value || loading.value || dirty.value || saving.value) return
  if (!referenceReady.value) void initialize()
  else void loadMonthData()
}

watch(selectedMonth, async () => {
  abandonMonthLoad?.()
  if (initLoading.value || !referenceReady.value) return
  saveSummary.value = null
  await loadMonthData()
})

watch(referenceDataVersion, async () => {
  if (initLoading.value || dirty.value || saving.value) return
  if (!referenceReady.value) { await initialize(); return }
  try {
    await loadReferenceData()
    await loadMonthData()
  } catch (e) {
    referenceReady.value = false
    error.value = e instanceof ApiError ? e.message : 'Unexpected error loading data'
  }
})

watch(dataPointsVersion, async () => {
  if (initLoading.value || !referenceReady.value || loading.value || dirty.value || saving.value) return
  await loadMonthData()
})

// ── Actions ────────────────────────────────────────────────────────────────────

function clearFilters(): void {
  filterPersonId.value = null
  filterCategoryId.value = null
  filterType.value = null
  filterMissingOnly.value = false
}

function copyForward(): void {
  for (const row of visibleRows.value) {
    if (row.inputValue === null && row.existingValue === null && row.prevValue !== null) {
      row.inputValue = row.prevValue
      row.inputText = amountText(row.prevValue)
      row.rowError = null
    }
  }
}

function handleValueInput(row: MonthlyRow, e: Event): void {
  row.inputText = (e.target as HTMLInputElement).value
  row.inputValue = parseAmount(row.inputText)
  row.rowError = null
  saveError.value = null
}

function hasBigChange(row: MonthlyRow): boolean {
  if (row.inputValue === null || row.prevValue === null) return false
  if (!Number.isFinite(row.inputValue) || !Number.isFinite(row.prevValue)) return false
  if (row.prevValue === 0) return false
  const ratio = Math.abs((row.inputValue - row.prevValue) / row.prevValue)
  return ratio > 0.10
}

const TYPE_FILTER_OPTIONS = [
  { label: 'Asset', value: 'asset' },
  { label: 'Income', value: 'cash-inflow' },
  { label: 'Liability', value: 'liability' },
]

function typeLabel(t: MonthlyRow['categoryType']): string {
  if (t === 'asset') return 'Asset'
  if (t === 'cash-inflow') return 'Income'
  return 'Liability'
}

function typeBadgeClass(t: MonthlyRow['categoryType']): string {
  if (t === 'asset') return 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'
  if (t === 'cash-inflow') return 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400'
  return 'bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-400'
}

async function saveAll(): Promise<void> {
  if (!referenceReady.value || loading.value || rowsMonth.value !== selectedMonth.value || error.value) return
  saveError.value = null
  saveSummary.value = null
  for (const row of rows.value) row.rowError = null

  const batchItems: { asset_id: string; year_month: string; value: number; notes?: string }[] = []
  let skipped = 0
  let localFailed = 0

  for (const row of rows.value) {
    if (Number.isNaN(row.inputValue)) {
      row.rowError = 'Enter a number, e.g. 1234,56'
      localFailed++
      continue
    }
    if (row.inputValue === null) {
      if (row.existingDpId) { row.rowError = 'Enter a value; use History to delete an entry'; localFailed++; continue }
      skipped++
      continue
    }
    if (row.existingDpId && row.inputValue === row.existingValue) {
      skipped++
      continue
    }
    if (row.categoryType === 'liability' && row.inputValue > 0) {
      row.rowError = 'Liability — value must be zero or negative'
      localFailed++
      continue
    }
    batchItems.push({ asset_id: row.assetId, year_month: selectedMonth.value, value: row.inputValue })
  }

  if (batchItems.length === 0) {
    saveSummary.value = { created: 0, updated: 0, skipped, failed: localFailed, errors: [] }
    return
  }

  saving.value = true
  try {
    const result: BatchUpsertResult = await batchUpsertDataPoints({ items: batchItems })

    for (const err of result.errors) {
      const row = rows.value.find(r => r.assetId === err.asset_id && err.year_month === selectedMonth.value)
      if (row) row.rowError = err.error
    }

    saveSummary.value = {
      created: result.created,
      updated: result.updated,
      skipped,
      failed: result.failed + localFailed,
      errors: result.errors,
    }

    const failedIds = new Set(result.errors.map(err => err.asset_id))
    for (const item of batchItems) {
      const row = rows.value.find(r => r.assetId === item.asset_id)
      if (row && !failedIds.has(item.asset_id)) {
        row.existingValue = item.value
        row.existingDpId = row.existingDpId ?? 'saved'
      }
    }
    notifyDataPointsChanged()
  } catch (e) {
    saveError.value = e instanceof ApiError ? e.message : 'Unexpected error during save'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <PageShell>
    <Dialog :visible="!!pendingDecision" @keydown.esc.stop="decide('stay')" modal header="Unsaved changes" :closable="false" :draggable="false" :style="{ width: 'calc(100vw - 2rem)', maxWidth: '26rem' }">
      <p>Save your changes before leaving this month?</p>
      <template #footer><Button label="Stay" autofocus severity="secondary" outlined @click="decide('stay')" /><Button label="Discard" severity="danger" text @click="decide('discard')" /><Button label="Save" @click="decide('save')" /></template>
    </Dialog>
    <!-- ── Header ──────────────────────────────────────────────────────────── -->
    <PageHeader title="Balances">
      <template #actions><MonthPicker :month="selectedMonth" label="Month" @select="requestMonth" /></template>
    </PageHeader>
    <SectionTabs />

    <p class="mb-4 text-xs text-gray-500 dark:text-zinc-400">Earlier recorded value is the latest entry before the selected month; its date is shown. Copying fills empty inputs for this month’s items, including filtered-out rows; review and save to record them.</p>

    <!-- ── Filters + Actions ───────────────────────────────────────────────── -->
    <div class="mb-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-3">
      <Select
        v-model="filterPersonId"
        :options="persons"
        option-label="name"
        option-value="id"
        placeholder="All people"
        show-clear
        class="w-full min-w-0 sm:w-36"
      />
      <Select
        v-model="filterCategoryId"
        :options="categories"
        option-label="name"
        option-value="id"
        placeholder="All categories"
        show-clear
        class="w-full min-w-0 sm:w-44"
      />
      <Select
        v-model="filterType"
        :options="TYPE_FILTER_OPTIONS"
        option-label="label"
        option-value="value"
        placeholder="All types"
        show-clear
        class="w-full min-w-0 sm:w-36"
      />
      <label
        for="missing-only"
        class="flex min-h-11 cursor-pointer select-none items-center gap-2 text-sm text-gray-700 dark:text-zinc-300"
      >
        <Checkbox v-model="filterMissingOnly" :binary="true" input-id="missing-only" />
        No entry only
      </label>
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

    <!-- ── Save summary ────────────────────────────────────────────────────── -->
    <div v-if="saveSummary" class="mb-4">
      <Message
        :severity="saveSummary.failed > 0 ? 'warn' : 'success'"
        class="w-full"
      >
        <span>
          Saved —
          <strong>{{ saveSummary.created }}</strong> created,
          <strong>{{ saveSummary.updated }}</strong> updated,
          <strong>{{ saveSummary.skipped }}</strong> skipped,
          <strong>{{ saveSummary.failed }}</strong> failed
        </span>
      </Message>
    </div>

    <!-- ── Global save error ───────────────────────────────────────────────── -->
    <div v-if="saveError" class="mb-4">
      <Message severity="error" class="w-full">{{ saveError }}</Message>
    </div>

    <div
      v-if="loading && !initLoading"
      class="mb-3 text-xs font-medium text-gray-500 dark:text-zinc-400"
      role="status"
      aria-live="polite"
    >
      Updating month…
    </div>

    <!-- ── Load error ──────────────────────────────────────────────────────── -->
    <div v-if="error && !initLoading" class="mb-4">
      <Message severity="error" class="w-full">Could not load data: {{ error }}</Message>
      <div class="mt-2">
        <Button label="Retry" text size="small" :disabled="initLoading || loading || dirty || saving" @click="retryLoad" />
      </div>
    </div>

    <!-- ── Loading skeleton ────────────────────────────────────────────────── -->
    <Skeleton v-if="initLoading" height="20rem" border-radius="8px" />

    <!-- ── Empty state (no assets) ────────────────────────────────────────── -->
    <EmptyState v-else-if="!error && rows.length === 0" icon="pi pi-inbox" title="No items found">
      Add assets, liabilities, or income sources in <strong>Admin</strong> to start recording values.
    </EmptyState>

    <!-- ── Content ─────────────────────────────────────────────────────────── -->
    <template v-else-if="!initLoading && !error">
      <!-- Filtered empty state -->
      <EmptyState v-if="filteredRows.length === 0" icon="pi pi-filter-slash" title="No rows match the current filters." />

      <!-- ── Mobile cards (hidden on sm+) ─────────────────────────────────── -->
      <div class="block sm:hidden space-y-3">
        <div
          v-for="row in filteredRows"
          :key="row.assetId"
          data-testid="monthly-row"
          class="wt-card p-3"
          :class="row.rowError
            ? 'border-l-4 border-l-red-500'
            : hasBigChange(row)
              ? 'border-l-4 border-l-amber-400 bg-amber-50 dark:bg-amber-900/20'
              : row.existingDpId
                ? 'border-l-4 border-l-emerald-400'
                : ''"
        >
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <p class="break-words font-medium text-sm text-gray-900 dark:text-zinc-100">{{ row.assetName }}</p>
              <p class="break-words text-xs text-gray-500 dark:text-zinc-400">
                {{ row.categoryName }} · {{ row.personName }}
              </p>
            </div>
            <span
              class="shrink-0 text-xs px-1.5 py-0.5 rounded"
              :class="typeBadgeClass(row.categoryType)"
            >{{ typeLabel(row.categoryType) }}</span>
          </div>
          <p class="mt-2 flex flex-wrap items-baseline justify-between gap-x-2 text-xs text-gray-500 dark:text-zinc-400">
            <span>Earlier recorded value · {{ row.prevMonth ? formatMonth(row.prevMonth, 'short') : 'No earlier entry' }}</span>
            <span class="font-medium tabular-nums text-gray-700 dark:text-zinc-300">{{ formatValue(row.prevValue) }}</span>
          </p>
          <div class="mt-2">
            <p class="mb-1 flex justify-between gap-2 text-xs"><span class="text-gray-500 dark:text-zinc-400">{{ displayedMonthLabel }}</span><span>{{ row.rowError ? 'Error' : row.inputValue !== row.existingValue ? 'Unsaved' : row.existingDpId ? (isPlannedMonth ? 'Planned · saved' : 'Saved') : 'No entry' }}</span></p>
            <input
              type="text"
              autocomplete="off"
              :value="row.inputText"
              :placeholder="row.categoryType === 'liability' ? 'e.g. -50000' : 'e.g. 10000'"
              :inputmode="row.categoryType === 'liability' ? undefined : 'decimal'"
              :aria-label="`Value for ${row.assetName} in ${displayedMonthLabel}`"
              :aria-invalid="!!row.rowError"
              :aria-errormessage="row.rowError ? `error-${row.assetId}` : undefined"
              class="wt-field wt-number-input wt-month-value-input w-full"
              :disabled="loading || saving || rowsMonth !== selectedMonth || !!error"
              :class="row.categoryType === 'liability' ? 'text-red-600 dark:text-red-300' : ''"
              @input="handleValueInput(row, $event)"
            />
            <p v-if="row.rowError" :id="`error-${row.assetId}`" role="alert" class="text-xs text-red-600 dark:text-red-400 mt-1">{{ row.rowError }}</p>
            <p
              v-else-if="row.categoryType === 'liability' && row.inputValue === null"
              class="text-xs text-amber-800 dark:text-amber-300 mt-1"
            >Enter a negative value (e.g. -50000 for €50k debt)</p>
          </div>
        </div>
      </div>

      <!-- ── Desktop table (hidden below sm) ──────────────────────────────── -->
      <div class="hidden sm:block overflow-x-auto">
        <table
          v-if="filteredRows.length > 0"
          class="w-full text-sm border-collapse"
        >
          <thead>
            <tr class="border-b border-gray-200 dark:border-zinc-700">
              <th class="text-left py-2 pr-3 font-medium text-gray-500 dark:text-zinc-400 text-xs uppercase tracking-wide">Item</th>
              <th class="text-left py-2 pr-3 font-medium text-gray-500 dark:text-zinc-400 text-xs uppercase tracking-wide">Type</th>
              <th class="text-left py-2 pr-3 font-medium text-gray-500 dark:text-zinc-400 text-xs uppercase tracking-wide">Category</th>
              <th class="text-left py-2 pr-3 font-medium text-gray-500 dark:text-zinc-400 text-xs uppercase tracking-wide">Person</th>
              <th class="text-right py-2 pr-3 font-medium text-gray-500 dark:text-zinc-400 text-xs uppercase tracking-wide">Earlier recorded value</th>
              <th class="text-right py-2 pr-3 font-medium text-gray-500 dark:text-zinc-400 text-xs uppercase tracking-wide">{{ displayedMonthLabel }}</th>
              <th class="text-left py-2 font-medium text-gray-500 dark:text-zinc-400 text-xs uppercase tracking-wide">Status</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="row in filteredRows"
              :key="row.assetId"
              data-testid="monthly-row"
              class="border-b border-gray-100 dark:border-zinc-800 transition-colors"
              :class="row.rowError
                ? 'bg-red-50/50 dark:bg-red-900/10 hover:bg-red-100 dark:hover:bg-red-900/20'
                : hasBigChange(row)
                  ? 'bg-amber-50 dark:bg-amber-900/20 hover:bg-amber-100 dark:hover:bg-amber-900/30'
                  : 'hover:bg-gray-50 dark:hover:bg-zinc-800/50'"
            >
              <td class="py-2 pr-3 font-medium text-gray-900 dark:text-zinc-100">{{ row.assetName }}</td>
              <td class="py-2 pr-3">
                <span
                  class="inline-block text-xs px-1.5 py-0.5 rounded"
                  :class="typeBadgeClass(row.categoryType)"
                >{{ typeLabel(row.categoryType) }}</span>
              </td>
              <td class="py-2 pr-3 text-gray-600 dark:text-zinc-400">{{ row.categoryName }}</td>
              <td class="py-2 pr-3 text-gray-600 dark:text-zinc-400">{{ row.personName }}</td>
              <td class="py-2 pr-3 text-right text-gray-500 dark:text-zinc-400 tabular-nums">
                {{ formatValue(row.prevValue) }}<span class="block text-xs">{{ row.prevMonth ? formatMonth(row.prevMonth, 'short') : 'No earlier entry' }}</span>
              </td>
              <td class="py-2 pr-3">
                <div class="flex flex-col items-end gap-1">
                  <input
                    type="text"
                    autocomplete="off"
                    :value="row.inputText"
                    :placeholder="row.categoryType === 'liability' ? 'e.g. -50000' : 'e.g. 10000'"
                    :inputmode="row.categoryType === 'liability' ? undefined : 'decimal'"
                    :aria-label="`Value for ${row.assetName} in ${displayedMonthLabel}`"
              :aria-invalid="!!row.rowError"
                    :aria-errormessage="row.rowError ? `desktop-error-${row.assetId}` : undefined"
                    class="wt-field wt-number-input wt-month-value-input w-36"
                    :disabled="loading || saving || rowsMonth !== selectedMonth || !!error"
                    :class="row.categoryType === 'liability' ? 'text-red-600 dark:text-red-300' : ''"
                    @input="handleValueInput(row, $event)"
                  />
                  <p
                    v-if="row.categoryType === 'liability' && row.inputValue === null"
                    class="text-xs text-amber-800 dark:text-amber-300"
                  >Negative value</p>
                </div>
              </td>
              <td class="py-2">
                <span v-if="row.rowError" :id="`desktop-error-${row.assetId}`" role="alert" class="text-xs text-red-600 dark:text-red-400">{{ row.rowError }}</span>
                <span
                  v-else-if="row.existingDpId && row.inputValue === row.existingValue"
                  class="text-xs text-emerald-700 dark:text-emerald-400"
                >{{ isPlannedMonth ? '✓ planned · saved' : '✓ saved' }}</span>
                <span
                  v-else-if="row.inputValue !== null"
                  class="text-xs text-blue-500 dark:text-blue-400"
                >Unsaved</span>
                <span v-else class="text-xs text-gray-500 dark:text-zinc-400">No entry</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
      <div class="wt-card sticky bottom-[var(--wt-bottom-bar)] z-20 flex items-center gap-2 p-2 max-sm:-mx-4 max-sm:rounded-none max-sm:border-x-0 sm:flex-wrap">
        <span class="mr-auto min-w-0 flex-1 text-xs leading-tight sm:flex-none sm:text-sm" role="status">{{ itemsToSaveCount }} pending · {{ visibleRows.filter(r => r.existingDpId).length }}/{{ visibleRows.length }} {{ isPlannedMonth ? 'planned entries saved' : 'saved' }}</span>
        <Button
          label="Copy earlier values"
          aria-label="Copy earlier values"
          icon="pi pi-copy"
          outlined
          class="min-h-11 shrink-0 max-sm:w-11 max-sm:px-0"
          :pt="{ label: { class: 'max-sm:sr-only' } }"
          :disabled="!hasCopyForwardCandidates || loading || saving || rowsMonth !== selectedMonth || !!error"
          title="Copy each item’s latest earlier recorded value into empty inputs; review and save to record it"
          @click="copyForward"
        />
        <Button
          :label="saving ? 'Saving…' : `Save all${itemsToSaveCount > 0 ? ` (${itemsToSaveCount})` : ''}`"
          icon="pi pi-save"
          class="min-h-11 shrink-0"
          :loading="saving"
          :disabled="itemsToSaveCount === 0 || saving || loading || rowsMonth !== selectedMonth || !!error"
          @click="saveAll"
        />
      </div>
  </PageShell>
</template>
