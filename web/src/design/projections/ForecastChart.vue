<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import { formatEur, formatMonth } from '../../utils/format'
import { formatAxisValue } from '../../utils/formatters'
import { smooth } from '../spark'

const props = defineProps<{
  months: string[]
  lines: { name: string; color: string; values: number[] }[]
  label: string
  highlight: number
}>()
const emit = defineEmits<{ select: [index: number] }>()
const id = useId()
const focus = ref<number>()
const width = 1000
const height = 280
const x = (index: number) => props.months.length === 1 ? width / 2 : index * width / (props.months.length - 1)
const ratio = (index: number) => 100 * x(index) / width + '%'
const axis = computed(() => {
  const values = props.lines.flatMap(line => line.values)
  const low = Math.min(...values)
  const high = Math.max(...values)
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
const chart = computed(() => props.lines.map((line, i) => {
  const { path: draw, at } = smooth(line.values.map((value, month) => ({ x: x(month), y: y(value) })), 26)
  const path = draw()
  return { name: line.name, color: line.color, gradient: id + '-' + i, at, path, fill: path + ' V' + height + ' H' + x(0) + 'Z' }
}))
const index = computed(() => focus.value ?? props.highlight)
const description = computed(() => [formatMonth(props.months[index.value]), ...props.lines.map(s => s.name + ' ' + formatEur(s.values[index.value]))].join(', '))
const active = computed(() => focus.value !== undefined)
function hover(event: PointerEvent) {
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  const fraction = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width))
  focus.value = Math.round(fraction * (props.months.length - 1))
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
        <g v-for="line in chart" :key="line.gradient" class="house-trace">
          <path :d="line.fill" :fill="'url(#' + line.gradient + ')'" />
          <path :d="line.path" fill="none" :stroke="line.color" stroke-width="2.8" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke" />
        </g>
      </svg>
      <span v-for="t in tickLabels" :key="t.index" class="fc-date" :style="{ left: ratio(t.index), transform: 'translateX(-' + ratio(t.index) + ')' }">{{ t.label }}</span>
      <span class="fc-cursor" :style="{ left: ratio(index) }">
        <i v-for="line in chart" :key="line.name" :style="{ top: line.at(x(index)) / height * 100 + '%', background: line.color }" />
      </span>
      <div v-if="active" class="fc-tooltip" :style="{ left: ratio(index), transform: 'translateX(-' + ratio(index) + ')' }">
        <strong>{{ formatMonth(months[index]) }}</strong>
        <span v-for="line in lines" :key="line.name"><i :style="{ background: line.color }" />{{ line.name }} <b>{{ formatEur(line.values[index]) }}</b></span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.forecast-chart { container-type: inline-size; padding-block: .9rem 2rem; }
.forecast-plot { height: var(--forecast-height, clamp(12rem, 27dvh, 18rem)); margin: 0 .45rem 0 4.65rem; position: relative; font-size: .73rem; font-variant-numeric: tabular-nums; color: var(--wt-text-muted); cursor: crosshair; }
.forecast-plot svg { width: 100%; height: 100%; overflow: visible; }
.forecast-plot:focus-visible { outline: 2px solid var(--wt-accent); outline-offset: .4rem; }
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
