<script setup lang="ts">
import { computed } from 'vue'
import { shiftMonth } from '../../utils/budget'
import { formatMonth, monthLabel } from '../../utils/format'
import MonthPicker from '../ui/MonthPicker.vue'
import PageShell from '../ui/PageShell.vue'
import SectionTabs from '../ui/SectionTabs.vue'

const props = defineProps<{ month: string; switching: boolean; filled: string[] }>()
defineEmits<{ select: [month: string] }>()
const months = computed(() => Array.from({ length: 7 }, (_, index) => {
  const value = shiftMonth(props.month, index - 3)
  return { value, name: monthLabel(Number(value.slice(5))), year: value.slice(0, 4), filled: props.filled.includes(value) }
}))
</script>

<template>
  <PageShell class="budget-page">
    <header class="budget-toolbar">
      <h1 class="wt-page-title">{{ $t('budget') }}</h1>
      <SectionTabs />
      <MonthPicker :month="month" :label="$t('budgetMonth')" @select="$emit('select', $event)" />
    </header>
    <div class="budget-months">
      <nav class="months" :aria-label="$t('budgetMonths')">
        <button v-for="period in months" :key="period.value" type="button" :aria-current="period.value === month ? 'date' : undefined"
          :aria-label="formatMonth(period.value)" :title="period.filled ? $t('monthHasEntries') : $t('monthIsEmpty')" :class="{ filled: period.filled }"
          :disabled="period.value < '1900-01' || period.value > '2100-12'" @click="$emit('select', period.value)">
          {{ period.name }} <span>{{ period.year }}</span>
        </button>
      </nav>
      <div class="budget-tools" :inert="switching"><slot name="tools" /></div>
    </div>
    <div class="month-body" :inert="switching" :aria-busy="switching">
      <slot />
    </div>
    <p v-if="switching" class="month-wait" role="status">{{ $t('loading') }} {{ formatMonth(month) }}…</p>
  </PageShell>
</template>
