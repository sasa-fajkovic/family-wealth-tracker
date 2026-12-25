<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import { tr } from '../../i18n'
import { formatEur, formatMonth } from '../../utils/format'
import { formatWholeEur } from '../../utils/formatters'
import { useSize } from '../size'
import { chartEdge, monthLabels, wideChart, yearLabels } from './wide'

const props = defineProps<{
  label: string
  months: string[]
  values: (number | null)[]
  today: number
  joined?: boolean
  bridged?: boolean
  fromZero?: boolean
  marked?: number
  tint?: [number, number]
  split?: { name: string; values: (number | null)[] }[]
  years?: string[]
}>()
const year = defineModel<string>('year')
const gradient = 'wide-' + useId()
const focus = ref<number>()
const plot = ref<HTMLElement>()
const size = useSize(plot)
const chart = computed(() => wideChart({ ...props, joined: props.joined !== false, ...size.value, edge: chartEdge(size.value.width) }))
const byYear = computed(() => !!props.years || props.months.length > 48)
const labels = computed(() => !chart.value ? [] : byYear.value ? yearLabels(chart.value, props.months, year.value) : monthLabels(chart.value, props.today))
const pickable = (label: { year?: string }) => !!label.year && !!props.years?.includes(label.year)
const dot = computed(() => chart.value?.points[focus.value ?? props.marked ?? props.today])
const selected = computed(() => focus.value === undefined ? undefined : chart.value?.points[focus.value])
const alone = computed(() => chart.value?.points.filter(({ index, value }) =>
  value !== null && (props.bridged || (index > 0 && (index < props.months.length - 1 || index > props.today))) && (props.values[index - 1] ?? props.values[index + 1] ?? null) === null) ?? [])
const border = computed(() => props.today < props.months.length - 1 ? chart.value?.points[props.today] : undefined)
const band = computed(() => {
  if (!chart.value || !props.tint) return
  const { points } = chart.value
  const from = points[Math.max(0, props.tint[0] - 1)].x
  return { x: from, width: points[props.tint[1]].x - from }
})
const money = (value: number, index: number) => index > props.today ? formatWholeEur(value) : formatEur(value)
const amount = (index: number) => {
  const value = props.values[index] ?? null
  return value === null ? tr('noData') : money(value, index)
}
const shares = computed(() => !selected.value || (props.split?.length ?? 0) < 2 ? [] : props.split!
  .map(({ name, values }) => ({ name, value: values[selected.value!.index] ?? 0 }))
  .filter(({ value }) => value)
  .sort((a, b) => b.value - a.value))
const told = computed(() => focus.value ?? props.marked ?? Math.max(0, props.today))
const stops = computed(() => props.months.map((_, i) => i).filter(i => !props.bridged || props.values[i] !== null))

let pressed = 0
function drag(event: PointerEvent) {
  if (event.pointerType !== 'touch' || focus.value !== undefined || Math.abs(event.clientX - pressed) > 8) near(event)
}
function near(event: MouseEvent) {
  if (!chart.value) return
  const x = event.clientX - plot.value!.getBoundingClientRect().left
  const { points } = chart.value
  focus.value = stops.value.reduce((best, i) => Math.abs(points[i].x - x) < Math.abs(points[best].x - x) ? i : best)
}
function leave(event: PointerEvent) {
  if (event.pointerType !== 'touch') focus.value = undefined
}
function move(step: number) {
  focus.value = (step > 0 ? stops.value.find(i => i > told.value) : stops.value.filter(i => i < told.value).pop()) ?? told.value
}
function choose() {
  const chosen = props.months[told.value].slice(0, 4)
  if (props.years?.includes(chosen)) year.value = chosen
}
watch(() => [props.months, props.values], () => { focus.value = undefined })
</script>

<template>
  <div class="wide-chart">
    <div ref="plot" class="wide-plot" role="slider" tabindex="0" :aria-label="label" aria-valuemin="1" :aria-valuemax="months.length" :aria-valuenow="told + 1"
      :aria-valuetext="formatMonth(months[told]) + ' ' + amount(told)"
      @pointerdown="pressed = $event.clientX" @pointermove="drag" @pointerleave="leave" @pointercancel="focus = undefined" @blur="focus = undefined" @click="near($event); choose()"
      @keydown.left.prevent="move(-1)" @keydown.right.prevent="move(1)" @keydown.up.prevent="move(1)" @keydown.down.prevent="move(-1)"
      @keydown.home.prevent="focus = stops[0]" @keydown.end.prevent="focus = stops[stops.length - 1]" @keydown.esc="focus = undefined" @keydown.enter="choose">
      <template v-if="chart">
        <svg class="house-trace" :viewBox="`0 0 ${chart.width} ${chart.height}`" aria-hidden="true">
          <defs>
            <linearGradient :id="gradient" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" :y2="chart.height">
              <stop offset="0%" stop-color="var(--field-top)" />
              <stop offset="100%" stop-color="var(--field)" />
            </linearGradient>
          </defs>
          <path v-for="part of chart.parts" :key="part.land" :d="part.land" :fill="`url(#${gradient})`" :opacity="part.next ? .6 : 1" />
          <template v-if="band">
            <clipPath :id="gradient + 'band'"><rect :x="band.x" y="0" :width="band.width" :height="chart.height" /></clipPath>
            <rect class="wide-band" :x="band.x" y="0" :width="band.width" :height="chart.height" />
            <g :clip-path="`url(#${gradient}band)`"><path v-for="part of chart.parts" :key="part.land" class="wide-marked" :d="part.land" /></g>
          </template>
          <path v-for="part of chart.parts" :key="part.line" :d="part.line" fill="none" stroke="var(--chart-main)" stroke-width="3" :stroke-dasharray="part.next ? '7 6' : undefined" />
          <line v-if="border" class="wide-today" :x1="border.x" :x2="border.x" y1="6" :y2="chart.height" />
        </svg>
        <span v-for="tick in chart.ticks" :key="tick.y" class="wide-tick" :style="{ top: tick.y + 'px', right: `calc(100% - ${chart.left - 12}px)` }">{{ tick.value }}</span>
        <span v-if="border" class="wide-now" :class="{ before: border.x > chart.width - 90 }" :style="{ left: border.x + 'px' }">{{ $t('todayLabel') }}</span>
        <i v-if="selected" class="wide-guide" :style="{ left: selected.x + 'px', top: (selected.value === null ? 0 : selected.y) + 'px' }" />
        <i v-for="point in alone" :key="point.index" class="wide-alone" :style="{ left: point.x + 'px', top: point.y + 'px' }" />
        <i v-if="dot && dot.value !== null" class="wide-point" :style="{ left: dot.x + 'px', top: dot.y + 'px' }" />
        <div v-if="selected" class="wide-hover" :class="{ under: selected.y < 90 + shares.length * 18 && selected.value !== null }" :style="{ left: selected.x + 'px', top: (selected.value === null ? chart.height / 2 : selected.y) + 'px', '--shift': `-${selected.x / chart.width * 100}%` }">
          {{ formatMonth(selected.month) }}<strong>{{ amount(selected.index) }}</strong>
          <span v-for="share in shares" :key="share.name" class="wide-share"><span>{{ share.name }}</span> {{ money(share.value, selected.index) }}</span>
        </div>
      </template>
    </div>
    <div class="wide-axis" :class="{ picks: years }" :role="years ? 'group' : undefined" :aria-label="years ? $t('pickAYear') : undefined">
      <template v-for="mark in labels" :key="'month' in mark ? mark.month : mark.year">
        <button v-if="'year' in mark && pickable(mark)" type="button" :aria-pressed="mark.year === year" :aria-label="mark.year" :style="{ left: mark.x + 'px', '--room': Math.max(25, mark.wide) + 'px' }" @click="year = mark.year"><b>{{ mark.label }}</b></button>
        <span v-else :style="{ left: ('year' in mark ? mark.x : Math.min(mark.x, chart!.width - mark.label.length * 3.9)) + 'px' }">{{ mark.label }}</span>
      </template>
    </div>
  </div>
</template>

<style scoped>
.wide-chart { margin-bottom: -1px; font-size: .76rem; color: var(--wt-text-muted); font-variant-numeric: tabular-nums; }
.wide-plot { position: relative; height: clamp(13rem, 40vh, 24rem); cursor: pointer; touch-action: pan-y pinch-zoom; }
.wide-plot:focus-visible { outline: 2px solid var(--wt-accent); outline-offset: -3px; }
.wide-plot svg { position: absolute; inset: 0; width: 100%; height: 100%; }
.wide-band { fill: var(--wt-text); opacity: .045; }
.wide-marked { fill: var(--chart-main); opacity: .24; }
.wide-today { stroke: var(--wt-text-muted); stroke-dasharray: 3 4; opacity: .7; }
.wide-plot > :is(i, span, .wide-hover) { position: absolute; pointer-events: none; white-space: nowrap; }
.wide-tick { translate: 0 -50%; }
.wide-now { top: 0; padding-inline: .5rem; font-weight: 600; }
.wide-now.before { translate: -100%; }
.wide-point { width: .95rem; height: .95rem; background: var(--chart-main); border: 3px solid var(--wt-bg); border-radius: 50%; translate: -50% -50%; }
.wide-alone { width: .5rem; height: .5rem; background: var(--chart-main); border-radius: 50%; translate: -50% -50%; }
.wide-guide { bottom: 0; border-left: 1.5px dashed var(--wt-text-muted); translate: -50%; opacity: .7; }
.wide-hover { z-index: 1; padding: .5rem .75rem; color: var(--wt-bg); background: var(--wt-text); border-radius: var(--wt-radius); translate: var(--shift) calc(-100% - .9rem); }
.wide-hover.under { translate: var(--shift) .9rem; }
.wide-hover strong { display: block; font-size: .95rem; }
.wide-share { display: flex; justify-content: space-between; gap: 1rem; max-width: min(18rem, 70vw); }
.wide-share > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.wide-axis { position: relative; height: 2.45rem; background: var(--field); font-weight: 560; }
.wide-axis > * { position: absolute; translate: -50%; white-space: nowrap; }
.wide-axis > span { top: .65rem; }
.wide-axis.picks { height: 2.9rem; }
.wide-axis.picks > span { top: 1.375rem; translate: -50% -50%; opacity: .7; }
.picks > button { top: 0; display: grid; place-items: center; width: var(--room); height: 2.75rem; }
.picks b { padding: .3rem .6rem; border-radius: .6rem; font-weight: 600; }
.picks button:hover b { color: var(--wt-accent); background: color-mix(in srgb, var(--wt-accent) 12%, transparent); }
.picks button[aria-pressed=true] b { background: var(--wt-surface); color: var(--wt-text); font-weight: 680; }
@media (max-width: 640px) {
  .wide-chart { font-size: .7rem; }
  .wide-plot { height: 14rem; }
  .picks b { padding: .3rem .28rem; }
}
</style>
