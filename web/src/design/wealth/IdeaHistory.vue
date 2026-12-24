<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { WalletCards } from '@lucide/vue'
import Select from 'primevue/select'
import EmptyState from '../../components/ui/EmptyState.vue'
import { useSharedFilters } from '../../composables/useSharedFilters'
import { tr } from '../../i18n'
import type { Category, DataPoint, Person } from '../../types'
import { formatEur, formatMonth } from '../../utils/format'
import AmountDialog from '../history/AmountDialog.vue'
import MonthList from '../history/MonthList.vue'
import { wealthHistory, type HistoryItem, type ItemLine } from '../history/history'
import { difference } from '../projections/model'
import CategorySelect from './CategorySelect.vue'
import Change from './Change.vue'
import OneTimeline from './OneTimeline.vue'
import PersonSelect from './PersonSelect.vue'
import { useTimeline } from './useTimeline'
import WealthHead from './WealthHead.vue'
import { yearSpans } from './wide'
import WideChart from './WideChart.vue'

const props = defineProps<{ idea: number; items: HistoryItem[]; points: DataPoint[]; people: Pick<Person, 'id' | 'name'>[]; categories: Category[] }>()
const open = defineModel<Set<string>>('open', { required: true })
const route = useRoute()
const router = useRouter()
const { person } = useSharedFilters()
const { category: shared } = useTimeline()
const query = (name: string) => computed({
  get: () => route.query[name] ? String(route.query[name]) : null,
  set: value => void router.replace({ query: { ...route.query, [name]: value ?? undefined } }),
})
const own = query('category')
const category = computed({
  get: () => props.idea === 3 ? shared.value : own.value,
  set: value => { (props.idea === 3 ? shared : own).value = value },
})
const picked = query('year')

const shown = computed(() => props.items.filter(({ asset }) =>
  (!person.value || asset.person_id === person.value) && (!category.value || asset.category_id === category.value)))
const itemOptions = computed(() => shown.value.map(({ id, name }) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)))
const history = computed(() => wealthHistory(shown.value, props.points))
const title = computed(() => props.categories.find(({ id }) => id === category.value)?.name ?? tr(history.value?.debt ? 'amountOwed' : history.value?.outside ? 'amountLabel' : 'netWorthLabel'))
const chart = computed(() => {
  if (!history.value) return
  const { months, amounts, first, now } = history.value
  if (first < 0 || now < first) return
  return { months: months.slice(first, now + 1), values: amounts.slice(first, now + 1), today: now - first }
})
const spans = computed(() => chart.value ? yearSpans(chart.value.months) : [])
const span = computed(() => props.idea === 2 ? spans.value.find(({ year }) => year === picked.value) ?? spans.value[spans.value.length - 1] : undefined)
const head = computed(() => {
  if (!chart.value) return
  const { months, values, today } = chart.value
  const end = span.value?.to ?? today
  const start = Math.max(0, span.value ? span.value.from - 1 : 0)
  return { month: months[end], value: values[end], start: months[start], change: end > start ? difference(values[end], values[start]) : null }
})
const listed = computed(() => !span.value || history.value?.rows.some(row => row.month.startsWith(span.value!.year)))
const list = ref<InstanceType<typeof MonthList>>()
const entry = ref<{ line: ItemLine; month: string }>()
const reveal = (month: string) => list.value?.reveal(month)
</script>

<template>
  <OneTimeline v-if="idea === 3 && !history?.outside" view="history" @pick="reveal">
    <MonthList v-if="history" ref="list" v-model:open="open" :rows="history.rows" :debt="history.debt" @edit="(line, month) => entry = { line, month }" />
    <p v-else class="wealth-none">{{ $t('noRecordedAmountsMatchTheFilters') }}</p>
  </OneTimeline>
  <template v-else>
    <WealthHead :label="title + (head ? ' · ' + formatMonth(head.month) : '')" :amount="formatEur(head?.value)">
      <i18n-t v-if="head && head.change !== null" :keypath="span ? 'changeInYear' : 'changeSinceMonth'" scope="global">
        <template #change><Change :value="head.change" :debt="history?.debt" /></template>
        <template #month>{{ formatMonth(head.start) }}</template>
        <template #year>{{ span?.year }}</template>
      </i18n-t>
      <span v-if="history?.outside" class="chip">{{ $t('notInNetWorth') }}</span>
      <template #tools>
        <PersonSelect v-model="person" :people="people" />
        <CategorySelect v-model="category" :categories="categories" />
        <Select v-if="idea === 1" :model-value="null" :options="itemOptions" option-label="name" option-value="id" :aria-label="$t('filterByItem')" filter @update:model-value="router.push({ query: { ...route.query, asset: $event } })">
          <template #value><WalletCards /><span>{{ $t('allItems') }}</span></template>
        </Select>
      </template>
    </WealthHead>
    <WideChart v-if="chart" :label="title" v-bind="chart" :years="idea === 2 ? spans.map(({ year }) => year) : undefined" :tint="span && [span.from, span.to]" :marked="span?.to"
      :year="span?.year" @update:year="picked = $event ?? null" @pick="idea !== 2 && reveal($event)" />
    <div class="wide-field">
      <EmptyState v-if="!history && !points.length" icon="pi pi-chart-line" :title="$t('noRecordedEntriesYet')" :message="$t('useBalancesUpdateToRecordValuesThenReview')" />
      <p v-else-if="!history" class="wealth-none">{{ $t('noRecordedAmountsMatchTheFilters') }}</p>
      <template v-else>
        <p v-if="!listed" class="wt-card wealth-none">{{ $t('noEntriesInYear', { year: span!.year }) }}</p>
        <MonthList ref="list" v-model:open="open" :rows="history.rows" :debt="history.debt" :year="span?.year" @edit="(line, month) => entry = { line, month }" />
      </template>
    </div>
  </template>
  <AmountDialog v-if="entry" :item="entry.line.item" :month="entry.month" :debt="entry.line.item.debt" :value="entry.line.amount" :entry="entry.line.entry?.id" @close="entry = undefined" />
</template>
