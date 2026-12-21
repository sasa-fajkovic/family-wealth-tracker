<script setup lang="ts">
import { budgetRemoval } from '../../utils/budgetRemoval'
import { useDangerConfirm } from '../../composables/useDangerConfirm'
import { ref } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import RecurringRules from './RecurringRules.vue'
import type { BudgetOccurrence, BudgetState } from '../../types/budget'
import { budgetMoney, monthName, stopRuleFrom } from '../../utils/budget'

const confirmDanger = useDangerConfirm()
const props = defineProps<{
  row: BudgetOccurrence; state: BudgetState; saving: boolean; conflict: boolean; problem: string
}>()
const emit = defineEmits<{ close: []; reload: []; save: [next: BudgetState] }>()
const { row, state } = props
const id = row.source_id
const rule = row.source === 'one-off' ? undefined : state.budget.rules.find(r => r.id === id)
const scheduled = monthName(row.scheduled_month)
const moved = row.month !== row.scheduled_month
const scope = ref(moved ? 'once' : 'end')
const deleting = ref(false)

async function remove() {
  if (props.saving || props.conflict) return
  const method = !rule ? 'remove' : scope.value === 'end' ? 'end' : 'skip'
  if (!await confirmDanger(budgetRemoval(method, row.label, rule ? row.scheduled_month : row.month))) return
  const next = structuredClone(state)
  if (row.source === 'one-off') {
    next.budget.one_offs = next.budget.one_offs.filter(item => item.id !== id)
  } else {
    const target = next.budget.rules.find(r => r.id === id)
    if (!target) return
    if (scope.value === 'end') stopRuleFrom(target, row.scheduled_month)
    else {
      target.exceptions = target.exceptions.filter(edit => edit.month !== row.scheduled_month)
      target.exceptions.push({ month: row.scheduled_month, skip: true })
    }
  }
  emit('save', next)
}
</script>

<template>
  <RecurringRules v-if="deleting && rule" :rule="rule" :state="state" :month="row.scheduled_month"
    @close="deleting = false" @reload="emit('reload')" />
  <Dialog v-else visible modal header="Remove item?" :dismissable-mask="!saving" :draggable="false" :closable="!saving" :close-on-escape="!saving"
    :style="{ width: '28rem', maxWidth: '95vw' }" :pt="{ mask: { class: 'wt-sheet-mask' }, root: { class: 'wt-sheet' } }"
    @update:visible="emit('close')">
    <div class="grid gap-3 text-sm">
      <p><strong>{{ row.label }}</strong> · {{ budgetMoney(row.amount_cents) }}{{ rule?.frequency === 'weekly' ? ' per week' : '' }} · {{ monthName(row.month) }}</p>
      <template v-if="rule">
        <p v-if="moved">Originally scheduled for {{ scheduled }}.</p>
        <fieldset :disabled="saving || conflict">
          <legend class="sr-only">Remove recurring item</legend>
          <label><input v-model="scope" type="radio" name="remove" value="end">
            <span>End from {{ scheduled }}<small>Keep earlier months and stop future payments.</small></span>
          </label>
          <label><input v-model="scope" type="radio" name="remove" value="once">
            <span>{{ rule.frequency === 'weekly' ? 'Skip all payments in ' + scheduled : 'Skip this occurrence' }}<small>Keep the rest of the schedule.</small></span>
          </label>
        </fieldset>
        <Button label="Delete recurring rule" icon="pi pi-trash" severity="danger" text class="justify-self-start"
          :disabled="saving || conflict" @click="deleting = true" />
      </template>
      <p v-else>This removes the one-off item from {{ monthName(row.month) }}.</p>
      <p v-if="problem" role="alert" class="danger">{{ problem }}</p>
    </div>
    <template #footer>
      <Button label="Cancel" severity="secondary" outlined autofocus :disabled="saving" @click="emit('close')" />
      <Button v-if="conflict" label="Reload budget" @click="emit('reload')" />
      <Button v-else :label="!rule ? 'Remove item' : scope === 'end' ? 'End rule' : 'Skip item'" severity="danger" :disabled="saving" @click="remove" />
    </template>
  </Dialog>
</template>

<style scoped>
p { overflow-wrap: anywhere; }
fieldset { display: grid; gap: .5rem; min-width: 0; }
label { display: flex; align-items: center; gap: .75rem; border-radius: 6px; border: 1px solid var(--wt-surface-border); padding: .75rem; cursor: pointer; font-weight: 600; }
label:hover { background: var(--wt-hover); }
label:has(:checked) { border-color: var(--wt-accent); background: var(--wt-selected); }
small { display: block; font-size: .8125rem; font-weight: 400; color: var(--wt-text-muted); }
.danger { color: var(--wt-danger); }
</style>
