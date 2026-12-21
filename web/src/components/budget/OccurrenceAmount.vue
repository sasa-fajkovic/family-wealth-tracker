<script setup lang="ts">
import { Check, CircleDashed } from '@lucide/vue'
import { budgetMoney } from '../../utils/budget'
import type { useBudgetSheet } from '../../composables/useBudgetSheet'
import type { BudgetOccurrence } from '../../types/budget'
import SheetAmount from './SheetAmount.vue'

const props = defineProps<{ row: BudgetOccurrence; sheet: ReturnType<typeof useBudgetSheet>; switching: boolean }>()
const { weeklyCounts, dirty, receive, amount, values, saving, changed, canCarry, savedMonthOnly, monthOnly, invalid, setAmount } = props.sheet
</script>

<template>
  <button v-if="row.link?.kind === 'income'" type="button" class="receipt-cell" :class="{ received: row.link.receipt }"
    :data-budget-opener="'receipt-' + row.id" :disabled="saving || switching || dirty || row.link.archived"
    :aria-label="(row.link.receipt ? $t('editReceivedIncomeFor') + ' ' : $t('confirmIncomeFor') + ' ') + row.label + ' · ' + row.link.owner + ' · ' + budgetMoney(row.amount_cents)"
    @click="receive(row, $event)">
    <strong>{{ budgetMoney(row.amount_cents) }}</strong>
    <span v-if="row.link.archived">{{ row.link.receipt ? $t('receivedLabel') : $t('archived') }}</span>
    <span v-else-if="row.link.receipt"><Check :size="14" aria-hidden="true" />{{ $t('receivedLabel') }}</span>
    <span v-else><CircleDashed :size="13" aria-hidden="true" />{{ $t('confirm') }}</span>
  </button>
  <SheetAmount v-else :label="weeklyCounts.has(row.id) ? row.label + ' ' + $t('perWeek') : row.label" :cents="amount(row.id)" :draft="values[row.id]" :disabled="saving || switching"
    :changed="changed(row.id)" :recurring="canCarry(row)" :saved-month-only="savedMonthOnly.has(row.id)" v-model:month-only="monthOnly[row.id]"
    :invalid="invalid.includes(row.id)" @change="setAmount(row.id, $event)" />
</template>

<style scoped>
.receipt-cell {
  display: grid;
  align-content: center;
  justify-items: end;
  width: 100%;
  min-width: 0;
  padding: .3rem .4rem;
  gap: .12rem;
  border-radius: .65rem;
  font-variant-numeric: tabular-nums;
  text-align: right;
  color: var(--wt-text);
  background: var(--wt-selected);
  overflow-wrap: anywhere;
}
.receipt-cell strong { font-weight: 630; }
.receipt-cell span { display: flex; gap: .23rem; align-items: center; font-size: .78rem; font-weight: 550; color: var(--wt-accent); }
.received { background: color-mix(in srgb, var(--wt-positive) 7%, transparent); }
.received span { color: var(--wt-positive); }
.receipt-cell:enabled:hover { background: var(--wt-hover); box-shadow: inset 0 0 0 1px var(--wt-accent); }
.receipt-cell:disabled { background: transparent; }
</style>
