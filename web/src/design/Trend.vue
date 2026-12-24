<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import { formatEur, formatMonth } from '../utils/format'
import { chartEdge } from './plot'
import { useSize } from './size'
import { monthLabels, wideChart } from './wealth/wide'

const props = defineProps<{ points: { month: string; value: number | null }[] }>()
const emit = defineEmits<{ open: [month: string] }>()
const gradient = 'land-' + useId()
const focus = ref<number>()
const plot = ref<HTMLElement>()
const size = useSize(plot)
const chart = computed(() => wideChart({
  months: props.points.map(({ month }) => month), values: props.points.map(({ value }) => value), today: props.points.length - 1,
  stopAtZero: false, ...size.value, edge: chartEdge(size.value.width),
}))
const labels = computed(() => chart.value ? monthLabels(chart.value, props.points.length - 1) : [])
const selected = computed(() => focus.value !== undefined ? chart.value?.points[focus.value] : undefined)
const current = computed(() => selected.value ?? [...chart.value?.points ?? []].reverse().find(point => point.value !== null))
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
          <g v-for="part of chart.parts" :key="part.line">
            <path :d="part.land" :fill="`url(#${gradient})`" />
            <path :d="part.line" fill="none" stroke="var(--chart-main)" stroke-width="3" />
          </g>
        </svg>
        <span v-for="tick in chart.ticks" :key="tick.y" class="trend-tick" :style="{ top: tick.y + 'px', right: `calc(100% - ${chart.left - 12}px)` }">{{ tick.value }}</span>
        <i v-if="selected" class="trend-guide" :style="{ left: selected.x + 'px', top: (selected.value === null ? 0 : selected.y) + 'px' }" />
        <i v-for="point in alone" :key="point.index" class="trend-alone" :style="{ left: point.x + 'px', top: point.y + 'px' }" />
        <i v-if="current.value !== null" class="trend-point" :style="{ left: current.x + 'px', top: current.y + 'px' }" />
        <span v-for="label in labels" :key="label.month" class="trend-label" :class="{ now: label.month === current.month }" :style="{ left: label.x + 'px' }">{{ label.label }}</span>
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
.trend-point { width: .95rem; height: .95rem; background: var(--chart-main); border: 3px solid var(--wt-bg); border-radius: 50%; translate: -50% -50%; }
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
