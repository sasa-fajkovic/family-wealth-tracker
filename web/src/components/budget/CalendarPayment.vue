<script setup lang="ts">
import { tr } from '../../i18n'
import type { BudgetOccurrence } from '../../types/budget'
import { planColor } from '../../design/planColors'
import { computed } from 'vue'
import { budgetMoney } from '../../utils/budget'
import { formatDay } from '../../utils/format'

const props = defineProps<{ row: BudgetOccurrence; expanded: boolean }>()
const description = computed(() => {
  const { link, bucket, amount_cents } = props.row
  if (link?.kind === 'income') return (link.received_cents === null ? tr('expectedLabel') + ' ' : tr('receivedLabel') + ' ') + budgetMoney(amount_cents)
  if (link?.kind === 'debt') return tr('debtPayment') + ' ' + budgetMoney(amount_cents)
  return bucket === 'income' ? tr('income') : tr('expense')
})
defineEmits<{ edit: [event: Event] }>()
</script>

<template>
  <button type="button" class="calendar-payment" :class="{ 'calendar-income': row.bucket === 'income' }"
    :style="{ '--tint': row.bucket === 'income' ? 'var(--chart-in)' : planColor(row.category) }"
    :title="[row.label, row.category, description].join(' · ')" :aria-label="`${row.label} ${row.date ? formatDay(row.date, true) : $t('unscheduledLabel')}, ${description.toLowerCase()}`"
    :data-occurrence-id="row.id" :data-budget-opener="row.id" @click="$emit('edit', $event)">
    <span :class="{ 'md:truncate': !expanded }">{{ row.label }}</span>
  </button>
</template>

<style scoped>
.calendar-payment {
  display: flex;
  align-items: center;
  width: 100%;
  min-width: 0;
  min-height: 44px;
  padding: .125rem .25rem;
  gap: .375rem;
  border-radius: 4px;
  color: var(--wt-text);
  font-size: .875rem;
  line-height: 1.25;
  text-align: left;
  overflow-wrap: anywhere;
}
.calendar-payment::before {
  content: '';
  flex: none;
  width: .4375rem;
  height: .4375rem;
  border-radius: 50%;
  background: var(--wt-danger);
}
.calendar-income::before { background: var(--wt-positive); }
.calendar-payment:hover { background: var(--wt-hover); }
.calendar-payment:focus-visible { outline: 2px solid var(--wt-accent); outline-offset: -2px; }
@media (min-width: 768px) {
  .calendar-payment { min-height: var(--payment-height, 1.5rem); font-size: .8125rem; padding-block: 0; }
}
</style>
