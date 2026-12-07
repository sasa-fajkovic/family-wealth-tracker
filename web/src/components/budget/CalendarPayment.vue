<script setup lang="ts">
import { computed } from 'vue'
import type { BudgetOccurrence } from '../../types/budget'
import { budgetMoney, monthName } from '../../utils/budget'

const props = defineProps<{ row: BudgetOccurrence }>()
defineEmits<{ edit: [event: Event] }>()
const incoming = computed(() => props.row.bucket === 'income')
const direction = computed(() => incoming.value ? 'Expected inflow' : 'Expected outflow')
const dateKind = computed(() => props.row.confidence === 'known' ? 'Known date' : props.row.confidence === 'estimated' ? 'Estimated date' : 'Unscheduled')
const origin = computed(() => props.row.scheduled_month !== props.row.month ? `From ${monthName(props.row.scheduled_month)}` : '')
</script>

<template>
  <button type="button" class="calendar-payment" :class="{ 'calendar-income': incoming }"
    :data-occurrence-id="row.id" :data-budget-opener="row.id" :aria-label="`Edit ${row.label}${origin ? ' from ' + monthName(row.scheduled_month) : ''}`"
    :aria-describedby="`payment-detail-${row.id}`" @click="$emit('edit', $event)">
    <strong class="payment-label">{{ row.label }}</strong>
    <span :id="`payment-detail-${row.id}`" class="payment-details">
      <span class="sr-only">{{ row.date || 'Unscheduled' }} </span>
      <span class="payment-value">{{ incoming ? '+' : '−' }}{{ budgetMoney(row.amount_cents) }}</span>
      <span class="payment-meta">{{ direction }}<span v-if="row.date"> · {{ dateKind }}</span><span v-if="origin"> · {{ origin }}</span></span>
    </span>
  </button>
</template>

<style scoped>
.calendar-payment {
  display: grid; width: 100%; min-width: 0; min-height: 44px; gap: .15rem; box-sizing: border-box;
  padding: .4rem .5rem; border: 0; border-inline-start: 2px solid var(--wt-field-border); border-radius: 0;
  color: var(--wt-text); background: var(--wt-bg); font: inherit; text-align: left; cursor: pointer; overflow-wrap: anywhere;
}
.calendar-payment:hover { background: var(--wt-hover); }
.calendar-income { border-color: var(--wt-accent); }
.calendar-income .payment-value { color: var(--wt-accent); }
.calendar-payment:focus-visible { outline: 2px solid var(--wt-accent); outline-offset: 1px; }
.payment-details { display: grid; gap: .12rem; }
.payment-label, .payment-value { font-size: .82rem; font-weight: 650; }
.payment-value { font-variant-numeric: tabular-nums; }
.payment-meta { color: #52525b; font-size: .75rem; }
.p-dark .payment-meta { color: #c1c1c9; }
@media (max-width: 767px) {
  .calendar-payment { padding: .55rem .75rem; }
  .payment-label, .payment-value { font-size: .9rem; }
}
</style>
