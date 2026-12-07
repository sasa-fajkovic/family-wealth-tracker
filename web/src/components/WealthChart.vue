<script setup lang="ts">
import { computed } from 'vue'
import { Line, Bar, Pie } from 'vue-chartjs'
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  ArcElement,
  Filler,
  Tooltip,
  Legend,
  type ChartData,
  type ChartOptions,
  type TooltipItem,
  type Chart,
  type ChartEvent,
  type ActiveElement,
} from 'chart.js'
import ChartDataLabels from 'chartjs-plugin-datalabels'
import type { Context as DatalabelsContext } from 'chartjs-plugin-datalabels'
import type { SummaryResponse } from '../types/index'
import { hasObservation } from '../utils/observations'
import type { ChartType } from '../composables/useChartType'
import { useTheme } from '../composables/useTheme'
import { usePhoneLayout } from '../composables/usePhoneLayout'
import { legendLabels, monthTicks, monthTooltipTitle } from '../utils/chartAxes'
import { buildTooltipDefaults, getChartTokens } from '../theme/tokens'
import { eurFmt, compactFmt } from '../utils/formatters'
import { formatMonth } from '../utils/format'
import { plannedBarColor, plannedSegment, todayIndex } from '../utils/plannedChart'

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  ArcElement,
  Filler,
  Tooltip,
  Legend,
  ChartDataLabels,
)

const props = withDefaults(defineProps<{
  data: SummaryResponse
  chartType: ChartType
  hiddenCategories?: Set<string>
}>(), {
  hiddenCategories: () => new Set(),
})

const emit = defineEmits<{
  'point-click': [payload: { monthIndex: number; datasetIndex: number; datasetLabel: string }]
}>()

const { theme } = useTheme()
const phone = usePhoneLayout()

const visibleSeries = computed(() =>
  props.data.series.filter(s => !props.hiddenCategories.has(s.category_id))
)

const labels = computed(() => props.data.months.map(m => m.slice(0, 7)))
const today = computed(() => todayIndex(props.data))

const showTotal = computed(() => visibleSeries.value.length > 1)
const displayedTotals = computed(() =>
  props.data.months.map((_, i) =>
    visibleSeries.value.reduce((sum, s) => sum + s.values[i], 0)
  )
)
function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const normalized = hex.replace('#', '').slice(0, 6)
  if (!/^[\da-f]{6}$/i.test(normalized)) return null
  return {
    r: Number.parseInt(normalized.slice(0, 2), 16),
    g: Number.parseInt(normalized.slice(2, 4), 16),
    b: Number.parseInt(normalized.slice(4, 6), 16),
  }
}

function relativeLuminance(hex: string): number {
  const rgb = hexToRgb(hex)
  if (!rgb) return 0
  const toLinear = (channel: number) => {
    const value = channel / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * toLinear(rgb.r) + 0.7152 * toLinear(rgb.g) + 0.0722 * toLinear(rgb.b)
}

function sliceColor(ctx: DatalabelsContext): string {
  const colors = ctx.dataset.backgroundColor
  if (Array.isArray(colors)) return String(colors[ctx.dataIndex] ?? '#64748b')
  return typeof colors === 'string' ? colors : '#64748b'
}

function readablePieTextColor(ctx: DatalabelsContext): string {
  return relativeLuminance(sliceColor(ctx)) > 0.48 ? '#111827' : '#ffffff'
}

function pieTextStrokeColor(ctx: DatalabelsContext): string {
  return readablePieTextColor(ctx) === '#ffffff' ? 'rgba(17, 24, 39, 0.45)' : 'rgba(255, 255, 255, 0.55)'
}

const chartData = computed((): ChartData<'line'> | ChartData<'bar'> => {
  const series = visibleSeries.value
  const isTrend = props.chartType === 'trend'
  const isArea = props.chartType === 'area'

  if (isTrend) {
    const tokens = getChartTokens(theme.value === 'dark')
    const color = tokens.totalLine
    return {
      labels: labels.value,
      datasets: [{
        label: 'Total Income',
        data: displayedTotals.value.map((value, i) => hasObservation(props.data, i) ? value : null),
        borderColor: color,
        backgroundColor: color + '22',
        fill: true,
        tension: 0.2,
        pointRadius: 3,
        pointHoverRadius: 5,
        borderWidth: 3,
        segment: plannedSegment(today.value),
      }],
    } as ChartData<'line'>
  }

  if (props.chartType === 'bar') {
    return {
      labels: labels.value,
      datasets: series.map(s => ({
        label: s.category_name,
        data: s.values.map((value, i) => hasObservation(props.data, i, s.category_id) ? value : null),
        backgroundColor: plannedBarColor(s.color, today.value),
        borderColor: plannedBarColor(s.color, today.value, '', '88'),
        borderWidth: 1,
        // Separate stacks so liabilities go below zero and assets stack above
        stack: s.category_type === 'liability' ? 'liabilities' : 'assets',
      })),
    } as ChartData<'bar'>
  }

  const datasets: ChartData<'line'>['datasets'] = series.map(s => ({
    label: s.category_name,
    data: s.values.map((value, i) => hasObservation(props.data, i, s.category_id) ? value : null),
    borderColor: s.color,
    backgroundColor: isArea ? s.color + '99' : s.color,
    fill: isArea,
    tension: 0.1,
    pointRadius: (context) => context.dataIndex > today.value && hasObservation(props.data, context.dataIndex, s.category_id) ? 3 : 0,
    borderWidth: 2,
    // Liabilities: dashed line for visual distinction
    borderDash: s.category_type === 'liability' ? [5, 4] : undefined,
    segment: s.category_type === 'liability' ? undefined : plannedSegment(today.value),
    stack: isArea ? (s.category_type === 'liability' ? 'liabilities' : 'assets') : undefined,
    order: 1,
  }))

  if (showTotal.value) {
    const t = getChartTokens(theme.value === 'dark')
    datasets.push({
      label: 'Total',
      data: displayedTotals.value.map((value, i) => hasObservation(props.data, i) ? value : null),
      borderColor: t.totalLine,
      backgroundColor: 'transparent',
      fill: false,
      tension: 0.1,
      pointRadius: 0,
      borderWidth: 3,
      segment: plannedSegment(today.value),
      stack: undefined,
      order: 0,
    })
  }

  return { labels: labels.value, datasets } as ChartData<'line'>
})

const observedPieSeries = computed(() => visibleSeries.value.filter(s => hasObservation(props.data, today.value, s.category_id)))
const positivePieSeries = computed(() => observedPieSeries.value.filter(s => (s.values[today.value] ?? 0) > 0))
const hasNegativePieValues = computed(() => observedPieSeries.value.some(s => (s.values[today.value] ?? 0) < 0))

const pieData = computed((): ChartData<'pie'> => {
  const series = positivePieSeries.value
  const values = series.map(s => s.values[today.value] ?? 0)
  return {
    labels: series.map(s => s.category_name),
    datasets: [{
      data: values,
      backgroundColor: series.map(s => s.color + 'cc'),
      borderColor: series.map(s => s.color),
      borderWidth: 2,
    }],
  }
})

const pieOptions = computed((): ChartOptions<'pie'> => {
  const dark = theme.value === 'dark'
  const t = getChartTokens(dark)
  const lastMonthIndex = Math.max(0, today.value)
  return {
    responsive: true,
    maintainAspectRatio: false,
    onHover: setHoverCursor,
    onClick: (_event, _elements, chart) => {
      const native = _event.native as Event | undefined
      if (!native) return
      const hits = chart.getElementsAtEventForMode(native, 'nearest', { intersect: true }, true)
      if (hits.length === 0) return
      const sliceIndex = hits[0].index
      const label = chart.data.labels?.[sliceIndex]
      const pieSeries = positivePieSeries.value
      const originalIndex = visibleSeries.value.indexOf(pieSeries[sliceIndex])
      emit('point-click', {
        monthIndex: lastMonthIndex,
        datasetIndex: originalIndex,
        datasetLabel: typeof label === 'string' ? label : '',
      })
    },
    plugins: {
      legend: {
        display: false,
      },
      tooltip: {
        enabled: true,
        ...buildTooltipDefaults(t),
        callbacks: {
          label: (ctx) => {
            const total = (ctx.dataset.data as number[]).reduce((a: number, b: unknown) => a + (b as number), 0)
            const value = ctx.raw as number
            const pct = total > 0 ? ((value / total) * 100).toFixed(1) : '0'
            return ` ${eurFmt.format(value)}  (${pct}%)`
          },
        },
      },
      datalabels: {
        display: (ctx) => {
          const data = ctx.dataset.data as number[]
          const total = data.reduce((a, b) => a + b, 0)
          const value = data[ctx.dataIndex] ?? 0
          return total > 0 && value / total > 0.07
        },
        color: readablePieTextColor,
        textStrokeColor: pieTextStrokeColor,
        textStrokeWidth: 2,
        font: {
          family: "'Inter', system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
          size: 12,
          weight: 'bold',
          lineHeight: 1.25,
        },
        formatter: (value: number, ctx) => {
          const label = ctx.chart.data.labels?.[ctx.dataIndex] ?? ''
          const total = (ctx.dataset.data as number[]).reduce((a, b) => a + b, 0)
          const pct = total > 0 ? ((value / total) * 100).toFixed(1) : '0'
          return `${label}\n${pct}%`
        },
        textAlign: 'center',
        anchor: 'center',
        align: 'center',
        clamp: true,
      },
    },
  }
})

function setHoverCursor(event: ChartEvent, elements: ActiveElement[]) {
  const native = event.native as Event | undefined
  const target = (native?.target ?? null) as HTMLElement | null
  if (target && 'style' in target) {
    target.style.cursor = elements.length > 0 ? 'pointer' : 'default'
  }
}

function emitChartPointClick(_event: ChartEvent, _elements: ActiveElement[], chart: Chart) {
  const native = _event.native as Event | undefined
  if (!native) return
  const hits = chart.getElementsAtEventForMode(native, 'nearest', { intersect: true }, true)
  if (hits.length === 0) return
  const hit = hits[0]
  const dataset = chart.data.datasets[hit.datasetIndex]
  emit('point-click', {
    monthIndex: hit.index,
    datasetIndex: hit.datasetIndex,
    datasetLabel: typeof dataset?.label === 'string' ? dataset.label : '',
  })
}

const chartOptions = computed((): ChartOptions<'line'> | ChartOptions<'bar'> => {
  const isTrend = props.chartType === 'trend'
  const isBar = props.chartType === 'bar'
  const isArea = props.chartType === 'area'
  const dark = theme.value === 'dark'
  const t = getChartTokens(dark)

  return {
    responsive: true,
    maintainAspectRatio: false,
    onHover: setHoverCursor,
    onClick: emitChartPointClick,
    interaction: {
      mode: 'index',
      intersect: false,
    },
    plugins: {
      legend: {
        display: !isTrend,
        position: phone.value ? 'bottom' : 'top',
        labels: {
          ...legendLabels(phone.value),
          color: t.legend,
          filter: (item) => item.text !== 'Total',
        },
        onClick: () => {},
      },
      tooltip: {
        ...buildTooltipDefaults(t),
        callbacks: {
          title: monthTooltipTitle,
          label: (ctx: TooltipItem<'line'> | TooltipItem<'bar'>) => {
            const y = (ctx.parsed as { y: number }).y
            return isTrend ? ` ${eurFmt.format(y)}` : `${ctx.dataset.label}: ${eurFmt.format(y)}`
          },
          afterBody: (items: Array<TooltipItem<'line'> | TooltipItem<'bar'>>) => {
            if (!isTrend) return ''
            const idx = items[0]?.dataIndex
            if (idx == null) return ''
            const series = visibleSeries.value
            if (series.length < 2) return ''
            const rows = series
              .map(s => ({ name: s.category_name, value: s.values[idx] ?? 0 }))
              .filter(r => r.value > 0)
              .sort((a, b) => b.value - a.value)
            if (rows.length === 0) return ''
            const lines = rows.map(r => `  ${r.name}: ${eurFmt.format(r.value)}`)
            return ['', ...lines]
          },
        },
      },
      datalabels: { display: false },
      plannedMarker: { index: today.value, dark },
    },
    datasets: {
      line: {
        pointHoverRadius: 4,
      },
    },
    scales: {
      x: {
        grid: { color: t.grid },
        border: { display: false },
        ticks: { ...monthTicks, color: t.tick, font: { size: 12 }, maxTicksLimit: 12 },
      },
      y: {
        stacked: isBar || isArea,
        grid: { color: t.grid },
        border: { display: false },
        ticks: {
          color: t.tick,
          font: { size: 12 },
          callback: (value) => compactFmt.format(value as number),
        },
      },
    },
  } as ChartOptions<'line'> | ChartOptions<'bar'>
})
</script>

<template>
  <div class="h-[280px] sm:h-[420px]">
    <Pie
      v-if="chartType === 'pie' && positivePieSeries.length"
      aria-label="Pie chart of current month values by category"
      :data="(pieData as ChartData<'pie'>)"
      :options="(pieOptions as ChartOptions<'pie'>)"
    />
    <div v-else-if="chartType === 'pie'" class="flex h-full items-center justify-center text-center text-sm text-gray-500 dark:text-zinc-400">No positive values to show in the pie chart for this month.</div>
    <Bar
      v-else-if="chartType === 'bar'"
      aria-label="Bar chart of values by month and category"
      :data="(chartData as ChartData<'bar'>)"
      :options="(chartOptions as ChartOptions<'bar'>)"
    />
    <Line
      v-else
      aria-label="Line chart of values by month and category"
      :data="(chartData as ChartData<'line'>)"
      :options="(chartOptions as ChartOptions<'line'>)"
    />
  </div>
  <p v-if="chartType === 'pie' && positivePieSeries.length" class="mt-3 text-sm text-gray-600 dark:text-zinc-400">Pie percentages are shares of positive values only.<template v-if="hasNegativePieValues"> Negative values are omitted from the pie; see the signed values below.</template></p>
  <p v-else-if="chartType === 'pie' && hasNegativePieValues" class="mt-3 text-sm text-gray-600 dark:text-zinc-400">Negative values are omitted from the pie; see the signed values below.</p>
  <details v-if="chartType === 'pie'" class="mt-3"><summary class="cursor-pointer text-sm">View pie chart data</summary>
    <div class="overflow-x-auto"><table class="wt-data-table text-sm"><caption class="sr-only">Pie chart values</caption><thead><tr><th scope="col">Category</th><th scope="col">Value</th></tr></thead><tbody><tr v-for="series in visibleSeries" :key="series.category_id"><th scope="row">{{ series.category_name }}</th><td>{{ hasObservation(data, today, series.category_id) ? eurFmt.format(series.values[today] ?? 0) : '—' }}</td></tr></tbody></table></div>
  </details>
  <details class="mt-3"><summary class="cursor-pointer text-sm">View chart data</summary>
    <div class="overflow-x-auto"><table class="wt-data-table text-sm"><caption class="sr-only">Chart values by month</caption><thead><tr><th scope="col">Month</th><th scope="col">Timeframe</th><th v-for="series in visibleSeries" :key="series.category_id" scope="col">{{ series.category_name }}</th></tr></thead><tbody><tr v-for="(month, i) in data.months" :key="month"><th scope="row">{{ formatMonth(month, 'short') }}</th><td>{{ data.current_month && month.slice(0, 7) > data.current_month ? 'Future' : 'Past / current' }}</td><td v-for="series in visibleSeries" :key="series.category_id">{{ hasObservation(data, i, series.category_id) ? eurFmt.format(series.values[i] ?? 0) : '—' }}</td></tr></tbody></table></div>
  </details>
</template>
