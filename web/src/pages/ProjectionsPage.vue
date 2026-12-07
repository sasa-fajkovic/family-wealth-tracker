<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { getProjections, getCategories, getAssets, ApiError } from '../api/client'
import type { ProjectionsResponse, ProjectionScenario, Category, Asset } from '../types/index'
import { visibleProjectionSeries as getVisibleProjectionSeries } from '../utils/projectionSeries'
import PlanningScenario from '../components/planning/PlanningScenario.vue'
import ProjectionsChart from '../components/ProjectionsChart.vue'
import ChartCard from '../components/ui/ChartCard.vue'
import PageHeader from '../components/ui/PageHeader.vue'
import PageShell from '../components/ui/PageShell.vue'
import SectionTabs from '../components/ui/SectionTabs.vue'
import SelectButton from 'primevue/selectbutton'
import Skeleton from 'primevue/skeleton'
import Message from 'primevue/message'
import Button from 'primevue/button'
import { AreaChart, LineChart, BarChart2, ChevronDown, ChevronUp, Eye, EyeOff } from '@lucide/vue'
import { useDataRefresh } from '../composables/useDataRefresh'

// ── Horizon ───────────────────────────────────────────────────────────────────
const HORIZONS = [
  { label: '5Y',  value: 5  },
  { label: '10Y', value: 10 },
  { label: '20Y', value: 20 },
  { label: '30Y', value: 30 },
]
const horizon = ref(10)
const settingsOpen = ref(false)
const isPresetHorizon = computed(() => HORIZONS.some(preset => preset.value === horizon.value))
type ProjectionView = 'trend' | 'planning'
const VIEWS: { label: string; value: ProjectionView }[] = [
  { label: 'Asset projections', value: 'trend' },
  { label: 'Planning scenario', value: 'planning' },
]
const projectionView = ref<ProjectionView>('trend')
const viewKey = ref(0)
const planPanel = ref<InstanceType<typeof PlanningScenario> | null>(null)
function changeView(view: ProjectionView) {
  if (view === 'planning' || planPanel.value?.confirmDiscard() !== false) projectionView.value = view
  else viewKey.value++
}
const customHorizonInput = ref<string | number>('')
const horizonError = ref('')

function applyCustomHorizon() {
  const raw = String(customHorizonInput.value).trim()
  const n = parseInt(raw, 10)
  if (/^\d+$/.test(raw) && n >= 1 && n <= 30) { horizon.value = n; horizonError.value = '' }
  else horizonError.value = 'Enter a whole number from 1 to 30.'
}

watch(horizon, (years) => {
  customHorizonInput.value = String(years)
}, { immediate: true })

// ── Scenario ──────────────────────────────────────────────────────────────────
const SCENARIOS: { label: string; value: ProjectionScenario }[] = [
  { label: '0.5× rates', value: 'conservative' },
  { label: '1× rates', value: 'base' },
  { label: '1.5× rates', value: 'aggressive' },
]
const scenario = ref<ProjectionScenario>('base')

// ── Chart type ────────────────────────────────────────────────────────────────
type ProjectionChartType = 'area' | 'line' | 'bar'
const CHART_OPTIONS: { label: string; value: ProjectionChartType }[] = [
  { label: 'Stacked Area', value: 'area' },
  { label: 'Line',         value: 'line' },
  { label: 'Stacked Bar',  value: 'bar'  },
]
const STORAGE_KEY = 'projections-chart-type'
function loadChartType(): ProjectionChartType {
  const stored = localStorage.getItem(STORAGE_KEY)
  if (stored === 'area' || stored === 'line' || stored === 'bar') return stored
  return 'area'
}
const chartType = ref<ProjectionChartType>(loadChartType())
watch(chartType, (v) => localStorage.setItem(STORAGE_KEY, v))

// ── Sensitivity toggles ───────────────────────────────────────────────────────
// excludeLiabilities: hides liability categories from chart (frontend filter)
const excludeLiabilities = ref(false)

// ── Data loading ──────────────────────────────────────────────────────────────
const data      = ref<ProjectionsResponse | null>(null)
const loading   = ref(true)
const error     = ref<string | null>(null)
const retryCount = ref(0)
const { referenceDataVersion, dataPointsVersion } = useDataRefresh()
const router = useRouter()

function onProjectionsPointClick(payload: { monthIndex: number; month: string; categoryId: string | null }) {
  const query: Record<string, string> = { month: payload.month }
  if (payload.categoryId) query.category = payload.categoryId
  router.push({ path: '/monthly-update', query })
}

// ── Assumptions data ──────────────────────────────────────────────────────────
const categories = ref<Category[]>([])
const assets     = ref<Asset[]>([])
const assumptionsLoading = ref(false)
const assumptionsError = ref<string | null>(null)
let assumptionsSequence = 0

async function loadAssumptions(force = false) {
  if (!force && categories.value.length > 0) return
  const sequence = ++assumptionsSequence
  assumptionsLoading.value = true
  try {
    const [cats, assts] = await Promise.all([getCategories(), getAssets()])
    if (sequence !== assumptionsSequence) return
    categories.value = cats
    assets.value     = assts
    assumptionsError.value = null
  } catch (err) {
    if (sequence === assumptionsSequence) assumptionsError.value = err instanceof ApiError ? err.message : 'Could not load growth assumptions'
  } finally {
    if (sequence === assumptionsSequence) assumptionsLoading.value = false
  }
}

// Wealth categories only (matching server-side filter)
const wealthCategories = computed(() =>
  categories.value.filter(c => c.type !== 'cash-inflow'),
)
const assumptionRows = computed(() =>
  wealthCategories.value.map(cat => ({
    cat,
    catAssets: assets.value.filter(asset => asset.category_id === cat.id &&
      (!asset.closed_at || asset.closed_at >= (data.value?.projection.asOf ?? todayYM.value))),
  })),
)
const rateMultiplier = computed(() => scenario.value === 'conservative' ? 0.5 : scenario.value === 'aggressive' ? 1.5 : 1)
function effectiveRate(rate: number): number { return rate * rateMultiplier.value }
function includeCurrent(asset: Asset, category: Category): boolean {
  return asset.include_in_current_wealth ?? category.include_in_current_wealth ?? true
}
function includeProjection(asset: Asset, category: Category): boolean {
  return asset.include_in_projections ?? category.include_in_projections ?? true
}
function projectionHint(asset: Asset, category: Category): string | null {
  if (asset.closed_at && asset.closed_at === data.value?.projection.asOf) return `Closed in ${asset.closed_at}; no future forecast.`
  if (!includeProjection(asset, category)) return null
  const metadata = data.value?.projection.asset_metadata?.find(item => item.asset_id === asset.id)
  if (!metadata) return !includeCurrent(asset, category) ? 'Requires a future entry; current values are not used in this forecast.' : null
  if (!metadata.projection_start_month) return !includeCurrent(asset, category)
    ? 'No future entry. Current values are not used in this forecast.'
    : 'No current recorded value or future entry to start a forecast.'
  if (!includeCurrent(asset, category)) {
    const months = data.value?.projection.months ?? []
    const lastMonth = months[months.length - 1]
    const outside = lastMonth && metadata.projection_start_month > lastMonth ? ' (outside the selected horizon)' : ''
    return `Starts ${metadata.projection_start_month}${outside}; current values are not used in this forecast.`
  }
  return null
}

// ── Category visibility ───────────────────────────────────────────────────────
const hiddenCategories = ref<Set<string>>(new Set())

function toggleCategory(id: string) {
  const next = new Set(hiddenCategories.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  hiddenCategories.value = next
}
function showAll() { hiddenCategories.value = new Set() }

// Effective hidden categories: user toggles + sensitivity toggle for liabilities
const effectiveHidden = computed(() => {
  if (!excludeLiabilities.value) return hiddenCategories.value
  const liabIds = new Set(categories.value.filter(category => category.type === 'liability').map(category => category.id))
  return new Set([...hiddenCategories.value, ...liabIds])
})

const anyHidden = computed(() => effectiveHidden.value.size > 0)
const visibleProjectionSeries = computed(() => data.value ? getVisibleProjectionSeries(data.value, effectiveHidden.value) : [])
const projectionTableRows = computed(() => {
  if (!data.value) return []
  return [
    ...data.value.historical.months.map((month, index) => ({ month, phase: 'Historical', index })),
    ...data.value.projection.months.map((month, index) => ({ month, phase: 'Projected', index })),
  ]
})
function projectionTableValue(series: (typeof visibleProjectionSeries.value)[number], phase: string, index: number) {
  return (phase === 'Historical' ? series.historical : series.projected)[index] ?? null
}


// ── Formatters ────────────────────────────────────────────────────────────────
const fmt = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' })
const pctFmt = new Intl.NumberFormat('de-DE', { style: 'percent', maximumFractionDigits: 4 })

type CategoryBreakdownRow = ProjectionsResponse['historical']['category_breakdown'][number]
type AssetBreakdownRow = ProjectionsResponse['historical']['asset_breakdown'][number]
const expandedCategoryId = ref<string | null>(null)

function categoryTypeLabel(type: CategoryBreakdownRow['category_type']): string {
  return type === 'cash-inflow' ? 'income' : type
}

function categoryBadgeClass(type: CategoryBreakdownRow['category_type']): string {
  if (type === 'liability') return 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300'
  if (type === 'cash-inflow') return 'bg-teal-50 text-teal-700 dark:bg-teal-950/40 dark:text-teal-300'
  return 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
}

function toggleCategoryDetails(categoryId: string) {
  expandedCategoryId.value = expandedCategoryId.value === categoryId ? null : categoryId
}

function assetsForCategory(categoryId: string): AssetBreakdownRow[] {
  if (!data.value) return []
  return data.value.historical.asset_breakdown
    .filter(asset => asset.category_id === categoryId && asset.value !== 0)
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value) || a.asset_name.localeCompare(b.asset_name))
}

onMounted(() => {
  loadAssumptions()
})

let projectionLoadSequence = 0
async function loadProjections() {
  const sequence = ++projectionLoadSequence
  loading.value = true
  error.value   = null
  try {
    const result = await getProjections(horizon.value, scenario.value)
    if (sequence === projectionLoadSequence) { data.value = result; error.value = null }
  } catch (err) {
    if (sequence === projectionLoadSequence) error.value = err instanceof ApiError ? err.message : 'Unexpected error'
  } finally {
    if (sequence === projectionLoadSequence) loading.value = false
  }
}

watch([horizon, scenario, retryCount, referenceDataVersion, dataPointsVersion], loadProjections, { immediate: true })
watch(referenceDataVersion, () => loadAssumptions(true))

// ── Projection anchor helpers ─────────────────────────────────────────────────
const todayYM = computed(() => {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  return `${y}-${m}`
})

function addYears(ym: string, years: number): string {
  const [y, m] = ym.split('-').map(Number)
  return `${y + years}-${String(m).padStart(2, '0')}`
}

const projectionAnchorYM = computed(() => {
  const months = data.value?.historical.months ?? []
  return months.length > 0 ? months[months.length - 1] : todayYM.value
})

const projectionAnchorYear = computed(() => Number(projectionAnchorYM.value.slice(0, 4)))

const defaultTargetYear = computed(() => projectionAnchorYear.value + horizon.value)

// ── Milestones ────────────────────────────────────────────────────────────────
const MILESTONE_YEARS = [1, 3, 5, 10, 20, 30]

const milestones = computed(() => {
  if (!data.value) return []
  const proj = data.value.projection
  return MILESTONE_YEARS
    .filter(y => y <= horizon.value)
    .map(years => {
      const targetYM = addYears(projectionAnchorYM.value, years)
      const idx = proj.months.indexOf(targetYM)
      const available = idx >= 0 && proj.available?.[idx] !== false
      return {
        label: `+${years}Y`,
        year: targetYM.slice(0, 4),
        value: available ? fmt.format(proj.totals[idx]) : '—',
        available,
      }
    })
})

// Custom milestone: user enters a target calendar year
const customMilestoneYear = ref(String(defaultTargetYear.value))
watch(defaultTargetYear, (year) => { customMilestoneYear.value = String(year) }, { immediate: true })

const customMilestoneValue = computed(() => {
  if (!data.value || !customMilestoneYear.value) return null
  const targetYear = parseInt(customMilestoneYear.value, 10)
  if (isNaN(targetYear)) return null
  const years = targetYear - projectionAnchorYear.value
  if (years < 1 || years > 30) return null
  const targetYM = addYears(projectionAnchorYM.value, years)
  const projection = data.value.projection
  const idx = projection.months.indexOf(targetYM)
  if (idx < 0) return 'Outside range — extend horizon'
  return projection.available?.[idx] === false ? '—' : fmt.format(projection.totals[idx])
})

// ── Category breakdown (sidebar) ──────────────────────────────────────────────
const categoryBreakdown = computed(() => {
  if (!data.value) return []
  const rank: Record<CategoryBreakdownRow['category_type'], number> = {
    asset: 0,
    liability: 1,
    'cash-inflow': 2,
  }
  return [...data.value.historical.category_breakdown]
    .filter(row => row.value !== 0)
    .sort((a, b) => rank[a.category_type] - rank[b.category_type] || Math.abs(b.value) - Math.abs(a.value))
})

const categoryBreakdownGroups = computed(() => {
  const groups: { label: string; rows: CategoryBreakdownRow[] }[] = [
    { label: 'Assets', rows: categoryBreakdown.value.filter(row => row.category_type === 'asset') },
    { label: 'Liabilities', rows: categoryBreakdown.value.filter(row => row.category_type === 'liability') },
  ]
  return groups
})
</script>

<template>
  <PageShell>
    <PageHeader title="Analytics" />
    <SectionTabs />
    <div class="wt-control-strip mb-2">
      <SelectButton
        :key="viewKey"
        :model-value="projectionView"
        :allow-empty="false"
        :options="VIEWS"
        option-label="label"
        option-value="value"
        aria-label="Projection view"
        class="wt-soft-select"
        @update:model-value="changeView"
      />
    </div>
    <PlanningScenario ref="planPanel" v-if="projectionView === 'planning'" />
    <div v-else>
      <div class="forecast-controls">
        <div class="control-group preset-group">
          <span class="control-label">Horizon<span v-if="!isPresetHorizon"> · {{ horizon }} years</span></span>
          <SelectButton
            v-model="horizon"
            :allow-empty="false"
            :options="HORIZONS"
            option-label="label"
            option-value="value"
            aria-label="Projection horizon"
            class="wt-soft-select"
          />
        </div>
        <button
          type="button"
          class="settings-toggle"
          :aria-expanded="settingsOpen"
          aria-controls="forecast-settings"
          @click="settingsOpen = !settingsOpen"
        >
          Chart settings
          <ChevronUp v-if="settingsOpen" :size="14" aria-hidden="true" />
          <ChevronDown v-else :size="14" aria-hidden="true" />
        </button>
        <div id="forecast-settings" class="forecast-settings" :class="{ 'settings-open': settingsOpen }" @focusin="settingsOpen = true">
          <div class="control-group">
            <label for="custom-horizon" class="control-label">Custom horizon</label>
            <form class="custom-horizon" @submit.prevent="applyCustomHorizon" novalidate>
              <input
                id="custom-horizon"
                v-model="customHorizonInput"
                type="number"
                min="1"
                max="30"
                placeholder="10"
                aria-label="Custom horizon in years"
                :aria-invalid="!!horizonError"
                :aria-errormessage="horizonError ? 'horizon-error' : undefined"
                class="wt-number-input"
              />
              <span>years</span>
              <button type="submit" aria-label="Apply custom horizon">Apply</button>
            </form>
            <p v-if="horizonError" id="horizon-error" role="alert" class="field-error">{{ horizonError }}</p>
          </div>
          <div class="control-group">
            <span class="control-label">Rate sensitivity</span>
            <SelectButton
              v-model="scenario"
              :allow-empty="false"
              :options="SCENARIOS"
              option-label="label"
              option-value="value"
              aria-label="Projection rate sensitivity"
              class="wt-soft-select"
            >
              <template #option="{ option }">
                <span>{{ option.label.split(' ')[0] }}<span class="sr-only sm:not-sr-only"> rates</span></span>
              </template>
            </SelectButton>
          </div>
          <div class="control-group">
            <span class="control-label">Chart type</span>
            <SelectButton
              :model-value="chartType"
              :allow-empty="false"
              :options="CHART_OPTIONS"
              option-label="label"
              option-value="value"
              aria-label="Chart type"
              class="wt-soft-select"
              @update:model-value="(v) => { if (v != null) chartType = v }"
            >
              <template #option="{ option }">
                <span :title="option.label" class="flex items-center justify-center gap-1">
                  <AreaChart v-if="option.value === 'area'" :size="15" aria-hidden="true" />
                  <LineChart v-else-if="option.value === 'line'" :size="15" aria-hidden="true" />
                  <BarChart2 v-else :size="15" aria-hidden="true" />
                  {{ option.value === 'area' ? 'Area' : option.value === 'line' ? 'Line' : 'Bar' }}
                </span>
              </template>
            </SelectButton>
          </div>
          <div class="control-group">
            <span class="control-label">Chart visibility</span>
            <button
              type="button"
              class="wt-visibility liability-visibility"
              :aria-pressed="excludeLiabilities"
              aria-label="Toggle: exclude liabilities from projection chart"
              @click="excludeLiabilities = !excludeLiabilities"
            >
              <EyeOff v-if="excludeLiabilities" aria-hidden="true" />
              <Eye v-else aria-hidden="true" />
              <span>Liabilities {{ excludeLiabilities ? 'hidden' : 'shown' }}<span class="hidden sm:inline">{{ excludeLiabilities ? ' from chart' : ' in chart' }}</span></span>
            </button>
          </div>
        </div>
      </div>

      <!-- Error state -->
      <div v-if="error" class="mb-4">
        <Message severity="error" class="w-full">Could not load projections. Check your connection.</Message>
        <div class="mt-2">
          <Button label="Retry" link :disabled="loading" @click="retryCount++" />
        </div>
      </div>

      <!-- Loading skeleton -->
      <template v-if="loading">
        <div class="flex flex-col gap-4">
          <Skeleton height="460px" border-radius="8px" />
          <div class="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <Skeleton height="14rem" border-radius="8px" />
            <Skeleton height="12rem" border-radius="8px" />
            <Skeleton height="10rem" border-radius="8px" />
          </div>
        </div>
      </template>

      <!-- Main content -->
      <template v-else-if="data">
        <div class="flex flex-col gap-4">

          <!-- ── Top row: growth assumptions + chart ─────────────────────── -->
          <div class="forecast-grid">
            <div class="forecast-chart">
              <ChartCard title="Net Worth Forecast">
                <p v-if="data.projection.available && !data.projection.available.some(Boolean)" class="mb-3 text-sm text-gray-600 dark:text-zinc-400">No projected values are available in this horizon.</p>
                <ProjectionsChart
                  :data="data"
                  :chart-type="chartType"
                  :hidden-categories="effectiveHidden"
                  @point-click="onProjectionsPointClick"
                />
              </ChartCard>
              <p class="forecast-note">Forecast as of {{ data.projection.asOf }}. Values change evenly between known values and future entries, including entries beyond the displayed horizon. After the last future entry, or when there are none, assumed annual rates compound over time. Income is not invested; expenses, taxes and inflation are not included.</p>
              <details class="chart-data"><summary class="cursor-pointer">View projection chart data</summary>
                <div class="overflow-x-auto"><table class="wt-data-table"><caption class="sr-only">Historical and projected values for visible categories</caption>
                  <thead><tr><th scope="col">Month</th><th scope="col">Timeframe</th><th scope="col">Total</th><th v-for="series in visibleProjectionSeries" :key="series.id" scope="col">{{ series.name }}</th></tr></thead>
                  <tbody><tr v-for="row in projectionTableRows" :key="`${row.phase}-${row.month}`"><th scope="row">{{ row.month }}</th><td>{{ row.phase }}</td><td>{{ visibleProjectionSeries.some(series => projectionTableValue(series, row.phase, row.index) !== null) ? fmt.format(visibleProjectionSeries.reduce((sum, series) => sum + (projectionTableValue(series, row.phase, row.index) ?? 0), 0)) : '—' }}</td><td v-for="series in visibleProjectionSeries" :key="series.id">{{ projectionTableValue(series, row.phase, row.index) === null ? '—' : fmt.format(projectionTableValue(series, row.phase, row.index)!) }}</td></tr></tbody>
                </table></div>
              </details>
            </div>
            <!-- Assumed annual rates Panel -->
            <div class="assumptions">
              <div class="mb-2">
                <p class="text-xs font-semibold text-gray-600 dark:text-zinc-300 uppercase tracking-wide">
                  Assumed annual rates
                </p>
              </div>

              <div
                id="assumptions-panel"
                class="lg:max-h-[420px] lg:overflow-y-auto"
              >
                <!-- Scenario reminder -->
                <div class="text-xs text-gray-500 dark:text-zinc-400 mb-3">
                  <template v-if="scenario === 'conservative'">
                    Applied rates: 0.5× stored rates
                  </template>
                  <template v-else-if="scenario === 'aggressive'">
                    Applied rates: 1.5× stored rates
                  </template>
                  <template v-else>
                    Applied rates as stored in Admin → Categories / Assets
                  </template>
                </div>

                <div v-if="assumptionsLoading" class="py-3 text-xs text-gray-500">Loading…</div>

                <Message v-else-if="assumptionsError" severity="warn" class="w-full text-sm">
                  Could not load growth assumptions: {{ assumptionsError }}
                  <Button label="Retry assumptions" link :disabled="assumptionsLoading" @click="loadAssumptions(true)" />
                </Message>

                <div v-else-if="assumptionRows.length === 0" class="text-xs text-gray-500 dark:text-zinc-400 py-2">
                  No wealth categories found. Add categories in Admin.
                </div>

                <div v-else class="flex flex-col gap-3">
                  <div
                    v-for="{ cat, catAssets } in assumptionRows"
                    :key="cat.id"
                    class="text-xs"
                  >
                    <!-- Category row (click to toggle visibility on chart) -->
                    <button
                      type="button"
                      :aria-pressed="!effectiveHidden.has(cat.id)"
                      :disabled="excludeLiabilities && cat.type === 'liability'"
                      :class="[
                        'flex w-full items-center justify-between gap-2 py-1 rounded border-0 bg-transparent text-left transition-opacity',
                        excludeLiabilities && cat.type === 'liability'
                          ? 'cursor-not-allowed opacity-50'
                          : 'cursor-pointer hover:bg-gray-50 dark:hover:bg-zinc-800/60',
                        effectiveHidden.has(cat.id) ? 'opacity-40' : 'opacity-100',
                      ]"
                      @click="toggleCategory(cat.id)"
                    >
                      <span class="flex min-w-0 items-center gap-1.5">
                        <span class="w-2 h-2 rounded-full flex-shrink-0" :style="{ backgroundColor: cat.color }" />
                        <span :class="['break-words font-medium text-gray-700 dark:text-zinc-300', effectiveHidden.has(cat.id) ? 'line-through' : '']">
                          {{ cat.name }}
                        </span>
                      </span>
                      <span class="shrink-0 font-mono tabular-nums text-gray-900 dark:text-zinc-100">
                        {{ pctFmt.format(effectiveRate(cat.projected_yearly_growth)) }}/yr
                      </span>
                    </button>
                    <p class="m-0 mt-1 text-gray-500 dark:text-zinc-400">Category defaults · Current wealth: {{ cat.include_in_current_wealth === false ? 'excluded' : 'included' }} · Projections: {{ cat.include_in_projections === false ? 'excluded' : 'included' }}</p>
                    <div
                      v-for="asset in catAssets"
                      :key="asset.id"
                      class="min-w-0 border-t border-gray-100 py-2 pl-4 dark:border-zinc-800"
                    >
                      <p class="m-0 break-words font-medium leading-4 text-gray-700 dark:text-zinc-300">{{ asset.name }}</p>
                      <p class="m-0 mt-1 text-gray-500 dark:text-zinc-400">
                        {{ asset.projected_yearly_growth === null ? 'Category rate' : 'Custom rate' }} ·
                        <span class="font-semibold tabular-nums">{{ pctFmt.format(effectiveRate(asset.projected_yearly_growth ?? cat.projected_yearly_growth)) }}/yr</span>
                      </p>
                      <p v-if="asset.include_in_current_wealth != null || asset.include_in_projections != null" class="m-0 mt-1 text-gray-500 dark:text-zinc-400">Current wealth: {{ includeCurrent(asset, cat) ? 'included' : 'excluded' }} · Projections: {{ includeProjection(asset, cat) ? 'included' : 'excluded' }}</p>
                      <p v-if="projectionHint(asset, cat)" class="m-0 mt-1 text-amber-700 dark:text-amber-300">{{ projectionHint(asset, cat) }}</p>
                    </div>
                  </div>
                </div>
              </div>
            </div>


          </div>

          <!-- ── Detail panels below chart ───────────────────────────────── -->
          <div data-testid="current-category-breakdown" class="flex flex-col gap-3">
            <div class="flex items-center justify-between">
              <p class="text-xs font-medium text-gray-500 dark:text-zinc-400 uppercase tracking-wide">Current category breakdown</p>
              <button
                v-if="anyHidden"
                class="text-xs text-indigo-500 hover:text-indigo-700 font-medium border-0 bg-transparent cursor-pointer p-0"
                @click="showAll"
              >
                Show all
              </button>
            </div>

            <p class="text-xs text-gray-500 dark:text-zinc-400">Only nonzero current balances are shown. Future-only assets appear from their entry dates within the selected horizon. Assets with no recorded values or future entries contribute no value.</p>

            <div class="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_minmax(0,1fr)]">
              <div
                v-for="group in categoryBreakdownGroups"
                :key="group.label"
                class="wt-card p-4"
              >
                <div class="mb-3 flex items-center justify-between">
                  <p
                    :class="[
                      'text-[11px] font-semibold uppercase tracking-wide',
                      group.label === 'Liabilities'
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-emerald-700 dark:text-emerald-400',
                    ]"
                  >
                    {{ group.label }}
                  </p>
                </div>
                <div v-if="group.rows.length > 0" class="flex flex-col gap-1">
                  <div
                    v-for="row in group.rows"
                    :key="row.category_id"
                    class="-mx-2 rounded-lg"
                  >
                    <button
                      :aria-pressed="!effectiveHidden.has(row.category_id)"
                      :disabled="excludeLiabilities && row.category_type === 'liability'"
                      :class="[
                        'flex min-h-[56px] w-full flex-col gap-1 rounded-lg border-0 bg-transparent px-2 py-2 text-left text-sm font-medium transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-200 dark:focus-visible:ring-indigo-500/40',
                        excludeLiabilities && row.category_type === 'liability'
                          ? 'cursor-not-allowed'
                          : 'cursor-pointer hover:bg-gray-50 dark:hover:bg-zinc-800',
                        effectiveHidden.has(row.category_id) ? 'opacity-40' : 'opacity-100',
                      ]"
                      @click="toggleCategory(row.category_id)"
                    >
                      <span class="flex min-w-0 items-center gap-2">
                        <span class="w-2.5 h-2.5 rounded-full flex-shrink-0" :style="{ backgroundColor: row.color }" />
                        <span :class="['whitespace-normal break-words text-gray-700 dark:text-zinc-300', effectiveHidden.has(row.category_id) ? 'line-through' : '']">
                          {{ row.category_name }}
                        </span>
                      </span>
                      <span class="flex items-center justify-between gap-3 pl-5">
                        <span :class="['rounded px-1.5 py-0.5 text-center text-[11px] font-semibold capitalize', categoryBadgeClass(row.category_type)]">
                          {{ categoryTypeLabel(row.category_type) }}
                        </span>
                        <span
                          :class="[
                            'shrink-0 tabular-nums',
                            row.category_type === 'liability' ? 'text-red-600 dark:text-red-400' : 'text-gray-900 dark:text-zinc-100',
                          ]"
                        >{{ fmt.format(row.value) }}</span>
                      </span>
                    </button>
                    <button
                      v-if="assetsForCategory(row.category_id).length > 0"
                      type="button"
                      class="ml-5 mb-1 inline-flex items-center gap-1 rounded-sm border-0 bg-transparent px-2 py-1 text-xs font-medium text-indigo-600 hover:bg-indigo-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-200 dark:text-indigo-300 dark:hover:bg-indigo-950/30 dark:focus-visible:ring-indigo-500/40"
                      @click="toggleCategoryDetails(row.category_id)"
                    >
                      <ChevronUp v-if="expandedCategoryId === row.category_id" class="h-3 w-3" aria-hidden="true" />
                      <ChevronDown v-else class="h-3 w-3" aria-hidden="true" />
                      <span>{{ expandedCategoryId === row.category_id ? 'Hide items' : `View ${assetsForCategory(row.category_id).length} ${assetsForCategory(row.category_id).length === 1 ? 'item' : 'items'}` }}</span>
                    </button>
                    <div
                      v-if="expandedCategoryId === row.category_id"
                      class="ml-5 mb-2 flex flex-col gap-1 rounded-lg bg-gray-50 p-2 dark:bg-zinc-950/60"
                    >
                      <div
                        v-for="asset in assetsForCategory(row.category_id)"
                        :key="asset.asset_id"
                        class="flex items-start justify-between gap-2 border-b border-gray-200 py-1.5 last:border-0 dark:border-zinc-800"
                      >
                        <div class="min-w-0">
                          <p class="truncate text-xs font-medium text-gray-700 dark:text-zinc-300">{{ asset.asset_name }}</p>
                          <p class="text-[11px] text-gray-500 dark:text-zinc-400">{{ asset.person_id }}</p>
                        </div>
                        <p
                          class="shrink-0 text-xs font-semibold tabular-nums"
                          :class="asset.category_type === 'liability' ? 'text-red-600 dark:text-red-400' : 'text-gray-900 dark:text-zinc-100'"
                        >
                          {{ fmt.format(asset.value) }}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
                <div v-else class="flex min-h-16 items-center justify-center border-t border-gray-200 text-sm text-gray-500 dark:border-zinc-800 dark:text-zinc-400">
                  No {{ group.label.toLowerCase() }} data
                </div>
              </div>

              <!-- Projection Milestones -->
              <div class="flex h-full flex-col wt-card p-4">
                <p class="text-xs font-medium text-gray-500 dark:text-zinc-400 uppercase tracking-wide mb-3">
                  Forecast values
                </p>
                <p class="mb-3 text-xs text-gray-500 dark:text-zinc-400">Includes all forecast categories, including those hidden from the chart.</p>
                <div class="flex flex-col gap-0">
                  <div
                    v-for="m in milestones"
                    :key="m.label"
                    class="flex items-center justify-between py-2 border-b border-gray-100 dark:border-zinc-800 last:border-0"
                  >
                    <span class="flex items-baseline gap-1.5 text-sm font-medium">
                      <span class="text-gray-500 dark:text-zinc-400">{{ m.label }}</span>
                      <span class="text-xs font-medium text-gray-500 dark:text-zinc-400">{{ m.year }}</span>
                    </span>
                    <span
                      :class="[
                        'text-sm font-semibold tabular-nums',
                        m.available ? 'text-gray-900 dark:text-zinc-100' : 'text-gray-500 dark:text-zinc-400',
                      ]"
                    >{{ m.value }}</span>
                  </div>
                </div>
                <div class="mt-auto pt-3">
                  <!-- Custom milestone year -->
                  <div class="border-t border-gray-100 pt-2 dark:border-zinc-800">
                    <div class="flex flex-col items-end gap-2 text-right">
                      <div class="min-w-0">
                        <p class="text-xs font-medium text-gray-500 dark:text-zinc-400">Target year</p>
                        <p class="mt-1 text-base font-bold text-gray-900 tabular-nums dark:text-zinc-100">
                          {{ customMilestoneYear }}
                        </p>
                      </div>
                      <div class="min-w-0 text-right">
                        <p class="text-xs font-medium text-gray-500 dark:text-zinc-400">Forecast value</p>
                        <p
                          v-if="customMilestoneValue"
                          class="mt-1 truncate text-base font-bold text-gray-900 tabular-nums dark:text-zinc-100"
                        >{{ customMilestoneValue }}</p>
                      </div>
                    </div>
                  </div>
                  <p class="mt-1.5 text-xs text-gray-500 dark:text-zinc-400">
                    As of {{ data.projection.asOf }} · solid = past values · dashed = forecast · future entries set values on their dates
                  </p>
                </div>
              </div>
            </div>

            <p class="text-xs text-gray-500 dark:text-zinc-400">
              Click a category to toggle chart visibility; open details to see the individual tracked items behind it.
            </p>
          </div>
        </div>
      </template>
    </div>
  </PageShell>
</template>


<style scoped>
.forecast-controls {
  display: flex;
  flex-wrap: wrap;
  gap: .55rem clamp(1.25rem, 3vw, 3.25rem);
  align-items: flex-start;
  padding-block: 1rem .75rem;
  margin-bottom: 1.25rem;
  border-bottom: 1px solid var(--wt-surface-border);
}
.control-group { display: grid; align-content: start; min-width: 0; }
.control-label { color: var(--wt-text-muted); font-size: .75rem; font-weight: 600; }
.forecast-settings { display: contents; }
.settings-toggle { display: none; }
.custom-horizon {
  display: flex;
  align-items: center;
  min-height: 44px;
  gap: .35rem;
  font-size: .8125rem;
  color: var(--wt-text-muted);
}
.custom-horizon input {
  width: 3ch;
  box-sizing: content-box;
  padding: .2rem .3rem;
  border: 0;
  border-bottom: 1px solid var(--wt-field-border);
  border-radius: 0;
  background: transparent;
  color: var(--wt-text);
  font-variant-numeric: tabular-nums;
  text-align: center;
}
.custom-horizon button {
  min-width: 44px;
  min-height: 44px;
  color: var(--wt-accent);
  font-weight: 650;
  text-decoration: underline;
  text-underline-offset: .2em;
}
.custom-horizon button:hover { color: var(--wt-text); }
.liability-visibility { justify-self: start; padding-inline: .5rem; min-height: 32px; margin-block: 6px; border: 1px solid var(--wt-field-border); border-radius: var(--wt-radius); }
.liability-visibility[aria-pressed="true"] { border-style: dashed; background: var(--wt-hover); }
.liability-visibility:hover { background: var(--wt-hover); }
.field-error { color: var(--wt-danger); font-size: .8125rem; }
.forecast-grid { display: grid; gap: 1.25rem; align-items: start; }
.forecast-chart { min-width: 0; }
.forecast-note, .chart-data { margin-top: .65rem; font-size: .8125rem; color: var(--wt-text-muted); }
.forecast-note { line-height: 1.55; }
.assumptions { min-width: 0; border-top: 1px solid var(--wt-surface-border); padding-top: 1rem; }
@media (min-width: 1024px) {
  .forecast-grid { grid-template-columns: minmax(0, 3fr) minmax(15rem, 1fr); gap: 1.5rem; }
  .assumptions { border: 0; border-left: 1px solid var(--wt-surface-border); padding: .25rem 0 .25rem 1.25rem; }
}
@media (max-width: 639px) {
  .forecast-controls { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: end; gap: 0 .25rem; padding-block: .5rem; margin-bottom: 1rem; }
  .settings-toggle { display: inline-flex; min-height: 44px; align-items: center; gap: .25rem; font-size: .8125rem; font-weight: 600; color: var(--wt-text-muted); }
  .settings-toggle:hover { color: var(--wt-text); }
  .forecast-settings { display: none; }
  .forecast-settings.settings-open { display: grid; grid-column: 1 / -1; margin-top: .35rem; padding-top: .35rem; border-top: 1px solid var(--wt-surface-border); }
  .forecast-settings .control-group { grid-template-columns: 5.75rem minmax(0, 1fr); align-items: baseline; }
  .preset-group .wt-soft-select { gap: 0; }
  .control-group :deep(.p-togglebutton-content) { padding-inline: .35rem; }
  .liability-visibility { min-height: 44px; margin-block: 2px; }
  .field-error { grid-column: 2; }
}
</style>
