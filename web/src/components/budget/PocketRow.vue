<script setup lang="ts">
import { computed } from 'vue'
import { useActionDialog, type BudgetAction } from '../../composables/useActionDialog'
import Glyph from '../../design/Glyph.vue'
import { tr } from '../../i18n'
import type { BudgetMonth, PocketRow } from '../../types/budget'
import { budgetMoney, monthName, signedMoney } from '../../utils/budget'
import { pocketWarning } from '../../utils/budgetAmounts'

const props = defineProps<{ row: PocketRow; data: BudgetMonth; color: string }>()
const { show } = useActionDialog()
const changes = computed(() => {
  const { archived, in_cents, out_cents } = props.row
  const amount = [in_cents, -out_cents].filter(Boolean).map(signedMoney).join(' · ')
  return [archived && tr('archived'), amount ? tr('amountThisMonth', { amount }) : tr('noChangeThisMonth')].filter(Boolean).join(' · ')
})
const next = computed(() => {
  const bill = props.row.bills?.find(({ every }) => every > 1)
  return bill && tr('nextBill', { name: bill.name, month: monthName(bill.next), amount: budgetMoney(bill.amount_cents) })
})
const warning = computed(() => pocketWarning(props.row, props.data.month))

function openForm(request: Omit<BudgetAction, 'kind' | 'month'>, opener: EventTarget | null) {
  show({ kind: 'budget', month: props.data.month, ...request }, opener as HTMLElement)
}
</script>

<template>
  <li class="pocket" :data-pocket="row.id">
    <div class="pocket-row">
      <RouterLink class="pocket-open" :to="{ path: '/pocket', query: { month: data.month, item: row.id } }">
        <Glyph :name="row.name" :icon="row.icon" type="pocket" :color="color" :item-color="row.icon_color" />
        <span><b>{{ row.name }}</b><small>{{ changes }} <em v-if="warning" class="short">{{ warning }}</em></small><small v-if="next">{{ next }}</small></span>
      </RouterLink>
      <strong :class="{ short: row.balance_cents < 0 }">{{ budgetMoney(row.balance_cents) }}</strong>
      <div v-if="!row.archived" class="pocket-actions">
        <button type="button" :aria-label="$t('moveMoneyFrom', { name: row.name })" @click="openForm({ form: 'move', from: 'pocket:' + row.id }, $event.currentTarget)">{{ $t('moveMoney') }}</button>
        <button type="button" :aria-label="$t('spentFrom', { name: row.name })" @click="openForm({ form: 'move', from: 'pocket:' + row.id, to: 'spent' }, $event.currentTarget)">{{ $t('spent') }}</button>
        <button type="button" :aria-label="$t('editName', { name: row.name })" @click="openForm({ form: 'pocket', id: row.id }, $event.currentTarget)">{{ $t('edit') }}</button>
      </div>
    </div>
  </li>
</template>

<style scoped>
.pocket + .pocket { border-top: 1px solid var(--wt-surface-border); }
.pocket-row { display: flex; align-items: center; gap: .9rem; padding-block: .45rem; }
.pocket-open { flex: 1; min-width: 0; display: grid; grid-template-columns: auto minmax(0,1fr); align-items: center; gap: .7rem; min-height: 2.75rem; border-radius: .7rem; text-align: left; }
.pocket-open span { display: grid; gap: .1rem; line-height: 1.3; }
.pocket-open b { font-size: .95rem; font-weight: 620; overflow-wrap: anywhere; }
.pocket-open small { color: var(--wt-text-muted); font-size: .8rem; font-variant-numeric: tabular-nums; }
.pocket-open em { font-style: normal; }
.pocket-open em::before { content: '· '; color: var(--wt-text-muted); }
.pocket-open:hover b { color: var(--wt-accent); }
.pocket-row > strong { min-width: 7.5rem; text-align: right; font-size: 1.08rem; font-weight: 670; letter-spacing: -.02em; font-variant-numeric: tabular-nums; white-space: nowrap; }
.pocket-actions { display: flex; gap: .4rem; }
.pocket-actions button { min-height: 2.2rem; padding: .3rem .85rem; border: 1px solid var(--wt-surface-border); border-radius: 2rem; color: var(--wt-text); font-size: .83rem; font-weight: 600; white-space: nowrap; }
.pocket-actions button:hover { background: var(--wt-hover); }
@media (pointer: coarse) {
  .pocket-actions button { min-height: 2.6rem; }
}
@media (max-width: 767px) {
  .pocket-row { display: grid; grid-template-columns: minmax(0,1fr) auto; gap: .1rem .6rem; padding-block: .6rem; }
  .pocket-row > strong { min-width: 0; }
  .pocket-open em { display: block; }
  .pocket-open em::before { content: none; }
  .pocket-actions { grid-column: 1 / -1; flex-wrap: wrap; justify-content: flex-end; }
  .pocket-actions button { min-height: 2.6rem; padding-inline: .6rem; }
}
</style>
