<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import { formatAxisValue } from '../utils/formatters'
import { formatEur, formatMonth, monthLabel } from '../utils/format'
import { chartEdge } from './plot'
import { curve } from './spark'

const props = defineProps<{ points: { month: string; value: number | null }[] }>()
const emit = defineEmits<{ open: [month: string] }>()
const gradient = 'land-' + useId()
const focus = ref<number>()
const plot = ref<HTMLElement>()
const size = ref({ width: 0, height: 0 })
watch(plot, (node, _, cleanup) => {
  if (!node) return
  const observer = new ResizeObserver(([{ contentRect: { width, height } }]) => { size.value = { width, height } })
  observer.observe(node)
  cleanup(() => observer.disconnect())
})
const chart = computed(() => {
  const { width, height } = size.value
  const values = props.points.flatMap(point => point.value === null ? [] : [point.value])
  if (!values.length || !width) return null
  const max = Math.max(...values)
  const min = Math.min(...values)
  const increment = ((max - min) || Math.max(Math.abs(min) * .1, 100)) / 4
  const step = Math.pow(10, Math.floor(Math.log10(increment)))
  const gap = Math.max(.01, Math.ceil(increment / step * 2) * step / 2)
  const low = Math.floor((min - gap * .22) / gap) * gap
  const count = Math.max(2, Math.ceil((max - low) / gap))
  const y = (value: number) => height - (value - low) / (count * gap) * (height - 14)
  const scale = Array.from({ length: count }, (_, i) => {
    const value = Math.round((low + gap * (i + 1)) * 100) / 100
    return { y: y(value), value: formatAxisValue(value, gap) }
  })
  const right = chartEdge(width)
  const left = Math.max(right, Math.max(...scale.map(tick => tick.value.length)) * 7 + 20)
  const spacing = (width - left - right) / Math.max(1, props.points.length - 1)
  const points = props.points.map((point, index) => ({
    ...point, index, x: props.points.length === 1 ? width / 2 : left + index * spacing, y: y(point.value ?? 0),
  }))
  const segments: { line: string; land: string }[] = []
  let shore: { x: number; y: number }[] = []
  points.forEach((point, i) => {
    if (point.value === null) return
    if (!shore.length && !i) shore.push({ x: 0, y: point.y })
    shore.push(point)
    if (points[i + 1]?.value != null) return
    if (i === points.length - 1) shore.push({ x: width, y: point.y })
    const start = shore[0]
    const line = `M${start.x},${start.y}` + curve(shore).map(({ from, to, y1, y2 }) => {
      const third = (to.x - from.x) / 3
      return ` C${from.x + third},${y1} ${to.x - third},${y2} ${to.x},${to.y}`
    }).join('')
    segments.push({ line, land: `${line} V${height} H${start.x} Z` })
    shore = []
  })
  const first = points[0].value === null ? undefined : points[0]
  const every = Math.max(1, Math.ceil(44 / spacing))
  return {
    width, height, left, points, segments,
    ticks: scale.filter(tick => !first || Math.abs(tick.y - first.y) > 12),
    labels: points.filter((_, i) => (points.length - 1 - i) % every === 0),
    last: [...points].reverse().find(point => point.value !== null)!,
  }
})
const selected = computed(() => focus.value !== undefined ? chart.value?.points[focus.value] : undefined)
const current = computed(() => selected.value ?? chart.value?.last)
const alone = computed(() => chart.value?.points.filter((point, i, all) =>
  point.value !== null && i > 0 && i < all.length - 1 && all[i - 1].value === null && all[i + 1].value === null && point !== current.value) ?? [])
const latest = computed(() => [...props.points].reverse().find(point => point.value !== null))
const told = computed(() => focus.value !== undefined ? props.points[focus.value] : latest.value)
function hover(event: PointerEvent) {
  if (!chart.value) return
  const x = event.clientX - (event.currentTarget as HTMLElement).getBoundingClientRect().left
  focus.value = chart.value.points.reduce((near, point) => Math.abs(point.x - x) < Math.abs(near.x - x) ? point : near).index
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
  <div v-if="latest" class="house-trend" role="slider" :aria-label="$t('monthlyNetWorthUseArrowsToExploreEnter')" tabindex="0"
    :aria-valuemin="1" :aria-valuemax="points.length" :aria-valuenow="(focus ?? points.length - 1) + 1"
    :aria-valuetext="formatMonth(told!.month) + ' ' + (told!.value === null ? $t('noData') : formatEur(told!.value))"
    @pointermove="hover" @pointerdown="hover" @pointerleave="focus = undefined" @focus="focus ??= points.length - 1" @blur="focus = undefined"
    @keydown.left.prevent="move(-1)" @keydown.right.prevent="move(1)" @keydown.up.prevent="move(1)" @keydown.down.prevent="move(-1)"
    @keydown.home.prevent="focus = 0" @keydown.end.prevent="focus = points.length - 1" @keydown.enter="open" @click="open">
    <div ref="plot" class="trend-plot">
      <template v-if="chart && current">
        <svg class="house-trace" :viewBox="`0 0 ${chart.width} ${chart.height}`" aria-hidden="true">
          <defs>
            <linearGradient :id="gradient" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" :y2="chart.height">
              <stop offset="0%" stop-color="var(--field-top)" />
              <stop offset="100%" stop-color="var(--field)" />
            </linearGradient>
          </defs>
          <g v-for="part of chart.segments" :key="part.line">
            <path :d="part.land" :fill="`url(#${gradient})`" />
            <path :d="part.line" fill="none" stroke="var(--chart-main)" stroke-width="3" />
          </g>
        </svg>
        <span v-for="tick in chart.ticks" :key="tick.y" class="trend-tick" :style="{ top: tick.y + 'px', right: `calc(100% - ${chart.left - 12}px)` }">{{ tick.value }}</span>
        <i v-if="selected" class="trend-guide" :style="{ left: selected.x + 'px', top: (selected.value === null ? 0 : selected.y) + 'px' }" />
        <i v-for="point in alone" :key="point.index" class="trend-alone" :style="{ left: point.x + 'px', top: point.y + 'px' }" />
        <i v-if="current.value !== null" class="trend-point" :style="{ left: current.x + 'px', top: current.y + 'px' }" />
        <span v-for="label in chart.labels" :key="label.month" class="trend-label" :class="{ now: label === current }" :style="{ left: label.x + 'px' }">
          {{ monthLabel(Number(label.month.slice(5))) }}
        </span>
        <div v-if="selected" class="trend-hover" :class="{ under: selected.y < 90 && selected.value !== null }" :style="{ left: selected.x + 'px', top: (selected.value === null ? chart.height / 2 : selected.y) + 'px', '--shift': `-${selected.x / chart.width * 100}%` }">
          {{ formatMonth(selected.month) }}<strong>{{ selected.value === null ? $t('noData') : formatEur(selected.value) }}</strong>
        </div>
      </template>
    </div>
  </div>
  <div v-else class="trend-blank">{{ $t('recordABalanceToStartYourChart') }}</div>
</template>

<style scoped>
.house-trend { padding-bottom: 2.4rem; background: linear-gradient(var(--field), var(--field)) bottom / 100% 2.45rem no-repeat; font-size: .75rem; cursor: pointer; }
.house-trend:focus-visible { outline: 2px solid var(--wt-accent); outline-offset: -3px; }
.trend-plot { position: relative; height: var(--plot-h, 15rem); color: var(--wt-text-muted); }
svg { position: absolute; inset: 0; width: 100%; height: 100%; }
i { position: absolute; pointer-events: none; }
.trend-point { width: .95rem; height: .95rem; background: var(--wt-action); border: 3px solid var(--wt-bg); border-radius: 50%; translate: -50% -50%; }
.trend-alone { width: .5rem; height: .5rem; background: var(--chart-main); border-radius: 50%; translate: -50% -50%; }
.trend-guide { bottom: 0; border-left: 1.5px dashed var(--wt-text-muted); translate: -50%; opacity: .7; }
.trend-tick, .trend-label, .trend-hover { position: absolute; white-space: nowrap; pointer-events: none; font-variant-numeric: tabular-nums; }
.trend-tick { translate: 0 -50%; }
.trend-label { top: calc(100% + .65rem); translate: -50%; }
.trend-label.now { color: var(--wt-text); font-weight: 650; }
.trend-hover { z-index: 1; padding: .5rem .75rem; color: var(--wt-bg); background: var(--wt-text); border-radius: var(--wt-radius); translate: var(--shift) calc(-100% - .9rem); }
.trend-hover.under { translate: var(--shift) .9rem; }
.trend-hover strong { display: block; font-size: .95rem; }
.trend-blank { display: grid; place-items: center; min-height: 8rem; font-size: .85rem; color: var(--wt-text-muted); background: var(--field); }
@media (max-width: 580px) {
  .house-trend { font-size: .69rem; }
}
</style>
