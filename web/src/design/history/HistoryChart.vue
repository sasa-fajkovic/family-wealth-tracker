<script setup lang="ts">
import { computed } from 'vue'
import type { ChartData, ChartOptions, TooltipItem } from 'chart.js'
import { areaPaint, trendStyle } from '../plot'
import { useTheme } from '../../composables/useTheme'
import { lazyPart } from '../../router'
import { buildTooltipDefaults, getChartTokens } from '../../theme/tokens'
import { monthTicks, monthTooltipTitle } from '../../utils/chartAxes'
import { eurFmt, moneyTick } from '../../utils/formatters'
import { plannedSegment } from '../../utils/plannedChart'

const Line = lazyPart(() => import('../charts').then(({ Line }) => ({ default: Line })))
const props = defineProps<{ label: string; months: string[]; values: (number | null)[]; now: number; color?: string; join?: boolean; zero?: boolean; clickable?: boolean }>()
const emit = defineEmits<{ open: [month: string] }>()
const { theme } = useTheme()
const dark = computed(() => theme.value === 'dark')

function lighter(color: string) {
  return '#' + [1, 3, 5].map(i => Math.round(parseInt(color.slice(i, i + 2), 16) * .75 + 64).toString(16).padStart(2, '0')).join('')
}
const line = computed(() => props.color ? dark.value ? lighter(props.color) : props.color : getChartTokens(dark.value).totalLine)

const data = computed((): ChartData<'line'> => ({
  labels: props.months,
  datasets: [{
    label: props.label,
    data: props.values,
    borderColor: line.value,
    backgroundColor: areaPaint(line.value, '33'),
    fill: 'start',
    borderWidth: 3,
    spanGaps: props.join,
    segment: plannedSegment(props.now),
    ...trendStyle(props.values, line.value),
    ...(props.join && { pointRadius: props.values.length === 1 ? 6 : 0 }),
  }],
}))

const options = computed((): ChartOptions<'line'> => {
  const tokens = getChartTokens(dark.value)
  return {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    onClick: (_event, hits) => {
      if (hits.length) emit('open', props.months[hits[0].index])
    },
    plugins: {
      legend: { display: false },
      tooltip: {
        ...buildTooltipDefaults(tokens),
        callbacks: {
          title: monthTooltipTitle,
          label: (item: TooltipItem<'line'>) => ` ${eurFmt.format(item.parsed.y!)}`,
        },
      },
    },
    scales: {
      x: {
        offset: props.months.length === 1,
        grid: { display: false },
        border: { display: false },
        ticks: { ...monthTicks, color: tokens.tick, font: { size: 11 }, maxTicksLimit: 8 },
      },
      y: {
        beginAtZero: props.zero,
        grid: { color: tokens.grid },
        border: { display: false },
        ticks: { color: tokens.tick, font: { size: 11 }, maxTicksLimit: 6, callback: moneyTick },
      },
    },
  }
})
</script>

<template>
  <div class="wt-chart-plot history-plot" :class="{ clickable }">
    <Line :aria-label="label" :data="data" :options="options" />
  </div>
</template>

<style scoped>
.history-plot { height: clamp(12rem, 29vh, 19rem); }
.clickable :deep(canvas) { cursor: pointer; }
@media (max-width: 640px) {
  .history-plot { height: 13rem; }
}
</style>
