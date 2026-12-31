<script setup lang="ts">
import { computed } from 'vue'
import { Pencil } from '@lucide/vue'
import { useActionDialog } from '../../composables/useActionDialog'
import Glyph from '../../design/Glyph.vue'
import { joined } from '../../design/plan'
import { tr } from '../../i18n'
import type { PocketRow } from '../../types/budget'
import { budgetMoney, monthName, signedMoney } from '../../utils/budget'
import { pocketWarning } from '../../utils/budgetAmounts'

const props = defineProps<{ row: PocketRow; month: string; color: string }>()
const { show } = useActionDialog()
const changes = computed(() => {
  const { owner, in_cents, out_cents } = props.row
  const amount = [in_cents, -out_cents].filter(Boolean).map(signedMoney).join(' · ')
  return joined(owner, amount ? tr('amountThisMonth', { amount }) : tr('noChangeThisMonth'))
})
const next = computed(() => {
  const bill = props.row.bills?.find(({ every }) => every > 1)
  return bill && tr('nextBill', { name: joined(bill.name, bill.owner), month: monthName(bill.next), amount: budgetMoney(bill.amount_cents) })
})
const warning = computed(() => pocketWarning(props.row, props.month))

function edit(event: Event) {
  show({ kind: 'budget', month: props.month, form: 'pocket', id: props.row.id }, event.currentTarget as HTMLElement)
}
</script>

<template>
  <li class="pocket" :data-pocket="row.id">
    <div class="pocket-row">
      <RouterLink class="pocket-open" :to="{ path: '/pocket', query: { month, item: row.id } }">
        <Glyph :name="row.name" :icon="row.icon" type="pocket" :color="color" :item-color="row.icon_color" />
        <span><b>{{ row.name }}</b><small v-if="row.description" class="about" :title="row.description">{{ row.description }}</small><small>{{ changes }} <em v-if="warning" class="short">{{ warning }}</em></small><small v-if="next">{{ next }}</small></span>
      </RouterLink>
      <strong :class="{ short: row.balance_cents < 0 }">{{ budgetMoney(row.balance_cents) }}</strong>
      <button type="button" class="pocket-edit" :title="$t('edit')" :aria-label="$t('editName', { name: row.name })" @click="edit"><Pencil aria-hidden="true" /></button>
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
.pocket-open .about { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pocket-open em { font-style: normal; }
.short { color: var(--wt-danger); }
.pocket-open em::before { content: '· '; color: var(--wt-text-muted); }
.pocket-open:hover b { color: var(--wt-accent); }
.pocket-row > strong { min-width: 7.5rem; text-align: right; font-size: 1.08rem; font-weight: 670; letter-spacing: -.02em; font-variant-numeric: tabular-nums; white-space: nowrap; }
.pocket-edit { flex: none; display: grid; place-items: center; width: 2.5rem; height: 2.5rem; margin-right: -.6rem; border-radius: var(--wt-radius); color: var(--wt-text-muted); }
.pocket-edit:hover { color: var(--wt-accent); background: var(--wt-selected); }
@media (max-width: 767px) {
  .pocket-row { gap: .35rem; }
  .pocket-row > strong { min-width: 0; }
  .pocket-open em { display: block; }
  .pocket-open em::before { content: none; }
}
@media (max-width: 349px) {
  .pocket-row { flex-wrap: wrap; }
  .pocket-row > strong { order: 1; flex-basis: 100%; padding-left: 2.9rem; text-align: left; }
}
</style>
