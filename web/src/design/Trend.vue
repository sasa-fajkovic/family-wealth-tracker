<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import { formatAxisValue } from '../utils/formatters'
import { formatEur, formatMonth } from '../utils/format'

const props = defineProps<{ points: { month: string; value: number | null }[] }>()
const emit = defineEmits<{ open: [month: string] }>()
const gradient = 'fill-' + useId()
const focus = ref<number>()
const size = 660
const base = 190
const plot = ref<HTMLElement>()
const widthPx = ref(320)
watch(plot, (node, _, cleanup) => {
  if (!node) return
  const observer = new ResizeObserver(([entry]) => { widthPx.value = entry.contentRect.width })
  observer.observe(node)
  cleanup(() => observer.disconnect())
})
const chart = computed(() => {
  const values = props.points.flatMap(point => point.value === null ? [] : [point.value])
  if (!values.length) return null
  const max = Math.max(...values, -Infinity)
  const min = Math.min(...values, Infinity)
  const increment = ((max - min) || Math.max(Math.abs(min) * .1, 100)) / 4
  const step = Math.pow(10, Math.floor(Math.log10(increment)))
  const gap = Math.max(.01, Math.ceil(increment / step * 2) * step / 2)
  const low = Math.floor((min - (gap * .22)) / gap) * gap
  const count = Math.max(2, Math.ceil((max - low) / gap))
  const height = count * gap
  const y = (v: number) => base - ((v - low) / height) * (base - 10)
  const ticks = Array.from({ length: count + 1 }, (_,i) => {
    const value = Math.round((low + gap * i) * 100) / 100
    return { y: y(value), value: formatAxisValue(value, gap) }
  })
  const axis = Math.max(...ticks.map(tick => tick.value.length))
  const width = size / Math.max(1, props.points.length - (1))
  const points = props.points.map((p, index) => ({
    ...p, index, x: props.points.length === 1 ? size / 2 : (index + (0)) * width, y: y(p.value ?? 0),
  }))
  const segments: { line: string; area: string }[] = []
  let line = ''
  let start = 0
  points.forEach((point,i) => {
    if (point.value === null) return
    const prev = points[i-1]
    if (!prev || prev.value === null) {
      start = point.x
      line = 'M' + start + ',' + point.y
    } else {
      const mid = (prev.x + point.x) / 2
      line += ' C' + mid + ',' + prev.y + ' ' + mid + ',' + point.y + ' ' + point.x + ',' + point.y
    }
    if (points[i+1]?.value == null) segments.push({ line, area: line + ' L' + point.x + ',' + base + ' H' + start + ' Z' })
  })
  return { points, ticks, axis, segments, width, zero: y(0), last: [...points].reverse().find(point => point.value !== null) }
})
const labels = computed(() => {
  const points = chart.value?.points ?? []
  if (points.length <= 2) return points
  const spacing = points.length > 12 ? 68 : 46
  const count = Math.min(points.length, 6, Math.max(2, Math.floor(widthPx.value / spacing)))
  return Array.from({ length: count }, (_, i) => points[Math.round(i * (points.length - 1) / (count - 1))])
})
const selected = computed(() => focus.value !== undefined ? chart.value?.points[focus.value] : undefined)
const markers = computed(() => chart.value?.points.filter((p, i, all) =>
  p.value !== null && (p === (selected.value ?? chart.value?.last) || (all[i-1]?.value == null && all[i+1]?.value == null)),
))
const relative = (x: number) => x / size * 100 + '%'
function hover(event: PointerEvent) {
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  const fraction = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
  focus.value = Math.min(props.points.length - 1, Math.round((props.points.length - 1) * fraction))
}
function move(direction: number) {
  focus.value = Math.max(0, Math.min(props.points.length - 1, (focus.value ?? props.points.length - 1) + direction))
}
function open() {
  if (selected.value) emit('open', selected.value.month)
}
watch(() => props.points, () => { focus.value = undefined })
</script>

<template>
  <div v-if="chart" class="house-trend" :style="{ '--axis': chart.axis + 'ch' }">
    <div ref="plot" class="trend-plot" role="slider" aria-label="Monthly net worth. Use arrows to explore, Enter to view balances." tabindex="0"
      :aria-valuemin="1" :aria-valuemax="points.length" :aria-valuenow="(focus ?? points.length - 1) + 1"
      :aria-valuetext="formatMonth((selected ?? chart.last)!.month) + ' ' + ((selected ?? chart.last)!.value === null ? 'No data' : formatEur((selected ?? chart.last)!.value!))"
      @pointermove="hover" @pointerdown="hover" @pointerleave="focus = undefined" @focus="focus ??= points.length-1" @blur="focus = undefined"
      @keydown.left.prevent="move(-1)" @keydown.right.prevent="move(1)" @keydown.up.prevent="move(1)" @keydown.down.prevent="move(-1)"
      @keydown.home.prevent="focus = 0" @keydown.end.prevent="focus = points.length - 1" @keydown.enter="open" @click="open">
      <span v-for="tick in chart.ticks" :key="tick.y" class="trend-tick" :style="{ top: tick.y/base*100+'%' }">{{ tick.value }}</span>
      <svg viewBox="0 0 660 190" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient :id="gradient" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="var(--chart-main)" :stop-opacity=".25" />
            <stop offset="100%" stop-color="var(--chart-main)" stop-opacity=".012" />
          </linearGradient>
        </defs>
        <g v-for="tick in chart.ticks" :key="tick.y">
          <line x1="0" :x2="size" :y1="tick.y" :y2="tick.y" stroke="var(--wt-surface-border)" stroke-dasharray="4,4" vector-effect="non-scaling-stroke" />
        </g>
        <g class="house-trace">
          <g v-for="part of chart.segments" :key="part.line">
            <path :d="part.area" :fill="'url(#' + gradient + ')'" />
            <path :d="part.line" fill="none" stroke="var(--chart-main)" stroke-width="2.8" vector-effect="non-scaling-stroke" stroke-linecap="round" />
          </g>
        </g>
        <line v-if="selected" :x1="selected.x" :x2="selected.x" y1="0" :y2="base" stroke="var(--wt-text-muted)" stroke-dasharray="3,3" />
      </svg>
      <span class="house-trace trend-points">
        <i v-for="p in markers"
          :key="p.index" :style="{left:relative(p.x),top:p.y/base*100+'%'}" />
      </span>
      <span v-for="label in labels" :key="label.month" class="trend-label"
        :style="{left: relative(label.x), transform: 'translateX(-' + relative(label.x) + ')'}">
        {{ formatMonth(label.month, 'short').slice(0,3) }}<span v-if="points.length > 12"> ’{{ label.month.slice(2,4) }}</span>
      </span>
      <div v-if="selected" class="trend-hover" :style="{ left: relative(selected.x), transform: 'translateX(-' + relative(selected.x) + ')' }">
        {{ formatMonth(selected.month) }}<strong>{{ selected.value === null ? 'No data' : formatEur(selected.value) }}</strong>
      </div>
    </div>
  </div>
  <div v-else class="trend-blank">Record a balance to start your chart.</div>
</template>

<style scoped>
.house-trend { padding: .3rem .6rem 1.8rem max(3.6rem, calc(var(--axis) + 1rem)); font-size: .71rem; width: 100%; }
.trend-plot { height: var(--plot-h, 12.5rem); position: relative; font-size: .71rem; color: var(--wt-text-muted); cursor: crosshair; }
.trend-plot svg { width: 100%; height: 100%; overflow: visible; }
.trend-points { position: absolute; inset: 0; pointer-events: none; }
.trend-plot i { position: absolute; transform: translate(-50%,-50%); height: .78rem; width: .78rem; background: var(--chart-main); border: 2px solid var(--wt-surface); border-radius: 50%; box-shadow: 0 0 0 4px color-mix(in srgb,var(--chart-main) 15%,transparent); pointer-events: none; }
.trend-tick, .trend-label, .trend-hover { position: absolute; white-space: nowrap; pointer-events: none; }
.trend-tick { right: calc(100% + .8rem); transform: translateY(-50%); }
.trend-label { top: calc(100% + .6rem); }
.trend-hover { top: 0; padding: .5rem .72rem; color: var(--wt-bg); background: var(--wt-text); border-radius: var(--wt-radius); }
.trend-hover strong { display: block; font-size: .92rem; }
.trend-blank { display: grid; place-items: center; min-height: 10rem; font-size: .85rem; color: var(--wt-text-muted); }
@media (max-width: 580px) {
  .house-trend { padding-left: max(2.85rem, calc(var(--axis) + .6rem)); font-size: .64rem; }
  .trend-plot { font-size: .64rem; height: 9.5rem; }
  .trend-tick { right: calc(100% + .48rem); }
}
</style>
