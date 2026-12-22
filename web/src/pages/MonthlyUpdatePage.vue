<script setup lang="ts">
import { tr } from '../i18n'
import { householdMonth } from '../design/month'
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { useRoute, useRouter, onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import {
  ApiError, getBalanceMonth, getSummary, batchUpsertDataPoints,
} from '../api/client'
import type { BatchUpsertResult } from '../api/client'
import type { BalanceMonth } from '../types/index'
import { currentMonth, isMonth } from '../utils/budget'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import { useDataRefresh } from '../composables/useDataRefresh'
import PageShell from '../components/ui/PageShell.vue'
import { amountText, parseAmount } from '../utils/format'
import { hasObservation } from '../utils/observations'

// ── Types ──────────────────────────────────────────────────────────────────────

import { monthlyRows, canReuse, type MonthlyRow, type NetWorth, type SaveSummary } from '../design/balances'
import EntryBook from '../design/EntryBook.vue'

// ── Helpers ────────────────────────────────────────────────────────────────────

// ── State ──────────────────────────────────────────────────────────────────────

const route = useRoute()
const router = useRouter()
const initialMonth = readQueryString('month')
const selectedMonth = ref(initialMonth && isValidYearMonth(initialMonth) ? initialMonth : householdMonth(undefined))
const categories = ref<BalanceMonth['categories']>([])
const persons = ref<BalanceMonth['persons']>([])
const historyMonths = ref<string[]>([])
const rows = ref<MonthlyRow[]>([])
const rowsMonth = ref(selectedMonth.value)

const filterPersonId = ref<string | null>(null)
const filterCategoryId = ref<string | null>(null)
const filterType = ref<MonthlyRow['categoryType'] | null>(null)
const filterMissingOnly = ref(false)
const assetFilter = ref('')
const search = ref('')
const queryText = computed(() => search.value.toLowerCase().trim())

const initLoading = ref(true)
let queryApplied = false
const loading = ref(false)
const error = ref<string | null>(null)
const saving = ref(false)
const saveError = ref<string | null>(null)
const saveSummary = ref<SaveSummary | null>(null)
const netWorth = ref<NetWorth | null>(null)
watch(saveSummary, () => { netWorth.value = null }, { flush: 'sync' })
const { referenceDataVersion, dataPointsVersion, notifyDataPointsChanged } = useDataRefresh()
function isValidYearMonth(value: string): boolean {
  return isMonth(value) && value >= '1900-01' && value <= '2100-12'
}

function readQueryString(key: string): string | null {
  const raw = route.query[key]
  if (Array.isArray(raw)) return raw[0] ?? null
  return typeof raw === 'string' && raw.length > 0 ? raw : null
}

// ── Derived ────────────────────────────────────────────────────────────────────

const visibleRows = computed(() => rows.value.filter(row => row.active))
const selectedAsset = computed(() => rows.value.find(row => row.assetId === assetFilter.value)?.assetName)
const filteredRows = computed(() => visibleRows.value.filter(row => {
  if (assetFilter.value && assetFilter.value !== row.assetId) return false
  if (queryText.value && ![row.assetName, row.categoryName, row.personName].some(value => value.toLowerCase().includes(queryText.value))) return false
  if (filterPersonId.value && row.personId !== filterPersonId.value) return false
  if (filterCategoryId.value && row.categoryId !== filterCategoryId.value) return false
  if (filterType.value && row.categoryType !== filterType.value) return false
  if (filterMissingOnly.value && row.existingValue !== null) return false
  return true
}))

const hasFilters = computed(() =>
  !!(queryText.value || assetFilter.value || filterPersonId.value || filterCategoryId.value || filterType.value || filterMissingOnly.value)
)

const reusableRows = computed(() => filteredRows.value.filter(row => canReuse(row, rowsMonth.value)))
const itemsToSaveCount = computed(() => rows.value.filter(row => row.inputValue !== row.existingValue).length)

const displayedMonth = computed(() => rowsMonth.value)
const isPlannedMonth = computed(() => displayedMonth.value > currentMonth())
const dirty = computed(() => itemsToSaveCount.value > 0)
const pendingDecision = ref<((decision: 'save' | 'discard' | 'stay') => void) | null>(null)
function decide(value: 'save' | 'discard' | 'stay') { pendingDecision.value?.(value); pendingDecision.value = null }
async function allowLeave(): Promise<boolean> {
  if (saving.value || pendingDecision.value) return false
  if (!dirty.value) return true
  const decision = await new Promise<'save' | 'discard' | 'stay'>(resolve => { pendingDecision.value = resolve })
  if (decision === 'stay') return false
  if (decision === 'discard') return true
  await saveAll()
  return !dirty.value
}
async function requestMonth(month: string) {
  if (month === selectedMonth.value) return
  await router.replace({ query: { ...route.query, month } })
}
onBeforeRouteLeave(async () => allowLeave())
onBeforeRouteUpdate(to => {
  const month = householdMonth(to.query.month)
  if (isValidYearMonth(month) && month !== selectedMonth.value) return allowLeave()
})
watch(() => route.query, (next, prev) => {
  const month = householdMonth(next.month)
  if (isValidYearMonth(month)) selectedMonth.value = month
  if (next.asset !== prev.asset || next.person !== prev.person || next.type !== prev.type || next.category !== prev.category || next.missing !== prev.missing) {
    clearFilters()
    if (queryApplied) applyQuery()
  }
})
function beforeUnload(event: BeforeUnloadEvent) {
  if (dirty.value || saving.value) { event.preventDefault(); event.returnValue = '' }
}
onMounted(() => window.addEventListener('beforeunload', beforeUnload))
onUnmounted(() => window.removeEventListener('beforeunload', beforeUnload))
let monthLoadSeq = 0

// ── Data loading ───────────────────────────────────────────────────────────────

async function loadMonthData(): Promise<void> {
  const loadSeq = ++monthLoadSeq
  const month = selectedMonth.value
  loading.value = true
  error.value = null
  try {
    const snapshot = await getBalanceMonth(month)
    if (loadSeq !== monthLoadSeq || month !== selectedMonth.value || (rowsMonth.value === month && dirty.value)) return
    if (snapshot.month !== month) throw new ApiError(409, tr('monthChangedWhileLoadingTryAgain'))
    rows.value = monthlyRows(snapshot)
    categories.value = snapshot.categories
    persons.value = snapshot.persons
    historyMonths.value = snapshot.history_months
    rowsMonth.value = month
    if (!queryApplied) {
      queryApplied = true
      applyQuery()
    }
  } catch (e) {
    if (loadSeq !== monthLoadSeq || month !== selectedMonth.value) return
    error.value = e instanceof ApiError ? e.message : tr('unexpectedErrorLoadingMonthData')
  } finally {
    if (loadSeq === monthLoadSeq) {
      initLoading.value = false
      loading.value = false
    }
  }
}

function applyQuery() {
  const item = readQueryString('asset')
  if (item && rows.value.some(row => row.assetId === item)) assetFilter.value = item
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
  if (queryType === 'asset' || queryType === 'liability') {
    filterType.value = queryType
  }

}

function retryLoad() {
  if (loading.value || dirty.value || saving.value) return
  void loadMonthData()
}

watch(selectedMonth, () => {
  saveSummary.value = null
  saveError.value = null
  if (dirty.value) {
    for (const row of rows.value) updateAmount(row, amountText(row.existingValue))
  }
  void loadMonthData()
}, { immediate: true })

watch([referenceDataVersion, dataPointsVersion], () => {
  if (!dirty.value && !saving.value) void loadMonthData()
}, { flush: 'sync' })

// ── Actions ────────────────────────────────────────────────────────────────────

function clearFilters(): void {
  search.value = ''
  assetFilter.value = ''
  filterPersonId.value = null
  filterCategoryId.value = null
  filterType.value = null
  filterMissingOnly.value = false
}

function copyForward(): void {
  saveSummary.value = null
  for (const row of reusableRows.value) {
    row.inputValue = row.prevValue
    row.inputText = amountText(row.prevValue)
    row.rowError = null
  }
}

function updateAmount(row: MonthlyRow, text: string) {
  const value = parseAmount(text)
  row.inputText = text
  row.inputValue = value !== null && row.categoryType === 'liability' ? -Math.abs(value) : value
  row.rowError = null
  saveSummary.value = null
  saveError.value = null
}

function hasBigChange(row: MonthlyRow): boolean {
  if (row.inputValue === null || row.prevValue === null) return false
  if (!Number.isFinite(row.inputValue) || !Number.isFinite(row.prevValue)) return false
  if (row.prevValue === 0) return false
  const ratio = Math.abs((row.inputValue - row.prevValue) / row.prevValue)
  return ratio > 0.10
}

async function showNetWorth(month: string) {
  const saved = saveSummary.value
  try {
    const summary = await getSummary({ range: '6m', asOf: month })
    if (saved !== saveSummary.value) return
    netWorth.value = {
      total: summary.current_total,
      change: hasObservation(summary, summary.months.length - 2) ? summary.monthly_delta_abs : null,
    }
  } catch {
    netWorth.value = null
  }
}

async function saveAll(): Promise<void> {
  if (saving.value || initLoading.value || loading.value || rowsMonth.value !== selectedMonth.value || error.value) return
  saveError.value = null
  saveSummary.value = null
  for (const row of rows.value) row.rowError = null

  const batchItems: { asset_id: string; year_month: string; value: number; notes?: string }[] = []
  let skipped = 0
  let localFailed = 0

  for (const row of rows.value) {
    if (row.inputValue !== null && !Number.isFinite(row.inputValue)) {
      row.rowError = tr('enterANumberEG123456')
      localFailed++
      continue
    }
    if (row.inputValue === null) {
      if (row.existingValue !== null) { row.rowError = tr('enterAValueUseHistoryToDeleteAn'); localFailed++; continue }
      skipped++
      continue
    }
    if (row.existingValue !== null && row.inputValue === row.existingValue) {
      skipped++
      continue
    }
    if (row.categoryType === 'liability' && row.inputValue > 0) {
      row.rowError = tr('liabilityValueMustBeZeroOrNegative')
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
        row.inputText = amountText(item.value)
      }
    }
    notifyDataPointsChanged()
    if (result.created + result.updated && !isPlannedMonth.value) void showNetWorth(selectedMonth.value)
  } catch (e) {
    saveError.value = e instanceof ApiError ? e.message : tr('unexpectedErrorDuringSave')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <PageShell>
    <Dialog :visible="!!pendingDecision" @keydown.esc.stop="decide('stay')" modal :header="$t('unsavedChangesLabel')" :closable="false" :draggable="false" :style="{ width: 'calc(100vw - 2rem)', maxWidth: '26rem' }">
      <p>{{ $t('saveYourChangesBeforeLeavingThisMonth') }}</p>
      <template #footer><Button :label="$t('stay')" autofocus severity="secondary" outlined @click="decide('stay')" /><Button :label="$t('discard')" severity="danger" text @click="decide('discard')" /><Button :label="$t('save')" @click="decide('save')" /></template>
    </Dialog>
    <!-- ── Header ──────────────────────────────────────────────────────────── -->
    <EntryBook
      v-model:search="search" v-model:person="filterPersonId" v-model:category="filterCategoryId"
      v-model:kind="filterType" v-model:missing="filterMissingOnly" v-model:asset="assetFilter"
      :people="persons" :categories="categories" :asset-name="selectedAsset" :history-months="historyMonths" :rows="filteredRows"
      :month="selectedMonth" :planned="isPlannedMonth" :error="error || saveError" :summary="saveSummary" :net-worth="netWorth"
      :filtered="hasFilters" :has-big-change="hasBigChange" :copy-count="reusableRows.length" :changes="itemsToSaveCount"
      :busy="loading || initLoading || rowsMonth !== selectedMonth" :saving="saving" :failed="!!error"
      @clear="clearFilters" @month="requestMonth" @copy="copyForward" @save="saveAll"
      @input="updateAmount" @retry="retryLoad"
    />
  </PageShell>
</template>
