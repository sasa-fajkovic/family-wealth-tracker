<script setup lang="ts">
import { computed } from 'vue'
import { Tags } from '@lucide/vue'
import Select from 'primevue/select'
import { tr } from '../../i18n'
import CategoryOption from '../../components/ui/CategoryOption.vue'
import type { Category } from '../../types'
import { searchable } from '../../utils/searchable'
import ChosenName from './ChosenName.vue'

const props = defineProps<{ categories: Category[] }>()
const category = defineModel<string | null>({ required: true })
const all = '*'
const options = computed(() => [{ id: all, name: tr('allCategories') }, ...props.categories])
const chosen = computed(() => options.value.some(({ id }) => id === category.value) ? category.value! : all)
</script>

<template>
  <Select :model-value="chosen" :options="options" v-bind="searchable(options)" option-label="name" scroll-height="24rem" option-value="id" :aria-label="$t('filterByCategory')" @update:model-value="category = $event === all ? null : $event">
    <template #value><Tags /><ChosenName :options="options" :chosen="chosen" /></template>
    <template #option="{ option }"><CategoryOption :name="option.name" :category="option.id === all ? undefined : option" /></template>
  </Select>
</template>
