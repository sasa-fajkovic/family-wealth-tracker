<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import Button from 'primevue/button'
import Message from 'primevue/message'
import Skeleton from 'primevue/skeleton'
import ActionLink from '../components/ui/ActionLink.vue'
import EmptyState from '../components/ui/EmptyState.vue'
import PageShell from '../components/ui/PageShell.vue'
import { chosenMonth, useMonthLink } from '../composables/chosenMonth'
import { provideFullCard } from '../composables/useFullCard'
import { useMoney } from '../composables/useMoney'
import { useQuery } from '../composables/useQuery'
import { moneySpans, useSharedFilters } from '../composables/useSharedFilters'
import { monthsBetween } from '../design/history/history'
import MoneyList from '../design/insights/MoneyList.vue'
import { crossedOut, monthsOf, moneyView, paidByPocket, type Grouping, type MoneyRow } from '../design/insights/money'
import InsightsHeading from '../design/InsightsHeading.vue'
import { partLabels, planParts, type PlanPart } from '../design/plan'
import { difference } from '../design/projections/model'
import Change from '../design/wealth/Change.vue'
import ChartTop from '../design/wealth/ChartTop.vue'
import RangeTabs from '../design/wealth/RangeTabs.vue'
import WealthFigure from '../design/wealth/WealthFigure.vue'
import { yearSpans } from '../design/wealth/wide'
import WideChart from '../design/wealth/WideChart.vue'
import YearSwitch from '../design/wealth/YearSwitch.vue'
import '../design/wealth/wealth.css'
import { tr } from '../i18n'
import { shiftMonth } from '../utils/budget'
import { formatEur, formatMonth, formatMonthRange } from '../utils/format'
import { formatWholeEur } from '../utils/formatters'

const tones = { income: 'main', costs: 'out', pockets: 'fund', wealth: 'blue' } as const
const groupings: Record<PlanPart, { id: Grouping; label: string }[]> = {
  income: [{ id: 'person', label: tr('person') }, { id: 'category', label: tr('category') }, { id: 'source', label: tr('source') }],
  costs: [{ id: 'person', label: tr('person') }, { id: 'category', label: tr('category') }, { id: 'cost', label: tr('cost') }, { id: 'payer', label: tr('paidFrom') }],
  pockets: [],
  wealth: [{ id: 'item', label: tr('item') }, { id: 'payer', label: tr('paidFrom') }],
}

const { now, entries, error, reading, reload } = useMoney()
const { moneyRange } = useSharedFilters()
const monthLink = useMonthLink()
const route = useRoute()
const router = useRouter()
const picked = useQuery()('year')
const grouping = ref<Record<PlanPart, Grouping>>({ income: 'person', costs: 'category', pockets: 'pocket', wealth: 'item' })

const kinds = computed(() => planParts.filter(kind => kind === 'income' || kind === 'costs' || entries.value?.[kind].some(({ amounts }) => amounts.size)))
const card = provideFullCard(() => months.value.length ? kinds.value : [])
const spans = computed(() => kinds.value.map(kind => monthsOf(entries.value?.[kind] ?? [])))
const last = computed(() => [now.value, ...spans.value.flatMap(({ last }) => last ?? [])].sort().pop()!)
const months = computed(() => {
  const first = spans.value.flatMap(({ first }) => first ?? []).sort()[0]
  if (!first) return []
  return monthsBetween(first < now.value ? first : now.value, last.value)
})
const years = computed(() => yearSpans(months.value).map(({ year }) => year))
const year = computed(() => years.value.find(year => year === picked.value))
const recent = computed(() => year.value || moneyRange.value === 'max' ? undefined : moneySpans[moneyRange.value])
const span = computed(() => {
  if (year.value) return months.value.filter(month => month.startsWith(year.value!))
  const count = recent.value
  return count ? months.value.filter(month => month > shiftMonth(now.value, -count) && month <= now.value) : months.value
})
const end = computed(() => span.value.filter(month => month <= now.value).length)
const period = (first = '') => {
  if (year.value) return year.value
  const to = recent.value ? now.value : last.value
  const from = recent.value && first < span.value[0] ? span.value[0] : first || to
  return from < to ? formatMonthRange(from, to) : formatMonth(to, 'short')
}
const views = computed(() => kinds.value.map(kind => {
  const all = entries.value?.[kind] ?? []
  const facts = { months: span.value, end: end.value, grouping: grouping.value[kind], hidden: crossedOut[kind] }
  const view = moneyView(all, facts)
  const list = facts.grouping === 'source' && !year.value ? moneyView(all.filter(({ ended }) => !ended), facts) : view
  const offered = groupings[kind].filter(({ id }) => id !== 'payer' || all.some(paidByPocket))
  return { kind, name: tr(partLabels[kind]), tone: tones[kind], ...view, list, groupings: offered, fromPockets: view.pocketed[year.value ? 'total' : 'latest'] }
}))
const columns = computed(() => [['income', 'pockets'], ['costs', 'wealth']].map(kinds => views.value.filter(({ kind }) => kinds.includes(kind))))
const shown = computed(() => {
  const on = views.value.filter(({ state }) => state !== 'off')
  return on.length ? on : views.value
})
const chart = computed(() => {
  const [main, ...others] = shown.value
  const start = year.value ? 0 : Math.max(0, span.value.findIndex(month => shown.value.some(({ first }) => first && month >= first)))
  const split = others.length || main.rows.length > 8 ? undefined : main.rows.filter(({ state }) => state !== 'off')
  return {
    label: shown.value.map(({ name }) => name).join(', '), name: main.name, months: span.value.slice(start), today: end.value - 1 - start, marked: Math.max(0, (end.value || span.value.length) - 1 - start),
    values: main.values.slice(start), against: others.map(({ name, tone, values }) => ({ name, tone, values: values.slice(start) })), tone: main.tone,
    split: split?.map(row => ({ ...row, values: row.values.slice(start) })), years: year.value || (recent.value && recent.value <= 12) ? undefined : yearSpans(span.value.slice(start)).map(({ year }) => year),
  }
})
const charted = computed(() => !error.value && !!entries.value && !!months.value.length)
const nothing = computed(() => views.value.every(({ nothing }) => nothing))

function toggle(kind: PlanPart, { entries, state }: Pick<MoneyRow, 'entries' | 'state'>) {
  for (const id of entries) crossedOut[kind][state === 'on' ? 'add' : 'delete'](id)
}
function open(month: string) {
  void router.push({ path: '/budget', query: { month, focus: shown.value.length === 1 ? shown.value[0].kind : undefined } })
}
watch([picked, years], ([asked, all]) => {
  if (asked && all.length && !all.includes(asked)) picked.value = null
})
</script>

<template>
  <PageShell class="insights wide-page wealth-page">
    <InsightsHeading v-if="!card" />
    <ChartTop v-if="!card" :charted="charted">
      <template #figures>
        <div class="money-figures" :class="{ pair: shown.length > 1, many: views.length > 3 }">
          <WealthFigure v-for="view in shown" :key="view.kind" :tone="view.tone" :label="view.name + ' · ' + (year ?? formatMonth(now, shown.length > 1 ? 'short' : 'long'))" :amount="formatEur(year ? view.total : view.latest)">
            <template v-if="shown.length === 1 && !year && difference(view.latest, view.previous) !== null"><Change :value="difference(view.latest, view.previous)" :debt="view.kind === 'costs'" /> {{ $t('vsLastMonth') }} · </template>
            <span v-if="view.average !== null" class="money-average">{{ $t('monthlyAverage') }} <b>{{ formatWholeEur(view.average) }}</b></span>
            <template v-if="shown.length === 1 && view.recorded && view.recorded < view.expected"> · {{ $t('monthsRecordedCount', { recorded: view.recorded, count: view.expected }, view.expected) }}</template>
            <span v-if="view.fromPockets" class="money-average from-pockets">{{ $t('paidFromPockets') }} <b>{{ formatWholeEur(view.fromPockets) }}</b></span>
          </WealthFigure>
        </div>
      </template>
      <template #tools>
        <YearSwitch v-if="year" v-model="picked" :years="years" />
        <RangeTabs v-else-if="!entries || months.length" v-model="moneyRange" :spans="moneySpans" />
      </template>
      <template #default="{ covers }">
        <div v-if="charted" class="money-chart">
          <WideChart v-bind="chart" year="" joined from-zero :covers="covers" :inert="nothing" @update:year="picked = $event ?? null" @open="open" />
          <p v-if="nothing">{{ shown.every(({ empty }) => empty) ? $t('nothingIn', { period: period() }) : $t('nothingSelected') }}</p>
        </div>
      </template>
    </ChartTop>
    <div v-if="error" class="wealth-wait">
      <Message severity="error" class="w-full">{{ $t('couldNotLoadDataLabel') }} {{ error }}</Message>
      <Button class="mt-2" :label="$t('retry')" text :disabled="reading" @click="reload" />
    </div>
    <template v-else-if="entries">
      <div class="wide-field" :class="{ pair: months.length && !card }">
        <EmptyState v-if="!months.length" class="wt-card" icon="pi pi-wallet" :title="$t('noIncomeDataYet')">
          <span>{{ $t('typeYourIncomeInThePlan') }}</span>
          <span class="money-next">
            <RouterLink class="wt-link-button" :to="`/budget?month=${chosenMonth(route.query.month)}&focus=income`">{{ $t('planIncome') }}</RouterLink>
            <ActionLink class="wt-link-button wt-link-button-secondary" :to="monthLink('/admin?view=income&add=1')">{{ $t('addIncomeSource') }}</ActionLink>
          </span>
        </EmptyState>
        <template v-else>
          <div v-for="(column, index) in columns" :key="index" class="money-column">
            <MoneyList v-for="view in column" :key="view.kind" :name="view.kind" v-model="grouping[view.kind]" :title="view.name" :tone="view.tone" :rows="view.list.rows" :total="view.list.total" :period="period(view.list.first)"
              :empty="year || recent ? $t('nothingIn', { period: period() }) : $t('noRecordedEntriesYet')" :groupings="view.groupings" :state="view.state" @toggle="toggle(view.kind, $event)" @all="toggle(view.kind, { entries: entries[view.kind].map(({ id }) => id), state: view.state })" />
          </div>
        </template>
      </div>
    </template>
    <div v-else class="wealth-wait"><Skeleton height="24rem" border-radius="1rem" /></div>
  </PageShell>
</template>

<style scoped>
.money-figures.pair { display: flex; flex-wrap: wrap; gap: .3rem clamp(1.2rem, 4vw, 4rem); }
.money-figures.pair :deep(.wealth-figure) { display: grid; grid-row: span 3; grid-template-rows: subgrid; }
.money-figures.pair :deep(h2) { align-self: end; }
.money-average b { color: var(--wt-text); font-weight: 640; font-variant-numeric: tabular-nums; }
.from-pockets { display: block; }
.money-chart { position: relative; }
.money-chart > p { position: absolute; inset: 0 0 2.45rem; display: grid; place-items: center; color: var(--wt-text-muted); }
.money-next { display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: .5rem; margin-top: 1rem; }
.money-column { display: contents; }
.money-column :deep(.fund) { order: 1; }
.money-column :deep(.blue) { order: 2; }
@media (min-width: 641px) {
  .money-figures.pair.many { display: grid; grid-auto-flow: column; justify-content: start; gap: 0 clamp(.9rem, 2.6vw, 2.6rem); }
  .money-figures.many :deep(.wealth-amount) { font-size: clamp(1.2rem, 2.4vw, 2.1rem); }
  .money-figures.many :deep(h2) { font-size: 1.05rem; }
}
@media (min-width: 1000px) {
  .wealth-page .wide-field.pair { grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: start; }
  .money-column { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--panel-gap); }
}
@media (max-width: 640px) {
  .money-figures.pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 1rem; }
  .money-figures.pair :deep(.wealth-figure:nth-child(n + 3)) { margin-top: 1rem; }
  .money-figures.pair :deep(.wealth-amount) { font-size: clamp(1.25rem, 6.2vw, 1.7rem); }
  .money-figures.pair :deep(h2) { font-size: .92rem; }
  .money-figures.pair :deep(.wealth-line) { font-size: .8rem; }
}
</style>
