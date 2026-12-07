<script setup lang="ts">
import { computed } from 'vue'
import { Line } from 'vue-chartjs'
import { Chart as ChartJS, CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend, type ChartOptions } from 'chart.js'
import { useTheme } from '../../composables/useTheme'
import { buildTooltipDefaults, getChartTokens, wealthColors } from '../../theme/tokens'
import { compactFmt, eurFmt } from '../../utils/formatters'
import { monthTicks, monthTooltipTitle } from '../../utils/chartAxes'
import type { Simulation } from '../../types/planning'
ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend)
const props = defineProps<{ result: Simulation }>()
const { theme } = useTheme()
const data = computed(() => ({
  labels: [props.result.as_of, ...props.result.months.map(m => m.month)],
  datasets: [
    { label: 'Net worth', borderColor: wealthColors.assets.emerald, data: [props.result.opening, ...props.result.months].map(m => m.net_worth_cents / 100), pointRadius: 0, borderWidth: 3 },
    { label: 'Cash', borderColor: wealthColors.assets.indigo, data: [props.result.opening, ...props.result.months].map(m => m.cash_cents / 100), pointRadius: 0, borderWidth: 2 },
  ],
}))
const options = computed<ChartOptions<'line'>>(() => {
  const t = getChartTokens(theme.value === 'dark')
  return { responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false },
    plugins: { datalabels: { display: false }, legend: { position: 'bottom', labels: { color: t.legend, usePointStyle: true, boxWidth: 9 } },
      tooltip: { ...buildTooltipDefaults(t), callbacks: { title: monthTooltipTitle, label: context => context.dataset.label + ' ' + eurFmt.format(Number(context.raw)) } } },
    scales: { x: { ticks: { ...monthTicks, maxTicksLimit: 6, color: t.tick }, grid: { display: false } },
      y: { ticks: { color: t.tick, callback: n => compactFmt.format(Number(n)) }, grid: { color: t.grid } } } }
})
</script>
<template><div class="h-52 sm:h-64"><Line :data="data" :options="options" aria-label="Simulated net worth and cash by month" /></div></template>
