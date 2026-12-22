<script setup lang="ts">
import { tr } from '../../i18n'
import { budgetRemoval } from '../../utils/budgetRemoval'
import { useDangerConfirm } from '../../composables/useDangerConfirm'
import { CalendarMinus, CalendarPlus } from '@lucide/vue'
import IconField from '../ui/IconField.vue'
import type { Asset, HouseholdMonth } from '../../types'
import { plannedAmount } from '../../utils/budgetPlan'
import IncomeReceiptDialog from './IncomeReceiptDialog.vue'
import HouseholdLinkField from './HouseholdLinkField.vue'
import IncomeFromBalances from './IncomeFromBalances.vue'
import type { IncomeDraft } from '../../utils/budgetIncome'
import RuleEnd from './RuleEnd.vue'
import RecurringRules from './RecurringRules.vue'
import ChoiceField from '../ui/ChoiceField.vue'
import SuggestionField from '../ui/SuggestionField.vue'
import { computed, nextTick, provide, reactive, ref, shallowRef, watch } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import { ApiError, saveBudgetState } from '../../api/client'
import { budgetCategories, sectionFor, setCategoryIcon } from '../../utils/budgetCategories'
import { refreshBudget } from '../../composables/useBudgetMonth'
import type { BudgetAdjustment, BudgetBucket, BudgetIcon, BudgetState, BudgetTarget, BudgetTerms, Confidence, Frequency, Timing } from '../../types/budget'
import { activeRevision, amountInput, budgetGroups, budgetId, budgetMoney, categoryName, inputCents, isMonth, monthName, resumeRule, ruleInEffect, setBudgetRevision, setRuleEnd, shiftMonth, stopRuleFrom, weeklySchedule } from '../../utils/budget'

const confirmDanger = useDangerConfirm()
const props = defineProps<{ state: BudgetState; target: BudgetTarget }>()
const emit = defineEmits<{ close: []; reload: []; created: [month: string, category: string, bucket: BudgetBucket] }>()
const deleting = ref(false)
const day = props.target.kind === 'new-rule' ? props.target.day : undefined
const preset = props.target.kind === 'new-rule' ? props.target.defaults : undefined
const groupOptions = Object.entries(budgetGroups).filter(([value]) => !preset || value !== 'income').map(([value, label]) => ({ value, label }))
const row = props.target.kind === 'occurrence' ? props.target.row : undefined
const receiving = ref(props.target.kind === 'occurrence' && props.target.receive)
const scheduled = props.target.kind === 'occurrence' ? props.target.row.scheduled_month : props.target.month
const id = row?.source_id ?? (props.target.kind === 'skipped' ? props.target.ruleId : undefined)
const rule = row?.source === 'one-off' ? undefined : props.state.budget.rules.find(item => item.id === id)
const oneOff = row?.source === 'one-off' ? props.state.budget.one_offs.find(item => item.id === id) : undefined
const missing = (props.target.kind === 'occurrence' || props.target.kind === 'skipped') && !rule && !oneOff
const usual = rule && activeRevision(rule, scheduled)
const existing = rule?.exceptions.find(e => e.month === scheduled)
const newId = budgetId()
const assetId = ref(rule?.asset_id)
const household = shallowRef<HouseholdMonth>()
const expenseId = ref('')
const linksOpen = ref(false)
const loadingSource = ref(!!(preset?.assetId || preset?.expenseId))
const originalIcon = rule?.icon ?? oneOff?.icon
const itemIcon = ref(originalIcon)
const newCategoryIcon = ref<BudgetIcon>()

type Action = 'new-rule' | 'one-off' | 'occurrence' | 'revision' | 'skip' | 'restore' | 'end' | 'remove'
const initial: Action = props.target.kind === 'new-rule' ? 'new-rule'
  : props.target.kind === 'skipped' ? 'restore'
  : props.target.kind === 'new-one-off' || oneOff ? 'one-off'
  : row?.source === 'override' ? 'occurrence' : 'revision'
const action = ref<Action>(initial)
const effective = ref(scheduled)
const copiedOnce = !!(rule && existing && 'active' in existing && existing.active && !ruleInEffect(rule, scheduled))
const stopFrom = ref(copiedOnce ? scheduled : rule ? rule.end_from ?? scheduled : '')
const endVisible = ref(false)
const start = rule?.revisions[0].effective_from ?? scheduled
const form = reactive({
  label: '', property: '', category: '', bucket: 'fixed' as BudgetBucket, amount: '', month: scheduled,
  frequency: (rule?.frequency ?? (day ? 'once' : 'monthly')) as Frequency | 'once', certainty: 'unscheduled' as Confidence | 'unscheduled', day: '',
})
const saving = ref(false)
const error = ref('')
const conflict = ref(false)
const ruleForm = computed(() => action.value === 'new-rule' || action.value === 'revision')
const hasFields = computed(() => ruleForm.value || action.value === 'one-off' || action.value === 'occurrence')
const title = day ? tr('addPayment') : preset ? (preset.bucket === 'income' ? tr('addIncome') : tr('addExpense'))
  : props.target.kind === 'new-rule' ? tr('newRecurringRule')
  : props.target.kind === 'new-one-off' ? tr('newOneOffItem') : row?.label ?? usual?.label ?? tr('budgetItem')

function currentOverride(month: string) {
  if (month === scheduled && row?.month === scheduled && existing && !('skip' in existing)) return existing
}

function fieldsFor(scope: Action, month: string) {
  const revision = rule && activeRevision(rule, month)
  const override = currentOverride(month)
  const terms = scope === 'revision' && !override ? revision : row
  const due = scope === 'revision' && !override?.timing ? revision?.due : row?.date && row.confidence
    ? { day: Number(row.date.slice(-2)), confidence: row.confidence } : undefined
  return {
    property: terms?.property_id ?? '', label: terms?.label ?? '', category: terms?.category ?? preset?.category ?? '', bucket: terms?.bucket ?? preset?.bucket ?? 'fixed',
    amount: terms ? amountInput('plan_id' in terms ? plannedAmount(terms) : terms.amount_cents) : '', certainty: due?.confidence ?? (day ? 'known' : 'unscheduled'),
    day: String(due?.day ?? day ?? ''),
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
  const changes = previous ? changedFields(previous, effective.value) : {}
  if (previous && (drafts.has(previous) || Object.keys(changes).length || form.month !== (row?.month ?? scheduled))) {
    drafts.set(previous, { ...form })
  }
  const saved = drafts.get(scope)
  if (saved) {
    Object.assign(form, saved)
    return
  }
  const transfer = (previous === 'occurrence' && scope === 'revision') || (previous === 'revision' && scope === 'occurrence')
  Object.assign(form, fieldsFor(scope, effective.value), { month: row?.month ?? scheduled }, transfer ? changes : {})
}, { immediate: true })

watch(effective, (month, previous) => {
  if (action.value !== 'revision' || !rule || !isMonth(month)) return
  const changes = changedFields('revision', previous)
  Object.assign(form, fieldsFor('revision', month), changes)
})

const itemMonth = computed(() => ruleForm.value ? effective.value : form.month)
const weekly = computed(() => form.frequency === 'weekly')
const optionalEnd = computed(() => action.value === 'new-rule' && form.frequency !== 'once')
const canSchedule = computed(() => !weekly.value && form.certainty === 'unscheduled')
const firstDate = ref(rule?.first_date ?? '')
watch(weekly, enabled => {
  if (!enabled || rule) return
  const date = effective.value + '-' + String(Number(form.day) || 1).padStart(2, '0')
  firstDate.value = weeklySchedule(date, effective.value) ? date : effective.value + '-01'
})
watch(firstDate, date => {
  if (!rule && weekly.value && isMonth(date.slice(0, 7))) effective.value = date.slice(0, 7)
})
const schedulePreview = computed(() => weekly.value && weeklySchedule(firstDate.value, itemMonth.value))
const weeklyTotal = computed(() => {
  if (!schedulePreview.value) return null
  try {
    const total = inputCents(form.amount) * schedulePreview.value.days.length
    return Number.isSafeInteger(total) ? budgetMoney(total) : null
  } catch { return null }
})
const maxDay = computed(() => {
  if ((ruleForm.value && form.frequency !== 'once') || !isMonth(itemMonth.value)) return 31
  const date = new Date(itemMonth.value + '-01T00:00:00Z')
  date.setUTCMonth(date.getUTCMonth() + 1, 0)
  return date.getUTCDate()
})
const futureRevision = computed(() => rule?.revisions.find(r => r.effective_from > effective.value))
const categories = computed(() => {
  const section = sectionFor(form.bucket)
  const type = section === 'income' ? 'cash-inflow' : 'expense'
  const names = new Set(budgetCategories(props.state.budget, itemMonth.value, section))
  for (const category of household.value?.categories ?? []) {
    if (category.type === type) names.add(category.name)
  }
  return [...names].sort((a, b) => a.localeCompare(b))
})
const expenseChoices = computed(() => {
  const snapshot = household.value
  if (!snapshot) return []
  const groups = new Map(snapshot.categories.map(c => [c.id, c.name]))
  return (snapshot.expenses ?? []).flatMap(item => {
    const category = groups.get(item.category_id)
    if (!category || (preset?.category && preset.category !== category) || (item.payments.length && item.id !== expenseId.value)) return []
    return [{ value: item.id, label: item.name + ' · ' + category, category, item }]
  }).sort((a, b) => a.label.localeCompare(b.label))
})
function chooseExpense(id: string) {
  const choice = expenseChoices.value.find(option => option.value === id)
  expenseId.value = choice?.value ?? ''
  form.label = choice?.item.name ?? ''
  form.category = choice?.category ?? preset?.category ?? ''
  itemIcon.value = choice?.item.icon ?? undefined
  previousCategory.value = undefined
  newCategoryIcon.value = undefined
  if (choice) nextTick(() => amountField.value?.focus())
}
function loadHousehold(snapshot: HouseholdMonth) {
  household.value = snapshot
  if (!preset?.expenseId || !loadingSource.value) return
  chooseExpense(preset.expenseId)
  if (expenseId.value) loadingSource.value = false
  else error.value = tr('thisExpenseIsUnavailableOrAlreadyScheduledReopen')
}
watch(() => form.bucket, (bucket, previous) => {
  if (sectionFor(bucket) === sectionFor(previous) || rule || oneOff) return
  if (expenseId.value) chooseExpense('')
  form.category = ''
})
const previousCategory = ref<string>()
const categoryInput = ref<HTMLInputElement>()
const dueDay = ref<HTMLInputElement>()
const amountField = ref<HTMLInputElement>()
function chooseAsset(item?: Asset, category?: string, cents?: number) {
  loadingSource.value = false
  assetId.value = item?.id
  if (!item || rule) return
  form.label = item.name
  if (!preset?.category && category) form.category = category
  itemIcon.value = item.icon ?? undefined
  if (form.bucket === 'income') form.amount = cents === undefined ? '' : amountInput(cents)
  nextTick(() => amountField.value?.focus())
}
function useIncome(draft: IncomeDraft) {
  form.amount = amountInput(draft.cents)
  if (!form.label.trim()) form.label = draft.label
  if (!form.category.trim() && previousCategory.value === undefined) form.category = draft.category
  nextTick(() => amountField.value?.focus())
}
function schedule() {
  form.certainty = 'known'
  nextTick(() => dueDay.value?.focus())
}
function toggleNewCategory() {
  newCategoryIcon.value = undefined
  if (previousCategory.value === undefined) {
    previousCategory.value = form.category
    form.category = ''
    nextTick(() => categoryInput.value?.focus())
  } else {
    form.category = previousCategory.value
    previousCategory.value = undefined
  }
}

function termsFromForm(): BudgetTerms {
  if (!form.label.trim() || !form.category.trim()) throw new Error(tr('enterANameAndACategory'))
  return {
    ...(!assetId.value && form.bucket !== 'income' && form.property && { property_id: form.property }),
    label: form.label.trim(), category: categoryName(categories.value, form.category), bucket: form.bucket, amount_cents: inputCents(form.amount) }
}

function timingFromForm(month: string): Timing {
  if (!isMonth(month)) throw new Error(tr('chooseAValidMonth'))
  if (weekly.value || form.certainty === 'unscheduled') return { month }
  const day = Number(form.day)
  if (!Number.isInteger(day) || day < 1 || day > maxDay.value) throw new Error(tr('dayBetween', { max: maxDay.value }))
  return { month, due: { day, confidence: form.certainty } }
}

function adjustOccurrence(): BudgetAdjustment {
  if (!row || !usual) throw new Error(tr('reloadTheBudgetToEditThisOccurrence'))
  const terms = termsFromForm()
  const edit: BudgetAdjustment = existing && !('skip' in existing) ? { ...existing } : { month: scheduled }
  if ((terms.property_id ?? null) !== (row.property_id ?? null)) {
    edit.property_id = terms.property_id ?? null
  }
  if (terms.label !== row.label) edit.label = terms.label === usual.label ? undefined : terms.label
  if (terms.category !== row.category) edit.category = terms.category === usual.category ? undefined : terms.category
  if (terms.bucket !== row.bucket) edit.bucket = terms.bucket === usual.bucket ? undefined : terms.bucket
  if (terms.amount_cents !== plannedAmount(row)) edit.amount_cents = terms.amount_cents
  const timing = timingFromForm(form.month)
  const day = row.date ? Number(row.date.slice(-2)) : undefined
  if (!weekly.value && (timing.month !== row.month || timing.due?.day !== day || (timing.due?.confidence ?? null) !== row.confidence)) {
    const ruleDay = usual.due && Math.min(usual.due.day, maxDay.value)
    const inheritsTiming = timing.month === scheduled && timing.due?.day === ruleDay && timing.due?.confidence === usual.due?.confidence
    edit.timing = inheritsTiming ? undefined : timing
  }
  if (!existing && Object.keys(edit).length === 1) edit.amount_cents = terms.amount_cents
  return edit
}

function updatedPlan() {
  const budget = structuredClone(props.state.budget)
  const editedRule = rule && budget.rules.find(r => r.id === rule.id)
  const appearance = {
    ...(itemIcon.value && { icon: itemIcon.value }),
    ...(expenseId.value && { expense_id: expenseId.value }),
  }
  const categoryChoice = previousCategory.value !== undefined || !categories.value.length ? newCategoryIcon.value : undefined
  if (hasFields.value && categoryChoice) {
    const { category, bucket } = termsFromForm()
    setCategoryIcon(budget, sectionFor(bucket), category, categoryChoice)
  }
  const linkChanged = hasFields.value && editedRule && assetId.value !== editedRule.asset_id
  if (linkChanged) {
    if (assetId.value) {
      editedRule.asset_id = assetId.value
      delete editedRule.expense_id
    } else delete editedRule.asset_id
  }
  if (hasFields.value && row && (itemIcon.value !== originalIcon || categoryChoice || linkChanged)) {
    const source = editedRule ?? budget.one_offs.find(item => item.id === row.source_id)
    if (!source) throw new Error(tr('reloadTheBudgetToEditThisItem'))
    if (itemIcon.value) source.icon = itemIcon.value
    else delete source.icon
    const sameScope = action.value === initial && effective.value === scheduled && form.month === row.month
    if (sameScope && !Object.keys(changedFields(action.value, effective.value)).length) {
      return { revision: props.state.revision, budget }
    }
  }
  switch (action.value) {
    case 'new-rule':
    case 'revision': {
      if (!isMonth(effective.value) || (action.value === 'revision' && effective.value < scheduled)) throw new Error(tr('chooseAValidEffectiveMonth'))
      if (editedRule && copiedOnce) resumeRule(editedRule, effective.value)
      if (editedRule?.end_from && effective.value >= editedRule.end_from) throw new Error(tr('chooseAMonthBeforeTheRuleEnds'))
      const terms = termsFromForm()
      const timing = timingFromForm(effective.value)
      if (form.frequency === 'once') {
        budget.one_offs.push({ ...terms, ...appearance, id: newId, timing })
        break
      }
      const revision = { ...terms, effective_from: effective.value, due: timing.due }
      if (!editedRule) {
        if (weekly.value && !schedulePreview.value) throw new Error(tr('chooseAValidFirstPaymentDate'))
        if (stopFrom.value && (!isMonth(stopFrom.value) || stopFrom.value <= effective.value)) throw new Error(tr('chooseAStopMonthAfterTheFirstPayment'))
        budget.rules.push({ id: newId, ...appearance, ...(assetId.value && { asset_id: assetId.value }), ...(stopFrom.value && { end_from: stopFrom.value }), frequency: form.frequency, revisions: [revision], exceptions: [],
          ...(weekly.value && { first_date: firstDate.value }) })
      } else {
        setBudgetRevision(editedRule, revision)
        if (currentOverride(effective.value)) editedRule.exceptions = editedRule.exceptions.filter(e => e.month !== scheduled)
      }
      break
    }
    case 'one-off': {
      const item = { ...termsFromForm(), ...appearance, id: oneOff?.id ?? newId, timing: timingFromForm(form.month) }
      budget.one_offs = [...budget.one_offs.filter(o => o.id !== item.id), item]
      break
    }
    case 'remove':
      budget.one_offs = budget.one_offs.filter(o => o.id !== id)
      break
    case 'end':
      if (!editedRule) throw new Error(tr('reloadTheBudgetToEditThisRule'))
      if (!stopFrom.value && editedRule.end_from && !copiedOnce) {
        setRuleEnd(editedRule)
        break
      }
      if (!isMonth(stopFrom.value) || stopFrom.value < start) throw new Error(tr('chooseAStopMonthOnOrAfterThe'))
      if (copiedOnce && stopFrom.value <= scheduled) stopRuleFrom(editedRule, stopFrom.value)
      else {
        if (copiedOnce) resumeRule(editedRule, scheduled)
        setRuleEnd(editedRule, stopFrom.value)
      }
      break
    case 'restore':
    case 'skip':
    case 'occurrence': {
      if (!editedRule) throw new Error(tr('reloadTheBudgetToEditThisRule'))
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
  if (saving.value || conflict.value || missing || loadingSource.value) return
  saving.value = true
  error.value = ''
  try {
    const next = updatedPlan()
    const method = action.value
    if (method === 'remove' || method === 'skip' || (method === 'end' && stopFrom.value)) {
      const label = row?.label ?? rule?.revisions[0].label ?? form.label
      if (!await confirmDanger(budgetRemoval(method, label, method === 'end' ? stopFrom.value : scheduled))) return
    }
    if (hasFields.value && rule?.asset_id && rule.asset_id !== assetId.value && !await confirmDanger({
      title: tr('changeTheHouseholdLink'),
      review: tr('thisChangesEveryMonthOfThisRuleRecorded'),
      message: tr('amountsShownInPreviousBudgetsMayChangeYou'),
      action: tr('changeLink'),
    })) return
    if (hasFields.value && rule && !rule.asset_id && assetId.value) {
      const linked = next.budget.rules.find(item => item.id === rule.id)
      const replacesProperty = rule.revisions.some(r => r.property_id)
        || rule.exceptions.some(edit => 'property_id' in edit && edit.property_id)
      if (linked && replacesProperty) {
        if (!await confirmDanger({
          title: tr('useTheDebtSProperty'),
          review: tr('everyMonthOfThisExpenseWillFollowThe'),
          message: tr('thisRemovesIndividualPropertyChoicesForPastAnd'),
          action: tr('useDebtLink'),
        })) return
        for (const revision of linked.revisions) delete revision.property_id
        linked.exceptions = linked.exceptions.filter(edit => {
          if ('property_id' in edit) delete edit.property_id
          return Object.values(edit).filter(v => v !== undefined).length > 1
        })
      }
    }
    await saveBudgetState(next)
    if (hasFields.value) emit('created', itemMonth.value, categoryName(categories.value, form.category), form.bucket)
    emit('close')
    refreshBudget()
  } catch (e) {
    conflict.value = e instanceof ApiError && e.status === 409
    error.value = conflict.value ? tr('theBudgetChangedWhileYouWereEditingReload')
      : e instanceof Error ? e.message : tr('couldNotSaveYourChange')
  } finally {
    saving.value = false
  }
}

const actions = computed(() => {
  if (!rule) return [
    { value: 'one-off', label: tr('thisOneOffItem') },
    { value: 'remove', label: tr('removeThisOneOffItem') },
  ]
  const options = []
  if (props.target.kind !== 'skipped') {
    options.push({ value: 'revision', label: tr('thisMonthAndFutureMonths') }, { value: 'occurrence', label: tr('thisMonthOnly') })
    options.push({ value: 'skip', label: weekly.value ? tr('skipAllPaymentsThisMonth') : tr('skipThisOccurrence') })
  }
  if (existing) options.push({ value: 'restore', label: tr('restoreRuleDefaults') })
  options.push({ value: 'end', label: tr('endRuleFromAMonth') })
  return options
})

provide('choicesLocked', computed(() => saving.value || conflict.value || missing))
</script>

<template>
  <IncomeReceiptDialog v-if="receiving && row?.link?.kind === 'income' && !row.link.archived" :row="row" :link="row.link" :revision="state.revision"
    @close="emit('close')" @reload="emit('reload')" @edit="receiving = false" />
  <RecurringRules v-else-if="deleting && rule" :rule="rule" :state="state" :month="scheduled" @close="deleting = false" @reload="emit('reload')" />
  <Dialog v-else :visible="true" modal :header="title" :closable="!saving" :close-on-escape="!saving" :dismissable-mask="!saving" :draggable="false"
    :style="{ width: '31rem', maxWidth: '95vw' }" :pt="{ mask: { class: 'wt-sheet-mask' }, root: { class: 'wt-sheet' } }"
    @update:visible="visible => { if (!visible && !saving) emit('close') }">
    <form id="budget-editor-form" class="budget-form wt-fields" @submit.prevent="save">
      <fieldset :disabled="saving || conflict || missing" class="m-0 p-0 border-0 grid gap-4 min-w-0">
        <ChoiceField v-if="rule || oneOff" :label="$t('appliesTo')" v-model="action"
          :options="actions" />
        <template v-if="hasFields">
          <button v-if="!rule && !oneOff && !assetId && !expenseId && !preset?.assetId && form.bucket !== 'income'"
            class="link-options-toggle" type="button" aria-controls="link-options" :aria-expanded="linksOpen" @click="linksOpen = !linksOpen">
            <i class="pi pi-link" aria-hidden="true" />{{ $t('linkHouseholdItem') }}
            <i :class="linksOpen ? 'pi pi-chevron-up' : 'pi pi-chevron-down'" aria-hidden="true" />
          </button>
          <div class="link-options" id="link-options">
            <HouseholdLinkField v-model:property="form.property" :allow-link="!expenseId && !oneOff && action !== 'one-off' && form.frequency === 'monthly'"
              :selected="assetId" :suggested="preset?.assetId" :income="form.bucket === 'income'" :month="itemMonth" :rules="state.budget.rules" :rule="rule" @select="chooseAsset" @loaded="loadHousehold" />
            <ChoiceField v-if="!rule && !oneOff && !assetId && form.bucket !== 'income' && expenseChoices.length"
              :label="$t('householdExpense')" :model-value="expenseId" @update:model-value="chooseExpense"
              :options="[{ value: '', label: $t('newExpense') }, ...expenseChoices]" />
          </div>
          <IncomeFromBalances v-if="!loadingSource && !assetId && form.bucket === 'income' && !weekly && isMonth(itemMonth)"
            :month="itemMonth" :rules="state.budget.rules" @use="useIncome" />
          <div class="grid min-[420px]:grid-cols-2 gap-3 budget-pair with-icon">
            <div v-if="expenseId" class="item-name"><span>{{ form.label }} · {{ form.category }}</span></div>
            <div v-else class="item-name">
              <IconField v-model="itemIcon" kind="item" :name="form.label" :section="sectionFor(form.bucket)"
                :once="action === 'one-off' || form.frequency === 'once'" />
              <label>{{ $t('name') }} <input v-model="form.label" type="text" :autofocus="true" required></label>
            </div>
            <label>{{ weekly ? $t('amountPerWeek') : !assetId ? $t('amount') : form.bucket === 'income' ? $t('expected') : $t('payment') }} <input ref="amountField" v-model="form.amount" inputmode="decimal" type="text" required></label>
          </div>
          <div v-if="!expenseId" class="category-input">
            <div class="item-name">
              <IconField v-if="(previousCategory !== undefined || !categories.length)" v-model="newCategoryIcon"
                kind="category" :name="form.category" :section="sectionFor(form.bucket)" />
              <SuggestionField v-if="previousCategory === undefined" v-model="form.category" :label="$t('category')" :options="categories" required
                :placeholder="categories.length ? $t('chooseOrEnterACategory') : $t('enterACategoryName')" />
              <label v-else>{{ $t('newCategory') }}
                <input ref="categoryInput" v-model="form.category" required :placeholder="$t('enterACategoryName')">
              </label>
            </div>
            <button v-if="categories.length" class="category-toggle" type="button" @click="toggleNewCategory">
              <template v-if="previousCategory === undefined"><i aria-hidden="true" class="pi pi-plus" /> {{ $t('newCategory') }}</template>
              <template v-else>{{ $t('chooseExisting') }}</template>
            </button>
          </div>
          <div :class="action !== 'new-rule' && (ruleForm || !weekly) ? 'edit-timing' : 'contents'">
            <ChoiceField v-if="!loadingSource && !assetId && preset?.bucket !== 'income'" :label="$t('paymentKind')" v-model="form.bucket" :options="groupOptions" />
            <div v-if="ruleForm" class="grid gap-3" :class="{ 'min-[420px]:grid-cols-2 budget-pair': action === 'new-rule', 'schedule-pair': action === 'new-rule' && !weekly }">
              <label v-if="weekly && !rule">{{ $t('firstPayment') }}
                <input v-model="firstDate" type="date" min="0001-01-01" max="9999-12-31" required>
              </label>
              <label v-else>{{ form.frequency === 'once' ? $t('month') : $t('startsIn') }}
                <input v-model.lazy="effective" type="month" required :min="rule ? scheduled : '0001-01'" :max="rule?.end_from && !copiedOnce ? shiftMonth(rule.end_from, -1) : '9999-12'">
              </label>
              <ChoiceField v-if="action === 'new-rule' && !assetId && !loadingSource" :label="$t('frequency')" v-model="form.frequency"
                :options="[{ value: 'weekly', label: $t('weekly') }, { value: 'monthly', label: $t('monthly') }, { value: 'quarterly', label: $t('quarterly') }, { value: 'yearly', label: $t('yearly') }, ...(preset || day ? [{ value: 'once', label: 'One-off' }] : [])]" />
            </div>
            <label v-if="!ruleForm && !weekly && !assetId">{{ $t('month') }} <input v-model="form.month" type="month" min="0001-01" max="9999-12" required></label>
          </div>
          <RuleEnd v-if="optionalEnd && endVisible" v-model="stopFrom" :start="effective" optional />
          <p v-if="copiedOnce && action === 'occurrence'" class="m-0 text-sm">{{ $t('copiedForThisMonthOnlyChooseThisMonth') }}</p>
          <p v-else-if="rule?.end_from && !copiedOnce" class="m-0 text-sm">{{ $t('thisRuleStopsFrom') }} {{ monthName(rule.end_from) }}.</p>
          <p v-if="action === 'revision' && currentOverride(effective)" class="m-0 text-sm">{{ $t('savingMakesThisMonthSDetailsTheRecurring') }}</p>
          <p v-if="action === 'revision' && futureRevision" class="m-0 text-sm">{{ $t('aLaterRuleChangeTakesEffectIn') }} {{ monthName(futureRevision.effective_from) }}.</p>
          <div v-if="weekly" class="weekly-preview" role="status">
            <template v-if="schedulePreview">
              <strong>{{ $t('every') }} {{ schedulePreview.weekday }}<span v-if="weeklyTotal"> · {{ weeklyTotal }} {{ $t('totalLabel') }}</span></strong>
              <span>{{ $t('paymentsCount', schedulePreview.days.length) }} {{ $t('in') }} {{ monthName(itemMonth) }} · {{ schedulePreview.days.join(', ') }}</span>
              <span v-if="rule">{{ $t('changesApplyToAllWeeklyPaymentsInThe') }}</span>
            </template>
            <span v-else>{{ $t('chooseTheFirstPaymentDateToSetThe') }}</span>
          </div>
          <div v-else-if="!canSchedule" class="grid min-[420px]:grid-cols-2 gap-3 budget-pair">
            <ChoiceField :label="$t('timing')" v-model="form.certainty"
              :options="[{ value: 'unscheduled', label: $t('noDate') }, { value: 'known', label: $t('exact') }, { value: 'estimated', label: $t('estimated') }]" />
            <label v-if="form.certainty !== 'unscheduled'">{{ $t('day') }} <input ref="dueDay" v-model="form.day" inputmode="numeric" type="number" min="1" :max="maxDay" required></label>
          </div>
          <div v-if="canSchedule || (optionalEnd && !endVisible)" class="schedule-options">
            <button v-if="canSchedule" type="button" class="budget-schedule" :aria-label="$t('addAPaymentDay')" @click="schedule">
              <CalendarPlus aria-hidden="true" /> {{ $t('paymentDay') }}
            </button>
            <button v-if="optionalEnd && !endVisible" type="button" class="budget-schedule" @click="endVisible = true">
              <CalendarMinus aria-hidden="true" /> {{ $t('setEndMonth') }}
            </button>
          </div>
        </template>
        <p v-else-if="copiedOnce && (action === 'restore' || action === 'skip')" class="m-0">{{ $t('removeThisMonthSCopyAndKeepThe') }}</p>
        <p v-else-if="action === 'skip' && weekly" class="m-0">{{ $t('skipAllWeeklyPaymentsIn') }} {{ monthName(scheduled) }}. Resume next month.</p>
        <p v-else-if="action === 'skip'" class="m-0">{{ $t('skipThe') }} {{ monthName(scheduled) }} {{ $t('occurrenceLaterOccurrencesFollowTheRule') }}</p>
        <RuleEnd v-else-if="action === 'end'" v-model="stopFrom" :start="start" :removable="!!rule?.end_from && !copiedOnce" />
        <p v-else-if="action === 'restore'" class="m-0">{{ $t('useTheRecurringRuleSAmountAndTiming') }} {{ monthName(scheduled) }}.</p>
        <p v-else-if="action === 'remove'" class="m-0">{{ $t('removeThisItemFrom') }} {{ monthName(scheduled) }}?</p>
      </fieldset>
      <p v-if="error || missing" role="alert" class="text-sm text-red-700 dark:text-red-300">{{ error || $t('thisItemChangedReloadTheLatestBudget') }}</p>
    </form>
    <template #footer>
      <div v-if="rule" class="rule-actions">
        <Button v-if="action !== 'end'" :label="rule.end_from && !copiedOnce ? $t('changeEnd') : $t('endRule')" text icon="pi pi-calendar-minus"
          :disabled="saving || conflict" @click="action = 'end'" />
        <Button :label="$t('deleteRule')" :aria-label="$t('deleteRecurringRule')" text icon="pi pi-trash" severity="danger"
          :disabled="saving || conflict" @click="deleting = true" />
      </div>
      <Button :label="$t('cancel')" severity="secondary" outlined :disabled="saving" @click="emit('close')" />
      <Button v-if="conflict || missing" :label="$t('reloadBudget')" @click="emit('reload')" />
      <Button v-else type="submit" form="budget-editor-form" :label="saving ? $t('saving') : $t('save')" :disabled="saving || loadingSource" />
    </template>
  </Dialog>
</template>

<style scoped>
.rule-actions { display: flex; flex-wrap: wrap; margin-right: auto; gap: .25rem; }
.link-options { display: contents; }
.link-options-toggle { display: none; }
@media (max-width: 640px) {
  .link-options-toggle:has(+ .link-options > *) {
    display: flex;
    align-items: center;
    gap: .5rem;
    color: var(--wt-accent);
    min-height: 2.25rem;
    font-size: .85rem;
    font-weight: 600;
  }
  .link-options-toggle i:last-child { margin-left: auto; font-size: .75rem; }
  .link-options-toggle[aria-expanded=false] + .link-options:not(:has([role=alert])) { display: none; }
}
@media (max-width: 425px) and (max-height: 700px) {
  .budget-form fieldset:has(.link-options-toggle) { gap: .375rem !important; }
}
.rule-actions .p-button { font-size: .82rem; padding-inline: .5rem; }
.edit-timing { display: grid; align-items: end; gap: .75rem; grid-template-columns: minmax(0,1fr) minmax(0,1.15fr); }
.edit-timing > * { min-width: 0; }
.schedule-options { display: flex; flex-wrap: wrap; align-items: center; gap: .55rem; }
@media (max-width: 640px) {
  .rule-actions { flex-basis: 100%; justify-content: space-between; }
  .schedule-options { justify-content: space-between; }
  .schedule-options .budget-schedule { padding-inline: .18rem; font-size: .82rem; gap: .3rem; }
}
.weekly-preview { display: grid; gap: .25rem; padding: .8rem 1rem; border-radius: .8rem; color: var(--wt-text); background: var(--wt-selected); font-size: .85rem; }
.weekly-preview strong { font-weight: 600; }
.budget-form label { display: grid; gap: .35rem; min-width: 0; font-size: .875rem; font-weight: 600; }
@media (max-width: 425px) {
  .budget-form .budget-pair.with-icon { grid-template-columns: minmax(0, 1fr); }
}
.item-name { display: flex; align-items: end; gap: .75rem; min-width: 0; }
.item-name > :last-child { flex: 1; min-width: 0; }
.category-input { position: relative; }
.category-toggle { position: absolute; top: -.25rem; right: 0; min-height: 1.8rem; font-size: .82rem; font-weight: 600; color: var(--wt-accent); cursor: pointer; }
.category-toggle i { font-size: .75rem; }
.category-toggle:enabled:hover { text-decoration: underline; }
</style>
