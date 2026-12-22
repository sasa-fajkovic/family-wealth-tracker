<script setup lang="ts">
import { tr } from '../i18n'
import ActionLink from '../components/ui/ActionLink.vue'
import { computed, inject } from 'vue'
import Dialog from 'primevue/dialog'
import type { Asset } from '../types'
import { formatMonth } from '../utils/format'
import { budgetMoney, signedMoney } from '../utils/budget'
import { useMonthPlan } from '../composables/useBudgetMonth'
import { inventoryKey } from './inventory'

const props = defineProps<{ property: Asset }>()
defineEmits<{ close: [] }>()
const { items, categories, month, balances, propertyExpenses } = inject(inventoryKey)!
const { plan, error } = useMonthPlan(month)
const linked = computed(() => items.value.filter(item => item.property_id === props.property.id))
const linkedIds = computed(() => new Set(linked.value.map(item => item.id)))
const debtTypes = computed(() => new Set(categories.value.filter(type => type.type === 'liability').map(type => type.id)))

function latest(item: Asset) {
  const point = balances.value.get(item.id)
  const value = point?.value ?? point?.previous?.value
  return {
    id: item.id, name: item.name, month: point?.value == null ? point?.previous?.year_month : month.value,
    cents: value == null ? null : Math.round(value * 100),
  }
}

const valuation = computed(() => latest(props.property))
const debts = computed(() => linked.value.filter(item => debtTypes.value.has(item.category_id)
  && (!item.closed_at || item.closed_at >= month.value) && (!item.show_from || item.show_from <= month.value)).map(latest))
const equity = computed(() => debts.value.reduce<number | null>((value, debt) =>
  value == null || debt.cents == null ? null : value - Math.abs(debt.cents), valuation.value.cents))

const payments = computed(() => {
  if (!plan.value) return []
  const { income, wealth } = plan.value
  const row = (key: string, name: string, label: string, cents: number) => ({ key, name, label, cents, to: { path: '/budget', query: { month: month.value, item: key } } })
  return [
    ...income.filter(line => linkedIds.value.has(line.asset_id) && line.amount_cents)
      .map(line => row('income:' + line.asset_id, line.name, tr('income'), line.amount_cents)),
    ...wealth.filter(line => linkedIds.value.has(line.asset_id) && line.amount_cents)
      .map(line => row('wealth:' + line.asset_id, line.name, tr('loanPayment'), -line.amount_cents)),
    ...propertyExpenses.value.filter(line => line.property_id === props.property.id && line.amount_cents)
      .map(line => row('cost:' + line.id, line.label, tr('cost'), -line.amount_cents)),
  ]
})
const net = computed(() => payments.value.reduce((sum, row) => sum + row.cents, 0))
</script>

<template>
  <Dialog visible modal dismissable-mask :draggable="false" :header="property.name" :style="{ width: 'min(28rem, 94vw)' }"
    @update:visible="!$event && $emit('close')">
    <section v-return-focus>
      <h3>{{ $t('latestBalancesThrough') }} {{ formatMonth(month) }}</h3>
      <RouterLink v-for="row in [valuation, ...debts]" :key="row.id" :to="{ path: '/data-points', query: { asset: row.id } }">
        <span>{{ row.id === property.id ? $t('propertyValue') : row.name }}<small>{{ row.month ? formatMonth(row.month) : $t('noBalanceYet') }}</small></span>
        <b>{{ row.cents == null ? '—' : budgetMoney(row.id === property.id ? row.cents : -Math.abs(row.cents)) }}</b>
      </RouterLink>
      <strong>{{ $t('equity') }} <b>{{ equity == null ? '—' : budgetMoney(equity) }}</b></strong>
    </section>
    <section>
      <h3>{{ $t('budgetFor') }} {{ formatMonth(month) }}</h3>
      <p v-if="error" role="alert">{{ error }}</p>
      <ActionLink v-for="row in payments" :key="row.key" :to="row.to">
        <span>{{ row.name }}<small>{{ row.label }}</small></span><b>{{ signedMoney(row.cents) }}</b>
      </ActionLink>
      <strong v-if="payments.length">{{ $t('netCashFlow') }} <b>{{ signedMoney(net) }}</b></strong>
      <p v-else-if="plan">{{ $t('noPaymentsThisMonthLinkIncomeAndLoans') }}</p>
    </section>
  </Dialog>
</template>

<style scoped>
section + section { margin-top: 1.5rem; }
h3 { font-weight: 600; font-size: .95rem; margin-bottom: .4rem; }
a, strong { display: flex; justify-content: space-between; gap: .75rem; align-items: center; padding: .6rem 0; font-size: .92rem; color: var(--wt-text); }
a:hover span { color: var(--wt-accent); text-decoration: underline; }
span { overflow-wrap: anywhere; min-width: 0; }
strong { border-top: 1px solid var(--wt-surface-border); }
b { font-variant-numeric: tabular-nums; white-space: nowrap; font-weight: 600; }
small, p { display: block; color: var(--wt-text-muted); line-height: 1.5; font-size: .82rem; }
</style>
