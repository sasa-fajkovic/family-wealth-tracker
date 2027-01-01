<script lang="ts">
const opened = ref(new Set<string>())
</script>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Button from 'primevue/button'
import Message from 'primevue/message'
import Skeleton from 'primevue/skeleton'
import EmptyState from '../components/ui/EmptyState.vue'
import { useMonthLink } from '../composables/chosenMonth'
import { provideFullCard } from '../composables/useFullCard'
import { useQuery } from '../composables/useQuery'
import { useRecords } from '../composables/useRecords'
import { spans, useSharedFilters } from '../composables/useSharedFilters'
import { useWealth } from '../composables/useWealth'
import AmountDialog from '../design/history/AmountDialog.vue'
import { wealthHistory, type ItemLine } from '../design/history/history'
import MonthList from '../design/history/MonthList.vue'
import { difference } from '../design/projections/model'
import CategorySelect from '../design/wealth/CategorySelect.vue'
import Change from '../design/wealth/Change.vue'
import ChartTop from '../design/wealth/ChartTop.vue'
import PersonSelect from '../design/wealth/PersonSelect.vue'
import RangeTabs from '../design/wealth/RangeTabs.vue'
import { recordedTimeline, rowsAt } from '../design/wealth/timeline'
import WealthFigure from '../design/wealth/WealthFigure.vue'
import WealthPage from '../design/wealth/WealthPage.vue'
import WealthRows from '../design/wealth/WealthRows.vue'
import { yearSpans } from '../design/wealth/wide'
import WideChart from '../design/wealth/WideChart.vue'
import YearSwitch from '../design/wealth/YearSwitch.vue'
import { tr } from '../i18n'
import { isMonth } from '../utils/budget'
import { owed } from '../utils/debts'
import { formatEur, formatMonth, monthLabel } from '../utils/format'
import { pocketEntries } from '../utils/pocketWealth'

const route = useRoute()
const router = useRouter()
const query = useQuery()
const monthLink = useMonthLink()
const { person, range } = useSharedFilters()
const records = useRecords()
const { people, points } = records
const wealth = useWealth()
const { summary, loading } = wealth
const [category, picked] = [query('category'), query('year')]

const error = computed(() => records.error.value || wealth.error.value)
const pockets = computed(() => summary.value && pocketEntries(summary.value, people.value))
const categories = computed(() => [...records.categories.value.filter(({ type }) => type === 'asset' || type === 'liability'), ...pockets.value?.categories ?? []])
const group = computed(() => categories.value.find(({ id }) => id === category.value))
const history = computed(() => {
  if (!points.value || !pockets.value) return
  const items = [...records.items.value, ...pockets.value.items].filter(({ asset, category }) =>
    category && (group.value ? category.id === group.value.id : categories.value.includes(category)) && (!person.value || asset.person_id === person.value))
  return wealthHistory(items, [...points.value, ...pockets.value.points], { signed: true })
})
const line = computed(() => {
  if (!history.value || history.value.first < 0) return
  const { months, amounts, first, now } = history.value
  return { months: months.slice(first), values: amounts.slice(first), now: Math.max(0, now - first) }
})
const years = computed(() => line.value ? yearSpans(line.value.months) : [])
const year = computed(() => years.value.find(({ year }) => year === picked.value))

const shown = computed(() => {
  if (!line.value) return
  const { months, values, now } = line.value
  const [from, to] = year.value ? [year.value.from, year.value.to] : [now - spans[range.value], months.length - 1]
  const at = now >= from && now <= to ? now : to
  const start = Math.max(0, year.value ? from - 1 : from)
  return {
    chart: {
      months: months.slice(start, to + 1), values: values.slice(start, to + 1).map(value => group.value?.type === 'liability' ? owed(value) : value), today: Math.min(now, to) - start, marked: at - start,
      years: year.value || range.value === '1y' ? undefined : years.value.filter(({ to }) => !start || to > start).map(({ year }) => year),
    },
    at: months[at], start: months[start], value: values[at],
    since: at > start ? difference(values[at], values[start]) : null,
    last: at - start > 1 ? difference(values[at], values[at - 1]) || null : null,
  }
})
const rows = computed(() => {
  if (!summary.value || !shown.value) return []
  const timeline = recordedTimeline(summary.value)
  const holdings = timeline.holdings.filter(({ category }) => !group.value || category === group.value.id)
  const start = timeline.months.indexOf(shown.value.start)
  return rowsAt({ ...timeline, holdings }, timeline.today, start < 0 ? undefined : start)
})
const card = provideFullCard(() => rows.value.length && !year.value ? ['own'] : [])
const filters = computed(() => [shown.value && formatMonth(shown.value.at), people.value.find(({ id }) => id === person.value)?.name, group.value?.name].filter(Boolean).join(' · '))
const missing = computed(() => {
  const { observed = 0, total = 0 } = summary.value?.monthly_coverage ?? {}
  return observed < total && !group.value ? { observed, total } : undefined
})
const title = computed(() => group.value?.name ?? tr(history.value?.outside ? 'amountLabel' : 'netWorthLabel'))

const entry = ref<{ line: ItemLine; month: string }>()
const list = ref<InstanceType<typeof MonthList>>()
async function go(chosen: string) {
  const month = history.value?.rows.filter(row => row.month <= chosen).pop()?.month ?? chosen
  await router.replace({ query: { ...route.query, year: month.slice(0, 4), focus: undefined } })
  await nextTick()
  await list.value?.reveal(chosen)
}
function retry() {
  records.retry()
  void wealth.reload()
}
watch([() => route.query.focus, () => !!history.value], ([focus, ready]) => { if (ready && isMonth(focus)) void go(focus) }, { immediate: true })
watch(people, all => { if (person.value && all.length && !all.some(({ id }) => id === person.value)) person.value = null }, { immediate: true })
</script>

<template>
  <WealthPage :bare="!!card">
    <div v-if="error" class="wealth-wait mb-4">
      <Message severity="error" class="w-full">{{ $t('couldNotLoadData') }} {{ error }}</Message>
      <Button class="mt-2" :label="$t('retry')" text @click="retry" />
    </div>
    <ChartTop v-if="!card" :charted="!!shown">
      <template #figures>
        <WealthFigure :label="title + (year && shown ? ' · ' + formatMonth(shown.at) : '')" :amount="formatEur(shown?.value ?? null)">
          <template v-if="shown">
            <i18n-t v-if="shown.since !== null" :keypath="year ? 'changeInYear' : 'changeSinceMonth'" scope="global">
              <template #change><Change :value="shown.since" /></template>
              <template #year>{{ year?.year }}</template>
              <template #month>{{ formatMonth(shown.start) }}</template>
            </i18n-t>
            <template v-if="!year && shown.last !== null"> · <i18n-t keypath="changeInMonth" scope="global"><template #change><Change :value="shown.last" /></template><template #month>{{ monthLabel(+shown.at.slice(5), 'long') }}</template></i18n-t></template>
            <template v-if="!year && missing"> · <RouterLink class="wealth-missing" :to="{ path: '/monthly-update', query: { month: summary!.current_month, person: person ?? undefined, missing: '1' } }">{{ missing.observed }} {{ $t('of') }} {{ missing.total }} {{ $t('recordedEnterMissing') }}</RouterLink></template>
            <span v-if="history?.outside" class="chip">{{ $t('notInNetWorth') }}</span>
          </template>
        </WealthFigure>
      </template>
      <template #tools>
        <YearSwitch v-if="year" v-model="picked" :years="years.map(({ year }) => year)" />
        <RangeTabs v-else v-model="range" :spans="spans" />
        <PersonSelect v-model="person" :people="people" />
        <CategorySelect v-model="category" :categories="categories" />
      </template>
      <template #default="{ covers }">
        <WideChart v-if="shown" :label="group?.name ?? $t('netWorthTrendChart')" v-bind="shown.chart" year="" :covers="covers" joined @update:year="picked = $event ?? null" @open="go" />
      </template>
    </ChartTop>
    <div v-if="points && summary" class="wide-field" :aria-busy="loading">
      <p v-if="!history && (person || group)" class="wealth-none">{{ $t('noRecordedAmountsMatchTheFilters') }}</p>
      <EmptyState v-else-if="!history" class="wt-card" icon="pi pi-chart-line" :title="$t('noRecordedEntriesYet')">
        <RouterLink class="wt-link-button" :to="monthLink('/monthly-update')">{{ $t('recordBalances') }}</RouterLink>
      </EmptyState>
      <template v-else-if="year">
        <p v-if="!history.rows.some(({ month }) => month.startsWith(year!.year))" class="wt-card wealth-none">{{ $t('noEntriesInYear', { year: year.year }) }}</p>
        <MonthList ref="list" v-model:open="opened" :rows="history.rows" :year="year.year" @edit="(line, month) => entry = { line, month }" />
      </template>
      <WealthRows v-else-if="rows.length" :shows="filters" :title="$t('ownAndOwe')" :note="shown?.since == null ? undefined : $t('changeSince') + ' ' + formatMonth(shown.start)" :rows="rows" :people="people" :unfolded="!!group" />
    </div>
    <div v-else-if="!error" class="wealth-wait"><Skeleton height="24rem" border-radius="1rem" /></div>
    <AmountDialog v-if="entry" :item="entry.line.item" :month="entry.month" :debt="entry.line.item.debt" :value="entry.line.amount" :entry="entry.line.entry?.derived ? undefined : entry.line.entry?.id" @close="entry = undefined" />
  </WealthPage>
</template>
