<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import { ChevronDown } from '@lucide/vue'
import { getPocketHistory } from '../../api/client'
import { useActionDialog, type BudgetAction } from '../../composables/useActionDialog'
import { budgetVersion } from '../../composables/useBudgetMonth'
import BudgetActions from '../../design/family/BudgetActions.vue'
import Glyph from '../../design/Glyph.vue'
import { tr } from '../../i18n'
import type { BudgetMonth, PocketHistory, PocketRow } from '../../types/budget'
import { budgetMoney, monthName, signedMoney } from '../../utils/budget'
import { pocketWarning } from '../../utils/budgetAmounts'
import { endLabel } from '../../utils/budgetMoves'
import { formatDate, formatShortMonth } from '../../utils/format'
import { everyText } from '../../utils/repeats'

const props = defineProps<{ row: PocketRow; data: BudgetMonth; color: string }>()
const shortHistory = 12
const { show } = useActionDialog()
const id = useId()
const open = ref(false)
const all = ref(false)
const lines = ref<PocketHistory['lines']>()
const history = computed(() => lines.value?.filter(line => line.month <= props.data.month))
const error = ref('')
const visible = computed(() => all.value ? history.value : history.value?.slice(0, shortHistory))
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
const actions = [{ label: tr('editPocket'), icon: 'pencil', run: (opener: HTMLElement) => openForm({ form: 'pocket', id: props.row.id }, opener) }]

function openForm(request: Omit<BudgetAction, 'kind' | 'month'> & { month?: string }, opener: EventTarget | null) {
  show({ kind: 'budget', month: props.data.month, ...request }, opener as HTMLElement)
}
function describe({ source, from, to, delta_cents, note }: PocketHistory['lines'][number]) {
  if (source === 'plan') return to.kind === 'cost' ? endLabel(to) : tr('setAsideInPlan')
  const place = delta_cents > 0 ? from : to
  const name = endLabel(place)
  const outside = place.kind === 'spent' || place.kind === 'existing'
  return [outside ? name : tr(delta_cents > 0 ? 'fromPlace' : 'toPlace', { name }), note].filter(Boolean).join(' · ')
}
async function load() {
  error.value = ''
  try {
    lines.value = (await getPocketHistory(props.row.id)).lines
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : tr('couldNotLoadTheBudget')
  }
}
watch([open, budgetVersion], ([opened]) => { if (opened) void load() })
</script>

<template>
  <li class="pocket" :data-pocket="row.id">
    <div class="pocket-row">
      <button type="button" class="pocket-open" :aria-expanded="open" :aria-controls="id" :title="$t('showHistory')" @click="open = !open">
        <Glyph :name="row.name" :icon="row.icon" type="pocket" :color="color" :item-color="row.icon_color" />
        <span><b>{{ row.name }}</b><small>{{ changes }} <em v-if="warning" class="short">{{ warning }}</em></small><small v-if="next && !open">{{ next }}</small></span>
        <ChevronDown aria-hidden="true" />
      </button>
      <strong :class="{ short: row.balance_cents < 0 }">{{ budgetMoney(row.balance_cents) }}</strong>
      <div v-if="!row.archived" class="pocket-actions">
        <button type="button" :aria-label="$t('moveMoneyFrom', { name: row.name })" @click="openForm({ form: 'move', from: 'pocket:' + row.id }, $event.currentTarget)">{{ $t('moveMoney') }}</button>
        <button type="button" :aria-label="$t('spentFrom', { name: row.name })" @click="openForm({ form: 'move', from: 'pocket:' + row.id, to: 'spent' }, $event.currentTarget)">{{ $t('spent') }}</button>
      </div>
      <BudgetActions v-if="!row.archived" :name="row.name" :actions="actions" />
    </div>
    <div v-if="open" :id="id" class="pocket-history">
      <section v-if="row.bills" class="pocket-bills" :aria-labelledby="id + '-bills'">
        <h3 :id="id + '-bills'">{{ $t('billsFromPocket') }}</h3>
        <ul>
          <li v-for="bill in row.bills" :key="bill.id">
            <span>
              <button type="button" :disabled="bill.every === 1 && !data.filled" :aria-label="$t('editName', { name: bill.name })" @click="openForm({ form: 'cost', id: bill.id }, $event.currentTarget)">{{ bill.name }}</button>
              <small>{{ everyText(bill.every) }}<template v-if="bill.every > 1">, {{ $t('nextIn', { month: monthName(bill.next) }) }}</template></small>
            </span>
            <span><b>{{ budgetMoney(bill.amount_cents) }}</b><small v-if="bill.every > 1">{{ $t('amountAMonth', { amount: budgetMoney(bill.share_cents) }) }}</small></span>
          </li>
        </ul>
        <p><span>{{ $t('billsTotal') }}</span><b>{{ budgetMoney(row.needed_cents!) }}</b></p>
      </section>
      <p v-if="error" role="alert">{{ error }}</p>
      <p v-else-if="!history" role="status">{{ $t('loading') }}…</p>
      <p v-else-if="!history.length">{{ $t('noPocketHistory') }}</p>
      <table v-else>
        <thead><tr><th>{{ $t('date') }}</th><th>{{ $t('whatHappened') }}</th><th>{{ $t('change') }}</th><th>{{ $t('balance') }}</th></tr></thead>
        <tbody>
          <tr v-for="line in visible" :key="line.id">
            <td>{{ line.date ? formatDate(line.date) : formatShortMonth(line.month) }}</td>
            <td>
              <button v-if="line.source === 'move'" type="button" :title="$t('editMove')" @click="openForm({ form: 'move', id: line.id, month: line.month }, $event.currentTarget)">{{ describe(line) }}</button>
              <template v-else>{{ describe(line) }}</template>
            </td>
            <td>{{ signedMoney(line.delta_cents) }}</td>
            <td :data-label="$t('balance')" :class="{ short: line.balance_cents < 0 }">{{ budgetMoney(line.balance_cents) }}</td>
          </tr>
        </tbody>
      </table>
      <button v-if="history && history.length > shortHistory" type="button" class="show-all" @click="all = !all">
        {{ all ? $t('showFewer') : $t('showAllLines', { count: history.length }) }}
      </button>
    </div>
  </li>
</template>

<style scoped>
.pocket + .pocket { border-top: 1px solid var(--wt-surface-border); }
.pocket-row { display: flex; align-items: center; gap: .9rem; padding-block: .45rem; }
.pocket-open { flex: 1; min-width: 0; display: grid; grid-template-columns: auto minmax(0,1fr) auto; align-items: center; gap: .7rem; min-height: 2.75rem; border-radius: .7rem; text-align: left; }
.pocket-open span { display: grid; gap: .1rem; line-height: 1.3; }
.pocket-open b { font-size: .95rem; font-weight: 620; overflow-wrap: anywhere; }
.pocket-open small { color: var(--wt-text-muted); font-size: .8rem; font-variant-numeric: tabular-nums; }
.pocket-open em { font-style: normal; }
.pocket-open em::before { content: '· '; color: var(--wt-text-muted); }
.pocket-open > svg { width: 1.05rem; height: 1.05rem; color: var(--wt-text-muted); transition: transform .15s; }
.pocket-open[aria-expanded=true] > svg { transform: rotate(180deg); }
.pocket-open:hover b { color: var(--wt-accent); }
.pocket-row > strong { min-width: 7.5rem; text-align: right; font-size: 1.08rem; font-weight: 670; letter-spacing: -.02em; font-variant-numeric: tabular-nums; white-space: nowrap; }
.pocket-actions { display: flex; gap: .4rem; }
.pocket-actions button, .show-all { min-height: 2.2rem; padding: .3rem .85rem; border: 1px solid var(--wt-surface-border); border-radius: 2rem; color: var(--wt-accent); font-size: .83rem; font-weight: 600; white-space: nowrap; }
.pocket-actions button:hover, .show-all:hover { background: var(--wt-action); color: var(--wt-on-action); }
.pocket-history { margin-bottom: .8rem; padding: .5rem .9rem .7rem; border-radius: 1rem; background: var(--wt-bg); font-size: .86rem; }
.pocket-history p { padding-block: .3rem; color: var(--wt-text-muted); }
.pocket-history p[role=alert] { color: var(--wt-danger); }
.pocket-bills { margin-bottom: .6rem; padding-bottom: .3rem; border-bottom: 1px solid var(--wt-surface-border); }
.pocket-bills h3 { padding-block: .35rem .2rem; font-size: .83rem; font-weight: 650; }
.pocket-bills :is(li,p) { display: flex; justify-content: space-between; align-items: baseline; gap: 1rem; padding-block: .35rem; font-variant-numeric: tabular-nums; }
.pocket-bills li { position: relative; }
.pocket-bills li > span { display: grid; justify-items: start; min-width: 0; line-height: 1.35; }
.pocket-bills li > span:last-child { flex: none; justify-items: end; }
.pocket-bills small { color: var(--wt-text-muted); font-size: .78rem; }
.pocket-bills b { font-weight: 620; }
.pocket-bills button { text-align: left; font-weight: 570; overflow-wrap: anywhere; }
.pocket-bills button:enabled::after { content: ''; position: absolute; inset: 0; }
.pocket-bills button:enabled:hover { color: var(--wt-accent); text-decoration: underline; text-underline-offset: .2em; }
.pocket-bills p b { color: var(--wt-text); }
table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
th { padding: .35rem 0; color: var(--wt-text-muted); font-size: .77rem; font-weight: 570; text-align: left; }
td { padding: .42rem 0; border-top: 1px solid var(--wt-surface-border); vertical-align: top; }
:is(th,td):nth-child(n+2) { padding-left: 1rem; }
:is(th,td):nth-child(n+3) { text-align: right; white-space: nowrap; }
td:first-child { color: var(--wt-text-muted); white-space: nowrap; }
td:last-child { font-weight: 620; }
td button { text-align: left; overflow-wrap: anywhere; text-decoration: underline; text-decoration-color: var(--wt-field-border); text-underline-offset: .2em; }
td button:hover { color: var(--wt-accent); text-decoration-color: currentColor; }
.show-all { margin-top: .5rem; }
@media (max-width: 767px) {
  .pocket-row { display: grid; grid-template-columns: minmax(0,1fr) auto; gap: .1rem .6rem; padding-block: .6rem; }
  .pocket-row > strong { min-width: 0; }
  .pocket-open em { display: block; }
  .pocket-open em::before { content: none; }
  .pocket-actions { gap: .5rem; padding-left: 2.8rem; }
  .pocket-actions button { min-height: 2.6rem; }
  .pocket-row > :deep(.line-menu) { justify-self: end; margin-right: -.6rem; }
  .pocket-history { padding: .2rem .8rem .5rem; font-size: .84rem; }
  thead { display: none; }
  tr { display: grid; grid-template-columns: minmax(0,1fr) auto; gap: .05rem .8rem; padding-block: .5rem; }
  tr + tr { border-top: 1px solid var(--wt-surface-border); }
  tbody td:nth-child(n) { padding: 0; border: 0; }
  td:nth-child(1), td:nth-child(4) { grid-row: 2; color: var(--wt-text-muted); font-size: .78rem; font-weight: 450; }
  td:nth-child(3) { font-weight: 620; }
  td:nth-child(4)::before { content: attr(data-label) ' '; }
}
</style>
