<script setup lang="ts">
import { tr } from '../../i18n'
import { computed, inject } from 'vue'
import ActionLink from '../../components/ui/ActionLink.vue'
import { useMonthPlan } from '../../composables/useBudgetMonth'
import { joined } from '../plan'
import type { Asset } from '../../types'
import { budgetMoney, signedMoney } from '../../utils/budget'
import { unplannedItems } from '../../utils/budgetAmounts'
import { formatMonth } from '../../utils/format'
import { isActiveItem } from '../../utils/household'
import { inventoryKey } from '../../composables/useInventory'

const props = defineProps<{ asset: Asset }>()
const { items, categories, people, month, balances, propertyExpenses } = inject(inventoryKey)!
const { plan, error } = useMonthPlan(month)
const linked = computed(() => items.value.filter(item => item.property_id === props.asset.id))
const linkedIds = computed(() => new Set(linked.value.map(item => item.id)))
const debtTypes = computed(() => new Set(categories.value.filter(type => type.type === 'liability').map(type => type.id)))
const names = computed(() => new Map(people.value.map(({ id, name }) => [id, name])))
const costs = computed(() => propertyExpenses.value.filter(cost => cost.property_id === props.asset.id && cost.amount_cents))

function latest(item: Asset) {
  const point = balances.value.get(item.id)
  const value = point?.value ?? point?.previous?.value
  return value == null ? null : Math.round(value * 100)
}
const value = computed(() => latest(props.asset))
const debts = computed(() => linked.value
  .filter(item => debtTypes.value.has(item.category_id) && isActiveItem(item, month.value))
  .map(item => ({ id: item.id, name: item.name, cents: latest(item) })))
const equity = computed(() => debts.value.reduce<number | null>((left, debt) =>
  left === null || debt.cents === null ? null : left + debt.cents, value.value))

const payments = computed(() => {
  if (!plan.value) return []
  const row = (key: string, name: string, label: string, cents: number) => ({ key, name, label, cents, to: { path: '/budget', query: { month: month.value, item: key } } })
  return [
    ...plan.value.income.filter(line => linkedIds.value.has(line.asset_id) && line.amount_cents)
      .map(line => row('income:' + line.asset_id, line.name, tr('income'), line.amount_cents)),
    ...plan.value.wealth.filter(line => linkedIds.value.has(line.asset_id) && line.amount_cents)
      .map(line => row('wealth:' + line.asset_id, line.name, tr('loanPayment'), -line.amount_cents)),
    ...[...plan.value.wealth, ...unplannedItems(plan.value)].filter(line => linkedIds.value.has(line.asset_id))
      .flatMap(({ name, paid = [] }) => paid.map(({ id, pocket, amount_cents }) => row('move:' + id, name, joined(tr('loanPayment'), tr('fromPocket', { name: pocket })), -amount_cents))),
    ...costs.value.map(line => row('cost:' + line.id, line.label, joined(names.value.get(line.person_id ?? ''), tr('cost')), -line.amount_cents)),
  ]
})
const net = computed(() => payments.value.reduce((sum, row) => sum + row.cents, 0))
</script>

<template>
  <section v-if="debts.length || payments.length || (error && linked.length)" class="wt-card linked-money">
    <template v-if="debts.length">
      <h2>{{ $t('valueAndLoans') }}</h2>
      <p class="line"><span>{{ $t('valueLabel') }}</span><b>{{ value === null ? '—' : budgetMoney(value) }}</b></p>
      <RouterLink v-for="debt in debts" :key="debt.id" class="line" :to="{ path: '/data-points', query: { asset: debt.id } }">
        <span>{{ debt.name }}<small>{{ $t('loanLeft') }}</small></span><b>{{ debt.cents === null ? '—' : budgetMoney(debt.cents) }}</b>
      </RouterLink>
      <p class="line total"><span>{{ $t('equity') }}</span><b>{{ equity === null ? '—' : budgetMoney(equity) }}</b></p>
    </template>
    <p v-if="error" role="alert">{{ error }}</p>
    <template v-if="payments.length">
      <h2>{{ formatMonth(month) }}</h2>
      <ActionLink v-for="row in payments" :key="row.key" class="line" :to="row.to">
        <span>{{ row.name }}<small>{{ row.label }}</small></span><b>{{ signedMoney(row.cents) }}</b>
      </ActionLink>
      <p class="line total"><span>{{ $t('leftOver') }}</span><b>{{ signedMoney(net) }}</b></p>
    </template>
  </section>
</template>

<style scoped>
.linked-money { padding: var(--panel-pad); }
h2 { margin-bottom: .3rem; }
.total + h2 { margin-top: 1.4rem; }
.line { display: flex; justify-content: space-between; gap: .75rem; align-items: center; padding: .5rem 0; font-size: .92rem; color: var(--wt-text); }
.line > span { min-width: 0; overflow-wrap: anywhere; }
a.line > span { color: var(--wt-accent); }
a.line:hover > span { text-decoration: underline; }
b { font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }
small { display: block; font-size: .78rem; color: var(--wt-text-muted); }
.total { border-top: 1px solid var(--wt-surface-border); font-weight: 600; }
</style>
