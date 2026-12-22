<script setup lang="ts">
import { computed, ref } from 'vue'
import { isActiveItem } from '../../../../server/src/shared/household'
import { itemRole } from '../../../../server/src/shared/itemRoles'
import { createAsset, createCategory, createPerson, editBudgetMonth } from '../../api/client'
import type { BudgetAction } from '../../composables/useActionDialog'
import { changeBudgetMonth } from '../../composables/useBudgetMonth'
import { useDangerConfirm } from '../../composables/useDangerConfirm'
import { useDataRefresh } from '../../composables/useDataRefresh'
import { tr } from '../../i18n'
import type { HouseholdMonth } from '../../types'
import type { BudgetMonth, IncomeEdit } from '../../types/budget'
import { amountInput, monthName } from '../../utils/budget'
import { inputCents } from '../../utils/budgetAmounts'
import { palette } from '../../utils/palette'
import ChoiceField from '../ui/ChoiceField.vue'
import SuggestionField from '../ui/SuggestionField.vue'
import AmountField from './AmountField.vue'
import BudgetForm from './BudgetForm.vue'
import DayField from './DayField.vue'

const props = defineProps<{ action: BudgetAction; data: BudgetMonth; household: HouseholdMonth }>()
defineEmits<{ close: [] }>()
const { month } = props.data
const row = props.data.income.find(income => income.asset_id === props.action.id)
const { notifyDataPointsChanged, notifyReferenceDataChanged } = useDataRefresh()
const confirm = useDangerConfirm()
const people = props.household.persons
const categories = ref(props.household.categories.filter(category => category.type === 'cash-inflow'))
const used = new Set(props.data.income.map(income => income.asset_id))
const sources = props.household.assets.filter(asset =>
  categories.value.some(category => category.id === asset.category_id) && !used.has(asset.id) && isActiveItem(asset, month))

const fresh = 'new'
const source = ref(sources.some(asset => asset.id === props.action.id) ? props.action.id! : sources.length === 1 ? sources[0].id : sources.length ? '' : fresh)
const name = ref('')
const person = ref(people.length === 1 ? people[0].id : '')
const category = ref(categories.value.length === 1 ? categories.value[0].name : '')
const amount = ref(row ? amountInput(row.amount_cents).replace('.', ',') : '')
const day = ref(String(row?.day ?? props.action.day ?? ''))
const created = ref('')
const sourceOptions = computed(() => [
  ...sources.map(asset => {
    const owner = people.length > 1 && people.find(item => item.id === asset.person_id)?.name
    return { value: asset.id, label: owner ? `${asset.name} · ${owner}` : asset.name }
  }),
  { value: fresh, label: tr('newIncomeSource') },
])

async function send(income: IncomeEdit) {
  await changeBudgetMonth(month, revision => editBudgetMonth(month, { revision, income: [income] }))
  notifyDataPointsChanged()
}

async function categoryId() {
  const wanted = category.value.trim()
  const known = categories.value.find(item => item.name.toLowerCase() === wanted.toLowerCase())
  if (known) return known.id
  const color = palette.find(shade => categories.value.every(item => item.color !== shade)) ?? palette[0]
  const added = await createCategory({ name: wanted, type: 'cash-inflow', color, projected_yearly_growth: 0, item_role: itemRole({ name: wanted, type: 'cash-inflow' }) })
  categories.value.push(added)
  return added.id
}

async function createSource() {
  const item = await createAsset({
    name: name.value.trim(), category_id: await categoryId(), projected_yearly_growth: null,
    person_id: person.value || (await createPerson({ name: tr('household') })).id,
  })
  created.value = item.id
  notifyReferenceDataChanged()
}

async function save() {
  const amount_cents = inputCents(amount.value)
  if (!row && source.value === fresh && !created.value) await createSource()
  return send({ asset_id: row?.asset_id ?? (created.value || source.value), amount_cents, day: Number(day.value) || null })
}

const remove = row && (async () => await confirm({
  title: tr('removeNameFromMonth', { name: row.name, month: monthName(month) }), message: tr('removeIncomeDetails'), action: tr('remove'),
}) && send({ asset_id: row.asset_id, amount_cents: null }))
</script>

<template>
  <BudgetForm :title="row ? $t('editName', { name: row.name }) : $t('addIncome')" :save="save" :remove="remove" @close="$emit('close')">
    <template v-if="!row">
      <ChoiceField v-if="sources.length" v-model="source" :label="$t('incomeSourceLabel')" :options="sourceOptions" :placeholder="$t('chooseASource')" :disabled="!!created" required />
      <fieldset v-if="source === fresh" :disabled="!!created">
        <label>{{ $t('name') }}<input v-model="name" type="text" required pattern=".*\S.*" maxlength="120" autocomplete="off" autofocus :placeholder="$t('incomeExample')"></label>
        <div class="form-pair even">
          <ChoiceField v-if="people.length" v-model="person" :label="$t('person')" :options="people.map(item => ({ value: item.id, label: item.name }))" :placeholder="$t('chooseWhere')" required />
          <SuggestionField v-model="category" :label="$t('category')" :options="categories.map(item => item.name)" pattern=".*\S.*" required :placeholder="$t('incomeCategoryExample')" />
        </div>
      </fieldset>
    </template>
    <div class="form-pair">
      <AmountField v-model="amount" :label="$t('amount')" :autofocus="!!row || (!!source && source !== fresh)" />
      <DayField v-model="day" />
    </div>
  </BudgetForm>
</template>
