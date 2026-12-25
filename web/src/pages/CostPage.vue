<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { useRoute } from 'vue-router'
import { Pencil } from '@lucide/vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import Skeleton from 'primevue/skeleton'
import { getBudgetMonth, getBudgetState } from '../api/client'
import PageShell from '../components/ui/PageShell.vue'
import { useActionDialog } from '../composables/useActionDialog'
import { budgetVersion } from '../composables/useBudgetMonth'
import Glyph from '../design/Glyph.vue'
import Figures, { type Figure } from '../design/history/Figures.vue'
import ItemFrame from '../design/history/ItemFrame.vue'
import MonthList from '../design/history/MonthList.vue'
import WideChart from '../design/wealth/WideChart.vue'
import { costRows, costTrace, lastYear, rowNear, type MonthRow } from '../design/history/history'
import { provideInventory } from '../composables/useInventory'
import { chosenMonth } from '../composables/chosenMonth'
import { tr } from '../i18n'
import type { BudgetMonth, BudgetState, CostRow } from '../types/budget'
import { currentMonth, dayLabel } from '../utils/budget'
import { lineKey } from '../utils/budgetAmounts'
import { formatEur, formatMonth, formatMonthRange } from '../utils/format'
import { endLabel, everyLabel, nextDue } from '../utils/repeats'

const route = useRoute()
const { show } = useActionDialog()
const id = String(route.query.item ?? '')
const month = ref(chosenMonth(route.query.month))
const today = currentMonth()
const { items } = provideInventory(month)
const back = { to: { path: '/budget', query: { month: month.value, focus: lineKey('cost', id) } }, label: tr('budget') }
const cost = shallowRef<{ rows: MonthRow[]; shown?: MonthRow; line?: CostRow; next?: string; end?: string }>()
const error = ref('')
const retry = ref(0)

const same = (row: { id: string }) => row.id === id
function planOf({ budget }: BudgetState) {
  const shown = rowNear(costRows(budget.months, id), month.value)
  return shown && getBudgetMonth(shown.month)
}
function present({ budget: { months, repeats } }: BudgetState, plan?: BudgetMonth) {
  const rows = costRows(months, id)
  const shown = rowNear(rows, month.value)
  const repeat = repeats?.costs.find(same)
  const line = plan?.costs.find(same)
  const last = rows[rows.length - 1]?.month
  const over = !repeat && (line?.ended || (line?.every !== 0 && Object.keys(months).some(key => key > last && months[key].costs.length && !months[key].skipped?.some(same))))
  cost.value = { rows, shown, line, next: shown && repeat && nextDue(repeat, shown.month), end: over ? last : undefined }
}
watch([budgetVersion, retry], async (_, __, invalidate) => {
  let current = true
  invalidate(() => { current = false })
  const { known, load } = getBudgetState()
  const knownPlan = known && planOf(known)?.known
  if (knownPlan) present(known, knownPlan)
  try {
    const state = await load()
    const plan = await planOf(state)?.load()
    if (!current) return
    present(state, plan)
    error.value = ''
  } catch (cause) {
    if (current) error.value = cause instanceof Error ? cause.message : tr('couldNotLoadTheBudget')
  }
}, { immediate: true })

const line = computed(() => cost.value?.line)
const owner = computed(() => items.value.find(item => item.id === line.value?.property_id))
const recorded = computed(() => cost.value?.rows.filter(row => row.month <= today) ?? [])
const last = computed(() => {
  const { rows = [], next } = cost.value ?? {}
  return next || rows.some(row => row.month >= today) ? today : rows[rows.length - 1]?.month
})
const trace = computed(() => {
  const { rows, shown } = cost.value ?? {}
  if (!rows?.length) return
  const { months, values, now } = costTrace(rows, last.value!)
  return { months, values, today: now, marked: months.indexOf(shown!.month) }
})
const figures = computed((): Figure[] => {
  const shown = cost.value?.shown
  if (!shown) return []
  const amount = { label: formatMonth(shown.month, 'short'), value: formatEur(shown.amount) }
  if (!recorded.value.length) return [amount]
  const { start, total, average } = lastYear(recorded.value, last.value!)
  return [
    amount,
    { label: tr('last12Months'), value: formatEur(total), extra: formatMonthRange(start, last.value!) },
    { label: tr('monthlyAverage'), value: formatEur(average) },
  ]
})
const facts = computed(() => {
  if (!line.value) return []
  const { date, every = 1, pocket } = line.value
  const { next, end } = cost.value!
  return [
    ...(date ? [{ label: tr('day'), value: dayLabel(date) }] : []),
    { label: tr('repeats'), value: end ? endLabel(end) : everyLabel(every) },
    ...(next ? [{ label: tr('nextDue'), value: formatMonth(next) }] : []),
    { label: tr('paidFrom'), value: pocket ?? tr('thisMonthsIncome') },
  ]
})
function edit(event: Event) {
  show({ kind: 'budget', month: cost.value!.shown!.month, form: 'cost', id }, event.currentTarget as HTMLElement)
}
</script>

<template>
  <PageShell class="insights wide-page">
    <div v-if="error" class="mb-4 wide-top">
      <Message severity="error" class="w-full">{{ error }}</Message>
      <Button class="mt-2" :label="$t('retry')" text size="small" @click="retry++" />
    </div>
    <div v-if="!cost && !error" class="wide-top"><Skeleton height="24rem" border-radius="18px" /></div>
    <template v-else-if="cost?.shown && line">
      <ItemFrame :name="line.name" :back="back">
        <template #glyph><Glyph :name="line.name" :icon="line.icon ?? line.category_icon" type="costs" :color="line.color" /></template>
        <template #facts>{{ line.category }}</template>
        <template #actions><Button severity="secondary" outlined @click="edit"><Pencil aria-hidden="true" />{{ $t('edit') }}</Button></template>
        <Figures :items="figures" />
        <WideChart v-if="trace" :label="$t('costs') + ' ' + line.name" v-bind="trace" joined bridged from-zero />
        <template #side>
          <section class="wt-card cost-facts">
            <h2>{{ formatMonth(cost.shown.month) }}</h2>
            <dl>
              <div v-for="fact in facts" :key="fact.label"><dt>{{ fact.label }}</dt><dd>{{ fact.value }}</dd></div>
              <div v-if="owner"><dt>{{ $t('belongsTo') }}</dt><dd><RouterLink :to="{ path: '/data-points', query: { asset: owner.id } }">{{ owner.name }}</RouterLink></dd></div>
            </dl>
            <template v-if="line.note"><h3>{{ $t('note') }}</h3><p class="note-text">{{ line.note }}</p></template>
          </section>
        </template>
        <template #list><MonthList :rows="cost.rows" single :line="lineKey('cost', id)" /></template>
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
