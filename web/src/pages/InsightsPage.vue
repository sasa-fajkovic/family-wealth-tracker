<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { ChevronLeft, ChevronRight, X } from '@lucide/vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import Skeleton from 'primevue/skeleton'
import ActionLink from '../components/ui/ActionLink.vue'
import EmptyState from '../components/ui/EmptyState.vue'
import PageShell from '../components/ui/PageShell.vue'
import { chosenMonth, useMonthLink } from '../composables/chosenMonth'
import { useMoney } from '../composables/useMoney'
import { moneySpans, useSharedFilters } from '../composables/useSharedFilters'
import { monthsBetween } from '../design/history/history'
import MoneyList from '../design/insights/MoneyList.vue'
import { crossedOut, monthsOf, moneyView, type Grouping, type MoneyRow } from '../design/insights/money'
import InsightsHeading from '../design/InsightsHeading.vue'
import { difference } from '../design/projections/model'
import Change from '../design/wealth/Change.vue'
import ChartTop from '../design/wealth/ChartTop.vue'
import RangeTabs from '../design/wealth/RangeTabs.vue'
import WealthFigure from '../design/wealth/WealthFigure.vue'
import { yearSpans } from '../design/wealth/wide'
import WideChart from '../design/wealth/WideChart.vue'
import '../design/wealth/wealth.css'
import { tr } from '../i18n'
import { shiftMonth } from '../utils/budget'
import { formatEur, formatMonth, formatMonthRange } from '../utils/format'
import { formatWholeEur } from '../utils/formatters'

type Kind = 'income' | 'costs' | 'pockets'
const names = { income: tr('income'), costs: tr('costs'), pockets: tr('pockets') }
const tones = { income: 'main', costs: 'out', pockets: 'fund' } as const
const groupings: Record<Kind, { id: Grouping; label: string }[]> = {
  income: [{ id: 'person', label: tr('person') }, { id: 'category', label: tr('category') }, { id: 'source', label: tr('source') }],
  costs: [{ id: 'category', label: tr('category') }, { id: 'cost', label: tr('cost') }],
  pockets: [{ id: 'pocket', label: tr('pocket') }],
}

const { now, entries, error, reading, reload } = useMoney()
const { moneyRange } = useSharedFilters()
const monthLink = useMonthLink()
const route = useRoute()
const router = useRouter()
const picked = computed({
  get: () => String(route.query.year ?? ''),
  set: year => void router.replace({ query: { ...route.query, year: year || undefined } }),
})
const grouping = ref<Record<Kind, Grouping>>({ income: 'person', costs: 'category', pockets: 'pocket' })

const kinds = computed((): Kind[] => entries.value?.pockets.length ? ['income', 'costs', 'pockets'] : ['income', 'costs'])
const spans = computed(() => kinds.value.map(kind => monthsOf(entries.value?.[kind] ?? [])))
const last = computed(() => [now.value, ...spans.value.flatMap(({ last }) => last ?? [])].sort().pop()!)
const months = computed(() => {
  const first = spans.value.flatMap(({ first }) => first ?? []).sort()[0]
  if (!first) return []
  return monthsBetween(first < now.value ? first : now.value, last.value)
})
const years = computed(() => yearSpans(months.value).map(({ year }) => year))
const year = computed(() => years.value.find(year => year === picked.value))
const step = (by: number) => year.value ? years.value[years.value.indexOf(year.value) + by] : undefined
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
  return { kind, name: names[kind], tone: tones[kind], ...view, list }
}))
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

function toggle(kind: Kind, { entries, state }: Pick<MoneyRow, 'entries' | 'state'>) {
  for (const id of entries) crossedOut[kind][state === 'on' ? 'add' : 'delete'](id)
}
function open(month: string) {
  void router.push({ path: '/budget', query: { month, focus: shown.value.length === 1 ? shown.value[0].kind : undefined } })
}
watch([() => route.query.year, years], ([asked, all]) => {
  if (asked && all.length && !all.includes(String(asked))) picked.value = ''
})
</script>

<template>
  <PageShell class="insights wide-page wealth-page">
    <InsightsHeading />
    <ChartTop :charted="charted">
      <template #figures>
        <div class="money-figures" :class="{ pair: shown.length > 1 }">
          <WealthFigure v-for="view in shown" :key="view.kind" :tone="view.tone" :label="view.name + ' · ' + (year ?? formatMonth(now, shown.length > 1 ? 'short' : 'long'))" :amount="formatEur(year ? view.total : view.latest)">
            <template v-if="shown.length === 1 && !year && difference(view.latest, view.previous) !== null"><Change :value="difference(view.latest, view.previous)" :debt="view.kind === 'costs'" /> {{ $t('vsLastMonth') }} · </template>
            <span v-if="view.average !== null" class="money-average">{{ $t('monthlyAverage') }} <b>{{ formatWholeEur(view.average) }}</b></span>
            <template v-if="shown.length === 1 && view.recorded && view.recorded < view.expected"> · {{ $t('monthsRecordedCount', { recorded: view.recorded, count: view.expected }, view.expected) }}</template>
          </WealthFigure>
        </div>
      </template>
      <template #tools>
        <div v-if="year" class="wt-period-group money-year">
          <button type="button" class="wt-period-arrow" :aria-label="$t('previousYear')" :disabled="!step(-1)" @click="picked = step(-1)!"><ChevronLeft aria-hidden="true" /></button>
          <button type="button" class="money-all" :aria-label="year + ': ' + $t('clearFilters')" :title="$t('clearFilters')" @click="picked = ''">{{ year }}<X aria-hidden="true" /></button>
          <button type="button" class="wt-period-arrow" :aria-label="$t('nextYear')" :disabled="!step(1)" @click="picked = step(1)!"><ChevronRight aria-hidden="true" /></button>
        </div>
        <RangeTabs v-else-if="!entries || months.length" v-model="moneyRange" :spans="moneySpans" />
      </template>
      <template #default="{ covers }">
        <div v-if="charted" class="money-chart">
          <WideChart v-bind="chart" year="" joined from-zero :covers="covers" :inert="nothing" @update:year="picked = $event ?? ''" @open="open" />
          <p v-if="nothing">{{ shown.every(({ rows }) => !rows.length) ? $t('nothingIn', { period: period() }) : $t('nothingSelected') }}</p>
        </div>
      </template>
    </ChartTop>
    <div v-if="error" class="wealth-wait">
      <Message severity="error" class="w-full">{{ $t('couldNotLoadDataLabel') }} {{ error }}</Message>
      <Button class="mt-2" :label="$t('retry')" text :disabled="reading" @click="reload" />
    </div>
    <template v-else-if="entries">
      <div class="wide-field" :class="{ pair: months.length }">
        <EmptyState v-if="!months.length" class="wt-card" icon="pi pi-wallet" :title="$t('noIncomeDataYet')">
          <span>{{ $t('typeYourIncomeInThePlan') }}</span>
          <span class="money-next">
            <RouterLink class="wt-link-button" :to="`/budget?month=${chosenMonth(route.query.month)}&focus=income`">{{ $t('planIncome') }}</RouterLink>
            <ActionLink class="wt-link-button wt-link-button-secondary" :to="monthLink('/admin?view=income&add=1')">{{ $t('addIncomeSource') }}</ActionLink>
          </span>
        </EmptyState>
        <template v-else>
          <MoneyList v-for="view in views" :key="view.kind" v-model="grouping[view.kind]" :title="view.name" :tone="view.tone" :rows="view.list.rows" :total="view.list.total" :period="period(view.list.first)"
            :empty="year || recent ? $t('nothingIn', { period: period() }) : $t('noRecordedEntriesYet')" :groupings="groupings[view.kind]" :state="view.state" @toggle="toggle(view.kind, $event)" @all="toggle(view.kind, { entries: entries[view.kind].map(({ id }) => id), state: view.state })" />
        </template>
      </div>
    </template>
    <div v-else class="wealth-wait"><Skeleton height="24rem" border-radius="1rem" /></div>
  </PageShell>
</template>

<style scoped>
.money-figures.pair { display: flex; flex-wrap: wrap; gap: .3rem clamp(1.2rem, 4vw, 4rem); }
.money-average b { color: var(--wt-text); font-weight: 640; font-variant-numeric: tabular-nums; }
.money-year { border: 1px solid var(--wt-surface-border); border-radius: calc(var(--wt-radius) + 3px); background: var(--wt-surface); }
.money-all { display: inline-flex; align-items: center; gap: .35rem; min-height: 2.75rem; padding-inline: .3rem; font-size: .9rem; font-weight: 640; font-variant-numeric: tabular-nums; }
.money-all:hover { color: var(--wt-accent); }
.money-chart { position: relative; }
.money-chart > p { position: absolute; inset: 0 0 2.45rem; display: grid; place-items: center; color: var(--wt-text-muted); }
.money-next { display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: .5rem; margin-top: 1rem; }
@media (min-width: 1000px) {
  .wealth-page .wide-field.pair { grid-template: auto 1fr / repeat(2, minmax(0, 1fr)); align-items: start; }
  .wide-field.pair > .out { grid-area: 1 / 2 / span 2; }
}
@media (max-width: 640px) {
  .money-figures.pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1rem; }
  .money-figures.pair :deep(.wealth-amount) { font-size: clamp(1.25rem, 6.2vw, 1.7rem); }
  .money-figures.pair :deep(h2) { font-size: .92rem; }
  .money-figures.pair :deep(.wealth-line) { font-size: .8rem; }
}
</style>
