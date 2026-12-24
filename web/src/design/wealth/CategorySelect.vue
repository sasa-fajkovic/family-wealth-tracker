<script setup lang="ts">
import { computed } from 'vue'
import { Tags } from '@lucide/vue'
import Select from 'primevue/select'
import { tr } from '../../i18n'

const props = defineProps<{ categories: { id: string; name: string }[] }>()
const category = defineModel<string | null>({ required: true })
const all = '*'
const options = computed(() => [{ id: all, name: tr('allCategories') }, ...props.categories.map(({ id, name }) => ({ id, name }))])
</script>

<template>
  <Select :model-value="category ?? all" :options="options" option-label="name" option-value="id" :aria-label="$t('filterByCategory')" @update:model-value="category = $event === all ? null : $event">
    <template #value><Tags /><span>{{ categories.find(one => one.id === category)?.name ?? $t('allCategories') }}</span></template>
  </Select>
</template>
