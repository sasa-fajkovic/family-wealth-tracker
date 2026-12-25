<script setup lang="ts">
import SelectButton from 'primevue/selectbutton'
import { tr } from '../../i18n'
import { spans, type Span } from '../../composables/useSharedFilters'

const span = defineModel<Span>({ required: true })
const options = (Object.keys(spans) as Span[]).map(value => ({ value, label: value === 'max' ? tr('all') : tr('shortYears', { count: parseInt(value) }) }))
</script>

<template>
  <SelectButton v-model="span" :allow-empty="false" :options="options" option-label="label" option-value="value" :aria-label="$t('chartTimeRange')" class="whitespace-nowrap wt-touch-select wt-soft-select" />
</template>
