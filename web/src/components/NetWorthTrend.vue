<script setup lang="ts">
import { tr } from '../i18n'
import { computed, ref, shallowRef, watch } from 'vue'
import { ChevronLeft, ChevronRight, ArrowUpRight } from '@lucide/vue'
import { Line, type ChartComponentRef } from 'vue-chartjs'
import {
  Chart as ChartJS, CategoryScale, LinearScale, PointElement, LineElement,
  LineController, Filler, Tooltip, type ChartData, type ChartOptions, type TooltipItem,
} from 'chart.js'
import ChartCard from './ui/ChartCard.vue'
import { areaPaint, trendStyle } from '../design/plot'
import ChangeBreakdown from '../design/ChangeBreakdown.vue'
import InsightHighlights, { type HighlightView } from '../design/InsightHighlights.vue'
import type { SummaryResponse } from '../types'
import { useTheme } from '../composables/useTheme'
import { getChartTokens, buildTooltipDefaults } from '../theme/tokens'
import { monthTicks, monthTooltipTitle } from '../utils/chartAxes'
import { formatEur, formatMonth } from '../utils/format'
import { eurFmt, moneyTick } from '../utils/formatters'
import { hasObservation } from '../utils/observations'
import { plannedSegment, todayIndex } from '../utils/plannedChart'

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, LineController, Filler, Tooltip)

const props = defineProps<{ timeline: SummaryResponse }>()
const emit = defineEmits<{ open: [month: string] }>()
const { theme } = useTheme()
const chart = shallowRef<ChartComponentRef<'line'> | null>(null)
const today = computed(() => todayIndex(props.timeline))
const values = computed(() => props.timeline.totals.map((v, i) => hasObservation(props.timeline, i) ? v : null))
const first = computed(() => values.value.findIndex(v => v !== null))
const firstObservation = computed(() => Math.max(0, first.value))
const selected = ref(0)
const view = ref<HighlightView>('trend')
const changeStart = computed(() => view.value === 'month' ? today.value - 1
  : view.value === 'period' && props.timeline.period_start_month ? props.timeline.months.indexOf(props.timeline.period_start_month) : -1)
const month = computed(() => props.timeline.months[selected.value])
const current = computed(() => props.timeline.months[today.value])
const monthlyChange = computed(() => values.value[today.value] != null && values.value[today.value - 1] != null
  ? props.timeline.monthly_delta_abs : null)

watch(() => props.timeline, () => {
  view.value = 'trend'
  selected.value = Math.max(today.value, firstObservation.value)
}, { immediate: true })

function pick(index: number) {
  selected.value = Math.max(firstObservation.value, Math.min(index, values.value.length - 1))
  const line = chart.value?.chart
  if (!line) return
  const i = selected.value
  line.setActiveElements(values.value[i] == null ? [] : [{ datasetIndex: 0, index: i }])
  line.draw()
}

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
    ...({
      onHover: (_event, hits) => {
        if (hits.length) selected.value = hits[0].index
      },
      onClick: (_event, hits) => {
        const month = hits.length && props.timeline.months[hits[0].index]
        if (month) emit('open', month)
      },
    }),
    plugins: {
      legend: { display: false },
      tooltip: {
        ...buildTooltipDefaults(t),
        callbacks: {
          title: monthTooltipTitle,
          label: (ctx: TooltipItem<'line'>) => ` ${eurFmt.format((ctx.parsed as { y: number }).y)}`,
        },
      },
      datalabels: { display: false },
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
      <Line v-if="first >= 0" ref="chart" :aria-label="$t('netWorthTrendChart')" :data="trendData" :options="trendOptions" />
      <div v-else class="inventory-empty">
        <button type="button" class="wt-link-button" @click="emit('open', current)">{{ $t('recordBalances') }}</button>
      </div>
    </div>
    <div v-if="changeStart < 0 && first >= 0 && month" class="inspect-controls" role="group" :aria-label="$t('inspectABalanceMonth')"
      @keydown.left.prevent="pick(selected - 1)" @keydown.right.prevent="pick(selected + 1)"
      @keydown.home.prevent="pick(firstObservation)" @keydown.end.prevent="pick(values.length - 1)">
      <div class="inspect-month">
        <button type="button" :aria-label="$t('previousBalanceMonth')" :disabled="selected <= firstObservation" @click="pick(selected - 1)"><ChevronLeft /></button>
        <span>{{ formatMonth(month, 'short') }}</span>
        <button type="button" :aria-label="$t('nextBalanceMonth')" :disabled="selected >= values.length - 1" @click="pick(selected + 1)"><ChevronRight /></button>
      </div>
      <output>
        <span class="sr-only">{{ formatMonth(month) }}</span>
        <span v-if="selected > today" class="future">{{ $t('future') }}</span>
        {{ values[selected] == null ? $t('noEntries') : formatEur(values[selected]) }}
      </output>
      <button type="button" class="open-month" :aria-label="$t('openBalancesFor') + ' ' + formatMonth(month)" @click="emit('open', month)">
        {{ $t('balances') }} <ArrowUpRight />
      </button>
    </div>
  </ChartCard>
</template>

<style scoped>
.as-of { color: var(--wt-text-muted); font-size: .82rem; }
.wealth-trend :deep(.summary-metrics) { margin-bottom: 1.1rem; }
.wealth-trend.wt-chart-card:not(.wt-chart-fullscreen) .wt-chart-plot { height: clamp(14rem,36vh,21rem); }
.wealth-trend .wt-chart-plot { min-height: 11rem; }
.inspect-controls,.inspect-month { display: flex; align-items: center; }
.inspect-controls { margin-top: .9rem; padding-top: .65rem; border-top: 1px solid var(--wt-surface-border); gap: .45rem .85rem; flex-wrap: wrap; font-size: .875rem; }
.inspect-month { gap: .25rem; }
.inspect-month span { min-width: 4.65rem; text-align: center; font-weight: 500; }
.inspect-controls button { border-radius: .6rem; color: var(--wt-accent); min-height: 2.45rem; min-width: 2.45rem; display: inline-flex; align-items: center; justify-content: center; }
.inspect-month button { background: var(--wt-hover); }
.inspect-controls button:disabled { opacity: .4; }
.inspect-controls button:hover:enabled { background: var(--wt-selected); }
.inspect-controls svg { width: 1.08rem; height: 1.08rem; }
.open-month { gap: .3rem; padding-inline: .5rem; margin-left: auto; font-weight: 600; }
.inspect-controls output { font-weight: 600; font-variant-numeric: tabular-nums; }
.future { font-size: .8rem; color: var(--wt-text-muted); font-weight: 500; margin-right: .25rem; }
@media (max-width: 640px) {
  .wealth-trend.wt-chart-card:not(.wt-chart-fullscreen) .wt-chart-plot { height: clamp(10rem,23vh,14rem); }
  .inspect-controls { font-size: .82rem; gap: .4rem; }
  .inspect-controls output { order: 1; width: 100%; padding-inline: .5rem; }
  .open-month { padding-inline: .25rem; }
}
</style>
