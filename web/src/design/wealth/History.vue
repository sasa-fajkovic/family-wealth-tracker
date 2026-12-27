<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import EmptyState from '../../components/ui/EmptyState.vue'
import { useSharedFilters } from '../../composables/useSharedFilters'
import { tr } from '../../i18n'
import type { Category, DataPoint, Person } from '../../types'
import { currentMonth, isMonth } from '../../utils/budget'
import { formatEur, formatMonth } from '../../utils/format'
import AmountDialog from '../history/AmountDialog.vue'
import MonthList from '../history/MonthList.vue'
import { wealthHistory, type HistoryItem, type ItemLine } from '../history/history'
import { difference } from '../projections/model'
import CategorySelect from './CategorySelect.vue'
import Change from './Change.vue'
import ChartTop from './ChartTop.vue'
import PersonSelect from './PersonSelect.vue'
import WealthFigure from './WealthFigure.vue'
import { yearSpans } from './wide'
import WideChart from './WideChart.vue'

const props = defineProps<{ items: HistoryItem[]; points: DataPoint[]; people: Pick<Person, 'id' | 'name'>[]; categories: Category[] }>()
const open = defineModel<Set<string>>('open', { required: true })
const route = useRoute()
const router = useRouter()
const { person } = useSharedFilters()
const query = (name: string) => computed({
  get: () => route.query[name] ? String(route.query[name]) : null,
  set: value => void router.replace({ query: { ...route.query, [name]: value ?? undefined } }),
})
const category = query('category')
const picked = query('year')

const shown = computed(() => props.items.filter(({ asset }) =>
  (!person.value || asset.person_id === person.value) && (!category.value || asset.category_id === category.value)))
const history = computed(() => wealthHistory(shown.value, props.points))
const title = computed(() => props.categories.find(({ id }) => id === category.value)?.name ?? tr(history.value?.debt ? 'amountOwed' : history.value?.outside ? 'amountLabel' : 'netWorthLabel'))
const chart = computed(() => {
  if (!history.value) return
  const { months, amounts, first } = history.value
  if (first < 0) return
  return { months: months.slice(first), values: amounts.slice(first), today: months.length - 1 - first }
})
const spans = computed(() => chart.value ? yearSpans(chart.value.months) : [])
const span = computed(() => spans.value.find(({ year }) => year === (picked.value ?? currentMonth().slice(0, 4))) ?? spans.value[spans.value.length - 1])
const at = computed(() => {
  const now = chart.value?.months.indexOf(currentMonth()) ?? -1
  return span.value && now >= span.value.from && now < span.value.to ? now : span.value?.to
})
const head = computed(() => {
  if (!chart.value) return
  const { months, values } = chart.value
  const to = at.value
  const start = Math.max(0, span.value.from - 1)
  return { month: months[to], value: values[to], change: to > start ? difference(values[to], values[start]) : null }
})
const listed = computed(() => !span.value || history.value?.rows.some(row => row.month.startsWith(span.value.year)))
const entry = ref<{ line: ItemLine; month: string }>()
const list = ref<InstanceType<typeof MonthList>>()
async function go(chosen: string) {
  const month = history.value?.rows.filter(row => row.month <= chosen).pop()?.month ?? chosen
  await router.replace({ query: { ...route.query, year: month.slice(0, 4), focus: undefined } })
  await nextTick()
  await list.value?.reveal(month)
}
watch(() => route.query.focus, focus => { if (isMonth(focus)) void go(focus) }, { immediate: true })
</script>

<template>
  <ChartTop :charted="!!chart">
    <template #figures>
      <WealthFigure :label="title + (head ? ' · ' + formatMonth(head.month) : '')" :amount="formatEur(head?.value)">
        <i18n-t v-if="head && head.change !== null" keypath="changeInYear" scope="global">
          <template #change><Change :value="head.change" :debt="history?.debt" /></template>
          <template #year>{{ span.year }}</template>
        </i18n-t>
        <span v-if="history?.outside" class="chip">{{ $t('notInNetWorth') }}</span>
      </WealthFigure>
    </template>
    <template #tools>
      <PersonSelect v-model="person" :people="people" />
      <CategorySelect v-model="category" :categories="categories" />
    </template>
    <template #default="{ covers }">
      <WideChart v-if="chart" :label="title" v-bind="chart" :covers="covers" :years="spans.map(({ year }) => year)" :tint="[span.from, span.to]" :marked="at" :year="span.year" @update:year="picked = $event ?? null" @open="go" />
    </template>
  </ChartTop>
  <div class="wide-field">
    <EmptyState v-if="!history && !points.length" icon="pi pi-chart-line" :title="$t('noRecordedEntriesYet')" :message="$t('useBalancesUpdateToRecordValuesThenReview')" />
    <p v-else-if="!history" class="wealth-none">{{ $t('noRecordedAmountsMatchTheFilters') }}</p>
    <template v-else>
      <p v-if="!listed" class="wt-card wealth-none">{{ $t('noEntriesInYear', { year: span.year }) }}</p>
      <MonthList ref="list" v-model:open="open" :rows="history.rows" :debt="history.debt" :year="span?.year" @edit="(line, month) => entry = { line, month }" />
    </template>
  </div>
  <AmountDialog v-if="entry" :item="entry.line.item" :month="entry.month" :debt="entry.line.item.debt" :value="entry.line.amount" :entry="entry.line.entry?.derived ? undefined : entry.line.entry?.id" @close="entry = undefined" />
</template>
