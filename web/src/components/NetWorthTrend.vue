<script setup lang="ts">
import { tr } from '../i18n'
import { computed, ref, watch } from 'vue'
import { Line } from '../design/charts'
import type { ChartData, ChartOptions, TooltipItem } from 'chart.js'
import ChartCard from './ui/ChartCard.vue'
import { areaPaint, trendStyle } from '../design/plot'
import ChangeBreakdown from '../design/ChangeBreakdown.vue'
import InsightHighlights, { type HighlightView } from '../design/InsightHighlights.vue'
import type { SummaryResponse } from '../types'
import { useTheme } from '../composables/useTheme'
import { getChartTokens, buildTooltipDefaults } from '../theme/tokens'
import { monthTicks, monthTooltipTitle } from '../utils/chartAxes'
import { formatMonth } from '../utils/format'
import { eurFmt, moneyTick } from '../utils/formatters'
import { hasObservation } from '../utils/observations'
import { plannedSegment, todayIndex } from '../utils/plannedChart'

const props = defineProps<{ timeline: SummaryResponse }>()
const emit = defineEmits<{ open: [month: string] }>()
const { theme } = useTheme()
const today = computed(() => todayIndex(props.timeline))
const values = computed(() => props.timeline.totals.map((v, i) => hasObservation(props.timeline, i) ? v : null))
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

const trendData = computed((): ChartData<'line'> => {
  const t = getChartTokens(theme.value === 'dark')
  return {
    labels: props.timeline.months,
    datasets: [{
      label: tr('netWorth'),
      data: values.value,
      borderColor: t.totalLine,
      backgroundColor: areaPaint(t.totalLine, '33'),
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
  <ChartCard :title="$t('netWorthOverTime')" class="wealth-trend"
    :subtitle="undefined">
    <template v-if="current" #actions>
      <span class="as-of">{{ $t('asOf') }} {{ formatMonth(current, 'short') }}</span>
    </template>
    <InsightHighlights v-model="view" :items="[
      { view: 'trend', label: $t('netWorthLabel'), amount: values[today] ?? null },
      { view: 'period', label: timeline.period_start_month ? $t('since') + ' ' + formatMonth(timeline.period_start_month, 'short') : $t('periodChange'), amount: timeline.period_delta_available ? timeline.period_delta_abs : null, change: true },
      { view: 'month', label: $t('monthlyChange'), amount: monthlyChange, change: true },
    ]" />
    <ChangeBreakdown v-if="changeStart >= 0" :key="view" :timeline="timeline" :start="changeStart" :end="today" />
    <div v-else class="wt-chart-plot">
      <Line v-if="first >= 0" :aria-label="$t('netWorthTrendChart')" :data="trendData" :options="trendOptions" />
      <div v-else class="inventory-empty">
        <button type="button" class="wt-link-button" @click="emit('open', current)">{{ $t('recordBalances') }}</button>
      </div>
    </div>
  </ChartCard>
</template>

<style scoped>
.as-of { color: var(--wt-text-muted); font-size: .82rem; }
.wealth-trend :deep(.summary-metrics) { margin-bottom: 1.1rem; }
.wealth-trend.wt-chart-card:not(.wt-chart-fullscreen) .wt-chart-plot { height: clamp(14rem,36vh,21rem); }
.wealth-trend .wt-chart-plot { min-height: 11rem; }
@media (max-width: 640px) {
  .wealth-trend.wt-chart-card:not(.wt-chart-fullscreen) .wt-chart-plot { height: clamp(10rem,23vh,14rem); }
}
</style>
