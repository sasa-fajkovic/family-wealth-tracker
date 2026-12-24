<script setup lang="ts">
import { computed } from 'vue'
import SelectButton from 'primevue/selectbutton'
import { locale } from '../../i18n'
import type { ProjectionComparison, ProjectionScenario } from '../../types'
import { scenarios } from '../projections/model'

const props = defineProps<{ alternatives: ProjectionComparison['alternatives'] }>()
const scenario = defineModel<ProjectionScenario>({ required: true })
const factor = new Intl.NumberFormat(locale)
const options = computed(() => scenarios.map(({ id, name, multiplier }) => ({
  id, name, label: factor.format(multiplier) + '×', off: id !== 'base' && 'error' in props.alternatives[id],
})))
</script>

<template>
  <SelectButton v-model="scenario" :allow-empty="false" :options="options" option-label="label" option-value="id" option-disabled="off" :aria-label="$t('growthRates')" class="whitespace-nowrap wt-touch-select wt-soft-select" />
</template>
