<script setup lang="ts">
import { budgetRemoval } from '../../utils/budgetRemoval'
import { useDangerConfirm } from '../../composables/useDangerConfirm'
import { computed, nextTick, ref, shallowRef } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import { ApiError, saveBudgetState } from '../../api/client'
import type { BudgetRule, BudgetState } from '../../types/budget'
import RuleEnd from './RuleEnd.vue'
import { activeRevision, budgetMoney, isMonth, monthName, setRuleEnd, shiftMonth } from '../../utils/budget'

const confirmDanger = useDangerConfirm()
const props = defineProps<{ state: BudgetState; month: string; rule?: BudgetRule }>()
const emit = defineEmits<{ close: []; reload: [] }>()
const query = ref('')
const selected = shallowRef(props.rule)
const ending = ref(false)
const stopFrom = ref('')
const saving = ref(false)
const conflict = ref(false)
const error = ref('')
const cancel = ref<{ $el: HTMLButtonElement }>()
const search = ref<HTMLInputElement>()
const rules = computed(() => {
  const term = query.value.trim().toLowerCase()
  return props.state.budget.rules
    .filter(rule => rule.revisions.some(r => [r.label, r.category].some(value => value.toLowerCase().includes(term))))
    .map(rule => {
      const ended = rule.end_from && rule.end_from <= props.month
      const month = ended && rule.end_from ? shiftMonth(rule.end_from, -1) : props.month
      const terms = activeRevision(rule, month) ?? rule.revisions[0]
      return { rule, terms, ended }
    })
    .sort((a, b) => a.terms.label.localeCompare(b.terms.label))
})
function focus() {
  if (selected.value) cancel.value?.$el.focus()
  else search.value?.focus()
}
function back() {
  if (!selected.value || props.rule || conflict.value) return emit('close')
  selected.value = undefined
  ending.value = false
  error.value = ''
  nextTick(focus)
}
function endRule(rule: BudgetRule) {
  ending.value = true
  const start = rule.revisions[0].effective_from
  stopFrom.value = rule.end_from ?? (props.month < start ? start : props.month)
  selected.value = rule
  nextTick(focus)
}
const invalidEnd = computed(() => ending.value && !(!stopFrom.value && selected.value?.end_from) && (!isMonth(stopFrom.value) || stopFrom.value < (selected.value?.revisions[0].effective_from ?? '')))
async function confirmRule() {
  if (!selected.value || saving.value || conflict.value) return
  if (invalidEnd.value) return
  const id = selected.value.id
  const label = [...new Set(selected.value.revisions.map(r => r.label))].join(' / ')
  if (ending.value) {
    if (stopFrom.value && !await confirmDanger(budgetRemoval('end', label, stopFrom.value))) return
  } else if (!await confirmDanger({
    title: `Delete “${label}” permanently?`,
    message: 'This will remove the rule, its payments and exceptions from every budget, including earlier months.',
    action: 'Confirm deletion',
  })) return
  saving.value = true
  error.value = ''
  try {
    const { revision, budget } = props.state
    if (ending.value) {
      const changed = { ...selected.value }
      setRuleEnd(changed, stopFrom.value)
      const rules = budget.rules.map(r => r.id === id ? changed : r)
      await saveBudgetState({ revision, budget: { ...budget, rules } })
    } else {
      await saveBudgetState({ revision, budget: { ...budget, rules: budget.rules.filter(r => r.id !== id) }, delete_rule_id: id })
    }
    emit('reload')
  } catch (e) {
    conflict.value = e instanceof ApiError && e.status === 409
    error.value = conflict.value ? 'The budget changed. Reload before changing this rule.'
      : e instanceof Error ? e.message : 'Could not update the rule.'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Dialog visible modal :header="ending ? 'End recurring rule' : selected ? 'Delete recurring rule?' : 'Recurring rules'" :dismissable-mask="!saving" :draggable="false"
    :closable="!saving" :close-on-escape="!saving" :style="{ width: '32rem', maxWidth: '95vw' }"
    :pt="{ mask: { class: 'wt-sheet-mask' }, root: { class: 'wt-sheet' } }" @show="focus" @update:visible="emit('close')">
    <div v-if="selected" class="grid gap-3 confirmation">
      <div>
        <strong>{{ [...new Set(selected.revisions.map(r => r.label))].join(' / ') }}</strong>
        <small>{{ selected.revisions[0].category }} · {{ budgetMoney(selected.revisions[0].amount_cents) }} {{ selected.frequency }} from {{ monthName(selected.revisions[0].effective_from) }}</small>
        <small v-if="selected.end_from">End month · {{ monthName(selected.end_from) }}</small>
      </div>
      <RuleEnd v-if="ending" v-model="stopFrom" :start="selected.revisions[0].effective_from" :removable="!!selected.end_from" />
      <p v-else>This permanently removes the rule from <strong>all months</strong>, including past budgets, changes and exceptions. This cannot be undone.</p>
      <Button v-if="!ending" text label="End from a month instead" icon="pi pi-calendar-minus" :disabled="saving || conflict" @click="endRule(selected)" />
      <p v-if="error" role="alert" class="text-sm text-red-700 dark:text-red-300">{{ error }}</p>
    </div>
    <div v-else class="wt-fields">
      <input ref="search" v-model="query" class="mt-1" autofocus type="search" aria-label="Search rules" placeholder="Search by name or category">
      <ul class="mt-3">
        <li v-for="{ rule: item, terms, ended } in rules" :key="item.id">
          <div class="min-w-0 flex-1">
            <strong>{{ terms.label }}</strong>
            <small>{{ terms.category }} · {{ budgetMoney(terms.amount_cents) }} {{ item.frequency }}</small>
            <small>From {{ monthName(item.revisions[0].effective_from) }}<template v-if="item.end_from"> · {{ ended ? 'Ended' : 'Ends' }} {{ monthName(item.end_from) }}</template></small>
          </div>
          <Button :label="item.end_from ? 'Change end' : 'End rule'" text :aria-label="(item.end_from ? 'Change end for ' : 'End rule for ') + terms.label"
            @click="endRule(item)" />
          <Button icon="pi pi-trash" text severity="danger" :aria-label="'Delete ' + terms.label" title="Delete recurring rule"
            @click="selected = item; nextTick(focus)" />
        </li>
      </ul>
      <p v-if="!rules.length" role="status">No matching rules.</p>
    </div>
    <template #footer>
      <Button ref="cancel" :label="selected ? 'Cancel' : 'Done'" :autofocus="!!selected" severity="secondary" outlined :disabled="saving" @click="back" />
      <Button v-if="conflict" label="Reload budget" @click="emit('reload')" />
      <Button v-else-if="ending" :label="stopFrom || !selected?.end_from ? 'Save end month' : 'Save without end date'" :disabled="saving || invalidEnd" @click="confirmRule" />
      <Button v-else-if="selected" label="Delete permanently" severity="danger" :disabled="saving" @click="confirmRule" />
    </template>
  </Dialog>
</template>

<style scoped>
.confirmation, li { overflow-wrap: anywhere; }
ul { padding-left: 0; }
li { display: flex; align-items: center; justify-content: space-between; gap: .75rem; padding: .6rem 0; font-size: .9rem; }
li + li { border-top: 1px solid var(--wt-surface-border); }
li button { flex-shrink: 0; }
small { display: block; color: var(--wt-text-muted); font-size: .8rem; }
</style>
