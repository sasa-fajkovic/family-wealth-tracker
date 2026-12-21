<script setup lang="ts">
import { tr } from '../../i18n'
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
    title: tr('deleteForever', { label }),
    message: tr('thisWillRemoveTheRuleItsPaymentsAnd'),
    action: tr('confirmDeletion'),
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
    error.value = conflict.value ? tr('theBudgetChangedReloadBeforeChangingThisRule')
      : e instanceof Error ? e.message : tr('couldNotUpdateTheRule')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Dialog visible modal :header="ending ? $t('endRecurringRule') : selected ? $t('deleteRecurringRuleLabel') : $t('recurringRules')" :dismissable-mask="!saving" :draggable="false"
    :closable="!saving" :close-on-escape="!saving" :style="{ width: '32rem', maxWidth: '95vw' }"
    :pt="{ mask: { class: 'wt-sheet-mask' }, root: { class: 'wt-sheet' } }" @show="focus" @update:visible="emit('close')">
    <div v-if="selected" class="grid gap-3 confirmation">
      <div>
        <strong>{{ [...new Set(selected.revisions.map(r => r.label))].join(' / ') }}</strong>
        <small>{{ selected.revisions[0].category }} · {{ budgetMoney(selected.revisions[0].amount_cents) }} {{ selected.frequency }} {{ $t('fromLabel') }} {{ monthName(selected.revisions[0].effective_from) }}</small>
        <small v-if="selected.end_from">{{ $t('endMonth') }} {{ monthName(selected.end_from) }}</small>
      </div>
      <RuleEnd v-if="ending" v-model="stopFrom" :start="selected.revisions[0].effective_from" :removable="!!selected.end_from" />
      <p v-else>{{ $t('thisPermanentlyRemovesTheRuleFrom') }} <strong>{{ $t('allMonthsLabel') }}</strong>{{ $t('includingPastBudgetsChangesAndExceptionsThisCannot') }}</p>
      <Button v-if="!ending" text :label="$t('endFromAMonthInstead')" icon="pi pi-calendar-minus" :disabled="saving || conflict" @click="endRule(selected)" />
      <p v-if="error" role="alert" class="text-sm text-red-700 dark:text-red-300">{{ error }}</p>
    </div>
    <div v-else class="wt-fields">
      <input ref="search" v-model="query" class="mt-1" autofocus type="search" :aria-label="$t('searchRules')" :placeholder="$t('searchByNameOrCategory')">
      <ul class="mt-3">
        <li v-for="{ rule: item, terms, ended } in rules" :key="item.id">
          <div class="min-w-0 flex-1">
            <strong>{{ terms.label }}</strong>
            <small>{{ terms.category }} · {{ budgetMoney(terms.amount_cents) }} {{ item.frequency }}</small>
            <small>{{ $t('from') }} {{ monthName(item.revisions[0].effective_from) }}<template v-if="item.end_from"> · {{ ended ? $t('ended') : $t('ends') }} {{ monthName(item.end_from) }}</template></small>
          </div>
          <Button :label="item.end_from ? $t('changeEnd') : $t('endRule')" text :aria-label="(item.end_from ? $t('changeEndFor') + ' ' : $t('endRuleFor') + ' ') + terms.label"
            @click="endRule(item)" />
          <Button icon="pi pi-trash" text severity="danger" :aria-label="$t('deleteLabel') + ' ' + terms.label" :title="$t('deleteRecurringRule')"
            @click="selected = item; nextTick(focus)" />
        </li>
      </ul>
      <p v-if="!rules.length" role="status">{{ $t('noMatchingRules') }}</p>
    </div>
    <template #footer>
      <Button ref="cancel" :label="selected ? $t('cancel') : $t('done')" :autofocus="!!selected" severity="secondary" outlined :disabled="saving" @click="back" />
      <Button v-if="conflict" :label="$t('reloadBudget')" @click="emit('reload')" />
      <Button v-else-if="ending" :label="stopFrom || !selected?.end_from ? $t('saveEndMonth') : $t('saveWithoutEndDate')" :disabled="saving || invalidEnd" @click="confirmRule" />
      <Button v-else-if="selected" :label="$t('deletePermanently')" severity="danger" :disabled="saving" @click="confirmRule" />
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
