<script setup lang="ts">
import { computed, ref } from 'vue'
import { properties } from '../../../../server/src/shared/itemRoles'
import { editBudgetMonth } from '../../api/client'
import type { BudgetAction } from '../../composables/useActionDialog'
import { changeBudgetMonth } from '../../composables/useBudgetMonth'
import { tr } from '../../i18n'
import type { HouseholdMonth, IconId } from '../../types'
import type { BudgetMonth, CostEdit } from '../../types/budget'
import { amountInput, monthName } from '../../utils/budget'
import { inputCents } from '../../utils/budgetAmounts'
import ChoiceField from '../ui/ChoiceField.vue'
import IconField from '../ui/IconField.vue'
import SuggestionField from '../ui/SuggestionField.vue'
import AmountField from './AmountField.vue'
import BudgetForm from './BudgetForm.vue'
import DayField from './DayField.vue'

const props = defineProps<{ action: BudgetAction; data: BudgetMonth; household: HouseholdMonth }>()
defineEmits<{ close: [] }>()
const { month } = props.data
const row = props.data.costs.find(cost => cost.id === props.action.id)
const categories = props.household.categories.filter(category => category.type === 'expense')
const homes = properties(props.household.categories, props.household.assets)

const name = ref(row?.name ?? '')
const category = ref(row?.category ?? categories.find(({ id, name }) => id === props.action.category || name === props.action.category)?.name ?? '')
const amount = ref(row ? amountInput(row.amount_cents).replace('.', ',') : '')
const day = ref(String(row?.day ?? props.action.day ?? ''))
const icon = ref<IconId | undefined>(row?.icon)
const property = ref(row?.property_id ?? '')
const group = computed(() => categories.find(({ name }) => name.toLowerCase() === category.value.trim().toLowerCase()))
const propertyOptions = [{ value: '', label: tr('noProperty') }, ...homes.map(home => ({ value: home.id, label: home.name }))]

const send = (cost: CostEdit) => changeBudgetMonth(month, revision => editBudgetMonth(month, { revision, costs: [cost] }))
const save = () => send({
  id: row?.id, name: name.value.trim(), amount_cents: inputCents(amount.value), day: Number(day.value) || null,
  icon: icon.value ?? null, property_id: property.value || null,
  ...(group.value ? { category_id: group.value.id } : { category: category.value.trim() }),
})
const remove = row && (() => send({ id: row.id, amount_cents: null }))
</script>

<template>
  <BudgetForm :title="row ? $t('editName', { name: row.name }) : $t('addCost')" :save="save" :remove="remove" @close="$emit('close')">
    <div class="name-pair">
      <IconField v-model="icon" kind="item" section="costs" :name="name" :category="category" :color="group?.color ?? row?.color" :fallback="group?.icon" />
      <label>{{ $t('name') }}<input v-model="name" type="text" required pattern=".*\S.*" maxlength="120" autocomplete="off" autofocus :placeholder="$t('costExample')"></label>
    </div>
    <SuggestionField v-model="category" :label="$t('category')" :options="categories.map(item => item.name)" pattern=".*\S.*" required :placeholder="$t('chooseOrEnterACategory')" />
    <div class="form-pair">
      <AmountField v-model="amount" :label="$t('amount')" />
      <DayField v-model="day" />
    </div>
    <ChoiceField v-if="homes.length" v-model="property" :label="$t('linkedPropertyOptional')" :options="propertyOptions" />
    <p class="form-hint">{{ $t('changesOnlyMonth', { month: monthName(month) }) }}</p>
  </BudgetForm>
</template>
