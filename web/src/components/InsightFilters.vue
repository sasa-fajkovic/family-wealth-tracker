<script setup lang="ts">
import { formatMonths, formatYears, tr } from '../i18n'
import { computed } from 'vue'
import Select from 'primevue/select'
import SelectButton from 'primevue/selectbutton'
import { CalendarRange, UsersRound } from '@lucide/vue'
import { chartRanges, useSharedFilters } from '../composables/useSharedFilters'
import type { ChartType } from '../composables/useChartType'
import type { Person } from '../types'
import ChartTypeSelector from './ChartTypeSelector.vue'
import PlannedToggle from './ui/PlannedToggle.vue'

const props = defineProps<{ persons: Person[]; chartType?: ChartType }>()
defineEmits<{ change: [value: ChartType] }>()
const { range, person } = useSharedFilters()
const ranges = chartRanges.map(value => ({ value, label: value === 'max' ? tr('max') : value === 'ytd' ? tr('shortYearToDate') : value.endsWith('y') ? tr('shortYears', { count: parseInt(value) }) : value.toUpperCase() }))
const longLabels = { ytd: tr('yearToDate'), '6m': formatMonths(6), '1y': formatYears(1), '2y': formatYears(2), '3y': formatYears(3), '5y': formatYears(5), '10y': formatYears(10), max: tr('allTime') }
const periods = chartRanges.map(value => ({ value, label: longLabels[value] }))
const everyone = '*'
const people = computed(() => [
  { label: tr('all'), value: everyone },
  ...props.persons.map(p => ({ label: p.name, value: p.id })),
])
const selected = computed({
  get: () => person.value ?? everyone,
  set: (value: string) => { person.value = value === everyone ? null : value },
})
</script>

<template>
  <div class="insight-filters">
    <div class="insight-range mb-3">
      <div v-active-scroll class="wt-control-strip -mx-4 px-4 sm:mx-0 sm:px-0">
        <SelectButton v-model="range" :allow-empty="false" :options="ranges" option-label="label" option-value="value" :aria-label="$t('chartTimeRange')" class="whitespace-nowrap wt-touch-select wt-soft-select wt-range-select" />
      </div>
      <div class="insight-selects">
        <Select class="period-select" v-model="range" :options="periods" option-label="label" option-value="value" :aria-label="$t('chartTimeRange')">
          <template #value="{ value }"><CalendarRange />{{ longLabels[value as keyof typeof longLabels] }}</template>
        </Select>
        <Select v-if="persons.length" v-model="selected" :options="people" option-label="label" option-value="value" :aria-label="$t('filterByPerson')">
          <template #value="{ value }"><UsersRound /><span>{{ persons.find(p => p.id === value)?.name ?? $t('everyone') }}</span></template>
        </Select>
      </div>
      <div class="insight-options">
        <PlannedToggle :compact="true" :disabled="chartType === 'pie'" :description-id="chartType === 'pie' ? 'income-pie-help' : undefined" />
        <ChartTypeSelector v-if="chartType" :value="chartType" @change="$emit('change', $event)" />
      </div>
    </div>
    <slot />
  </div>
</template>
