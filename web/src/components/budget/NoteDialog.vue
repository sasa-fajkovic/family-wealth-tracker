<script setup lang="ts">
import { ref } from 'vue'
import type { BudgetAction } from '../../composables/useActionDialog'
import { editMonth } from '../../composables/useBudgetMonth'
import type { BudgetMonth } from '../../types/budget'
import { lineRow, noteEdit, type LineKey } from '../../utils/budgetAmounts'
import { formatMonth } from '../../utils/format'
import { hasKeyboard } from '../../utils/keyboard'
import NoteField from '../ui/NoteField.vue'
import BudgetForm from './BudgetForm.vue'

defineOptions({ inheritAttrs: false })
const props = defineProps<{ action: BudgetAction; data: BudgetMonth }>()
defineEmits<{ close: [] }>()
const key = props.action.id as LineKey
const row = lineRow(props.data, key)!
const note = ref(row.note ?? '')

async function save() {
  await editMonth(props.data.month, noteEdit(props.data, key, note.value.trim()))
}
</script>

<template>
  <BudgetForm :title="$t('noteFor', { name: row.name })" :save="save" @close="$emit('close')">
    <NoteField v-model="note" :label="formatMonth(data.month)" :autofocus="hasKeyboard()" />
  </BudgetForm>
</template>
