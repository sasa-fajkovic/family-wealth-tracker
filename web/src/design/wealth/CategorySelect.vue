<script setup lang="ts">
import { computed } from 'vue'
import { Tags } from '@lucide/vue'
import Select from 'primevue/select'
import { tr } from '../../i18n'
import CategoryOption from '../../components/ui/CategoryOption.vue'
import type { Category } from '../../types'

const props = defineProps<{ categories: Category[] }>()
const category = defineModel<string | null>({ required: true })
const all = '*'
const options = computed(() => [{ id: all, name: tr('allCategories') }, ...props.categories])
</script>

<template>
  <Select :model-value="category ?? all" :options="options" option-label="name" scroll-height="24rem" option-value="id" :aria-label="$t('filterByCategory')" @update:model-value="category = $event === all ? null : $event">
    <template #value><Tags /><span>{{ categories.find(one => one.id === category)?.name ?? $t('allCategories') }}</span></template>
    <template #option="{ option }"><CategoryOption :name="option.name" :category="option.id === all ? undefined : option" /></template>
  </Select>
</template>
