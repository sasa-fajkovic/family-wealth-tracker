<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { createAsset, createCategory, createPerson } from '../../api/client'
import type { BudgetAction } from '../../composables/useActionDialog'
import { editMonth } from '../../composables/useBudgetMonth'
import { useDataRefresh } from '../../composables/useDataRefresh'
import { useRemoval } from '../../composables/useRemoval'
import { tr } from '../../i18n'
import type { HouseholdMonth } from '../../types'
import type { BudgetMonth, MonthEdit } from '../../types/budget'
import { amountInput, monthName } from '../../utils/budget'
import { inputCents, lineKey, removalEdit } from '../../utils/budgetAmounts'
import { isActiveItem } from '../../utils/household'
import { hasKeyboard } from '../../utils/keyboard'
import { palette } from '../../utils/palette'
import { changedMonths, removeLabel, repeatEdit, type Schedule } from '../../utils/repeats'
import CategoryOption from '../ui/CategoryOption.vue'
import ChoiceField from '../ui/ChoiceField.vue'
import NoteField from '../ui/NoteField.vue'
import SuggestionField from '../ui/SuggestionField.vue'
import AmountField from './AmountField.vue'
import BudgetForm from './BudgetForm.vue'
import DayField from './DayField.vue'
import RepeatFields from './RepeatFields.vue'

const props = defineProps<{ action: BudgetAction; data: BudgetMonth; household: HouseholdMonth }>()
defineEmits<{ close: [] }>()
const { month } = props.data
const listed = props.data.income.find(income => income.asset_id === props.action.id)
const later = props.data.later.income
const row = listed ? { ...listed, id: listed.asset_id } : later.find(income => income.id === props.action.id)
const { notifyDataPointsChanged, notifyReferenceDataChanged } = useDataRefresh()
const removal = useRemoval()
const people = props.household.persons
const categories = ref(props.household.categories.filter(category => category.type === 'cash-inflow'))
const elsewhere = later.filter(({ change_in }) => change_in !== month)
const used = new Set([...props.data.income.map(income => income.asset_id), ...elsewhere.map(({ id }) => id)])
const sources = props.household.assets.filter(asset =>
  categories.value.some(category => category.id === asset.category_id) && !used.has(asset.id) && isActiveItem(asset, month))

const fresh = ':new'
const source = ref(sources.some(asset => asset.id === props.action.id) ? props.action.id! : sources.length === 1 ? sources[0].id : sources.length ? '' : fresh)
const name = ref('')
const person = ref(people.length === 1 ? people[0].id : '')
const category = ref(categories.value.length === 1 ? categories.value[0].name : '')
const amount = ref('')
const day = ref('')
const note = ref(listed?.note ?? '')
const schedule = ref<Schedule>({ every: 1, next: month })
const known = computed(() => row ?? later.find(({ id }) => id === source.value))
const before = computed<Schedule | undefined>(() => known.value && { every: known.value.every ?? 1, next: 'next' in known.value ? known.value.next : month })
watch(known, item => {
  amount.value = props.action.amount ?? (item ? amountInput(item.amount_cents) : '')
  day.value = String((item ?? props.action).day ?? '')
  schedule.value = before.value ?? { every: 1, next: month }
}, { immediate: true })
const noted = computed(() => schedule.value.every < 2 || schedule.value.next === month)
const created = ref('')
const sourceOptions = computed(() => [
  ...sources.map(asset => {
    const owner = people.length > 1 && people.find(item => item.id === asset.person_id)?.name
    return { value: asset.id, label: owner ? `${asset.name} · ${owner}` : asset.name }
  }),
  { value: fresh, label: tr('newIncomeSource') },
])

async function send(edit: MonthEdit) {
  await editMonth(month, edit)
  notifyDataPointsChanged()
}

async function categoryId() {
  const wanted = category.value.trim()
  const known = categories.value.find(item => item.name.toLowerCase() === wanted.toLowerCase())
  if (known) return known.id
  const color = palette.find(shade => categories.value.every(item => item.color !== shade)) ?? palette[0]
  const added = await createCategory({ name: wanted, type: 'cash-inflow', color, projected_yearly_growth: 0 })
  categories.value.push(added)
  return added.id
}

async function createSource() {
  person.value ||= (await createPerson({ name: tr('household') })).id
  const item = await createAsset({
    name: name.value.trim(), category_id: await categoryId(), projected_yearly_growth: null,
    person_id: person.value,
  })
  created.value = item.id
  notifyReferenceDataChanged()
}

async function save() {
  const amount_cents = inputCents(amount.value)
  if (!row && source.value === fresh && !created.value) await createSource()
  const asset_id = row?.id ?? (created.value || source.value)
  await send({ income: [{
    asset_id, amount_cents, day: Number(day.value) || null, repeat: repeatEdit(schedule.value, before.value), ...(noted.value && { note: note.value.trim() }),
  }] })
  return { key: lineKey('income', asset_id) }
}

async function remove() {
  const { id, name, amount_cents } = row!
  const { every, next } = before.value!
  const removed = await removal({ name, month: next, listed: !!listed, income: true, every, earlier: listed?.earlier })
  if (!removed) return false
  const { note, ...scope } = removed
  await send(removalEdit(lineKey('income', id), amount_cents, scope))
  return { note }
}
</script>

<template>
  <BudgetForm :title="row ? $t('editName', { name: row.name }) : $t('addIncome')" :save="save" :remove="row && remove" :remove-label="removeLabel(before)" @close="$emit('close')">
    <template v-if="!row">
      <ChoiceField v-if="sources.length" v-model="source" :label="$t('incomeSourceLabel')" :options="sourceOptions" :placeholder="$t('chooseASource')" :disabled="!!created" required />
      <fieldset v-if="source === fresh" :disabled="!!created">
        <label>{{ $t('name') }}<input v-model="name" type="text" required pattern=".*\S.*" maxlength="120" autocomplete="off" :autofocus="hasKeyboard()" :placeholder="$t('incomeExample')"></label>
        <div class="form-pair">
          <ChoiceField v-if="people.length" v-model="person" :label="$t('person')" :options="people.map(item => ({ value: item.id, label: item.name }))" :placeholder="$t('chooseWhere')" required />
          <SuggestionField v-model="category" :label="$t('category')" :options="categories.map(item => item.name)" pattern=".*\S.*" required :placeholder="$t('incomeCategoryExample')">
            <template #option="{ option }"><CategoryOption :name="option" :category="categories.find(({ name }) => name === option)" /></template>
          </SuggestionField>
        </div>
      </fieldset>
    </template>
    <div class="form-pair">
      <AmountField v-model="amount" :label="$t('amount')" :autofocus="hasKeyboard() && (!!row || (!!source && source !== fresh))" />
      <DayField v-model="day" />
    </div>
    <RepeatFields v-model="schedule" :month="month" :listed="!!listed" :before="before" />
    <p class="form-hint">{{ changedMonths(data, schedule, before, before?.next === month ? known : undefined, true) }}</p>
    <NoteField v-if="noted" v-model="note" :label="$t('noteForMonth', { month: monthName(month) })" />
  </BudgetForm>
</template>
