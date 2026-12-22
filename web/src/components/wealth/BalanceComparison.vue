<script setup lang="ts">
import { tr } from '../../i18n'
import { computed } from 'vue'
import { Chart } from 'vue-chartjs'
import { Chart as ChartJS, CategoryScale, LinearScale, PointElement, LineElement, BarElement,
  Tooltip, Legend, LineController, BarController, type ChartData, type ChartOptions } from 'chart.js'
import ChartCard from '../ui/ChartCard.vue'
import ChartDataTable from '../ChartDataTable.vue'
import { useTheme } from '../../composables/useTheme'
import { trendStyle } from '../../design/plot'
import { plannedBarColor, plannedSegment } from '../../utils/plannedChart'
import { getChartTokens, buildTooltipDefaults } from '../../theme/tokens'
import { moneyTick } from '../../utils/formatters'
import { monthTicks, monthTooltipTitle } from '../../utils/chartAxes'
import { formatShortMonth, formatEur } from '../../utils/format'
import type { MonthlyBalance } from '../../utils/wealthComparisons'

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, BarElement, Tooltip, Legend, LineController, BarController)

const props = defineProps<{ rows: MonthlyBalance[]; today: number; view: 'debt' | 'net' | 'income' }>()
const { theme } = useTheme()
const tokens = computed(() => getChartTokens(theme.value === 'dark'))
const hasDebt = computed(() => props.rows.some(month => month.debts !== null))

const heading = computed(() => {
  if (props.view === 'income') return {
    title: tr('incomeAndNetWorthChange'), table: tr('incomeAndNetWorthChangeLabel'),
    subtitle: tr('netWorthCanAlsoChangeWhenPricesMove'),
  }
  if (props.view === 'net') return {
    title: tr('beforeAndAfterDebt'),
    table: tr('netWorthComparison'), subtitle: tr('subtractWhatYouOweFromYourAssetsTo'),
  }
  return {
    title: hasDebt.value ? tr('whatYouOwnAndOwe') : tr('whatYouOwn'),
    table: tr('assetsAndLiabilities'), subtitle: hasDebt.value ? tr('debtsAppearBelowZero') : undefined,
  }
})

type Values = (number | null)[]
function bars(label: string, data: Values, color: string) {
  return {
    type: 'bar' as const, label, data,
    backgroundColor: plannedBarColor(color, props.today, 'b8', '48'),
    borderRadius: 5, maxBarThickness: 46,
  }
}

function line(label: string, data: Values, color: string) {
  return {
    type: 'line' as const, label, data, borderColor: color, backgroundColor: color,
    borderWidth: 2.7, segment: plannedSegment(props.today), order: -1,
    ...trendStyle(data, color),
  }
}

const chart = computed((): ChartData<'bar' | 'line', Values> => {
  const { rows, view } = props
  const labels = rows.map(row => row.month)
  const t = tokens.value
  const green = t.scatterInflow
  const red = t.scatterLiability
  const blue = t.totalLine
  const assets = rows.map(row => row.assets)
  if (view === 'debt') {
    const datasets = [bars(tr('assets'), assets, green)]
    if (hasDebt.value) datasets.push(bars(tr('debts'), rows.map(row => row.debts), red))
    return { labels, datasets }
  }
  if (view === 'income') return {
    labels,
    datasets: [bars(tr('netWorthChange'), rows.map(row => row.change), blue), line(tr('income'), rows.map(row => row.income), green)],
  }
  return {
    labels,
    datasets: [bars(tr('netWorthLabel'), rows.map(row => row.net), blue),
      line(tr('assets'), assets, green)],
  }
})

const table = computed(() => props.rows.map((row, i) => [
  formatShortMonth(row.month), ...chart.value.datasets.map(dataset => formatEur(dataset.data[i])),
]))

const options = computed((): ChartOptions => {
  const t = tokens.value
  return {
    responsive: true, maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { labels: { color: t.legend, boxWidth: 9, boxHeight: 9, usePointStyle: true, font: { size: 12 } } },
      tooltip: {
        ...buildTooltipDefaults(t),
        callbacks: { title: monthTooltipTitle, label: ctx => `${ctx.dataset.label}: ${formatEur(ctx.parsed.y)}` },
      },
      datalabels: { display: false },
      plannedMarker: { index: props.today, dark: theme.value === 'dark' },
    },
    scales: {
      x: {
        grid: { display: false }, border: { display: false },
        ticks: { ...monthTicks, color: t.tick, font: { size: 11 }, maxTicksLimit: 10 },
      },
      y: {
        grid: { color: t.grid }, border: { display: false },
        ticks: { color: t.tick, font: { size: 11 }, callback: moneyTick, maxTicksLimit: 7 },
      },
    },
  }
})
</script>

<template>
  <ChartCard :title="heading.title" :subtitle="heading.subtitle">
    <div class="wt-chart-plot">
      <Chart type="bar" :aria-label="heading.title + ' chart'" :data="chart" :options="options" />
    </div>
    <ChartDataTable :title="heading.table" :columns="[$t('month'), ...chart.datasets.map(dataset => dataset.label ?? '')]" :rows="table" />
  </ChartCard>
</template>
