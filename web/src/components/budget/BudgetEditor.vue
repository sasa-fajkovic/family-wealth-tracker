<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import AutoComplete, { type AutoCompleteCompleteEvent } from 'primevue/autocomplete'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import { ApiError, saveBudgetState } from '../../api/client'
import { refreshBudget } from '../../composables/useBudgetMonth'
import type { BudgetAdjustment, BudgetBucket, BudgetState, BudgetTarget, BudgetTerms, Confidence, Frequency, Timing } from '../../types/budget'
import { activeRevision, amountInput, budgetGroups, inputCents, isMonth, monthName, shiftMonth } from '../../utils/budget'

const props = defineProps<{ state: BudgetState; target: BudgetTarget }>()
const emit = defineEmits<{ close: []; reload: [] }>()
const row = props.target.kind === 'occurrence' ? props.target.row : undefined
const scheduled = props.target.kind === 'occurrence' ? props.target.row.scheduled_month : props.target.month
const id = row?.id.split(':')[1] ?? (props.target.kind === 'skipped' ? props.target.ruleId : undefined)
const rule = row?.source === 'one-off' ? undefined : props.state.budget.rules.find(item => item.id === id)
const oneOff = row?.source === 'one-off' ? props.state.budget.one_offs.find(item => item.id === id) : undefined
const missing = (props.target.kind === 'occurrence' || props.target.kind === 'skipped') && !rule && !oneOff
const usual = rule && activeRevision(rule, scheduled)
const existing = rule?.exceptions.find(e => e.month === scheduled)
const newId = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('')

type Action = 'new-rule' | 'one-off' | 'occurrence' | 'revision' | 'skip' | 'restore' | 'end' | 'remove'
const initial: Action = props.target.kind === 'new-rule' ? 'new-rule'
  : props.target.kind === 'skipped' ? 'restore'
  : props.target.kind === 'new-one-off' || oneOff ? 'one-off' : 'occurrence'
const action = ref<Action>(initial)
const effective = ref(scheduled)
const form = reactive({
  label: '', category: '', bucket: 'fixed' as BudgetBucket, amount: '', month: scheduled,
  frequency: 'monthly' as Frequency, certainty: 'unscheduled' as Confidence | 'unscheduled', day: '',
})
const saving = ref(false)
const error = ref('')
const conflict = ref(false)
const ruleForm = computed(() => action.value === 'new-rule' || action.value === 'revision')
const hasFields = computed(() => ruleForm.value || action.value === 'one-off' || action.value === 'occurrence')
const title = props.target.kind === 'new-rule' ? 'New recurring rule'
  : props.target.kind === 'new-one-off' ? 'New one-off item' : row?.label ?? usual?.label ?? 'Budget item'

function fieldsFor(scope: Action, month: string) {
  const revision = rule && activeRevision(rule, month)
  const terms = scope === 'revision' ? revision : row
  const due = scope === 'revision' ? revision?.due : row?.date && row.confidence
    ? { day: Number(row.date.slice(-2)), confidence: row.confidence } : undefined
  return {
    label: terms?.label ?? '', category: terms?.category ?? '', bucket: terms?.bucket ?? 'fixed',
    amount: terms ? amountInput(terms.amount_cents) : '', certainty: due?.confidence ?? 'unscheduled',
    day: String(due?.day ?? ''),
  }
}

function changedFields(scope: Action, month: string) {
  const defaults = fieldsFor(scope, month)
  const keys = Object.keys(defaults) as (keyof typeof defaults)[]
  const changes = Object.fromEntries(keys.filter(key => String(form[key]) !== String(defaults[key])).map(key => [key, form[key]]))
  if ('day' in changes || 'certainty' in changes) Object.assign(changes, { day: form.day, certainty: form.certainty })
  return changes
}

const drafts = new Map<Action, typeof form>()
watch(action, (scope, previous) => {
  error.value = ''
  if (previous) drafts.set(previous, { ...form })
  const saved = drafts.get(scope)
  if (saved) {
    Object.assign(form, saved)
    return
  }
  const transfer = (previous === 'occurrence' && scope === 'revision') || (previous === 'revision' && scope === 'occurrence')
  const changes = transfer ? changedFields(previous, effective.value) : {}
  Object.assign(form, fieldsFor(scope, effective.value), { month: row?.month ?? scheduled }, changes)
}, { immediate: true })

watch(effective, (month, previous) => {
  if (action.value !== 'revision' || !rule || !isMonth(month)) return
  const changes = changedFields('revision', previous)
  Object.assign(form, fieldsFor('revision', month), changes)
})

const maxDay = computed(() => {
  if (ruleForm.value || !isMonth(form.month)) return 31
  const date = new Date(form.month + '-01T00:00:00Z')
  date.setUTCMonth(date.getUTCMonth() + 1, 0)
  return date.getUTCDate()
})
const futureRevision = computed(() => rule?.revisions.find(r => r.effective_from > effective.value))
const categories = [...new Set([
  ...props.state.budget.rules.flatMap(r => r.revisions.map(v => v.category)),
  ...props.state.budget.rules.flatMap(r => r.exceptions.flatMap(e => 'category' in e && e.category ? [e.category] : [])),
  ...props.state.budget.one_offs.map(o => o.category),
])].sort()
const suggestions = ref<string[]>([])

function suggestCategories({ originalEvent, query }: AutoCompleteCompleteEvent) {
  const search = originalEvent.type === 'input' ? query.trim().toLowerCase() : ''
  suggestions.value = categories.filter(name => name.toLowerCase().includes(search))
}

function termsFromForm(): BudgetTerms {
  if (!form.label.trim() || !form.category.trim()) throw new Error('Enter a name and a category.')
  return { label: form.label.trim(), category: form.category.trim(), bucket: form.bucket, amount_cents: inputCents(form.amount) }
}

function timingFromForm(month: string): Timing {
  if (!isMonth(month)) throw new Error('Choose a valid month.')
  if (form.certainty === 'unscheduled') return { month }
  const day = Number(form.day)
  if (!Number.isInteger(day) || day < 1 || day > maxDay.value) throw new Error(`Enter a day between 1 and ${maxDay.value}.`)
  return { month, due: { day, confidence: form.certainty } }
}

function adjustOccurrence(): BudgetAdjustment {
  if (!row || !usual) throw new Error('Reload the budget to edit this occurrence.')
  const terms = termsFromForm()
  const edit: BudgetAdjustment = existing && !('skip' in existing) ? { ...existing } : { month: scheduled }
  if (terms.label !== row.label) edit.label = terms.label === usual.label ? undefined : terms.label
  if (terms.category !== row.category) edit.category = terms.category === usual.category ? undefined : terms.category
  if (terms.bucket !== row.bucket) edit.bucket = terms.bucket === usual.bucket ? undefined : terms.bucket
  if (terms.amount_cents !== row.amount_cents) edit.amount_cents = terms.amount_cents === usual.amount_cents ? undefined : terms.amount_cents
  const timing = timingFromForm(form.month)
  const day = row.date ? Number(row.date.slice(-2)) : undefined
  if (timing.month !== row.month || timing.due?.day !== day || (timing.due?.confidence ?? null) !== row.confidence) {
    const ruleDay = usual.due && Math.min(usual.due.day, maxDay.value)
    const inheritsTiming = timing.month === scheduled && timing.due?.day === ruleDay && timing.due?.confidence === usual.due?.confidence
    edit.timing = inheritsTiming ? undefined : timing
  }
  return edit
}

function updatedPlan() {
  const budget = structuredClone(props.state.budget)
  const editedRule = budget.rules.find(r => r.id === id)
  switch (action.value) {
    case 'new-rule':
    case 'revision': {
      if (!isMonth(effective.value) || (action.value === 'revision' && effective.value < scheduled)) throw new Error('Choose a valid effective month.')
      if (editedRule?.end_from && effective.value >= editedRule.end_from) throw new Error('Choose a month before the rule ends.')
      const revision = { ...termsFromForm(), effective_from: effective.value, due: timingFromForm(effective.value).due }
      if (!editedRule) {
        budget.rules.push({ id: newId, frequency: form.frequency, revisions: [revision], exceptions: [] })
      } else {
        editedRule.revisions = [...editedRule.revisions.filter(r => r.effective_from !== effective.value), revision]
          .sort((a, b) => a.effective_from.localeCompare(b.effective_from))
      }
      break
    }
    case 'one-off': {
      const item = { ...termsFromForm(), id: oneOff?.id ?? newId, timing: timingFromForm(form.month) }
      budget.one_offs = [...budget.one_offs.filter(o => o.id !== item.id), item]
      break
    }
    case 'remove':
      budget.one_offs = budget.one_offs.filter(o => o.id !== id)
      break
    case 'end':
      if (editedRule) editedRule.end_from = scheduled
      break
    case 'restore':
    case 'skip':
    case 'occurrence': {
      if (!editedRule) throw new Error('Reload the budget to edit this rule.')
      editedRule.exceptions = editedRule.exceptions.filter(e => e.month !== scheduled)
      if (action.value === 'skip') editedRule.exceptions.push({ month: scheduled, skip: true })
      if (action.value === 'occurrence') {
        const edit = adjustOccurrence()
        if (Object.values(edit).filter(v => v !== undefined).length > 1) editedRule.exceptions.push(edit)
      }
      break
    }
  }
  return { revision: props.state.revision, budget }
}

async function save() {
  if (saving.value || conflict.value || missing) return
  saving.value = true
  error.value = ''
  try {
    await saveBudgetState(updatedPlan())
    emit('close')
    refreshBudget()
  } catch (e) {
    conflict.value = e instanceof ApiError && e.status === 409
    error.value = conflict.value ? 'The budget changed while you were editing. Reload the latest plan and reapply your change.'
      : e instanceof Error ? e.message : 'Could not save your change.'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Dialog :visible="true" modal :header="title" :closable="!saving" :close-on-escape="!saving" :draggable="false"
    :style="{ width: '31rem', maxWidth: '95vw' }" :pt="{ mask: { class: 'wt-sheet-mask' }, root: { class: 'wt-sheet' } }"
    @update:visible="visible => { if (!visible && !saving) emit('close') }">
    <form id="budget-editor-form" class="budget-form wt-fields" @submit.prevent="save">
      <fieldset :disabled="saving || conflict || missing" class="m-0 p-0 border-0 grid gap-4 min-w-0">
        <label v-if="rule || oneOff">Applies to
          <select v-model="action">
            <template v-if="rule">
              <option v-if="target.kind !== 'skipped'" value="occurrence">This occurrence only</option>
              <option v-if="target.kind !== 'skipped'" value="revision">Recurring rule from a month</option>
              <option v-if="target.kind !== 'skipped'" value="skip">Skip this occurrence</option>
              <option v-if="existing" value="restore">Restore rule defaults</option>
              <option value="end">End rule from {{ monthName(scheduled) }}</option>
            </template>
            <template v-else>
              <option value="one-off">This one-off item</option>
              <option value="remove">Remove this one-off item</option>
            </template>
          </select>
        </label>
        <template v-if="hasFields">
          <label v-if="ruleForm">Effective from
            <input v-model.lazy="effective" type="month" required :min="rule ? scheduled : '0001-01'" :max="rule?.end_from ? shiftMonth(rule.end_from, -1) : '9999-12'">
          </label>
          <p v-if="action === 'revision' && futureRevision" class="m-0 text-sm">A later rule change takes effect in {{ monthName(futureRevision.effective_from) }}.</p>
          <label>Name <input v-model="form.label" type="text" required></label>
          <div class="grid gap-1.5 min-w-0">
            <label for="budget-category">Category</label>
            <AutoComplete v-model="form.category" input-id="budget-category" fluid complete-on-focus
              :dropdown="categories.length > 0" :suggestions="suggestions" :delay="0" :show-empty-message="false"
              :pt="{ pcInputText: { root: { required: true } }, dropdown: { 'aria-label': 'Show all categories' } }"
              placeholder="Select or type a category" @complete="suggestCategories" />
          </div>
          <div class="grid grid-cols-2 gap-3">
            <label>Budget group
              <select v-model="form.bucket"><option v-for="(label, key) in budgetGroups" :key="key" :value="key">{{ label }}</option></select>
            </label>
            <label>Amount (€) <input v-model="form.amount" inputmode="decimal" type="text" required></label>
          </div>
          <label v-if="action === 'new-rule'">Frequency
            <select v-model="form.frequency"><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="yearly">Yearly</option></select>
          </label>
          <label v-if="!ruleForm">Occurrence month <input v-model="form.month" type="month" min="0001-01" max="9999-12" required></label>
          <div class="grid grid-cols-2 gap-3">
            <label>Date certainty
              <select v-model="form.certainty"><option value="unscheduled">Unscheduled</option><option value="known">Known</option><option value="estimated">Estimated</option></select>
            </label>
            <label v-if="form.certainty !== 'unscheduled'">Day <input v-model="form.day" type="number" min="1" :max="maxDay" required></label>
          </div>
        </template>
        <p v-else-if="action === 'skip'" class="m-0">Skip the {{ monthName(scheduled) }} occurrence. Later occurrences follow the rule.</p>
        <p v-else-if="action === 'end'" class="m-0">Stop scheduled occurrences starting in {{ monthName(scheduled) }}. Earlier months keep their history.</p>
        <p v-else-if="action === 'restore'" class="m-0">Use the recurring rule’s amount and timing for {{ monthName(scheduled) }}.</p>
        <p v-else-if="action === 'remove'" class="m-0">Remove this item from {{ monthName(scheduled) }}?</p>
      </fieldset>
      <p v-if="error || missing" role="alert" class="text-sm text-red-700 dark:text-red-300">{{ error || 'This item changed. Reload the latest budget.' }}</p>
    </form>
    <template #footer>
      <Button label="Cancel" severity="secondary" outlined :disabled="saving" @click="emit('close')" />
      <Button v-if="conflict || missing" label="Reload budget" @click="emit('reload')" />
      <Button v-else type="submit" form="budget-editor-form" :label="saving ? 'Saving…' : 'Save'" :disabled="saving" />
    </template>
  </Dialog>
</template>

<style scoped>
.budget-form label { display: grid; gap: .35rem; min-width: 0; font-size: .875rem; font-weight: 600; }
</style>
