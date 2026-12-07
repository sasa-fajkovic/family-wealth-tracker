<script setup lang="ts">
import { ref, computed, watch, onMounted, shallowReactive } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import SelectButton from 'primevue/selectbutton'
import Skeleton from 'primevue/skeleton'
import Message from 'primevue/message'
import Button from 'primevue/button'
import { getSummary, getAssets, getCategories, getBudgetMonth, getMonthReview, ApiError } from '../api/client'
import type { RangeKey, Asset, Category } from '../types/index'
import type { BudgetOccurrence } from '../types/budget'
import NetWorthTrendChart from '../components/NetWorthTrendChart.vue'
import SummaryDataTable from '../components/SummaryDataTable.vue'
import PageShell from '../components/ui/PageShell.vue'
import PageHeader from '../components/ui/PageHeader.vue'
import { useDataRefresh } from '../composables/useDataRefresh'
import { useSharedFilters } from '../composables/useSharedFilters'
import { hasObservation } from '../utils/observations'
import { budgetMoney, currentMonth, shiftMonth } from '../utils/budget'
import { formatDay, formatEur, formatMonth, formatSignedEur } from '../utils/format'

const RANGES: { label: string; value: RangeKey }[] = [
  { label: 'YTD', value: 'ytd' }, { label: '6M',  value: '6m'  },
  { label: '1Y',  value: '1y'  }, { label: '2Y',  value: '2y'  },
  { label: '3Y',  value: '3y'  }, { label: '5Y',  value: '5y'  },
  { label: '10Y', value: '10y' }, { label: 'Max', value: 'max' },
]

interface Loadable<T> {
  data?: T
  failed: boolean
  pending: boolean
  load: () => Promise<void>
}

function loadable<T>(request: () => Promise<T>): Loadable<T> {
  let sequence = 0
  const state: Loadable<T> = shallowReactive({
    data: undefined,
    failed: false,
    pending: false,
    async load() {
      const current = ++sequence
      state.pending = true
      state.failed = false
      try {
        const result = await request()
        if (current === sequence) state.data = result
      } catch {
        if (current === sequence) {
          state.failed = true
          state.data = undefined
        }
      } finally {
        if (current === sequence) state.pending = false
      }
    },
  })
  return state
}

const month = currentMonth()
const nextMonth = shiftMonth(month, 1)
const today = `${month}-${String(new Date().getDate()).padStart(2, '0')}`
const { range } = useSharedFilters()
const { referenceDataVersion, dataPointsVersion } = useDataRefresh()
const router = useRouter()

const overview = loadable(() => getSummary('1y'))
const plan = loadable(() => getBudgetMonth(month))
const upcoming = loadable(() => getBudgetMonth(nextMonth))
const review = loadable(() => getMonthReview(month))
const trend = loadable(() => getSummary(range.value))

const assets = ref<Asset[]>([])
const categories = ref<Category[]>([])
const inventoryLoading = ref(true)
const referenceError = ref<string | null>(null)
let referenceSequence = 0

async function loadReferenceData() {
  const sequence = ++referenceSequence
  inventoryLoading.value = true
  try {
    const [assetList, categoryList] = await Promise.all([getAssets(), getCategories()])
    if (sequence !== referenceSequence) return
    referenceError.value = null
    assets.value = assetList
    categories.value = categoryList
  } catch (err) {
    if (sequence === referenceSequence) referenceError.value = err instanceof ApiError ? err.message : 'Unexpected error loading items'
  } finally {
    if (sequence === referenceSequence) inventoryLoading.value = false
  }
}

onMounted(() => {
  void loadReferenceData()
  void plan.load()
  void upcoming.load()
  void review.load()
})
watch([dataPointsVersion, referenceDataVersion], () => { void overview.load() }, { immediate: true })
watch([range, dataPointsVersion, referenceDataVersion], () => { void trend.load() }, { immediate: true })
watch(referenceDataVersion, loadReferenceData)

function retryPayments() {
  if (plan.failed) void plan.load()
  if (upcoming.failed) void upcoming.load()
}

const netWorth = computed(() => {
  const summary = overview.data
  if (!summary || !summary.months.length) return null
  const last = summary.months.length - 1
  const comparable = last >= 1 && hasObservation(summary, last - 1) && hasObservation(summary, last)
  return {
    value: hasObservation(summary, last) ? formatEur(summary.current_total) : '—',
    change: comparable ? summary.monthly_delta_abs : null,
  }
})

const coverage = computed(() => overview.data?.monthly_coverage)

const confirmed = computed(() => {
  const rows = review.data?.occurrences
  return rows ? { done: rows.filter(row => row.actual).length, total: rows.length } : null
})

const payments = computed(() => {
  if (!plan.data || !upcoming.data) return []
  const rows = new Map<string, BudgetOccurrence & { date: string }>()
  for (const row of [...plan.data.occurrences, ...upcoming.data.occurrences]) {
    if (row.date && row.date >= today) rows.set(row.id, { ...row, date: row.date })
  }
  return [...rows.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(0, 5)
})

function paymentAmount(row: BudgetOccurrence) {
  return `${row.bucket === 'income' ? '+' : '−'}${budgetMoney(row.amount_cents)}`
}

function openMonth(selected: string) {
  void router.push({ path: '/monthly-update', query: { month: selected.slice(0, 7) } })
}

const inventoryCounts = computed(() => {
  const categoryTypes = new Map(categories.value.map(category => [category.id, category.type]))
  const asOf = trend.data?.current_month ?? month
  return assets.value.filter(asset => !asset.closed_at || asset.closed_at >= asOf).reduce(
    (acc, asset) => {
      acc[categoryTypes.get(asset.category_id) ?? 'asset'] += 1
      return acc
    },
    { asset: 0, liability: 0, 'cash-inflow': 0 } as Record<Category['type'], number>,
  )
})
const hasTrackedItems = computed(() => assets.value.length > 0)
const hasWealthAssets = computed(() => inventoryCounts.value.asset > 0 || inventoryCounts.value.liability > 0)
const hasIncomeAssets = computed(() => inventoryCounts.value['cash-inflow'] > 0)
const hintsReady = computed(() => !inventoryLoading.value && !referenceError.value && !!trend.data && !trend.pending && !hasWealthAssets.value)
</script>

<template>
  <PageShell>
    <PageHeader title="Home" />

    <div v-if="referenceError" class="mb-4">
      <Message severity="error" class="w-full">Could not load items: {{ referenceError }}</Message>
      <Button label="Retry items" link :disabled="inventoryLoading" @click="loadReferenceData" />
    </div>

    <div v-if="hintsReady && hasIncomeAssets" class="mb-4 rounded-lg border border-teal-200 dark:border-teal-700/60 bg-teal-50 dark:bg-teal-900/20 p-4">
      <p class="text-sm font-semibold text-teal-900 dark:text-teal-100 mb-1">No active wealth assets — only income data is currently tracked</p>
      <p class="text-sm text-teal-800 dark:text-teal-200 mb-3">
        Your imported data lives on the <RouterLink to="/income" class="underline font-medium">Income page</RouterLink>. To see net worth here, add assets (e.g. ETFs, vehicles, real estate) on the
        <RouterLink to="/admin" class="underline font-medium">Admin page</RouterLink> and record values on the
        <RouterLink to="/monthly-update" class="underline font-medium">Monthly Update page</RouterLink>.
      </p>
      <div class="flex flex-wrap gap-2">
        <RouterLink to="/income"><Button label="Open Income" size="small" /></RouterLink>
        <RouterLink to="/admin"><Button label="Add assets" size="small" severity="secondary" outlined /></RouterLink>
      </div>
    </div>
    <div v-else-if="hintsReady" class="mb-4 rounded-lg border border-amber-200 dark:border-amber-700/60 bg-amber-50 dark:bg-amber-900/20 p-4">
      <p class="text-sm font-semibold text-amber-900 dark:text-amber-100 mb-1">{{ hasTrackedItems ? 'No active items to display' : 'No data to display' }}</p>
      <p v-if="hasTrackedItems" class="text-sm text-amber-800 dark:text-amber-200 mb-3">Review past entries in <RouterLink to="/data-points" class="underline font-medium">History</RouterLink> or manage items in Admin.</p>
      <p v-else class="text-sm text-amber-800 dark:text-amber-200 mb-3">
        Get started by adding categories, assets and persons on the
        <RouterLink to="/admin" class="underline font-medium">Admin page</RouterLink>, or import an existing dataset from there.
      </p>
      <RouterLink to="/admin"><Button label="Go to Admin" size="small" /></RouterLink>
    </div>

    <section aria-label="This month" class="mb-6">
      <h2 class="home-heading">{{ formatMonth(month) }}</h2>
      <div class="wt-metrics grid-cols-2 lg:grid-cols-4">
        <article class="wt-metric-card home-card" data-testid="home-net-worth">
          <h3 class="home-label">Net worth</h3>
          <template v-if="overview.failed">
            <p class="home-value">—</p>
            <button type="button" class="home-retry" aria-label="Retry net worth" @click="overview.load">Retry</button>
          </template>
          <template v-else-if="overview.data">
            <p class="home-value">{{ netWorth?.value ?? '—' }}</p>
            <p v-if="netWorth?.change != null" class="home-note" :class="netWorth.change >= 0 ? 'text-green-700 dark:text-green-400' : 'text-red-600 dark:text-red-400'">{{ formatSignedEur(netWorth.change) }} since last month</p>
            <p v-else class="home-note">No earlier month to compare</p>
          </template>
          <Skeleton v-else width="70%" height="1.75rem" />
        </article>

        <article class="wt-metric-card home-card" data-testid="home-left">
          <h3 class="home-label">What’s left</h3>
          <template v-if="plan.failed">
            <p class="home-value">—</p>
            <button type="button" class="home-retry" aria-label="Retry what’s left" @click="plan.load">Retry</button>
          </template>
          <template v-else-if="plan.data">
            <p class="home-value" :class="plan.data.totals.remaining_cents < 0 ? 'text-rose-700 dark:text-rose-300' : ''">{{ budgetMoney(plan.data.totals.remaining_cents) }}</p>
            <p class="home-note">of {{ budgetMoney(plan.data.totals.income_cents) }} planned income</p>
          </template>
          <Skeleton v-else width="70%" height="1.75rem" />
          <RouterLink to="/budget" class="home-link">Open plan</RouterLink>
        </article>

        <article class="wt-metric-card home-card" data-testid="home-review">
          <h3 class="home-label">Review</h3>
          <template v-if="review.failed">
            <p class="home-value">—</p>
            <button type="button" class="home-retry" aria-label="Retry review" @click="review.load">Retry</button>
          </template>
          <p v-else-if="confirmed" class="home-value">{{ confirmed.done }} of {{ confirmed.total }} <span class="home-unit">confirmed</span></p>
          <Skeleton v-else width="70%" height="1.75rem" />
          <RouterLink to="/review" class="home-link">Open review</RouterLink>
        </article>

        <article class="wt-metric-card home-card" data-testid="home-balances">
          <h3 class="home-label">Balances</h3>
          <template v-if="overview.failed">
            <p class="home-value">—</p>
            <button type="button" class="home-retry" aria-label="Retry balances" @click="overview.load">Retry</button>
          </template>
          <template v-else-if="overview.data">
            <template v-if="coverage">
              <p class="home-value">{{ coverage.observed }} of {{ coverage.total }} <span class="home-unit">recorded</span></p>
              <p v-if="coverage.carried" class="home-note">{{ coverage.carried }} using an earlier value</p>
              <RouterLink v-if="coverage.observed < coverage.total" :to="{ path: '/monthly-update', query: { month, missing: '1' } }" class="home-link">Enter missing</RouterLink>
            </template>
            <p v-else class="home-value">—</p>
          </template>
          <Skeleton v-else width="70%" height="1.75rem" />
        </article>
      </div>
    </section>

    <div class="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] items-start">
      <section class="wt-card home-panel" aria-labelledby="home-payments">
        <div class="home-panel-head">
          <h2 id="home-payments" class="home-heading">Next payments</h2>
          <RouterLink to="/calendar" class="home-link">Open calendar</RouterLink>
        </div>
        <template v-if="plan.failed || upcoming.failed">
          <p class="home-value">—</p>
          <button type="button" class="home-retry" aria-label="Retry next payments" @click="retryPayments">Retry</button>
        </template>
        <template v-else-if="plan.data && upcoming.data">
          <ul v-if="payments.length" class="home-payments">
            <li v-for="row in payments" :key="row.id">
              <span class="home-day">{{ formatDay(row.date, true) }}</span>
              <span class="home-payee">{{ row.label }}</span>
              <strong class="home-amount" :class="row.bucket === 'income' ? 'text-green-700 dark:text-green-400' : ''">{{ paymentAmount(row) }}</strong>
            </li>
          </ul>
          <p v-else class="home-empty">No payments due</p>
        </template>
        <div v-else class="flex flex-col gap-2">
          <Skeleton v-for="i in 3" :key="i" height="1.5rem" />
        </div>
      </section>

      <section class="min-w-0" aria-label="Net worth trend">
        <div class="wt-control-strip -mx-4 px-4 sm:mx-0 sm:px-0 mb-2" v-active-scroll>
          <SelectButton
            :allow-empty="false"
            v-model="range"
            :options="RANGES"
            option-label="label"
            option-value="value"
            aria-label="Chart time range"
            class="whitespace-nowrap wt-touch-select wt-soft-select wt-range-select"
          />
        </div>
        <div v-if="trend.failed">
          <Message severity="error" class="w-full">Could not load data. Check your connection.</Message>
          <Button label="Retry loading data" link :disabled="trend.pending" class="mt-2" @click="trend.load" />
        </div>
        <NetWorthTrendChart v-else-if="trend.data" :data="trend.data" @point-click="openMonth">
          <SummaryDataTable :data="trend.data" title="wealth trends" class="!mb-0 mt-3" />
        </NetWorthTrendChart>
        <Skeleton v-else height="330px" border-radius="8px" />
      </section>
    </div>
  </PageShell>
</template>

<style scoped>
.home-heading { margin-bottom: .6rem; font-size: 1rem; font-weight: 650; letter-spacing: -.01em; }
.home-card { display: flex; flex-direction: column; align-items: flex-start; gap: .3rem; min-height: 8.5rem; }
.home-label { font-size: .8125rem; font-weight: 600; }
.home-value { font-size: clamp(1.1rem, 2.4vw, 1.6rem); font-weight: 700; line-height: 1.2; letter-spacing: -.035em; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.home-unit { color: var(--wt-text-muted); font-size: .8125rem; font-weight: 550; letter-spacing: 0; }
.home-note { color: var(--wt-text-muted); font-size: .75rem; line-height: 1.1rem; }
.home-link, .home-retry {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  margin-top: auto;
  margin-bottom: -.6rem;
  color: var(--wt-accent);
  font-size: .8125rem;
  font-weight: 600;
}
.home-link:hover, .home-retry:hover { text-decoration: underline; text-underline-offset: .2em; }
.home-panel { padding: .85rem 1rem; }
.home-panel-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .5rem; }
.home-panel-head .home-heading { margin-bottom: 0; }
.home-panel-head .home-link { margin: 0; }
.home-payments { margin: .25rem 0 0; padding: 0; list-style: none; }
.home-payments li {
  display: grid;
  grid-template-columns: 5.25rem minmax(0, 1fr) auto;
  align-items: baseline;
  gap: .75rem;
  padding: .6rem 0;
  border-top: 1px solid var(--wt-surface-border);
  font-size: .875rem;
}
.home-day { color: var(--wt-text-muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
.home-payee { overflow-wrap: anywhere; }
.home-amount { font-variant-numeric: tabular-nums; white-space: nowrap; text-align: right; }
.home-empty { padding: .75rem 0 .25rem; color: var(--wt-text-muted); font-size: .875rem; }
</style>
