<script setup lang="ts">
import { tr } from '../i18n'
import ActionLink from '../components/ui/ActionLink.vue'
import { computed, inject } from 'vue'
import Dialog from 'primevue/dialog'
import type { Asset } from '../types'
import { formatMonth } from '../utils/format'
import { budgetMoney } from '../utils/budget'
import { inventoryKey } from './inventory'

const props = defineProps<{ property: Asset }>()
defineEmits<{ close: [] }>()
const { items, categories, month, balances, propertyExpenses } = inject(inventoryKey)!
const linked = computed(() => items.value.filter(item => item.property_id === props.property.id))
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
  const rows = linked.value.flatMap(item => {
    const point = balances.value.get(item.id)
    const plan = point?.plan?.status === 'scheduled' ? point.plan : undefined
    const debt = debtTypes.value.has(item.category_id)
    const received = !debt && point?.value != null
    if (!received && !plan) return []
    return [{
      key: item.id, name: item.name, label: received ? tr('receivedLabel') : debt ? tr('loanPayment') : tr('expectedLabel'),
      cents: received ? Math.round(point.value! * 100) : (debt ? -1 : 1) * plan!.amount_cents,
      to: plan ? { path: '/budget', query: { month: month.value, item: plan.id } } : { path: '/data-points', query: { asset: item.id } },
    }]
  })
  for (const expense of propertyExpenses.value) {
    if (expense.property_id !== props.property.id) continue
    rows.push({ key: 'expense:' + expense.id, name: expense.label, label: tr('expense'), cents: -expense.amount_cents,
      to: { path: '/budget', query: { month: month.value, item: expense.id } } })
  }
  return rows
})
const net = computed(() => payments.value.reduce((sum, row) => sum + row.cents, 0))
</script>

<template>
  <Dialog visible modal dismissable-mask :draggable="false" :header="property.name" :style="{ width: 'min(28rem, 94vw)' }"
    @update:visible="!$event && $emit('close')">
    <section>
      <h3>{{ $t('latestBalancesThrough') }} {{ formatMonth(month) }}</h3>
      <RouterLink v-for="row in [valuation, ...debts]" :key="row.id" :to="{ path: '/data-points', query: { asset: row.id } }">
        <span>{{ row.id === property.id ? $t('propertyValue') : row.name }}<small>{{ row.month ? formatMonth(row.month) : $t('noBalanceYet') }}</small></span>
        <b>{{ row.cents == null ? '—' : budgetMoney(row.id === property.id ? row.cents : -Math.abs(row.cents)) }}</b>
      </RouterLink>
      <strong>{{ $t('equity') }} <b>{{ equity == null ? '—' : budgetMoney(equity) }}</b></strong>
    </section>
    <section>
      <h3>{{ $t('budgetFor') }} {{ formatMonth(month) }}</h3>
      <ActionLink v-for="row in payments" :key="row.key" :to="row.to">
        <span>{{ row.name }}<small>{{ row.label }}</small></span><b>{{ budgetMoney(row.cents) }}</b>
      </ActionLink>
      <strong v-if="payments.length">{{ $t('netCashFlow') }} <b>{{ budgetMoney(net) }}</b></strong>
      <p v-else>{{ $t('noPaymentsThisMonthLinkIncomeAndLoans') }}</p>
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
