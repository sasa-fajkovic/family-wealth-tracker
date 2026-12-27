<script setup lang="ts">
import { nextTick, ref } from 'vue'
import Button from 'primevue/button'
import { useActionDialog, type BudgetAction } from '../../composables/useActionDialog'
import { editMonth } from '../../composables/useBudgetMonth'
import { useRemoval } from '../../composables/useRemoval'
import { undoOf } from '../../design/plan'
import { tr } from '../../i18n'
import type { BudgetMonth } from '../../types/budget'
import { amountInput, monthName, shiftMonth } from '../../utils/budget'
import { inputCents, lineEdit, lineKey } from '../../utils/budgetAmounts'
import { hasKeyboard } from '../../utils/keyboard'
import { changedMonths, type Schedule } from '../../utils/repeats'
import AmountField from './AmountField.vue'
import BudgetForm from './BudgetForm.vue'

defineOptions({ inheritAttrs: false })
const props = defineProps<{ action: BudgetAction; data: BudgetMonth }>()
const emit = defineEmits<{ close: [] }>()
const { show } = useActionDialog()
const removal = useRemoval()
const { month, copy_from: source } = props.data
const { id, name, amount_cents, next_change: change } = props.data.expected!.costs.find(cost => cost.id === props.action.id)!
const key = lineKey('cost', id)
const amount = ref(amountInput(amount_cents))
const monthly: Schedule = { every: 1, next: month }
const reach = change ? tr('changesMonthsBefore', { month: monthName(month), next: monthName(change.from) }) : changedMonths(props.data, monthly, monthly)

function plan(from: string, cents: number | null) {
  return editMonth(from, lineEdit(key, cents, { later: true }))
}
async function save() {
  await plan(month, inputCents(amount.value))
  return { key }
}
async function remove() {
  const removed = await removal({ name, month, listed: true, running: true })
  if (!removed) return false
  const { note, skip, later, repeat } = removed
  if (skip) await editMonth(month, lineEdit(key, null, { skip }))
  else await plan(repeat ? shiftMonth(month, 1) : month, null)
  return { note, undo: undoOf({ key, id, cents: amount_cents }, month, { skip, later }) }
}
async function editSource() {
  emit('close')
  await nextTick()
  show({ kind: 'budget', month: source!, form: 'cost', id })
}
</script>

<template>
  <BudgetForm :title="$t('editName', { name })" :save="save" :remove="remove" :remove-label="$t('stopOrRemove')" @close="$emit('close')">
    <AmountField v-model="amount" :label="$t('amount')" :autofocus="hasKeyboard()" />
    <p class="form-hint">{{ reach }}</p>
    <Button class="edit-source" type="button" text :label="$t('changeTheRestIn', { month: monthName(source!) })" @click="editSource" />
  </BudgetForm>
</template>

<style scoped>
.edit-source { justify-self: start; padding-inline: 0; text-align: left; text-decoration: underline; text-underline-offset: .2em; }
.edit-source.p-button-text:hover { background: none; }
</style>
