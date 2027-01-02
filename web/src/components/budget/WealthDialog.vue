<script setup lang="ts">
import { computed, ref } from 'vue'
import type { BudgetAction } from '../../composables/useActionDialog'
import { editMonth } from '../../composables/useBudgetMonth'
import { usePlanRemoval, useRemoval } from '../../composables/useRemoval'
import { itemLooks } from '../../design/itemLook'
import { tr } from '../../i18n'
import type { HouseholdMonth } from '../../types'
import type { BudgetMonth } from '../../types/budget'
import { amountInput, monthName } from '../../utils/budget'
import { inputCents, lineKey, unplannedItems } from '../../utils/budgetAmounts'
import { isActiveItem } from '../../utils/household'
import { itemNames } from '../../utils/itemNames'
import { hasKeyboard } from '../../utils/keyboard'
import ChoiceField from '../ui/ChoiceField.vue'
import HelpField from '../ui/HelpField.vue'
import NoteField from '../ui/NoteField.vue'
import AmountField from './AmountField.vue'
import BudgetForm from './BudgetForm.vue'
import DayField from './DayField.vue'
import UnfilledNote from './UnfilledNote.vue'

const props = defineProps<{ action: BudgetAction; data: BudgetMonth; household: HouseholdMonth }>()
const emit = defineEmits<{ close: [] }>()
const removal = useRemoval()
const removeInPlan = usePlanRemoval(() => emit('close'))
const { month } = props.data
const line = props.data.wealth.find(({ asset_id }) => asset_id === props.action.id)
const row = line ?? unplannedItems(props.data).find(({ asset_id }) => asset_id === props.action.id)
const used = new Set(props.data.wealth.map(({ asset_id }) => asset_id))
const look = itemLooks(props.household.categories)
const types = new Map(props.household.categories.map(({ id, type }) => [id, type]))
const itemName = itemNames(props.household)
const optionsOf = (kind: 'asset' | 'liability') => props.household.assets
  .filter(asset => types.get(asset.category_id) === kind && !used.has(asset.id) && isActiveItem(asset, month))
  .map(asset => ({ value: asset.id, label: itemName(asset), look: look(asset), group: tr(kind === 'asset' ? 'assets' : 'debts') }))
const options = [...optionsOf('asset'), ...optionsOf('liability')]

const item = ref(options.some(({ value }) => value === props.action.id) ? props.action.id! : '')
const amount = ref(props.action.amount ?? (row ? amountInput(row.amount_cents) : ''))
const day = ref(String(row?.day ?? props.action.day ?? ''))
const note = ref(row?.note ?? '')
const name = computed(() => row?.name ?? options.find(({ value }) => value === item.value)?.label)

async function save() {
  const asset_id = row?.asset_id ?? item.value
  await editMonth(month, { wealth: [{ asset_id, amount_cents: inputCents(amount.value), day: Number(day.value) || null, note: note.value.trim() }] })
  return { key: lineKey('wealth', asset_id) }
}
const remove = line && (async () => {
  const removed = await removal({ name: line.name, month })
  return removed && removeInPlan(lineKey('wealth', line.asset_id), month, removed)
})
</script>

<template>
  <BudgetForm :title="row ? $t('editName', { name: row.name }) : $t('investingAndLoans')" :save="save" :remove="remove" @close="$emit('close')">
    <HelpField v-if="!row" :text="$t('helpAssetOrDebt')" :about="$t('assetOrDebt')">
      <ChoiceField v-model="item" :label="$t('assetOrDebt')" :options="options" :placeholder="options.length ? $t('chooseAssetOrDebt') : $t('noAssetsOrDebtsLeft')" required />
    </HelpField>
    <div class="form-pair">
      <AmountField v-model="amount" :label="$t('amount')" :autofocus="!!row && hasKeyboard()" />
      <HelpField :text="$t('helpCostDay')" :about="$t('dayOptional')">
        <DayField v-model="day" />
      </HelpField>
    </div>
    <HelpField :text="$t('helpNote')" :about="$t('note')">
      <NoteField v-model="note" :label="$t('noteForMonth', { month: monthName(month) })" />
    </HelpField>
    <UnfilledNote v-if="!line" :data="data" />
    <p class="form-hint">{{ name ? $t('wealthStaysNamed', { name }) : $t('wealthStays') }}</p>
  </BudgetForm>
</template>
