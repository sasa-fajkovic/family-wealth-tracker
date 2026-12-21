<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import { formatMonth } from '../../utils/format'
import { formatAxisValue } from '../../utils/formatters'
import { amount, type ChartStyle, type Line } from './model'

const props = withDefaults(defineProps<{
  months: string[]
  lines: Line[]
  boundary?: number
  target?: number
  mode?: ChartStyle
  label: string
  highlight?: number
}>(), { mode: 'area', target: undefined, highlight: undefined, boundary: undefined })
const emit = defineEmits<{ select: [index: number] }>()
const id = useId()
const focus = ref<number>()
const width = 1000
const height = 280
const bars = computed(() => props.mode === 'bar')
const step = computed(() => width / Math.max(1, props.months.length - (bars.value ? 0 : 1)))
const x = (index: number) => props.months.length === 1 ? width / 2 : (index + (bars.value ? .5 : 0)) * step.value
const ratio = (index: number) => 100 * x(index) / width + '%'
const axis = computed(() => {
  const values = props.lines.flatMap(s => s.values.filter(v => v !== null))
  if (bars.value) values.push(0)
  if (props.target != null) values.push(props.target)
  const low = values.length ? Math.min(...values) : 0
  const high = values.length ? Math.max(...values) : 1
  const rough = (high - low || Math.abs(high) || 4) / 4
  const power = 10 ** Math.floor(Math.log10(rough))
  const increment = ([1, 2, 2.5, 5, 10].find(v => v * power >= rough) ?? 10) * power
  const bottom = Math.floor(low / increment) * increment - (low === high ? increment * 2 : 0)
  const top = Math.ceil(high / increment) * increment + (low === high ? increment * 2 : 0)
  const ticks = Array.from({ length: Math.round((top - bottom) / increment) + 1 }, (_, i) => bottom + i * increment)
  return { bottom, top, ticks, increment }
})
function y(value: number) {
  const { top, bottom } = axis.value
  return (top - value) * height / (top - bottom)
}
const tickLabels = computed(() => {
  const months = props.months
  const count = Math.min(months.length, 5)
  return Array.from({ length: count }, (_, n) => {
    const index = Math.round(n * (months.length - 1) / Math.max(1, count - 1))
    return { index, label: formatMonth(months[index], 'short') }
  })
})
const chart = computed(() => props.lines.map((line, seriesIndex) => {
  const parts: { path: string; fill: string; past: boolean; dot?: { x: number; y: number } }[] = []
  const columns: { x: number; y: number; height: number; width: number }[] = []
  let points: { x: number; y: number; i: number }[] = []
  function flush() {
    if (!points.length) return
    const first = points[0]
    const last = points[points.length - 1]
    const path = points.map((p, index) => (index ? 'L' : 'M') + p.x + ',' + p.y).join(' ')
    const fill = path + ' V' + height + ' H' + first.x + 'Z'
    const past = props.boundary != null && last.i <= props.boundary
    parts.push({ path, fill, past, dot: points.length === 1 ? first : undefined })
    points = []
  }
  line.values.forEach((value, i) => {
    if (value === null) {
      flush()
      return
    }
    const point = { x: x(i), y: y(value), i }
    if (bars.value) {
      const w = step.value * .82 / props.lines.length
      columns.push({ x: point.x - step.value * .41 + w * seriesIndex, y: Math.min(y(0), point.y), height: Math.abs(y(0) - point.y), width: w })
      return
    }
    points.push(point)
    if (i === props.boundary) {
      flush()
      if (line.bridge !== false && line.values[i + 1] != null) points.push(point)
    }
  })
  flush()
  return { ...line, gradient: id + '-' + seriesIndex, parts, columns }
}))
const index = computed(() => focus.value ?? props.highlight ?? props.months.length - 1)
const description = computed(() => [formatMonth(props.months[index.value]), ...props.lines.map(s => s.name + ' ' + amount(s.values[index.value]))].join(', '))
const active = computed(() => focus.value !== undefined)
function hover(event: PointerEvent) {
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  const fraction = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width))
  focus.value = Math.min(props.months.length - 1, bars.value ? Math.floor(fraction * props.months.length) : Math.round(fraction * (props.months.length - 1)))
}
function move(delta: number) {
  focus.value = Math.max(0, Math.min(props.months.length - 1, index.value + delta))
}
watch(() => props.months, () => { focus.value = undefined })
</script>

<template>
  <div v-if="months.length" class="forecast-chart">
    <div class="forecast-plot" role="slider" tabindex="0" aria-valuemin="0" :aria-valuemax="months.length - 1"
      :aria-label="label" :aria-valuenow="index" :aria-valuetext="description"
      @pointermove="hover" @pointerdown="hover" @pointerleave="focus = undefined" @focus="focus ??= index" @blur="focus = undefined"
      @keydown.left.prevent="move(-1)" @keydown.right.prevent="move(1)" @keydown.up.prevent="move(1)" @keydown.down.prevent="move(-1)"
      @keydown.home.prevent="focus = 0" @keydown.end.prevent="focus = months.length - 1" @keydown.esc="focus = undefined"
      @keydown.enter="emit('select', index)" @click="emit('select', index)">
      <span v-for="tick in axis.ticks" :key="tick" class="fc-tick" :style="{ top: y(tick) / height * 100 + '%' }">{{ formatAxisValue(tick, axis.increment) }} €</span>
      <svg :viewBox="'0 0 ' + width + ' ' + height" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient v-for="s in chart" :id="s.gradient" :key="s.gradient" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" :stop-color="s.color" stop-opacity=".29" />
            <stop offset="1" :stop-color="s.color" stop-opacity=".01" />
          </linearGradient>
        </defs>
        <line v-for="tick in axis.ticks" :key="tick" x1="0" :x2="width" :y1="y(tick)" :y2="y(tick)" stroke="var(--wt-surface-border)" stroke-dasharray="4,4" vector-effect="non-scaling-stroke" />
        <line v-if="target != null" x1="0" :x2="width" :y1="y(target)" :y2="y(target)" stroke="var(--goal-line, var(--chart-gold))" stroke-width="2" stroke-dasharray="6,5" vector-effect="non-scaling-stroke" />
        <line v-if="boundary != null" :x1="x(boundary)" :x2="x(boundary)" y1="0" :y2="height" stroke="var(--wt-text-muted)" stroke-dasharray="3,5" vector-effect="non-scaling-stroke" />
        <g :key="mode" :class="bars ? 'house-bars' : 'house-trace'" :style="bars ? { transformOrigin: '0 ' + y(0) / height * 100 + '%' } : undefined">
          <g v-for="series in chart" :key="series.gradient">
            <template v-for="(part, j) in series.parts" :key="j">
              <path v-if="mode === 'area'" :d="part.fill" :fill="'url(#' + series.gradient + ')'" :opacity="part.past ? .45 : 1" />
              <path :d="part.path" fill="none" :stroke="series.color" :stroke-width="part.past ? 2 : 2.8" stroke-linejoin="round" stroke-linecap="round"
                :stroke-dasharray="part.past ? '3,4' : undefined" vector-effect="non-scaling-stroke" />
              <circle v-if="part.dot" :cx="part.dot.x" :cy="part.dot.y" r="3" :fill="series.color" />
            </template>
            <rect v-for="bar in series.columns" :key="bar.x" v-bind="bar" :fill="series.color" :rx="Math.min(3, bar.width / 3)" />
          </g>
        </g>
      </svg>
      <span v-for="t in tickLabels" :key="t.index" class="fc-date" :style="{ left: ratio(t.index), transform: 'translateX(-' + ratio(t.index) + ')' }">{{ t.label }}</span>
      <span v-if="active || highlight != null" class="fc-cursor" :style="{ left: ratio(index) }">
        <template v-for="line in lines" :key="line.name">
          <i v-if="line.values[index] != null" :style="{ top: y(line.values[index]!) / height * 100 + '%', background: line.color }" />
        </template>
      </span>
      <div v-if="active" class="fc-tooltip" :style="{ left: ratio(index), transform: 'translateX(-' + ratio(index) + ')' }">
        <strong>{{ formatMonth(months[index]) }}</strong>
        <span v-for="line in lines" :key="line.name"><i :style="{ background: line.color }" />{{ line.name }} <b>{{ amount(line.values[index]) }}</b></span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.forecast-chart { container-type: inline-size; padding-block: .9rem 2rem; }
.forecast-plot { height: var(--forecast-height, clamp(12rem, 27dvh, 18rem)); margin: 0 .45rem 0 4.65rem; position: relative; font-size: .73rem; font-variant-numeric: tabular-nums; color: var(--wt-text-muted); cursor: crosshair; }
.forecast-plot svg { width: 100%; height: 100%; overflow: visible; }
.forecast-plot:focus-visible { outline: 2px solid var(--wt-action); outline-offset: .4rem; }
.forecast-plot:focus .house-trace { animation: none; }
.fc-tick, .fc-date, .fc-cursor, .fc-tooltip { position: absolute; pointer-events: none; white-space: nowrap; }
.fc-tick { transform: translateY(-50%); right: calc(100% + .68rem); }
.fc-date { top: calc(100% + .62rem); }
.fc-cursor { top: 0; bottom: 0; border-left: 1px dashed var(--wt-text-muted); }
.fc-cursor i { position: absolute; width: .88rem; height: .88rem; border: 2px solid var(--wt-surface); border-radius: 50%; transform: translate(-50%, -50%); }
.fc-tooltip { background: var(--wt-surface); border-radius: .75rem; border: 1px solid var(--wt-surface-border); color: var(--wt-text); top: 7%; padding: .65rem .82rem; display: grid; gap: .32rem; box-shadow: 0 .5rem 1.8rem rgb(0 0 0 / .12); z-index: 1; font-size: .79rem; }
.fc-tooltip span { display: flex; align-items: center; gap: .38rem; }
.fc-tooltip b { margin-left: auto; padding-left: .5rem; }
.fc-tooltip i { width: .56rem; height: .56rem; border-radius: 50%; }
@container (max-width: 32rem) {
  .forecast-plot { margin-left: 3.8rem; font-size: .65rem; }
  .fc-tick { right: calc(100% + .38rem); }
  .fc-date:nth-child(even of .fc-date) { display: none; }
  .fc-tooltip { padding: .42rem .56rem; font-size: .73rem; max-width: 100%; white-space: normal; overflow-wrap: anywhere; }
  .fc-tooltip i { flex: none; }
  .fc-tooltip span { flex-wrap: wrap; row-gap: 0; }
  .fc-tooltip b { padding-left: 0; white-space: nowrap; }
}
@container (max-width: 19rem) {
  .fc-tooltip span { display: grid; grid-template-columns: auto 1fr; }
  .fc-tooltip b { grid-column: 2; margin-left: 0; }
  .fc-tooltip { top: 0; padding-block: .3rem; gap: .23rem; }
}
</style>
