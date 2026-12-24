<script setup lang="ts">
import { computed } from 'vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import Skeleton from 'primevue/skeleton'
import { tr } from '../../i18n'
import { formatEur, formatMonth } from '../../utils/format'
import { formatWholeEur } from '../../utils/formatters'
import { difference, scenarios } from '../projections/model'
import CategorySelect from './CategorySelect.vue'
import Change from './Change.vue'
import OwnList from './OwnList.vue'
import PersonSelect from './PersonSelect.vue'
import RateTabs from './RateTabs.vue'
import Rates from './Rates.vue'
import { firstMonth, itemsAt, lineOf, rowsAt, type Row } from './timeline'
import { useWholeTimeline } from './useTimeline'
import WealthHead from './WealthHead.vue'
import WideChart from './WideChart.vue'

const props = defineProps<{ view: 'overview' | 'history' | 'projections' }>()
const emit = defineEmits<{ pick: [month: string] }>()
const { answer, forecast, whole, timeline, people, person, category, scenario, error, load } = useWholeTimeline()
const later = computed(() => props.view === 'projections')
const shown = computed(() => {
  if (!timeline.value) return
  const line = lineOf(timeline.value)
  const start = firstMonth(line.values)
  const today = timeline.value.today
  const end = later.value ? timeline.value.months.length - 1 : today
  const from = later.value ? today : props.view === 'overview' ? Math.max(start, today - 12) : start
  const cut = Math.min(start, today)
  return {
    ...line, end, from,
    months: timeline.value.months.slice(cut),
    values: line.values.slice(cut),
    today: today - cut,
    marked: end - cut,
    tint: [Math.min(from + 1, end) - cut, end - cut] as [number, number],
    empty: line.values.every(value => value === null),
    amount: line.values[end],
    since: timeline.value.months[from],
    change: end > from && (!later.value || line.joined) ? difference(line.values[end], line.values[from]) : null,
    rows: category.value ? itemsAt(timeline.value.holdings, end, from) : rowsAt(timeline.value, end, from),
  }
})
const categories = computed(() => answer.value?.categories.filter(({ id }) =>
  props.view === 'history' || id === category.value || whole.value?.holdings.some(holding => holding.category === id)) ?? [])
const chosen = computed(() => answer.value?.categories.find(({ id }) => id === category.value))
const title = computed(() => chosen.value?.name ?? tr(shown.value?.debt ? 'amountOwed' : 'netWorthLabel'))
const month = computed(() => timeline.value && shown.value ? timeline.value.months[shown.value.end] : '')
const listTitle = computed(() => chosen.value?.name ?? (later.value ? tr('wouldOwnAndOwe', { year: month.value.slice(0, 4) }) : tr('ownAndOwe')))
const multiplier = computed(() => scenarios.find(({ id }) => id === scenario.value)!.multiplier)
const to = (row: Row) => category.value ? { path: '/data-points', query: { asset: row.id } } : undefined
</script>

<template>
  <div v-if="error" class="wealth-wait">
    <Message severity="error" class="w-full">{{ error }}</Message>
    <Button class="mt-2" :label="$t('retry')" text @click="load" />
  </div>
  <template v-else-if="shown && forecast && answer">
    <WealthHead :label="title + ' · ' + formatMonth(month)" :amount="later ? formatWholeEur(shown.amount) : formatEur(shown.amount)">
      <i18n-t v-if="shown.change !== null" :keypath="later ? 'fromTodayIfGrowthStays' : 'changeSinceMonth'" scope="global">
        <template #change><Change :value="shown.change" :debt="shown.debt" /></template>
        <template #month>{{ formatMonth(shown.since) }}</template>
      </i18n-t>
      <template #tools>
        <PersonSelect v-model="person" :people="people" />
        <CategorySelect v-model="category" :categories="categories" />
        <RateTabs v-if="later" v-model="scenario" :alternatives="answer.alternatives" />
      </template>
    </WealthHead>
    <WideChart v-if="!shown.empty" :label="title" :months="shown.months" :values="shown.values" :today="shown.today" :joined="shown.joined" :marked="shown.marked" :tint="shown.tint" @pick="emit('pick', $event)" />
    <div class="wide-field">
      <p v-if="shown.empty && view !== 'history'" class="wealth-none">{{ $t('noRecordedAmountsMatchTheFilters') }}</p>
      <slot v-else-if="view === 'history'" />
      <template v-else>
        <p v-if="later && !shown.joined" class="fc-notice">{{ $t('yourForecastIncludesDifferentAssetsFromYourCurrent') }}</p>
        <OwnList :title="listTitle" :note="later ? $t('changeFromToday') : $t('changeSince') + ' ' + formatMonth(shown.since)" :rows="shown.rows" :later="later" :to="to" @pick="category = $event.id" />
        <Rates v-if="later" :data="forecast" :categories="answer.categories" :assets="answer.assets" :multiplier="multiplier" />
      </template>
    </div>
  </template>
  <div v-else class="wealth-wait"><Skeleton height="24rem" border-radius="1rem" /></div>
</template>
