<script setup lang="ts">
import { computed, ref } from 'vue'
import { Chart } from 'vue-chartjs'
import { Chart as ChartJS, LinearScale, PointElement, Tooltip, Legend, BubbleController, ScatterController,
  type ChartData, type ChartOptions } from 'chart.js'
import ChartCard from '../ui/ChartCard.vue'
import ChartDataTable from '../ChartDataTable.vue'
import { useTheme } from '../../composables/useTheme'
import { getChartTokens, buildTooltipDefaults } from '../../theme/tokens'
import type { CategoryComparison } from '../../utils/wealthComparisons'
import { eurFmt, moneyTick } from '../../utils/formatters'
import { flatTicks } from '../../utils/chartAxes'
import { formatShortMonth, formatSignedEur } from '../../utils/format'

ChartJS.register(LinearScale, PointElement, Tooltip, Legend, BubbleController, ScatterController)
const props = defineProps<{ rows: CategoryComparison[]; previous: string; monthly: boolean }>()
const { theme } = useTheme()
const active = ref<string | null>(null)
const chosen = computed(() => props.rows.find(row => row.category_id === active.value))
const prior = computed(() => props.previous === '—' ? 'previous month' : props.previous)
const title = computed(() => props.monthly
  ? ('Change since ' + prior.value)
  : 'Change across the period')
const tableTitle = computed(() => props.monthly ? 'portfolio bubble map' : 'category balance changes')
const table = computed(() => props.rows.map(row => {
  const change = props.monthly ? row.monthlyDelta : row.change
  const cells = [row.category_name, eurFmt.format(row.magnitude), change === null ? '—' : formatSignedEur(change)]
  return props.monthly ? cells : [...cells, formatShortMonth(row.baseline)]
}))
const points = computed(() => {
  const largest = Math.max(1, ...props.rows.map(row => row.magnitude))
  return props.rows.flatMap(row => {
    const y = props.monthly ? row.monthlyDelta : row.change
    if (y === null) return []
    const selected = chosen.value?.category_id === row.category_id
    const focused = !chosen.value || selected
    return [{
      ...row, y, selected,
      radius: props.monthly ? Math.max(6, Math.sqrt(row.magnitude / largest) * 26) : 7,
      color: row.color + (focused ? 'bd' : '28'),
      border: row.color + (focused ? 'ff' : '5c'),
    }]
  })
})
function style(row: typeof points.value[number]) {
  return {
    label: row.category_name, backgroundColor: row.color, borderColor: row.border,
    borderWidth: row.selected ? 3 : 1.5, order: row.selected ? -1 : 0,
  }
}
const bubbles = computed((): ChartData<'bubble'> => ({
  datasets: points.value.map(row => ({
    ...style(row), data: [{ x: row.magnitude, y: row.y, r: row.radius }],
  })),
}))
const scatter = computed((): ChartData<'scatter'> => ({
  datasets: points.value.map(row => ({
    ...style(row), data: [{ x: row.magnitude, y: row.y }],
    pointRadius: row.selected ? 10 : row.radius, pointHoverRadius: 10,
  })),
}))

const options = computed((): ChartOptions => {
  const t = getChartTokens(theme.value === 'dark')
  const tick = { color: t.tick, font: { size: 11 } }
  return {
    responsive: true, maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: {
        ...buildTooltipDefaults(t),
        callbacks: {
          title: items => items[0]?.dataset.label ?? '',
          label: ctx => {
            const row = points.value[ctx.datasetIndex]
            const from = props.monthly ? prior.value : formatShortMonth(row.baseline)
            return [`Balance ${eurFmt.format(row.value)}`, `Since ${from}  ${formatSignedEur(row.y)}`]
          },
        },
      },
      datalabels: { display: false },
    },
    scales: {
      x: {
        grid: { display: false }, border: { display: false }, beginAtZero: true, grace: '8%',
        title: { display: true, text: 'Balance size (€)', ...tick },
        ticks: { ...flatTicks, ...tick, callback: moneyTick, maxTicksLimit: 7 },
      },
      y: {
        grid: { color: t.grid }, border: { display: false }, grace: '14%',
        title: { display: true, text: 'Change (€)', ...tick },
        ticks: { ...tick, callback: moneyTick, maxTicksLimit: 6 },
      },
    },
  }
})
</script>

<template>
  <ChartCard :title="title" :subtitle="monthly
    ? 'Larger bubbles show larger balances. Paying off debt moves a bubble up.'
    : 'Each dot compares a balance with its first known month in this period. Debt is shown by amount owed.'">
    <div class="change-map" :class="{ interactive: points.length }">
      <div class="wt-chart-plot">
        <Chart type="bubble" v-if="monthly && points.length" aria-label="Portfolio bubble map chart" :data="bubbles" :options="options" />
        <Chart type="scatter" v-else-if="!monthly && points.length" aria-label="Category balance changes chart" :data="scatter" :options="options" />
        <p v-else class="flex items-center justify-center h-full text-gray-500 dark:text-zinc-400 text-sm">
          {{ monthly ? 'A value change needs a known balance in both months.' : 'Add balances in two different months to compare this period.' }}
        </p>
      </div>
      <div v-if="points.length" class="key" role="group" aria-label="Highlight a category">
        <button v-for="row in points" :key="row.category_id" type="button" :aria-pressed="row.selected"
          @click="active = row.selected ? null : row.category_id">
          <i :style="{ backgroundColor: row.border }" />
          <span>{{ row.category_name }}</span>
          <strong>{{ formatSignedEur(row.y) }}</strong>
          <small v-if="row.selected">{{ eurFmt.format(row.value) }} · Since {{ monthly ? prior : formatShortMonth(row.baseline) }}</small>
        </button>
      </div>
    </div>
    <ChartDataTable v-if="rows.length" :title="tableTitle" :columns="monthly
      ? ['Category', 'Balance size', 'Change vs ' + prior]
      : ['Category', 'Balance size', 'Value change', 'Compared with']" :rows="table" />
  </ChartCard>
</template>

<style scoped>
.change-map.interactive { display: grid; grid-template-columns: minmax(0, 1fr) minmax(18rem, 33%); gap: 1rem; align-items: center; }
.key { display: grid; gap: .28rem; max-height: 20rem; overflow: auto; padding: .25rem; }
.key button {
  display: grid; grid-template-columns: .65rem minmax(0, 1fr) auto; align-items: center; gap: .2rem .56rem;
  font-size: .86rem; font-weight: 500; text-align: left; min-height: 2.7rem; border-radius: .6rem;
  padding: .55rem; background: var(--wt-bg); color: var(--wt-text); border: 1px solid transparent;
}
.key i { aspect-ratio: 1; border-radius: 50%; }
.key span { overflow-wrap: anywhere; }
.key small { grid-column: 2 / -1; color: var(--wt-text-muted); font-size: .78rem; }
.key strong { font-weight: 600; }
.key button:hover, .key button[aria-pressed=true] { border-color: var(--wt-accent); color: var(--wt-text); }
.key button[aria-pressed=true] { background: color-mix(in srgb, var(--wt-accent) 9%, var(--wt-surface)); }
@media (max-width: 840px) {
  .change-map.interactive { grid-template-columns: minmax(0, 1fr); gap: .55rem; }
  .key { grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr)); max-height: 12.5rem; }
}
</style>
