<script setup lang="ts">
import { computed } from 'vue'
import { Repeat } from '@lucide/vue'
import type { RouteLocationRaw } from 'vue-router'
import { joined, type PlanLine } from '../../design/plan'
import { kindColors } from '../../design/planColors'
import { tr } from '../../i18n'
import { budgetMoney, paymentLabels } from '../../utils/budget'
import { formatDay } from '../../utils/format'
import NoteMark from './NoteMark.vue'
import PaymentMark from './PaymentMark.vue'

const props = defineProps<{ line: PlanLine; to: RouteLocationRaw; expanded: boolean }>()
const kinds = { income: tr('income'), cost: tr('cost'), pocket: tr('pocket'), wealth: tr('investingAndLoans') }
const name = computed(() => joined(props.line.name, props.line.owner))
const amount = computed(() => budgetMoney(props.line.cents))
const payment = computed(() => props.line.payment && tr(paymentLabels[props.line.payment]))
</script>

<template>
  <RouterLink :to="to" class="calendar-payment" :class="{ 'calendar-income': line.kind === 'income', expected: line.expected }" :style="{ '--tint': kindColors[line.kind], '--category': line.color }"
    :title="[joined(name, amount, kinds[line.kind], payment), line.note].filter(Boolean).join('\n')" :aria-label="`${name} ${line.date ? formatDay(line.date, true) : $t('noDay')}, ${kinds[line.kind]} ${amount}${payment ? `, ${payment}` : ''}${line.repeats ? `, ${$t('repeats')}` : ''}${line.note ? `, ${$t('note')}: ${line.note}` : ''}`"
    :data-line="line.key">
    <span class="payment-name" :class="{ cut: !expanded }"><span>{{ line.name }}</span><span v-if="line.owner"> · {{ line.owner }}</span></span>
    <PaymentMark :payment="line.payment" />
    <NoteMark :note="line.note" />
    <Repeat v-if="line.repeats" aria-hidden="true" />
    <span class="payment-end"><b>{{ amount }}</b><i aria-hidden="true" /></span>
  </RouterLink>
</template>

<style scoped>
.calendar-payment {
  display: flex;
  align-items: center;
  width: 100%;
  min-width: 0;
  min-height: 44px;
  padding: .125rem .25rem;
  font-size: .875rem;
  line-height: 1.25;
  text-align: left;
  overflow-wrap: anywhere;
}
.calendar-payment svg { flex: none; width: .8rem; height: .8rem; opacity: .75; }
.payment-end { display: flex; flex: none; align-items: center; gap: .65rem; margin-left: auto; }
.payment-end i { width: .6rem; height: .6rem; border-radius: 50%; background: var(--category); }
.calendar-payment b { display: none; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }
.as-agenda .calendar-payment b, .show-all .calendar-payment b { display: block; }
.calendar-payment:focus-visible { outline: 2px solid var(--wt-accent); outline-offset: -2px; }
@media (max-width: 767px) {
  .calendar-payment b { display: block; }
}
@media (min-width: 768px) {
  .calendar-payment { min-height: var(--payment-height, 1.5rem); font-size: .8125rem; padding-block: 0; }
  .payment-name.cut { display: flex; min-width: 0; }
  .cut > span { overflow: hidden; text-overflow: ellipsis; white-space: pre; }
  .cut > span + span { flex: none; max-width: 50%; }
}
</style>
