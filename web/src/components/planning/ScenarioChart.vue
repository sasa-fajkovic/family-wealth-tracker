<script setup lang="ts">
import { tr } from '../../i18n'
import { computed, ref } from 'vue'
import { ChartSpline, ChevronRight, Wallet } from '@lucide/vue'
import ForecastChart from '../../design/projections/ForecastChart.vue'
import { formatMonth, formatEur } from '../../utils/format'
import type { Simulation } from '../../types/planning'

const props = defineProps<{ result: Simulation; index: number }>()
const emit = defineEmits<{ select: [index: number] }>()
const choices = [
  { key: 'net_worth_cents', name: tr('netWorthLabel'), icon: ChartSpline, color: 'var(--chart-main, var(--wt-action))' },
  { key: 'cash_cents', name: tr('cashLabel'), icon: Wallet, color: 'var(--chart-in, var(--wt-positive))' },
] as const
const metric = ref<typeof choices[number]>(choices[0])
const rows = computed(() => [props.result.opening, ...props.result.months])
const dates = computed(() => [props.result.as_of, ...props.result.months.map(m => m.month)])
const hasOpening = computed(() => props.result.recorded.some(entry => entry.amount_cents !== null))
const series = computed(() => [{
  name: metric.value.name, color: metric.value.color,
  values: rows.value.map(row => row[metric.value.key] / 100),
}])
const end = computed(() => rows.value[rows.value.length - 1])
const lowest = computed(() => {
  const values = props.result.months.map(m => m.cash_cents)
  return values.indexOf(Math.min(...values)) + 1
})
const money = (cents: number) => formatEur(cents / 100)
const short = (month: string) => formatMonth(month, 'short')
function goToLow() {
  metric.value = choices[1]
  emit('select', lowest.value)
}
</script>

<template>
  <div class="wt-card simulation">
    <div class="projection-at-end">
      <h3>{{ $t('projectedBalances') }}</h3>
      <span>{{ short(result.as_of) }} – {{ short(dates[dates.length - 1]) }}</span>
    </div>
    <div class="outcomes">
      <button v-for="choice in choices" :key="choice.key" type="button" :aria-pressed="choice.key === metric.key"
        :style="{ '--series': choice.color }" @click="metric = choice">
        <span><component :is="choice.icon" :size="16" />{{ choice.name }}</span>
        <strong>{{ money(end[choice.key]) }}</strong>
        <small>{{ $t('in') }} {{ short(dates[dates.length - 1]) }}</small>
      </button>
    </div>
    <ForecastChart :key="metric.key" :months="dates" :lines="series" :highlight="index"
      :label="$t('projected') + ' ' + metric.name.toLowerCase() + ' ' + $t('byMonth')" @select="emit('select', $event)" />
    <div class="landmarks">
      <button type="button" @click="emit('select', 0)">
        <span>{{ $t('recordedOpening') }} {{ short(result.as_of) }}</span>
        <strong>{{ hasOpening ? money(result.opening[metric.key]) : $t('noRecordedBalance') }}<ChevronRight :size="15" /></strong>
      </button>
      <button type="button" @click="goToLow">
        <span>{{ $t('lowestCash') }} {{ short(dates[lowest]) }}</span>
        <strong :class="{ shortfall: rows[lowest].cash_cents < 0 }">{{ money(rows[lowest].cash_cents) }}<ChevronRight :size="15" /></strong>
      </button>
    </div>
  </div>
</template>

<style scoped>
.simulation { padding: clamp(.8rem, 2vw, 1.15rem); container-type: inline-size; font-variant-numeric: tabular-nums; --forecast-height: clamp(11rem, 25dvh, 17rem); }
.projection-at-end { display: flex; justify-content: space-between; gap: .3rem; align-items: baseline; flex-wrap: wrap; margin-bottom: .8rem; }
h3 { font-weight: 600; }
.projection-at-end span, small, .landmarks span { color: var(--wt-text-muted); font-size: .79rem; }
.outcomes, .landmarks { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: .6rem; }
button { min-width: 0; text-align: left; overflow-wrap: anywhere; border-radius: .75rem; }
button:focus-visible { outline: 2px solid var(--wt-accent); outline-offset: 2px; }
@media (max-width: 640px) {
  .simulation { --forecast-height: 11rem; }
}
.outcomes { margin-bottom: .5rem; }
.outcomes button { padding: .7rem .85rem; background: color-mix(in srgb, var(--wt-text-muted) 6%, transparent); border: 1px solid transparent; }
.outcomes button[aria-pressed=true], .outcomes button:hover { background: color-mix(in srgb, var(--series) 10%, transparent); }
.outcomes button[aria-pressed=true] { border-color: color-mix(in srgb, var(--series) 50%, transparent); }
.outcomes span, .landmarks strong { display: flex; align-items: center; gap: .32rem; font-size: .86rem; font-weight: 600; }
.outcomes span { color: var(--wt-accent); }
.outcomes button:last-child span { color: var(--wt-positive); }
.outcomes strong { display: block; margin-top: .25rem; font-size: clamp(1.05rem, 4.7cqw, 1.56rem); font-weight: 700; letter-spacing: -.035em; }
.landmarks { margin-top: .75rem; padding-top: .6rem; border-top: 1px solid var(--wt-surface-border); }
.landmarks button { display: grid; align-content: start; gap: .15rem; padding: .45rem .6rem; }
.landmarks button:hover { background: var(--wt-hover); }
.landmarks strong { color: var(--wt-accent); }
.landmarks strong.shortfall { color: var(--wt-danger, #c2413b); }
.landmarks svg { flex: none; }
@container (max-width: 29rem) {
  .outcomes { gap: .35rem; }
  .outcomes button { padding: .55rem; }
  .outcomes strong { font-size: clamp(.95rem, 4.3cqw, 1.15rem); }
  .landmarks { grid-template-columns: minmax(0,1fr); gap: .1rem; }
  .landmarks button { display: flex; align-items: center; justify-content: space-between; gap: .4rem; flex-wrap: wrap; padding: .4rem 0; }
}
@container (max-width: 20rem) {
  .outcomes { grid-template-columns: minmax(0,1fr); }
  .outcomes button { display: grid; grid-template-columns: auto minmax(0,1fr); gap: .1rem .3rem; }
  .outcomes strong { text-align: right; align-self: center; grid-row: 1/3; grid-column: 2; margin: 0; }
  .outcomes span { font-size: .78rem; }
}
</style>
