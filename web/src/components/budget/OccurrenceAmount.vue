<script setup lang="ts">
import type { useBudgetSheet } from '../../composables/useBudgetSheet'
import type { BudgetOccurrence } from '../../types/budget'
import SheetAmount from './SheetAmount.vue'

const props = defineProps<{ row: BudgetOccurrence; sheet: ReturnType<typeof useBudgetSheet>; switching: boolean }>()
const { weeklyCounts, amount, values, saving, changed, canCarry, savedMonthOnly, monthOnly, invalid, setAmount } = props.sheet
</script>

<template>
  <SheetAmount :label="weeklyCounts.has(row.id) ? row.label + ' per week' : row.label" :cents="amount(row.id)" :draft="values[row.id]" :disabled="saving || switching"
    :changed="changed(row.id)" :recurring="canCarry(row)" :saved-month-only="savedMonthOnly.has(row.id)" v-model:month-only="monthOnly[row.id]"
    :invalid="invalid.includes(row.id)" @change="setAmount(row.id, $event)" />
</template>
