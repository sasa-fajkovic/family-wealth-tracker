<script setup lang="ts">
import { computed } from 'vue'
import { Line, Bar } from 'vue-chartjs'
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  Filler,
  Tooltip,
  Legend,
  type ChartData,
  type ChartOptions,
  type TooltipItem,
  type LegendItem,
  type Plugin,
  type Chart,
  type ChartEvent,
  type ActiveElement,
} from 'chart.js'
import ChartDataLabels from 'chartjs-plugin-datalabels'
import type { ProjectionsResponse } from '../types/index'
import { visibleProjectionSeries } from '../utils/projectionSeries'
import { useTheme } from '../composables/useTheme'
import { usePhoneLayout } from '../composables/usePhoneLayout'
import { legendLabels, monthTicks, monthTooltipTitle } from '../utils/chartAxes'
import { buildTooltipDefaults, getChartTokens } from '../theme/tokens'
import { eurFmt, compactFmt } from '../utils/formatters'

ChartJS.register(
  CategoryScale, LinearScale, PointElement, LineElement, BarElement,
  Filler, Tooltip, Legend, ChartDataLabels,
)

type ProjectionChartType = 'area' | 'line' | 'bar'

/** Marker fields added to each chart.js dataset for legend/tooltip filtering. */
interface ProjDS {
  _hideFromLegend?: boolean
  _projChart?: boolean
  _categoryId?: string
  _phase?: 'historical' | 'projected'
}

const props = withDefaults(defineProps<{
  data: ProjectionsResponse
  chartType: ProjectionChartType
  hiddenCategories?: Set<string>
}>(), {
  hiddenCategories: () => new Set(),
})

const emit = defineEmits<{
  'point-click': [payload: { monthIndex: number; month: string; categoryId: string | null }]
}>()

const { theme } = useTheme()
const phone = usePhoneLayout()

// All months combined: historical + projection
const allMonths = computed(() => [
  ...props.data.historical.months,
  ...props.data.projection.months,
])

// Merge historical+projected series, filtering hidden categories
const mergedSeries = computed(() => visibleProjectionSeries(props.data, props.hiddenCategories).map(series => ({
  category_id: series.id,
  category_name: series.name,
  color: series.color,
  canBridge: series.canBridge,
  histValues: series.historical,
  projValues: series.projected,
})))

// When categories are hidden, recompute totals for visible series only.
// This keeps the "Total" line consistent with what's actually shown in the chart.
const adjustedHistTotals = computed(() => {
  const len = props.data.historical.months.length
  return Array.from({ length: len }, (_, i) =>
    mergedSeries.value.some(s => s.histValues[i] !== null) ? mergedSeries.value.reduce((sum, s) => sum + (s.histValues[i] ?? 0), 0) : null,
  )
})

const adjustedProjTotals = computed(() => {
  if (props.hiddenCategories.size === 0) return props.data.projection.totals.map((value, i) => props.data.projection.available?.[i] === false ? null : value)
  const len = props.data.projection.months.length
  return Array.from({ length: len }, (_, i) =>
    mergedSeries.value.some(s => s.projValues[i] !== null) ? mergedSeries.value.reduce((sum, s) => sum + (s.projValues[i] ?? 0), 0) : null,
  )
})

const showTotal = computed(() => mergedSeries.value.length > 1)

// Boundary plugin — draws a vertical dashed line with "Historical ←" / "→ Projected" labels
// at the transition between historical and projected data.
// vue-chartjs registers plugins once at chart creation, so read reactive state at draw time.
const boundaryPlugin: Plugin<'line' | 'bar'> = {
  id: 'projectionBoundary',
  afterDraw(chart) {
    const histLen = props.data.historical.months.length
    const dark = theme.value === 'dark'
    const lineColor  = dark ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.18)'
    if (histLen < 1 || props.data.projection.months.length < 1) return
    const { ctx, chartArea, scales } = chart
    const xScale = scales['x']
    if (!xScale) return
    // Draw the boundary between last historical bar and first projected bar
    const leftPx  = xScale.getPixelForValue(histLen - 1)
    const rightPx = xScale.getPixelForValue(histLen)
    const midX = (leftPx + rightPx) / 2

    ctx.save()
    ctx.beginPath()
    ctx.moveTo(midX, chartArea.top)
    ctx.lineTo(midX, chartArea.bottom)
    ctx.strokeStyle = lineColor
    ctx.lineWidth = 1.5
    ctx.setLineDash([5, 4])
    ctx.stroke()
    ctx.restore()

  },
}

// Bridge value: last historical value connects to first projected value visually.
// The projected dataset starts one position back (at last hist index) with the bridge.
function buildNullPaddedDatasets(
  isArea: boolean,
  isBar: boolean,
) {
  const projLen = props.data.projection.months.length
  const histLen = props.data.historical.months.length
  const dark = theme.value === 'dark'
  const totalColor = getChartTokens(dark).totalLine

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const datasets: any[] = []
  // Liabilities get their own stack so a paid-off (0) loan isn't stacked onto the assets, and each band
  // fills to the previous band of the same sign instead of fill: 'stack' reaching across signs.
  const prevFill: Record<string, number> = {}
  const areaFill = (phase: string, negative: boolean) => {
    if (!isArea) return false
    const key = `${phase}-${negative}`
    const target = prevFill[key] ?? 'origin'
    prevFill[key] = datasets.length
    return target
  }

  for (const s of mergedSeries.value) {
    const hasHistorical = s.histValues.some(value => value !== null)
    const hasProjected = s.projValues.some(value => value !== null)
    const negative = [...s.histValues, ...s.projValues].reduce<number>((a, v) => a + (v ?? 0), 0) < 0
    // Historical dataset: actual values then nulls
    const histPad = Array(projLen).fill(null)
    const histData = [...s.histValues, ...histPad]

    // Projected dataset: nulls for history (except bridge), then projected values
    // Bridge: last historical value repeated at boundary for visual continuity
    const bridgeNulls = Array(histLen - 1).fill(null)
    const bridge = !isBar && s.canBridge && s.projValues[0] !== null ? s.histValues[histLen - 1] ?? null : null
    const projData = [...bridgeNulls, bridge, ...s.projValues]

    if (isBar) {
      datasets.push({
        label: s.category_name,
        data: histData,
        backgroundColor: s.color + 'cc',
        borderColor: s.color,
        borderWidth: 1,
        stack: 'wealth',
        _projChart: true,
        _hideFromLegend: !hasHistorical,
        _categoryId: s.category_id,
        _phase: 'historical',
      })
      datasets.push({
        label: s.category_name,
        data: projData,
        backgroundColor: s.color + '55',
        borderColor: s.color + '88',
        borderWidth: 1,
        borderDash: [4, 4],
        stack: 'wealth',
        _projChart: true,
        _hideFromLegend: hasHistorical || !hasProjected,
        _categoryId: s.category_id,
        _phase: 'projected',
      })
    } else {
      // line / area
      datasets.push({
        label: s.category_name,
        data: histData,
        borderColor: s.color,
        backgroundColor: isArea ? s.color + '99' : s.color,
        fill: areaFill('historical', negative),
        tension: 0.1,
        pointRadius: 0,
        borderWidth: 2,
        stack: isArea ? `wealth-hist${negative ? '-neg' : ''}` : undefined,
        _projChart: true,
        _hideFromLegend: !hasHistorical,
        _categoryId: s.category_id,
        _phase: 'historical',
      })
      datasets.push({
        label: s.category_name,
        data: projData,
        borderColor: s.color + 'aa',
        backgroundColor: isArea ? s.color + '44' : s.color,
        fill: areaFill('projected', negative),
        tension: 0.1,
        pointRadius: 0,
        borderWidth: 2,
        borderDash: [5, 5],
        stack: isArea ? `wealth-proj${negative ? '-neg' : ''}` : undefined,
        _projChart: true,
        _hideFromLegend: hasHistorical || !hasProjected,
        _categoryId: s.category_id,
        _phase: 'projected',
      })
    }
  }

  // Total line — uses adjusted totals so hidden categories are excluded
  if (showTotal.value) {
    const totalHistData = [...adjustedHistTotals.value, ...Array(projLen).fill(null)]
    const totalBridge = !isBar && mergedSeries.value.every(series => series.canBridge) && adjustedProjTotals.value[0] !== null
      ? adjustedHistTotals.value[histLen - 1] ?? null : null
    const totalProjData = [...Array(histLen - 1).fill(null), totalBridge, ...adjustedProjTotals.value]

    const totalBase = {
      type: 'line' as const,
      backgroundColor: 'transparent',
      fill: false,
      tension: 0.1,
      pointRadius: 0,
      borderWidth: 2,
      _projChart: true,
      _hideFromLegend: true,
    }
    datasets.push({
      ...totalBase,
      label: 'Total',
      data: totalHistData,
      borderColor: totalColor,
      stack: 'total-historical',
      _hideFromLegend: false,
      _phase: 'historical',
    })
    datasets.push({
      ...totalBase,
      label: 'Total (projected)',
      data: totalProjData,
      borderColor: totalColor + 'aa',
      borderDash: [5, 5],
      stack: 'total-projected',
      _hideFromLegend: true,
      _phase: 'projected',
    })
  }

  return datasets
}

const chartData = computed((): ChartData<'line'> | ChartData<'bar'> => {
  const isArea = props.chartType === 'area'
  const isBar = props.chartType === 'bar'
  return {
    labels: allMonths.value,
    datasets: buildNullPaddedDatasets(isArea, isBar),
  } as ChartData<'line'> | ChartData<'bar'>
})

const chartOptions = computed((): ChartOptions<'line'> | ChartOptions<'bar'> => {
  const isBar = props.chartType === 'bar'
  const isArea = props.chartType === 'area'
  const dark = theme.value === 'dark'
  const t = getChartTokens(dark)
  const histLen = props.data.historical.months.length

  function setHoverCursor(event: ChartEvent, _elements: ActiveElement[], chart: Chart) {
    const native = event.native as Event | undefined
    const target = (native?.target ?? null) as HTMLElement | null
    if (!target || !('style' in target)) return
    if (!native) {
      target.style.cursor = 'default'
      return
    }
    const hits = chart.getElementsAtEventForMode(native, 'nearest', { intersect: true }, true)
    const isClickable = hits.some(hit => {
      const ds = chart.data.datasets[hit.datasetIndex] as ProjDS
      return ds._phase === 'historical' && hit.index < histLen
    })
    target.style.cursor = isClickable ? 'pointer' : 'default'
  }

  function onChartClick(event: ChartEvent, _elements: ActiveElement[], chart: Chart) {
    const native = event.native as Event | undefined
    if (!native) return
    const hits = chart.getElementsAtEventForMode(native, 'nearest', { intersect: true }, true)
    if (hits.length === 0) return
    // Pick the first historical hit (skip projected-only datasets)
    const hit = hits.find(h => {
      const ds = chart.data.datasets[h.datasetIndex] as ProjDS
      return ds._phase === 'historical' && h.index < histLen
    })
    if (!hit) return
    const ds = chart.data.datasets[hit.datasetIndex]
    const projDs = ds as ProjDS
    const monthRaw = chart.data.labels?.[hit.index]
    if (typeof monthRaw !== 'string') return
    const month = monthRaw.slice(0, 7)
    const isTotal = ds.label === 'Total' || ds.label === 'Total (projected)'
    emit('point-click', {
      monthIndex: hit.index,
      month,
      categoryId: !isTotal && projDs._categoryId ? projDs._categoryId : null,
    })
  }

  return {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    onHover: setHoverCursor,
    onClick: onChartClick,
    plugins: {
      legend: {
        position: phone.value ? 'bottom' : 'top',
        labels: {
          ...legendLabels(phone.value),
          color: t.legend,
          filter: (item: LegendItem, data) => {
            const ds = data.datasets[item.datasetIndex as number] as ProjDS
            return !ds._hideFromLegend
          },
        },
        onClick: () => {},
      },
      tooltip: {
        ...buildTooltipDefaults(t),
        callbacks: {
          title: monthTooltipTitle,
          label: (ctx: TooltipItem<'line'> | TooltipItem<'bar'>) => {
            const y = (ctx.parsed as { y: number }).y
            if (y === null || y === undefined) return ''
            const ds = ctx.dataset as ProjDS
            const label = String(ctx.dataset.label ?? '').replace(' (projected)', '')
            const phase = ds._phase === 'projected' ? ' projected' : ''
            return `${label}${phase}: ${eurFmt.format(y)}`
          },
        },
        filter: (item: import('chart.js').TooltipItem<'bar' | 'line'>) => {
          const ds = item.dataset as ProjDS
          const histLen = props.data.historical.months.length
          if (ds._phase === 'projected' && item.dataIndex < histLen) return false
          if (ds._phase === 'historical' && item.dataIndex >= histLen) return false
          const y = (item.parsed as { y: number }).y
          return y !== null && y !== undefined
        },
      },
      datalabels: { display: false },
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
        ticks: { ...monthTicks, color: t.tick, font: { size: 11 }, maxTicksLimit: 12 },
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
  <div class="h-[300px] sm:h-[440px]">
    <Bar
      v-if="chartType === 'bar'"
      aria-label="Projection bar chart of historical and projected values by month"
      :data="(chartData as ChartData<'bar'>)"
      :options="(chartOptions as ChartOptions<'bar'>)"
      :plugins="[boundaryPlugin]"
    />
    <Line
      v-else
      aria-label="Projection line chart of historical and projected values by month"
      :data="(chartData as ChartData<'line'>)"
      :options="(chartOptions as ChartOptions<'line'>)"
      :plugins="[boundaryPlugin]"
    />
  </div>
  <div class="phase-key" :class="{ 'bar-key': chartType === 'bar' }">
    <span>Historical</span><span>Projected</span>
  </div>
</template>
<style scoped>
.phase-key { display: flex; justify-content: center; align-items: center; gap: 1rem; margin-top: .5rem; color: var(--wt-text-muted); font-size: .75rem; }
.phase-key span { display: inline-flex; align-items: center; gap: .35rem; }
.phase-key span::before { content: ''; width: 1.15rem; border-top: 2px solid currentColor; }
.phase-key span:last-child::before { border-top-style: dashed; }
.bar-key span::before { width: .65rem; height: .65rem; background: currentColor; border: 1px solid currentColor; }
.bar-key span:last-child::before { background: transparent; border: 1px solid currentColor; }
</style>
