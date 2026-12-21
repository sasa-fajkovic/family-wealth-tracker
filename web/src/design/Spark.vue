<script setup lang="ts">
import { computed, useId } from 'vue'
import { sparkPoints, sparkSegments } from './spark'

const props = defineProps<{ values: (number | null)[]; bars?: boolean; fade?: boolean; marker?: number }>()
const id = useId()
const graph = computed(() => sparkPoints(props.values))
const segments = computed(() => sparkSegments(graph.value))
const selected = computed(() => props.marker === undefined ? undefined : graph.value[props.marker])
</script>
<template>
  <svg v-if="graph.length > 1 && segments.length" class="house-spark" :class="{ 'house-trace': !bars }" viewBox="0 0 116 34" fill="none" aria-hidden="true">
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
      <g v-for="({start, end, line}, i) in segments" :key="i">
        <template v-if="start !== end">
          <path :d="'M' + start.x + ',34 L' + line + ' L' + end.x + ',34Z'" :fill="fade ? 'url(#' + id + ')' : 'currentColor'" :opacity="fade ? 1 : .09" />
          <polyline :points="line" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
        </template>
        <circle :cx="end.x" :cy="end.y" :r="end.x === 112 ? 3 : 2.2" fill="currentColor" />
      </g>
    </template>
    <g v-if="selected" stroke="currentColor">
      <line :x1="selected.x" :x2="selected.x" y1="0" y2="34" stroke-dasharray="3 2" opacity=".8" />
      <circle v-if="selected.y !== null" :cx="selected.x" :cy="selected.y" r="3" fill="var(--wt-surface)" stroke-width="1.9" />
    </g>
  </svg>
</template>
