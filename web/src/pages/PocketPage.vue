<script setup lang="ts">
import { computed, ref, shallowRef, useId, watch } from 'vue'
import { useRoute } from 'vue-router'
import { Pencil } from '@lucide/vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import Skeleton from 'primevue/skeleton'
import { ApiError, getBudgetMonth, getPocketHistory } from '../api/client'
import PageShell from '../components/ui/PageShell.vue'
import { chosenMonth } from '../composables/chosenMonth'
import { useActionDialog, type BudgetAction } from '../composables/useActionDialog'
import { budgetVersion } from '../composables/useBudgetMonth'
import Glyph from '../design/Glyph.vue'
import Figures, { type Figure } from '../design/history/Figures.vue'
import ItemFrame from '../design/history/ItemFrame.vue'
import MonthList from '../design/history/MonthList.vue'
import { pocketRows, pocketTrace } from '../design/history/history'
import { joined, lineBack, pocketToday } from '../design/plan'
import { pocketColors } from '../design/planColors'
import WideChart from '../design/wealth/WideChart.vue'
import { tr } from '../i18n'
import type { BudgetMonth, PocketHistory } from '../types/budget'
import { budgetMoney, currentMonth, monthName, shiftMonth, signedMoney, today } from '../utils/budget'
import { lineKey, pocketWarning } from '../utils/budgetAmounts'
import { endLabel, lineForm } from '../utils/budgetMoves'
import { formatDate, formatMonth, formatMonthRange, monthLabel } from '../utils/format'
import { isPocketOpen } from '../utils/household'
import { origin } from '../utils/pocketWealth'
import { everyText } from '../utils/repeats'

const route = useRoute()
const { show } = useActionDialog()
const id = String(route.query.item ?? '')
const month = chosenMonth(route.query.month)
const back = origin(route.query) ?? (route.query.from ? lineBack(lineKey('pocket', id), month, route.query.from) : { to: { path: '/pockets', query: { month } }, label: tr('pockets') })
const history = shallowRef<PocketHistory>()
const plan = shallowRef<BudgetMonth>()
const gone = ref(false)
const error = ref('')
const retry = ref(0)
const list = ref<InstanceType<typeof MonthList>>()
const bills = useId()

watch([budgetVersion, retry], async (_, __, invalidate) => {
  let current = true
  invalidate(() => { current = false })
  try {
    await Promise.all([
      getPocketHistory(id).show(result => { if (current) history.value = result }),
      getBudgetMonth(month).show(result => { if (current) plan.value = result }),
    ])
    if (current) error.value = ''
  } catch (cause) {
    if (!current) return
    gone.value = cause instanceof ApiError && cause.status === 404
    if (gone.value) history.value = undefined
    else error.value = cause instanceof Error ? cause.message : tr('couldNotLoadTheBudget')
  }
}, { immediate: true })

type Line = PocketHistory['lines'][number]
const pocket = computed(() => history.value?.pocket)
const row = computed(() => plan.value?.pockets.find(row => row.id === id))
const color = computed(() => row.value ? pocketColors(plan.value!.pockets)(row.value) : 'var(--chart-fund)')
const warning = computed(() => row.value && pocketWarning(row.value, month))
const open = computed(() => !!pocket.value && isPocketOpen(pocket.value, month))
const status = computed(() => {
  const { open_from = '', closed_at } = pocket.value ?? {}
  if (month < open_from) return tr('opens') + ' ' + formatMonth(open_from, 'short')
  return closed_at ? tr(month > closed_at ? 'pocketClosed' : 'closesAfter') + ' ' + formatMonth(closed_at, 'short') : ''
})
const editMonth = computed(() => open.value ? month : pocket.value!.closed_at && month > pocket.value!.closed_at ? pocket.value!.closed_at : pocket.value!.open_from)
const live = computed(() => plan.value?.filled && month === currentMonth() && row.value?.auto ? row.value : undefined)
const lines = computed(() => history.value?.lines.slice().reverse() ?? [])
const rows = computed(() => pocketRows(lines.value, {
  describe,
  dated: ({ date }) => date ? formatDate(date) : undefined,
  tag: ({ source, month: key, date, delta_cents }) => live.value && source === 'plan' && key === month && (date ? date > today() : delta_cents < 0) ? tr('toCome') : undefined,
  open: (line, opener) => openForm({ ...lineForm(line), month: line.month }, opener),
}))
const toMove = computed(() => row.value?.expected_cents ?? row.value?.amount_cents ?? 0)
const trace = computed(() => pocketTrace(rows.value, month))
const figures = computed((): Figure[] => {
  if (live.value) {
    const { today_cents, toPay_cents } = pocketToday(live.value, plan.value!.costs)
    const named = { month: monthLabel(+month.slice(5), 'long') }
    return [
      { label: tr('balanceToday'), value: budgetMoney(today_cents) }, { label: tr('stillToPay', named), value: budgetMoney(toPay_cents) },
      { label: tr('endOfMonth', named), value: budgetMoney(live.value.balance_cents) },
    ]
  }
  const shown = lines.value.filter(line => line.month <= month)
  const changed = (from: string) => shown.reduce((sum, line) => line.month >= from ? sum + line.delta_cents : sum, 0)
  const start = [shiftMonth(month, -11), lines.value[0]?.month ?? month].sort().pop()!
  const changes = [
    { label: formatMonth(month, 'short'), value: signedMoney(changed(month)) },
    ...(start < month ? [{ label: tr('last12Months'), value: signedMoney(changed(start)), extra: formatMonthRange(start, month) }] : []),
  ]
  return [{ label: `${tr('balance')} · ${formatMonth(month, 'short')}`, value: budgetMoney(shown[shown.length - 1]?.balance_cents ?? 0) }, ...changes]
})

function describe({ source, from, to, delta_cents }: Line) {
  if (source === 'plan') return to.kind === 'cost' ? endLabel(to) : undefined
  const place = delta_cents > 0 ? from : to
  const name = endLabel(place)
  return place.kind === 'spent' || place.kind === 'existing' ? name : tr(delta_cents > 0 ? 'fromPlace' : 'toPlace', { name })
}
function openForm(request: Omit<BudgetAction, 'kind' | 'month'> & { month?: string }, opener: EventTarget | null) {
  show({ kind: 'budget', month, ...request }, opener as HTMLElement)
}
</script>

<template>
  <PageShell class="insights wide-page">
    <div v-if="error" class="mb-4 wide-top">
      <Message severity="error" class="w-full">{{ error }}</Message>
      <Button class="mt-2" :label="$t('retry')" text size="small" @click="retry++" />
    </div>
    <div v-if="gone" class="wt-card gone wide-top">
      <p>{{ $t('thisItemIsNoLongerInTheBudget') }}</p>
      <RouterLink :to="{ path: '/pockets', query: { month } }">{{ $t('pockets') }}</RouterLink>
    </div>
    <div v-else-if="!pocket && !error" class="wide-top"><Skeleton height="24rem" border-radius="18px" /></div>
    <ItemFrame v-else-if="pocket" :name="pocket.name" :back="back">
      <template #glyph><Glyph :name="pocket.name" :icon="pocket.icon" type="pocket" :color="color" :item-color="pocket.icon_color" /></template>
      <template #facts>
        {{ joined($t('pocket'), pocket.owner) }}
        <span v-if="status" class="chip">{{ status }}</span>
        <span v-if="warning" class="short">{{ warning }}</span>
      </template>
      <template #actions>
        <Button v-if="open" severity="secondary" outlined :label="$t('moveMoney')" @click="openForm({ form: 'move', from: 'pocket:' + id }, $event.currentTarget)" />
        <Button v-if="open" severity="secondary" outlined :label="$t('spent')" :aria-label="$t('spentFrom', { name: pocket.name })" @click="openForm({ form: 'move', from: 'pocket:' + id, to: 'spent' }, $event.currentTarget)" />
        <Button severity="secondary" outlined @click="openForm({ form: 'pocket', id, month: editMonth }, $event.currentTarget)"><Pencil aria-hidden="true" />{{ $t('edit') }}</Button>
      </template>
      <Figures v-slot="{ covers }" :items="figures">
        <WideChart v-if="trace" :label="$t('balance') + ' ' + pocket.name" v-bind="trace" :covers="covers" joined from-zero @open="list?.reveal($event)" />
        <p v-else class="none">{{ $t('noPocketHistory') }}</p>
      </Figures>
      <template #side>
        <section v-if="pocket.description" class="wt-card about">
          <h2>{{ $t('description') }}</h2>
          <p class="note-text">{{ pocket.description }}</p>
        </section>
        <section v-if="row?.bills" class="wt-card bills" :aria-labelledby="bills">
          <h2 :id="bills">{{ $t('billsFromPocket') }}</h2>
          <ul>
            <li v-for="bill in row.bills" :key="bill.id">
              <span>
                <button type="button" :disabled="bill.every === 1 && !plan?.filled" :aria-label="$t('editName', { name: bill.name })" @click="openForm({ form: 'cost', id: bill.id }, $event.currentTarget)">{{ bill.name }}</button>
                <small>{{ joined(bill.owner, everyText(bill.every)) }}<template v-if="bill.every > 1">, {{ $t('nextIn', { month: monthName(bill.next) }) }}</template></small>
              </span>
              <span><b>{{ budgetMoney(bill.amount_cents) }}</b><small v-if="bill.every > 1">{{ $t('amountAMonth', { amount: budgetMoney(bill.share_cents) }) }}</small></span>
            </li>
          </ul>
          <p><span>{{ $t('billsTotal') }}</span><b>{{ budgetMoney(row.needed_cents!) }}</b></p>
          <template v-if="row.auto">
            <p v-if="toMove > row.needed_cents!"><span>{{ $t('extraForCosts') }}</span><b>{{ budgetMoney(toMove - row.needed_cents!) }}</b></p>
            <p class="move"><span>{{ $t('toMoveIn', { month: monthName(month) }) }}</span><b>{{ budgetMoney(toMove) }}</b></p>
          </template>
        </section>
      </template>
      <template #list><MonthList v-if="rows.length" ref="list" :rows="rows" single /></template>
    </ItemFrame>
  </PageShell>
</template>

<style scoped>
.gone { display: grid; justify-items: center; gap: .5rem; padding: 2.5rem 1rem; text-align: center; }
.gone a { color: var(--wt-accent); }
.gone a:hover { text-decoration: underline; }
.none { padding: 2.5rem 1rem; text-align: center; color: var(--wt-text-muted); }
.short { color: var(--wt-danger); }
.chip { padding: .15rem .6rem; border-radius: 1rem; font-size: .75rem; font-weight: 600; line-height: 1.4; background: var(--wt-surface-border); color: var(--wt-control-text); }
.about { padding: var(--panel-pad); min-width: 0; }
.about h2 { margin-bottom: .5rem; }
.about p { font-size: .92rem; line-height: 1.55; }
.bills { padding: var(--panel-pad); font-size: .92rem; font-variant-numeric: tabular-nums; }
.bills h2 { margin-bottom: .3rem; }
.bills :is(li, p) { position: relative; display: flex; justify-content: space-between; align-items: baseline; gap: 1rem; padding-block: .5rem; border-top: 1px solid var(--wt-surface-border); }
.bills ul { margin: 0; padding: 0; list-style: none; }
.bills li:first-child { border-top: 0; }
.bills li > span { display: grid; justify-items: start; min-width: 0; line-height: 1.35; }
.bills li > span:last-child { flex: none; justify-items: end; }
.bills small { color: var(--wt-text-muted); font-size: .8rem; }
.bills b { font-weight: 620; }
.bills button { text-align: left; font-weight: 570; overflow-wrap: anywhere; }
.bills button:enabled::after { content: ''; position: absolute; inset: 0; }
.bills button:enabled:hover { color: var(--wt-accent); text-decoration: underline; text-underline-offset: .2em; }
.bills p span { color: var(--wt-text-muted); }
.bills .move b { color: var(--wt-positive); font-weight: 700; }
</style>
