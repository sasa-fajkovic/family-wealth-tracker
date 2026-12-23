<script setup lang="ts">
import { computed, useId } from 'vue'
import { sparkPoints, sparkSegments } from './spark'

const props = defineProps<{ values: (number | null)[]; bars?: boolean; fade?: boolean; marker?: number; join?: boolean; dashed?: number }>()
const id = useId()
const graph = computed(() => sparkPoints(props.values))
const now = computed(() => props.dashed ?? graph.value.length - 1)
const segments = computed(() => sparkSegments(graph.value.slice(0, now.value + 1), props.join))
const ahead = computed(() => props.dashed === undefined ? [] : sparkSegments(graph.value.slice(now.value), props.join))
const selected = computed(() => {
  const point = props.marker === undefined ? undefined : graph.value[props.marker]
  if (point?.y == null) return point
  const line = [...segments.value, ...ahead.value].find(({ start, end }) => start !== end && start.x <= point.x && point.x <= end.x)
  return { x: point.x, y: line?.at(point.x) ?? point.y }
})
</script>
<template>
  <svg v-if="segments.length || ahead.length" class="house-spark" :class="{ 'house-trace': !bars }" viewBox="0 0 116 34" fill="none" aria-hidden="true">
    <g v-if="bars" class="house-bars" fill="currentColor">
      <template v-for="({x,y},i) in graph" :key="i">
        <rect v-if="y !== null" :x="x-3" :y="y" width="6" :height="34-y" rx="1" :opacity="i === graph.length - 1 ? 1 : .55" />
      </template>
    </g>
    <template v-else>
      <defs v-if="fade">
        <linearGradient :id="id" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stop-color="currentColor" stop-opacity=".36" />
          <stop offset="1" stop-color="currentColor" stop-opacity=".01" />
        </linearGradient>
      </defs>
      <g v-for="({start, end, path}, i) in segments" :key="i">
        <template v-if="start !== end">
          <path :d="path + ' V34 H' + start.x + 'Z'" :fill="fade ? 'url(#' + id + ')' : 'currentColor'" :opacity="fade ? 1 : .09" />
          <path :d="path" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
        </template>
        <circle :cx="end.x" :cy="end.y" :r="end.x === graph[now].x ? 3 : 2.2" fill="currentColor" />
      </g>
      <path v-for="({path}, i) in ahead" :key="'ahead-' + i" :d="path" stroke="currentColor" stroke-width="2" stroke-dasharray="3.5 3.5" />
    </template>
    <g v-if="selected" stroke="currentColor">
      <line :x1="selected.x" :x2="selected.x" y1="0" y2="34" stroke-dasharray="3 2" opacity=".8" />
      <circle v-if="selected.y !== null" :cx="selected.x" :cy="selected.y" r="3" fill="var(--wt-surface)" stroke-width="1.9" />
    </g>
  </svg>
</template>
