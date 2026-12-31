<script setup lang="ts">
import { categoryLook } from '../../design/itemLook'
import type { Category } from '../../types'
import ChoiceField from './ChoiceField.vue'

defineProps<{ categories: Category[] }>()
const model = defineModel<string>({ required: true })
</script>

<template>
  <ChoiceField v-model="model" :label="$t('category')" :options="categories.map(category => ({ value: category.id, label: category.name, look: categoryLook(category) }))" :placeholder="$t('chooseACategory')" required>
    <p v-if="!categories.length" class="form-hint font-normal">{{ $t('addACategoryFirst') }}</p>
  </ChoiceField>
</template>
