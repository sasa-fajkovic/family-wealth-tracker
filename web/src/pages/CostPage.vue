<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { useRoute } from 'vue-router'
import { Pencil } from '@lucide/vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import Skeleton from 'primevue/skeleton'
import { getBudgetMonth, getBudgetState } from '../api/client'
import PageShell from '../components/ui/PageShell.vue'
import PaymentMark from '../components/budget/PaymentMark.vue'
import { useActionDialog } from '../composables/useActionDialog'
import { budgetVersion, editMonth, refreshBudget } from '../composables/useBudgetMonth'
import Glyph from '../design/Glyph.vue'
import { joined, lineBack } from '../design/plan'
import Figures, { type Figure } from '../design/history/Figures.vue'
import ItemFrame from '../design/history/ItemFrame.vue'
import MonthList from '../design/history/MonthList.vue'
import WideChart from '../design/wealth/WideChart.vue'
import { costRows, costTrace, lastYear, monthlyEnd, rowNear, type MonthRow } from '../design/history/history'
import { provideInventory } from '../composables/useInventory'
import { chosenMonth } from '../composables/chosenMonth'
import { tr } from '../i18n'
import type { Budget, BudgetMonth, BudgetState, CostRepeat, CostRow } from '../types/budget'
import { budgetMoney, currentMonth, dayLabel, shiftMonth } from '../utils/budget'
import { lineEdit, lineKey } from '../utils/budgetAmounts'
import { formatEur, formatMonth, formatMonthRange } from '../utils/format'
import { endLabel, everyLabel, nextDue, planEnd, plannedPrice } from '../utils/repeats'

const route = useRoute()
const { show } = useActionDialog()
const id = String(route.query.item ?? '')
const month = ref(chosenMonth(route.query.month))
const today = currentMonth()
const { items } = provideInventory(month)
const key = lineKey('cost', id)
const back = lineBack(key, month.value, route.query.from)
const cost = shallowRef<{ rows: MonthRow[]; month?: string; line?: CostRow; next?: string; end?: string }>()
const error = ref('')
const list = ref<InstanceType<typeof MonthList>>()
const retry = ref(0)

const same = (row: { id: string }) => row.id === id
function dueFrom(repeat: CostRepeat, months: Budget['months']) {
  let due = nextDue(repeat, shiftMonth(month.value, -1))
  while (months[due]?.skipped?.some(same)) due = nextDue(repeat, due)
  return due
}
function monthsOf({ budget: { months, repeats } }: BudgetState) {
  const near = rowNear(costRows(months, id), month.value)?.month
  const repeat = repeats?.costs.find(same)
  const coming = !near && repeat ? dueFrom(repeat, months) : month.value
  return coming < today || coming === near ? [near] : [coming, near]
}
const plansOf = (state: BudgetState) => monthsOf(state).flatMap(key => key ? [getBudgetMonth(key)] : [])
function present({ budget: { months, repeats } }: BudgetState, plans: BudgetMonth[]) {
  const rows = costRows(months, id)
  const plan = plans.find(({ costs, expected }) => [...costs, ...expected?.costs ?? []].some(same))
  const line = plan?.costs.find(same) ?? plan?.expected?.costs.find(same)
  const repeat = repeats?.costs.find(same)
  const last = rows[rows.length - 1]?.month
  const ended = line?.ended && (line.every ? last : plan?.month)
  const end = ended || (!repeat && plan?.filled && line && line.every === undefined ? monthlyEnd(months, id) : undefined)
  cost.value = { rows, line, month: plan?.month, next: plan && repeat && nextDue(repeat, plan.month), end: end ?? (line && planEnd(line)) }
}
watch([budgetVersion, retry], async (_, __, invalidate) => {
  let current = true
  invalidate(() => { current = false })
  const { known, load } = getBudgetState()
  const plans = known ? plansOf(known).flatMap(plan => plan.known ?? []) : []
  if (known && plans.length && plans.length === plansOf(known).length) present(known, plans)
  try {
    const state = await load()
    const loaded = await Promise.all(plansOf(state).map(plan => plan.load()))
    if (!current) return
    present(state, loaded)
    error.value = ''
  } catch (cause) {
    if (current) error.value = cause instanceof Error ? cause.message : tr('couldNotLoadTheBudget')
  }
}, { immediate: true })

const line = computed(() => cost.value?.line)
const owner = computed(() => items.value.find(item => item.id === line.value?.property_id))
const recorded = computed(() => cost.value?.rows.filter(row => row.month <= today) ?? [])
const until = computed(() => {
  const { rows = [], next } = cost.value ?? {}
  return next || rows.some(row => row.month >= today) ? today : rows[rows.length - 1]?.month
})
const trace = computed(() => {
  const { rows, month } = cost.value ?? {}
  if (!rows?.length) return
  const trace = costTrace(rows, until.value!)
  return { ...trace, marked: rows.some(row => row.month === month) ? trace.months.indexOf(month!) : undefined }
})
const figures = computed((): Figure[] => {
  if (!line.value) return []
  const amount = { label: formatMonth(cost.value!.month!, 'short'), value: budgetMoney(line.value.amount_cents) }
  if (!recorded.value.length) return [amount]
  const { start, total, average } = lastYear(recorded.value, until.value!)
  return [
    amount,
    { label: tr('last12Months'), value: formatEur(total), extra: formatMonthRange(start, until.value!) },
    { label: tr('monthlyAverage'), value: formatEur(average) },
  ]
})
const facts = computed(() => {
  if (!line.value) return []
  const { date, every = 1, pocket } = line.value
  const { next, end } = cost.value!
  const price = plannedPrice(line.value)
  return [
    ...(date ? [{ label: tr('day'), value: dayLabel(date) }] : []),
    { label: tr('repeats'), value: end ? endLabel(end) : everyLabel(every) },
    ...(price ? [{ label: tr('newPrice'), value: price }] : []),
    ...(next ? [{ label: tr('nextDue'), value: formatMonth(next) }] : []),
    { label: tr('paidFrom'), value: pocket ?? tr('thisMonthsBudget') },
  ]
})
function edit(event: Event) {
  show({ kind: 'budget', month: cost.value!.month!, form: 'cost', id }, event.currentTarget as HTMLElement)
}
const last = computed(() => line.value && planEnd(line.value))
async function goOn() {
  try {
    await editMonth(shiftMonth(last.value!, 1), lineEdit(key, line.value!.amount_cents, { later: true }))
    await refreshBudget()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : tr('couldNotSaveYourChange')
  }
}
</script>

<template>
  <PageShell class="insights wide-page">
    <div v-if="error" class="mb-4 wide-top">
      <Message severity="error" class="w-full">{{ error }}</Message>
      <Button class="mt-2" :label="$t('retry')" text size="small" @click="retry++" />
    </div>
    <div v-if="!cost && !error" class="wide-top"><Skeleton height="24rem" border-radius="18px" /></div>
    <template v-else-if="cost && line">
      <ItemFrame :name="line.name" :back="back">
        <template #glyph><Glyph :name="line.name" :icon="line.icon ?? line.category_icon" type="costs" :color="line.color" /></template>
        <template #facts>{{ joined(line.category, line.owner) }}</template>
        <template #actions>
          <Button v-if="last" severity="secondary" outlined :label="$t('keepAfter', { month: formatMonth(last) })" @click="goOn" />
          <Button severity="secondary" outlined @click="edit"><Pencil aria-hidden="true" />{{ $t('edit') }}</Button>
        </template>
        <Figures v-slot="{ covers }" :items="figures">
          <WideChart v-if="trace" :label="$t('costs') + ' ' + line.name" v-bind="trace" :covers="covers" joined bridged from-zero @open="list?.reveal($event)" />
        </Figures>
        <template #side>
          <section class="wt-card cost-facts">
            <h2>{{ formatMonth(cost.month!) }}</h2>
            <dl>
              <div v-for="fact in facts" :key="fact.label"><dt>{{ fact.label }}</dt><dd>{{ fact.value }}</dd></div>
              <div v-if="line.payment"><dt>{{ $t('payment') }}</dt><dd><PaymentMark :payment="line.payment" worded /></dd></div>
              <div v-if="owner"><dt>{{ $t('linkedTo') }}</dt><dd><RouterLink :to="{ path: '/data-points', query: { asset: owner.id } }">{{ owner.name }}</RouterLink></dd></div>
            </dl>
            <template v-if="line.note"><h3>{{ $t('note') }}</h3><p class="note-text">{{ line.note }}</p></template>
          </section>
        </template>
        <template #list><MonthList v-if="cost.rows.length" ref="list" :rows="cost.rows" single :line="key" /></template>
      </ItemFrame>
    </template>
    <div v-else-if="cost" class="wt-card gone wide-top">
      <p>{{ $t('thisItemIsNoLongerInTheBudget') }}</p>
      <RouterLink :to="{ path: '/budget', query: { month } }">{{ $t('budget') }}</RouterLink>
    </div>
  </PageShell>
</template>

<style scoped>
.cost-facts { padding: var(--panel-pad); }
.cost-facts h2 { margin-bottom: .3rem; }
.cost-facts dl > div { display: flex; justify-content: space-between; align-items: baseline; gap: 1rem; padding-block: .5rem; font-size: .92rem; }
.cost-facts dl > div + div { border-top: 1px solid var(--wt-surface-border); }
.cost-facts :is(dt, h3) { color: var(--wt-text-muted); }
.cost-facts dd { min-width: 0; text-align: right; font-weight: 600; overflow-wrap: anywhere; }
.cost-facts a, .gone a { color: var(--wt-accent); }
.cost-facts a:hover, .gone a:hover { text-decoration: underline; }
.cost-facts h3 { margin-top: .5rem; font-size: .92rem; }
.cost-facts p { font-size: .92rem; line-height: 1.55; }
.gone { display: grid; justify-items: center; gap: .5rem; padding: 2.5rem 1rem; text-align: center; }
</style>
