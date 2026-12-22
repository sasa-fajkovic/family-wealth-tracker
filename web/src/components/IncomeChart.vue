<script setup lang="ts">
import { tr } from '../i18n'
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import { Line } from 'vue-chartjs'
import {
  Chart as ChartJS, CategoryScale, LinearScale, PointElement, LineElement, Filler, Tooltip,
  type ActiveElement, type ChartData, type ChartEvent, type ChartOptions, type TooltipItem,
} from 'chart.js'
import type { IncomeTimeline } from '../utils/income'
import { areaPaint, trendStyle } from '../design/plot'
import { useTheme } from '../composables/useTheme'
import { monthTicks, monthTooltipTitle } from '../utils/chartAxes'
import { buildTooltipDefaults, getChartTokens } from '../theme/tokens'
import { eurFmt, moneyTick } from '../utils/formatters'
import { formatEur, formatMonth } from '../utils/format'
import { plannedSegment, todayIndex } from '../utils/plannedChart'

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Filler, Tooltip)

const props = defineProps<{ data: IncomeTimeline; planLink: (month: string) => string }>()
const emit = defineEmits<{ open: [month: string] }>()
const { theme } = useTheme()
const months = computed(() => props.data.months.map(month => month.slice(0, 7)))
const today = computed(() => todayIndex(props.data))
const tokens = computed(() => getChartTokens(theme.value === 'dark'))

const chartData = computed((): ChartData<'line'> => {
  const color = tokens.value.totalLine
  return {
    labels: months.value,
    datasets: [{
      label: tr('totalIncome'),
      data: props.data.totals,
      borderColor: color,
      backgroundColor: areaPaint(color, '22'),
      fill: 'start',
      tension: 0.2,
      borderWidth: 3,
      segment: plannedSegment(today.value),
      ...trendStyle(props.data.totals, color),
    }],
  }
})

function sourceLines(items: TooltipItem<'line'>[]) {
  const index = items[0]?.dataIndex
  if (index === undefined || props.data.series.length < 2) return ''
  const rows = props.data.series
    .map(series => ({ name: series.name, value: series.values[index] ?? 0 }))
    .filter(row => row.value > 0)
    .sort((a, b) => b.value - a.value)
  return rows.length ? ['', ...rows.map(row => `  ${row.name}: ${eurFmt.format(row.value)}`)] : ''
}

function setHoverCursor(event: ChartEvent, elements: ActiveElement[]) {
  const target = event.native?.target
  if (target instanceof HTMLElement) target.style.cursor = elements.length ? 'pointer' : 'default'
}

const chartOptions = computed((): ChartOptions<'line'> => {
  const t = tokens.value
  return {
    responsive: true,
    maintainAspectRatio: false,
    onHover: setHoverCursor,
    onClick: (_event, elements) => {
      if (elements.length) emit('open', months.value[elements[0].index])
    },
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { display: false },
      tooltip: {
        ...buildTooltipDefaults(t),
        callbacks: {
          title: monthTooltipTitle,
          label: item => ` ${eurFmt.format(item.parsed.y ?? 0)}`,
          afterBody: sourceLines,
        },
      },
      plannedMarker: { index: today.value, dark: theme.value === 'dark' },
    },
    datasets: { line: { pointHoverRadius: 4 } },
    scales: {
      x: {
        grid: { color: t.grid },
        border: { display: false },
        ticks: { ...monthTicks, color: t.tick, font: { size: 12 }, maxTicksLimit: 12 },
      },
      y: {
        grid: { color: t.grid },
        border: { display: false },
        ticks: { color: t.tick, font: { size: 12 }, callback: moneyTick },
      },
    },
  }
})
</script>

<template>
  <div class="wt-chart-plot income-chart-plot">
    <Line :aria-label="$t('lineChartOfIncomeByMonth')" :data="chartData" :options="chartOptions" />
  </div>
  <details class="mt-3">
    <summary class="cursor-pointer text-sm">{{ $t('viewChartData') }}</summary>
    <div class="overflow-x-auto">
      <table class="wt-data-table text-sm">
        <caption class="sr-only">{{ $t('chartValuesByMonth') }}</caption>
        <thead>
          <tr>
            <th scope="col">{{ $t('month') }}</th>
            <th scope="col">{{ $t('timeframe') }}</th>
            <th v-for="series in data.series" :key="series.id" scope="col">{{ series.name }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(month, i) in months" :key="month">
            <th scope="row"><RouterLink :to="planLink(month)" :title="$t('openThePlanFor', { month: formatMonth(month) })">{{ formatMonth(month, 'short') }}</RouterLink></th>
            <td>{{ i > today ? $t('future') : $t('pastCurrent') }}</td>
            <td v-for="series in data.series" :key="series.id">{{ formatEur(series.values[i]) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </details>
</template>
