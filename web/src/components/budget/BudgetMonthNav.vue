<script setup lang="ts">
import { currentMonth, isMonth, shiftMonth } from '../../utils/budget'
defineProps<{ month: string }>()
const emit = defineEmits<{ select: [month: string] }>()
</script>

<template>
  <div class="wt-period-group inline-flex items-center max-w-full">
    <button class="wt-period-arrow" aria-label="Previous month" :disabled="!isMonth(shiftMonth(month, -1))" @click="emit('select', shiftMonth(month, -1))"><i class="pi pi-chevron-left" aria-hidden="true" /></button>
    <input :value="month" type="month" aria-label="Budget month" min="0001-01" max="9999-12"
      class="month-input" @change="emit('select', ($event.target as HTMLInputElement).value)">
    <button class="wt-period-arrow" aria-label="Next month" :disabled="!isMonth(shiftMonth(month, 1))" @click="emit('select', shiftMonth(month, 1))"><i class="pi pi-chevron-right" aria-hidden="true" /></button>
    <button class="wt-period-current flex-shrink-0" aria-label="Current month" @click="emit('select', currentMonth())"><span class="max-[380px]:hidden">Current month</span><span class="min-[381px]:hidden">Current</span></button>
  </div>
</template>

<style scoped>
.month-input { width: 9.5rem; min-width: 0; min-height: 44px; border: 0; background: transparent; color: inherit; font: inherit; font-size: .875rem; font-weight: 600; }
.p-dark .month-input { color-scheme: dark; }
</style>
