<script setup lang="ts">
import type { BudgetOccurrence } from '../../types/budget'
import type { Allocation, ManualItem } from '../../types/review'
import { budgetMoney } from '../../utils/budget'
import { formatDay } from '../../utils/format'
defineProps<{ plans: BudgetOccurrence[]; manual: ManualItem[]; month: string }>()
const model = defineModel<Allocation>({ required: true })
</script>

<template>
  <template v-if="model.kind === 'expense' || model.kind === 'income'">
    <label>Category <input :value="model.category" required list="review-category-names" @input="model = { ...model, category: ($event.target as HTMLInputElement).value }"></label>
    <label v-if="model.kind === 'expense'">Expense group
      <select :value="model.bucket || 'flexible'" @change="model = { ...model, bucket: ($event.target as HTMLSelectElement).value as 'fixed' | 'flexible' }">
        <option value="flexible">Flexible plan</option><option value="fixed">Fixed costs</option>
      </select>
    </label>
  </template>
  <label v-else-if="model.kind === 'occurrence'">Planned occurrence
    <select :value="model.occurrence_id" required @change="model = { kind: 'occurrence', plan_month: month, occurrence_id: ($event.target as HTMLSelectElement).value }">
      <option disabled value="">Choose a planned item</option>
      <option v-for="row in plans" :key="row.id" :value="row.id">{{ row.label }} · {{ row.date ? formatDay(row.date) : 'Unscheduled' }} · {{ budgetMoney(row.amount_cents) }} · {{ row.category }}</option>
    </select>
  </label>
  <label v-else>Manual item
    <select :value="model.item_id" required @change="model = { kind: 'manual_item', item_id: ($event.target as HTMLSelectElement).value }">
      <option disabled value="">Choose a recorded item</option>
      <option v-for="item in manual" :key="item.id" :value="item.id">{{ item.label }} · {{ formatDay(item.date) }} · {{ budgetMoney(item.amount_cents) }} · {{ item.category }}</option>
    </select>
  </label>
</template>
