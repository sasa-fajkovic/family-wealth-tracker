<script setup lang="ts">
import { computed } from 'vue'
import { Line } from 'vue-chartjs'
import { Chart as ChartJS, CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend, type ChartOptions } from 'chart.js'
import { useTheme } from '../../composables/useTheme'
import { compactFmt, eurFmt } from '../../utils/formatters'
import type { Simulation } from '../../types/planning'
ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend)
const props = defineProps<{ result: Simulation }>()
const { theme } = useTheme()
const data = computed(() => ({
  labels: [props.result.as_of, ...props.result.months.map(m => m.month)],
  datasets: [
    { label: 'Net worth', borderColor: '#10b981', data: [props.result.opening, ...props.result.months].map(m => m.net_worth_cents / 100), pointRadius: 0, borderWidth: 3 },
    { label: 'Cash', borderColor: '#818cf8', data: [props.result.opening, ...props.result.months].map(m => m.cash_cents / 100), pointRadius: 0, borderWidth: 2 },
  ],
}))
const options = computed<ChartOptions<'line'>>(() => {
  const muted = theme.value === 'dark' ? '#a1a1aa' : '#475569'
  return { responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false },
    plugins: { datalabels: { display: false }, legend: { position: 'bottom', labels: { color: muted, usePointStyle: true, boxWidth: 9 } },
      tooltip: { callbacks: { label: context => context.dataset.label + ' ' + eurFmt.format(Number(context.raw)) } } },
    scales: { x: { ticks: { maxTicksLimit: 6, color: muted }, grid: { display: false } },
      y: { ticks: { color: muted, callback: n => compactFmt.format(Number(n)) }, grid: { color: theme.value === 'dark' ? '#27272a' : '#e5e7eb' } } } }
})
</script>
<template><div class="h-52 sm:h-64"><Line :data="data" :options="options" aria-label="Simulated net worth and cash by month" /></div></template>
