<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import { tr } from '../../i18n'
import { currentMonth } from '../../utils/budget'
import { formatEur, formatMonth } from '../../utils/format'
import { formatWholeEur } from '../../utils/formatters'
import ChartLabel from '../ChartLabel.vue'
import { useChartPointer } from '../chartPointer'
import { useSize } from '../size'
import { chartEdge, coverAt, monthLabels, wideChart, yearLabels, type Cover, type Tone } from './wide'

const props = defineProps<{
  label: string
  months: string[]
  values: (number | null)[]
  against?: { name: string; tone: Tone; values: (number | null)[] }[]
  name?: string
  tone?: Tone
  today: number
  joined?: boolean
  bridged?: boolean
  fromZero?: boolean
  known?: { last: number; now: number }
  marked?: number
  tint?: [number, number]
  split?: { name: string; values: (number | null)[] }[]
  years?: string[]
  covers?: Cover[]
  onOpen?: (month: string) => void
}>()
const year = defineModel<string>('year')
const gradient = 'wide-' + useId()
const plot = ref<HTMLElement>()
const size = useSize(plot)
const chart = computed(() => wideChart({ ...props, against: props.against?.map(({ values }) => values), joined: props.joined !== false, ...size.value, edge: chartEdge(size.value.width) }))
const stops = computed(() => props.months.map((_, i) => i).filter(i => !props.bridged || props.values[i] !== null))
const { focus, near, down, drag, leave, onLabel } = useChartPointer(plot, () => chart.value ? stops.value.map(i => chart.value!.points[i]) : [])
const byYear = computed(() => !!props.years || props.months.length > 48)
const labels = computed(() => !chart.value ? [] : byYear.value ? yearLabels(chart.value, props.months, year.value, props.years) : monthLabels(chart.value, props.today))
const opens = computed(() => !byYear.value && !!props.onOpen)
const half = (label: string) => label.length * 3.9 * size.value.text
const reach = (label: string) => Math.max(22, half(label) + 8 * size.value.text)
const pickable = (label: { year?: string }) => !!label.year && !!props.years?.includes(label.year)
const lines = computed(() => {
  if (!chart.value) return []
  const { points, parts, single, against } = chart.value
  return [{ tone: props.tone ?? 'main', points, parts, single }, ...against.map((other, i) => ({ tone: props.against![i].tone, ...other }))].map(({ tone, points, parts, single }) => ({
    tone, parts,
    dot: points[focus.value ?? props.marked ?? props.today],
    alone: points.filter(({ index, value }) =>
      single.includes(index) || (props.bridged && value !== null && (points[index - 1]?.value ?? points[index + 1]?.value ?? null) === null)),
  }))
})
const selected = computed(() => {
  if (focus.value === undefined || !chart.value) return
  const { points, against } = chart.value
  const { month, index, x } = points[focus.value]
  const heights = [points, ...against.map(({ points }) => points)].map(points => points[focus.value!]).filter(({ value }) => value !== null).map(({ y }) => y)
  return { month, index, x, y: heights.length ? Math.min(...heights) : undefined }
})
const border = computed(() => props.today < props.months.length - 1 && props.months[props.today] <= currentMonth() ? chart.value?.points[props.today] : undefined)
const borderTop = computed(() => border.value ? Math.max(coverAt(border.value.x, props.covers), coverAt(border.value.x + 60, props.covers)) : 0)
const band = computed(() => {
  if (!chart.value || !props.tint) return
  const { points } = chart.value
  const from = points[Math.max(0, props.tint[0] - 1)].x
  const to = points[props.tint[1]].x
  const top = Math.max(coverAt(from, props.covers), coverAt(to, props.covers))
  return { x: from, top: top && top + 6, width: Math.max(0, to - from) }
})
const money = (value: number, index: number) => props.known && index > props.known.now ? formatWholeEur(value) : formatEur(value)
const amount = (index: number, values = props.values) => {
  const value = values[index] ?? null
  if (value === null) return tr('noData')
  return props.known && index > props.known.last && index <= props.known.now ? tr('noEntry') : money(value, index)
}
const each = (index: number) => !props.against?.length ? [] : [{ name: props.name, tone: props.tone ?? 'main', values: props.values }, ...props.against].map(({ name, tone, values }) => ({ name, tone, amount: amount(index, values) }))
const spoken = (index: number) => props.against?.length ? each(index).map(({ name, amount }) => name + ' ' + amount).join(', ') : amount(index)
const shares = computed(() => !selected.value || (props.split?.length ?? 0) < 2 ? [] : props.split!
  .map(({ name, values }) => ({ name, value: values[selected.value!.index] ?? 0 }))
  .filter(({ value }) => value)
  .sort((a, b) => b.value - a.value))
const popup = computed(() => {
  if (!selected.value || !chart.value) return
  const { width, height, text } = chart.value
  const { x, y } = selected.value
  const kinds = props.against?.length ? props.against.length + 1 : 0
  const paired = !!kinds && !!props.covers
  const tall = (kinds ? 33 + Math.ceil(paired ? kinds / 2 : kinds) * 21 : 56 + shares.value.length * 18) * text
  const wide = (paired ? 480 : kinds || shares.value.length ? 320 : 160) * text
  const from = x * (1 - wide / width)
  const covered = coverAt(from, props.covers, from + wide)
  const ceiling = covered && covered + 8
  const under = y !== undefined && y - ceiling < Math.min(tall + 8 * text, height - y)
  return { at: { x, y: y ?? height / 2 }, width, height, ceiling, paired, under }
})
const told = computed(() => focus.value ?? props.marked ?? Math.max(0, props.today))

function move(step: number) {
  focus.value = (step > 0 ? stops.value.find(i => i > told.value) : stops.value.filter(i => i < told.value).pop()) ?? told.value
}
function click(event: MouseEvent) {
  if (onLabel(event)) return open()
  near(event)
  choose()
}
function open() {
  if (selected.value) props.onOpen?.(selected.value.month)
}
function choose() {
  const chosen = props.months[told.value].slice(0, 4)
  if (props.tint && props.years?.includes(chosen)) year.value = chosen
}
watch(() => props.months.join(), () => { focus.value = undefined })
</script>

<template>
  <div class="wide-chart">
    <div ref="plot" class="wide-plot" role="slider" tabindex="0" :aria-label="label" aria-valuemin="1" :aria-valuemax="months.length" :aria-valuenow="told + 1"
      :aria-valuetext="formatMonth(months[told]) + ' ' + spoken(told)"
      @pointerdown="down" @pointermove="drag" @pointerleave="leave" @pointercancel="focus = undefined" @blur="focus = undefined" @click="click"
      @keydown.left.prevent="move(-1)" @keydown.right.prevent="move(1)" @keydown.up.prevent="move(1)" @keydown.down.prevent="move(-1)"
      @keydown.home.prevent="focus = stops[0]" @keydown.end.prevent="focus = stops[stops.length - 1]" @keydown.esc="focus = undefined" @keydown.enter="tint ? choose() : open()">
      <template v-if="chart">
        <svg class="house-trace" :viewBox="`0 0 ${chart.width} ${chart.height}`" aria-hidden="true">
          <defs>
            <linearGradient v-for="line of lines" :id="gradient + line.tone" :key="line.tone" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" :y2="chart.height">
              <stop offset="0%" :stop-color="`var(--field-${line.tone})`" />
              <stop offset="100%" stop-color="var(--field)" />
            </linearGradient>
          </defs>
          <template v-for="line of lines" :key="line.tone">
            <path v-for="part of line.parts" :key="part.land" :d="part.land" :fill="`url(#${gradient}${line.tone})`" :opacity="part.next ? .6 : 1" />
          </template>
          <template v-if="band">
            <clipPath :id="gradient + 'band'"><rect :x="band.x" y="0" :width="band.width" :height="chart.height" /></clipPath>
            <rect class="wide-band" :x="band.x" :y="band.top" :width="band.width" :height="Math.max(0, chart.height - band.top)" />
            <g :clip-path="`url(#${gradient}band)`"><path v-for="part of chart.parts" :key="part.land" class="wide-marked" :d="part.land" /></g>
          </template>
          <template v-for="line of lines" :key="line.tone">
            <path v-for="part of line.parts" :key="part.land" :d="part.line" fill="none" :stroke="`var(--chart-${line.tone})`" stroke-width="3" :stroke-dasharray="part.next ? '7 6' : undefined" />
          </template>
          <line v-if="border" class="wide-today" :x1="border.x" :x2="border.x" :y1="borderTop + 6" :y2="chart.height" />
        </svg>
        <span v-for="tick in chart.ticks" :key="tick.y" class="wide-tick" :class="{ right: chart.onRight }" :style="{ top: tick.y + 'px', left: chart.axis + 'px' }">{{ tick.value }}</span>
        <span v-if="border" class="wide-now" :class="{ before: border.x > chart.width - 90 * chart.text }" :style="{ left: border.x + 'px', top: borderTop + 'px' }">{{ $t('todayLabel') }}</span>
        <i v-if="selected" class="wide-guide" :style="{ left: selected.x + 'px', top: (selected.y ?? coverAt(selected.x, covers)) + 'px' }" />
        <template v-for="line of lines" :key="line.tone">
          <i v-for="point in line.alone" :key="point.index" class="wide-alone" :class="line.tone" :style="{ left: point.x + 'px', top: point.y + 'px' }" />
          <i v-if="line.dot && line.dot.value !== null" class="wide-point" :class="line.tone" :style="{ left: line.dot.x + 'px', top: line.dot.y + 'px' }" />
        </template>
        <ChartLabel v-if="selected && popup" :month="selected.month" :amount="against?.length ? undefined : amount(selected.index)" v-bind="popup" :opens="!!onOpen">
          <span v-for="line in each(selected.index)" :key="line.tone" class="wide-each"><i :class="line.tone" />{{ line.name }} <b>{{ line.amount }}</b></span>
          <span v-for="share in shares" :key="share.name" class="wide-share"><span>{{ share.name }}</span> {{ money(share.value, selected.index) }}</span>
        </ChartLabel>
      </template>
    </div>
    <div class="wide-axis" :class="{ picks: years || opens }" :role="years ? 'group' : undefined" :aria-label="years ? $t('pickAYear') : undefined">
      <template v-for="mark in labels" :key="'month' in mark ? mark.month : mark.year">
        <button v-if="'year' in mark && pickable(mark)" type="button" :aria-pressed="mark.year === year" :aria-label="mark.year" :style="{ left: mark.x + 'px', '--room': mark.wide + 'px' }" @click="year = mark.year"><b>{{ mark.label }}</b></button>
        <button v-else-if="'month' in mark && opens" type="button" :aria-label="formatMonth(mark.month)" :style="{ left: Math.min(mark.x, chart!.width - reach(mark.label)) + 'px', '--room': reach(mark.label) * 2 + 'px' }" @click="onOpen?.(mark.month)"><b>{{ mark.label }}</b></button>
        <span v-else :style="{ left: ('year' in mark ? mark.x : Math.min(mark.x, chart!.width - half(mark.label))) + 'px' }">{{ mark.label }}</span>
      </template>
    </div>
  </div>
</template>

<style scoped>
.wide-chart { --field-main: var(--field-top); --field-out: color-mix(in srgb, var(--chart-out) 42%, var(--field)); --field-fund: color-mix(in srgb, var(--chart-fund) 42%, var(--field)); --field-blue: color-mix(in srgb, var(--chart-blue) 42%, var(--field)); margin-bottom: -1px; font-size: .76rem; color: var(--wt-text-muted); font-variant-numeric: tabular-nums; }
.wide-plot { position: relative; height: var(--chart-height); cursor: pointer; touch-action: pan-y pinch-zoom; }
.wide-plot:focus-visible { outline: 2px solid var(--wt-accent); outline-offset: -3px; }
.wide-plot svg { position: absolute; inset: 0; width: 100%; height: 100%; }
.wide-band { fill: var(--wt-text); opacity: .045; }
.wide-marked { fill: var(--chart-main); opacity: .24; }
.wide-today { stroke: var(--wt-text-muted); stroke-dasharray: 3 4; opacity: .7; }
.wide-plot > :is(i, span) { position: absolute; pointer-events: none; white-space: nowrap; }
.wide-tick { translate: -100% -50%; }
.wide-tick.right { translate: 0 -50%; }
.wide-now { padding-inline: .5rem; font-weight: 600; }
.wide-now.before { translate: -100%; }
.wide-point { width: .95rem; height: .95rem; background: var(--chart-main); border: 3px solid var(--wt-bg); border-radius: 50%; translate: -50% -50%; }
.wide-alone { width: .5rem; height: .5rem; background: var(--chart-main); border-radius: 50%; translate: -50% -50%; }
.wide-guide { bottom: 0; border-left: 1.5px dashed var(--wt-text-muted); translate: -50%; opacity: .7; }
.wide-each { display: flex; align-items: center; gap: .45rem; font-size: .82rem; line-height: 1.6; }
.wide-each i { width: .55rem; height: .55rem; border-radius: 50%; background: var(--chart-main); }
:is(.wide-point, .wide-alone, .wide-each i).out { background: var(--chart-out); }
:is(.wide-point, .wide-alone, .wide-each i).fund { background: var(--chart-fund); }
:is(.wide-point, .wide-alone, .wide-each i).blue { background: var(--chart-blue); }
.wide-each b { margin-left: auto; padding-left: .8rem; font-weight: 680; }
.wide-share { display: flex; justify-content: space-between; gap: 1rem; max-width: min(18rem, 70vw); }
.wide-share > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.wide-axis { position: relative; height: 2.45rem; background: var(--field); font-weight: 560; }
.wide-axis > * { position: absolute; translate: -50%; white-space: nowrap; }
.wide-axis > span { top: .65rem; }
.wide-axis.picks { height: 2.9rem; }
.wide-axis.picks > span { top: 1.375rem; translate: -50% -50%; opacity: .7; }
.picks > button { top: 0; display: grid; place-items: center; width: var(--room); height: 2.75rem; }
.picks b { padding: .3rem .5rem; border-radius: .6rem; font-weight: 600; }
.picks button:hover b { color: var(--wt-accent); background: color-mix(in srgb, var(--wt-accent) 12%, transparent); }
.picks button[aria-pressed=true] b { background: var(--wt-surface); color: var(--wt-text); font-weight: 680; }
@media (max-width: 640px) {
  .wide-chart { font-size: .7rem; }
  .picks b { padding: .3rem .28rem; }
}
</style>
