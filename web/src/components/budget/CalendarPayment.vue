<script setup lang="ts">
import { computed } from 'vue'
import { Repeat } from '@lucide/vue'
import type { PlanLine } from '../../design/plan'
import { tr } from '../../i18n'
import { budgetMoney } from '../../utils/budget'
import { formatDay } from '../../utils/format'

const props = defineProps<{ line: PlanLine; expanded: boolean }>()
defineEmits<{ edit: [opener: HTMLElement] }>()
const kinds = { income: tr('income'), cost: tr('cost'), pocket: tr('pocket'), wealth: tr('investingAndLoans') }
const amount = computed(() => budgetMoney(props.line.cents))
</script>

<template>
  <button type="button" class="calendar-payment" :class="{ 'calendar-income': line.kind === 'income', expected: line.expected }" :disabled="line.expected && !line.repeats" :style="{ '--tint': line.kind === 'income' ? 'var(--chart-in)' : line.color }"
    :title="[line.name, amount, kinds[line.kind]].join(' · ')" :aria-label="`${line.name} ${line.date ? formatDay(line.date, true) : $t('noDay')}, ${kinds[line.kind]} ${amount}${line.repeats ? `, ${$t('repeats')}` : ''}`"
    :data-line="line.key" @click="$emit('edit', $event.currentTarget as HTMLElement)">
    <span :class="{ 'md:truncate': !expanded }">{{ line.name }}</span>
    <Repeat v-if="line.repeats" aria-hidden="true" />
    <b>{{ amount }}</b>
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
.calendar-payment svg { flex: none; width: .8rem; height: .8rem; opacity: .75; }
.calendar-payment b { display: none; margin-left: auto; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }
.as-agenda .calendar-payment b, .show-all .calendar-payment b { display: block; }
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
@media (max-width: 767px) {
  .calendar-payment b { display: block; }
}
@media (min-width: 768px) {
  .calendar-payment { min-height: var(--payment-height, 1.5rem); font-size: .8125rem; padding-block: 0; }
}
</style>
