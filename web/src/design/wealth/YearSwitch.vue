<script setup lang="ts">
import { ChevronLeft, ChevronRight, X } from '@lucide/vue'

const props = defineProps<{ years: string[] }>()
const year = defineModel<string | null>({ required: true })
const beside = (by: number) => year.value ? props.years[props.years.indexOf(year.value) + by] : undefined
</script>

<template>
  <div class="wt-period-group year-switch">
    <button type="button" class="wt-period-arrow" :aria-label="$t('previousYear')" :disabled="!beside(-1)" @click="year = beside(-1)!"><ChevronLeft aria-hidden="true" /></button>
    <button type="button" class="year-all" :aria-label="year + ': ' + $t('clearFilters')" :title="$t('clearFilters')" @click="year = null">{{ year }}<X aria-hidden="true" /></button>
    <button type="button" class="wt-period-arrow" :aria-label="$t('nextYear')" :disabled="!beside(1)" @click="year = beside(1)!"><ChevronRight aria-hidden="true" /></button>
  </div>
</template>

<style scoped>
.year-switch { border: 1px solid var(--wt-surface-border); border-radius: calc(var(--wt-radius) + 3px); background: var(--wt-surface); }
.year-all { display: inline-flex; align-items: center; gap: .35rem; min-height: 2.75rem; padding-inline: .3rem; font-size: .9rem; font-weight: 640; font-variant-numeric: tabular-nums; }
.year-all:hover { color: var(--wt-accent); }
</style>
