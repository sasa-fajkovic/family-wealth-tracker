<script setup lang="ts" generic="Key extends string">
import { computed } from 'vue'
import SelectButton from 'primevue/selectbutton'
import { tr } from '../../i18n'

const props = defineProps<{ spans: Record<Key, number> }>()
const span = defineModel<Key>({ required: true })
const name = (months: number) => months === Infinity ? tr('all') : months < 12 ? tr('shortMonths', { count: months }) : tr('shortYears', { count: months / 12 })
const options = computed(() => Object.entries<number>(props.spans).map(([value, months]) => ({ value, label: name(months) })))
</script>

<template>
  <SelectButton v-model="span" :allow-empty="false" :options="options" option-label="label" option-value="value" :aria-label="$t('chartTimeRange')" class="whitespace-nowrap wt-touch-select wt-soft-select" />
</template>
