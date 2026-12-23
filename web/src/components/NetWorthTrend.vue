<script setup lang="ts">
import { tr } from '../i18n'
import { computed, ref, watch } from 'vue'
import { Line } from '../design/charts'
import type { ChartData, ChartOptions, TooltipItem } from 'chart.js'
import ChartCard from './ui/ChartCard.vue'
import { chartEdge, landPaint, trendStyle } from '../design/plot'
import ChangeBreakdown from '../design/ChangeBreakdown.vue'
import InsightHighlights, { type HighlightView } from '../design/InsightHighlights.vue'
import type { SummaryResponse } from '../types'
import { useTheme } from '../composables/useTheme'
import { getChartTokens, buildTooltipDefaults } from '../theme/tokens'
import { monthTicks, monthTooltipTitle } from '../utils/chartAxes'
import { formatMonth } from '../utils/format'
import { eurFmt, moneyTick } from '../utils/formatters'
import { monthlyBalances } from '../utils/wealthComparisons'
import { plannedSegment, todayIndex } from '../utils/plannedChart'

const props = defineProps<{ timeline: SummaryResponse }>()
const emit = defineEmits<{ open: [month: string] }>()
const { theme } = useTheme()
const today = computed(() => todayIndex(props.timeline))
const values = computed(() => monthlyBalances(props.timeline).map(month => month.net))
const first = computed(() => values.value.findIndex(v => v !== null))
const firstObservation = computed(() => Math.max(0, first.value))
const view = ref<HighlightView>('trend')
const changeStart = computed(() => view.value === 'month' ? today.value - 1
  : view.value === 'period' && props.timeline.period_start_month ? props.timeline.months.indexOf(props.timeline.period_start_month) : -1)
const current = computed(() => props.timeline.months[today.value])
const monthlyChange = computed(() => values.value[today.value] != null && values.value[today.value - 1] != null
  ? props.timeline.monthly_delta_abs : null)

watch(() => props.timeline, () => {
  view.value = 'trend'
})

const horizon = computed(() => {
  void theme.value
  const css = getComputedStyle(document.documentElement)
  const token = (name: string) => css.getPropertyValue('--' + name).trim()
  return { field: token('field'), crest: token('field-top'), today: today.value }
})

const trendData = computed((): ChartData<'line'> => {
  const t = getChartTokens(theme.value === 'dark')
  return {
    labels: props.timeline.months,
    datasets: [{
      label: tr('netWorth'),
      data: values.value,
      borderColor: t.totalLine,
      backgroundColor: ({ chart }) => landPaint(chart, horizon.value),
      fill: 'start',
      tension: .2,
      borderWidth: 3,
      segment: plannedSegment(today.value),
      ...trendStyle(values.value, t.totalLine),
    }],
  }
})

const trendOptions = computed((): ChartOptions<'line'> => {
  const t = getChartTokens(theme.value === 'dark')
  return {
    responsive: true,
    maintainAspectRatio: false,
    layout: { padding: ({ chart }) => ({ top: 8, right: chartEdge(chart.width) }) },
    interaction: { mode: 'index', intersect: false },
    onClick: (_event, hits) => {
      const month = hits.length && props.timeline.months[hits[0].index]
      if (month) emit('open', month)
    },
    plugins: {
      legend: { display: false },
      tooltip: {
        ...buildTooltipDefaults(t),
        callbacks: {
          title: monthTooltipTitle,
          label: (ctx: TooltipItem<'line'>) => ` ${eurFmt.format((ctx.parsed as { y: number }).y)}`,
        },
      },
      plannedMarker: { index: today.value, dark: theme.value === 'dark' },
      horizon: horizon.value,
    },
    scales: {
      x: {
        ...({ min: firstObservation.value }),
        offset: first.value === values.value.length - 1,
        grid: { color: t.grid, display: false },
        border: { display: false },
        ticks: { ...monthTicks, color: t.tick, font: { size: 11 }, maxTicksLimit: 8 },
      },
      y: {
        grid: { color: t.grid },
        border: { display: false },
        afterFit: scale => { scale.width = Math.max(scale.width, chartEdge(scale.chart.width)) },
        ticks: {
          color: t.tick,
          font: { size: 11 },
          maxTicksLimit: 6,
          callback: moneyTick,
        },
      },
    },
  }
})
</script>

<template>
  <ChartCard :title="$t('netWorthOverTime')" class="wealth-trend">
    <template v-if="current" #actions>
      <span class="as-of">{{ $t('asOf') }} {{ formatMonth(current, 'short') }}</span>
    </template>
    <InsightHighlights v-model="view" :items="[
      { view: 'trend', label: $t('netWorthLabel'), amount: values[today] ?? null },
      { view: 'period', label: timeline.period_start_month ? $t('since') + ' ' + formatMonth(timeline.period_start_month, 'short') : $t('periodChange'), amount: timeline.period_delta_available ? timeline.period_delta_abs : null, change: true },
      { view: 'month', label: $t('monthlyChange'), amount: monthlyChange, change: true },
    ]" />
    <div v-if="changeStart >= 0" class="trend-changes">
      <ChangeBreakdown :key="view" class="wt-card" :timeline="timeline" :start="changeStart" :end="today" />
    </div>
    <div v-else-if="first >= 0" class="wt-chart-plot">
      <Line :aria-label="$t('netWorthTrendChart')" :data="trendData" :options="trendOptions" />
    </div>
    <div v-else class="trend-changes">
      <button type="button" class="wt-link-button" @click="emit('open', current)">{{ $t('recordBalances') }}</button>
    </div>
  </ChartCard>
</template>

<style scoped>
.wt-chart-card.wealth-trend { margin-bottom: -1px; padding: 0; border: 0; border-radius: 0; background: var(--wt-bg); box-shadow: none; }
.wealth-trend.wt-chart-fullscreen { padding: 1rem 0 0 !important; }
.wt-chart-fullscreen .trend-changes { flex: 1; }
.as-of { color: var(--wt-text-muted); font-size: .82rem; }
.wealth-trend > :deep(.wt-chart-heading), .wealth-trend :deep(.summary-metrics) { margin-inline: var(--page-inset); }
.wealth-trend :deep(.highlights > div:not(.active)) { background: var(--wt-surface); }
.wealth-trend .wt-chart-plot { height: clamp(15rem, 40vh, 25rem); min-height: 12rem; margin-top: 1rem; }
.trend-changes { margin-top: 1.25rem; padding: var(--panel-gap) var(--page-inset) 0; background: var(--field); }
.trend-changes > .wt-card { padding: var(--panel-pad); }
.trend-changes > .wt-link-button { margin-block: 2rem 1rem; }
@media (max-width: 640px) {
  .wealth-trend .wt-chart-plot { height: clamp(13rem, 32vh, 17rem); }
}
</style>
