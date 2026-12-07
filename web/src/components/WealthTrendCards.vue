<script setup lang="ts">
import { computed } from 'vue'
import { Line } from 'vue-chartjs'
import { Chart as ChartJS, CategoryScale, LinearScale, PointElement, LineElement, Filler, Tooltip, Legend, type ChartData } from 'chart.js'
import type { SummaryResponse } from '../types/index'
import { hasObservation } from '../utils/observations'
import { useTheme } from '../composables/useTheme'
import ChartCard from './ui/ChartCard.vue'
import { wealthColors } from '../theme/tokens'
import { eurFmt } from '../utils/formatters'
import { plannedSegment, todayIndex } from '../utils/plannedChart'
import { trendChartOptions, trendLabels } from '../utils/trendChart'

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Filler, Tooltip, Legend)

type TrendType = 'asset' | 'liability'

const props = defineProps<{ data: SummaryResponse }>()
const emit = defineEmits<{ 'point-click': [month: string] }>()

const { theme } = useTheme()
const labels = computed(() => trendLabels(props.data))
const today = computed(() => todayIndex(props.data))

function valuesForType(type: TrendType) {
  return props.data.months.map((_, index) => props.data.series
    .filter(series => series.category_type === type)
    .reduce((sum, series) => sum + (series.values[index] ?? 0), 0))
}

function trendData(label: string, type: TrendType, values: number[], color: string): ChartData<'line'> {
  return {
    labels: labels.value,
    datasets: [{
      label,
      data: values.map((value, i) => hasObservation(props.data, i, undefined, type) ? value : null),
      borderColor: color,
      backgroundColor: color + '22',
      fill: true,
      tension: 0.2,
      pointRadius: 0,
      pointHoverRadius: 4,
      borderWidth: 3,
      segment: plannedSegment(today.value),
    }],
  }
}

const cards = computed(() => ([
  { kind: 'assets', type: 'asset', title: 'Assets Trend', subtitle: 'Total asset value over time', label: 'Assets', color: wealthColors.assets.emerald, valueClass: 'text-emerald-700 dark:text-emerald-400' },
  { kind: 'liabilities', type: 'liability', title: 'Liabilities Trend', subtitle: 'Total debt balance over time', label: 'Liabilities', color: wealthColors.liabilities.rose, valueClass: 'text-red-600 dark:text-red-400' },
] as const).map(card => {
  const values = valuesForType(card.type)
  return {
    ...card,
    current: hasObservation(props.data, today.value, undefined, card.type) ? eurFmt.format(values[today.value] ?? 0) : '—',
    hasHistory: props.data.months.some((_, i) => hasObservation(props.data, i, undefined, card.type)),
    chart: trendData(card.label, card.type, values, card.color),
  }
}))

const options = computed(() => trendChartOptions(theme.value === 'dark', today.value, labels.value, month => emit('point-click', month)))
</script>

<template>
  <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
    <ChartCard v-for="card in cards" :key="card.kind" :title="card.title" :subtitle="card.subtitle" :data-testid="`trend-${card.kind}`">
      <template #actions>
        <p :class="['shrink-0 text-sm font-bold tabular-nums', card.valueClass]">{{ card.current }}</p>
      </template>
      <div class="h-[280px]">
        <Line v-if="card.hasHistory" :aria-label="`${card.title} chart`" :data="card.chart" :options="options" />
        <div v-else class="flex h-full items-center justify-center text-sm text-gray-500 dark:text-zinc-400">No data yet</div>
      </div>
    </ChartCard>
  </div>
</template>
