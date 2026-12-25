<script setup lang="ts">
import type { Category } from '../../types'
import CategoryOption from './CategoryOption.vue'
import ChoiceField from './ChoiceField.vue'

defineProps<{ categories: Category[] }>()
const model = defineModel<string>({ required: true })
</script>

<template>
  <ChoiceField v-model="model" :label="$t('category')" :options="categories.map(category => ({ value: category.id, label: category.name, category }))" :placeholder="$t('chooseACategory')" required>
    <template #option="{ option }"><CategoryOption :name="option.label" :category="option.category" /></template>
    <p v-if="!categories.length" class="form-hint font-normal">{{ $t('addACategoryFirst') }}</p>
  </ChoiceField>
</template>
