<script setup lang="ts">
import ChoiceField from '../ui/ChoiceField.vue'
import SuggestionField from '../ui/SuggestionField.vue'
import type { BudgetOccurrence } from '../../types/budget'
import type { Allocation, ManualItem } from '../../types/review'
import { budgetMoney } from '../../utils/budget'
import { formatDay } from '../../utils/format'
defineProps<{ plans: BudgetOccurrence[]; manual: ManualItem[]; month: string }>()
const model = defineModel<Allocation>({ required: true })
</script>

<template>
  <template v-if="model.kind === 'expense' || model.kind === 'income'">
    <SuggestionField label="Category" :model-value="model.category" required @update:model-value="model = { ...model, category: $event }" />
    <ChoiceField v-if="model.kind === 'expense'" label="Expense group" :model-value="model.bucket || 'flexible'"
      :options="[{ value: 'flexible', label: 'Flexible plan' }, { value: 'fixed', label: 'Fixed costs' }]" @update:model-value="model = { ...model, bucket: $event as 'fixed' | 'flexible' }" />
  </template>
  <ChoiceField v-else-if="model.kind === 'occurrence'" label="Planned occurrence" :model-value="model.occurrence_id"
    :options="plans.map(row => ({ value: row.id, label: [row.label, row.date ? formatDay(row.date) : 'Unscheduled', budgetMoney(row.amount_cents), row.category].join(' · ') }))" required placeholder="Choose a planned item"
      @update:model-value="model = { kind: 'occurrence', plan_month: month, occurrence_id: $event }" />
  <ChoiceField v-else label="Manual item" :model-value="model.item_id"
    :options="manual.map(item => ({ value: item.id, label: [item.label, formatDay(item.date), budgetMoney(item.amount_cents), item.category].join(' · ') }))" required placeholder="Choose a recorded item"
      @update:model-value="model = { kind: 'manual_item', item_id: $event }" />
</template>
