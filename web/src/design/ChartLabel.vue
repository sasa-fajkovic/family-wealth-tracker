<script setup lang="ts">
import { ChevronRight } from '@lucide/vue'
import { formatMonth } from '../utils/format'

defineProps<{ month: string; amount?: string; at: { x: number; y: number }; width: number; under?: boolean; opens?: boolean }>()
</script>

<template>
  <div class="chart-label" :class="{ under, opens }" :style="{ left: at.x + 'px', top: at.y + 'px', '--shift': `-${at.x / width * 100}%` }">
    <span class="chart-month">{{ formatMonth(month) }}<ChevronRight v-if="opens" aria-hidden="true" /></span>
    <strong v-if="amount">{{ amount }}</strong>
    <slot />
  </div>
</template>

<style scoped>
.chart-label { position: absolute; z-index: 1; padding: .5rem .75rem; color: var(--wt-bg); background: var(--wt-text); border-radius: var(--wt-radius); translate: var(--shift) calc(-100% - .9rem); white-space: nowrap; font-variant-numeric: tabular-nums; }
.chart-label:not(.opens) { pointer-events: none; }
.chart-label.under { translate: var(--shift) .9rem; }
.chart-month { display: flex; align-items: center; justify-content: space-between; gap: .75rem; }
.chart-month svg { width: 1rem; height: 1rem; margin-right: -.3rem; }
strong { display: block; font-size: .95rem; }
</style>
