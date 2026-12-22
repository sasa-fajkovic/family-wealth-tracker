<script setup lang="ts">
import { tr } from '../i18n'
import { areaPaint, trendStyle } from '../design/plot'
import { getChartTokens } from '../theme/tokens'
import { computed } from 'vue'
import { Line } from 'vue-chartjs'
import { Chart as ChartJS, CategoryScale, LinearScale, PointElement, LineElement, Filler, Tooltip, Legend, type ChartData } from 'chart.js'
import type { SummaryResponse } from '../types/index'
import { monthlyBalances } from '../utils/wealthComparisons'
import { useTheme } from '../composables/useTheme'
import ChartCard from './ui/ChartCard.vue'
import { wealthColors } from '../theme/tokens'
import { eurFmt } from '../utils/formatters'
import { plannedSegment, todayIndex } from '../utils/plannedChart'
import { trendChartOptions, trendLabels } from '../utils/trendChart'

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Filler, Tooltip, Legend)

const props = defineProps<{ data: SummaryResponse }>()
const emit = defineEmits<{ 'point-click': [month: string] }>()

const { theme } = useTheme()
const labels = computed(() => trendLabels(props.data))
const today = computed(() => todayIndex(props.data))

const balances = computed(() => monthlyBalances(props.data, null))

function trendData(label: string, values: (number | null)[], color: string): ChartData<'line'> {
  return {
    labels: labels.value,
    datasets: [{
      label,
      data: values,
      borderColor: color,
      backgroundColor: areaPaint(color, '22'),
      fill: 'start',
      tension: 0.2,
      borderWidth: 3,
      segment: plannedSegment(today.value),
      ...trendStyle(values, color),
    }],
  }
}

const cards = computed(() => ([
  { kind: 'assets', type: 'asset', title: tr('assetsTrend'), subtitle: tr('totalAssetValueOverTime'), label: tr('assets'), color: wealthColors.assets.emerald, valueClass: 'text-emerald-700 dark:text-[color:var(--chart-in)]' },
  { kind: 'liabilities', type: 'liability', title: tr('liabilitiesTrend'), subtitle: tr('totalDebtBalanceOverTime'), label: tr('liabilities'), color: wealthColors.liabilities.rose, valueClass: 'text-red-600 dark:text-[color:var(--chart-out)]' },
] as const).map(card => {
  const values = balances.value.map(month => card.type === 'asset' ? month.assets : month.debts)
  const value = values[today.value]
  return {
    ...card,
    current: value != null ? eurFmt.format(value) : '—',
    hasHistory: values.some(amount => amount !== null),
    chart: trendData(card.label, values, getChartTokens(theme.value === 'dark')[card.type === 'asset' ? 'scatterInflow' : 'scatterLiability']),
  }
}))

const options = computed(() => {
  const result = trendChartOptions(theme.value === 'dark', today.value, labels.value, month => emit('point-click', month))
  if (result.scales?.x) result.scales.x.min = Math.max(0, balances.value.findIndex(month => month.net !== null))
  return result
})
</script>

<template>
  <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
    <ChartCard v-for="card in cards" :key="card.kind" :title="card.title" :subtitle="card.subtitle" :data-testid="`trend-${card.kind}`">
      <template #actions>
        <p :class="['shrink-0 text-sm font-bold tabular-nums', card.valueClass]">{{ card.current }}</p>
      </template>
      <div class="wt-chart-plot">
        <Line v-if="card.hasHistory" :aria-label="tr('namedChart', { title: card.title })" :data="card.chart" :options="options" />
        <div v-else class="flex h-full items-center justify-center text-sm text-gray-500 dark:text-zinc-400">{{ $t('noDataYet') }}</div>
      </div>
    </ChartCard>
  </div>
</template>
