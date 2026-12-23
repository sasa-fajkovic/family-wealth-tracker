<script setup lang="ts">
import { tr } from '../../i18n'
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Tags, UsersRound, WalletCards } from '@lucide/vue'
import Select from 'primevue/select'
import type { Category, DataPoint, Person } from '../../types'
import { currentMonth } from '../../utils/budget'
import { formatEur, formatMonth } from '../../utils/format'
import EmptyState from '../../components/ui/EmptyState.vue'
import AmountDialog from './AmountDialog.vue'
import Figures, { type Figure } from './Figures.vue'
import HistoryChart from './HistoryChart.vue'
import MonthList from './MonthList.vue'
import { changeSince, wealthHistory, type HistoryItem, type ItemLine } from './history'

const props = defineProps<{ items: HistoryItem[]; points: DataPoint[]; people: Pick<Person, 'id' | 'name'>[]; categories: Category[] }>()
const open = defineModel<Set<string>>('open', { required: true })
const route = useRoute()
const router = useRouter()
const all = '*'
function filter(name: 'person' | 'category') {
  return computed({
    get: () => String(route.query[name] ?? all),
    set: value => void router.replace({ query: { ...route.query, [name]: value === all ? undefined : value } }),
  })
}
const person = filter('person')
const category = filter('category')
const shown = computed(() => props.items.filter(({ asset }) =>
  (person.value === all || asset.person_id === person.value) && (category.value === all || asset.category_id === category.value)))
const chosen = computed(() => props.categories.find(type => type.id === category.value))
const outside = computed(() => shown.value.length > 0 && !shown.value.some(item => item.counted))
const title = computed(() => chosen.value?.name ?? tr(outside.value ? 'amountLabel' : 'netWorthLabel'))
const history = computed(() => wealthHistory(shown.value, props.points))
const options = <T extends { id: string; name: string }>(label: string, list: T[]) => [{ id: all, name: label }, ...list]
const itemOptions = computed(() => shown.value.map(item => ({ id: item.id, name: item.name })).sort((a, b) => a.name.localeCompare(b.name)))
function openItem(asset: string) {
  void router.push({ query: { ...route.query, asset } })
}

const chart = computed(() => {
  if (!history.value || history.value.now < history.value.first) return
  const { months, amounts, first, now } = history.value
  return { months: months.slice(first, now + 1), values: amounts.slice(first, now + 1), now: now - first }
})
const figures = computed((): Figure[] => {
  if (!chart.value) return []
  const { months, values, now } = chart.value
  const { change, value, extra } = changeSince(values[0], values[now])
  const list: Figure[] = [{ label: title.value + ' · ' + formatMonth(currentMonth(), 'short'), value: formatEur(values[now]) }]
  if (now) list.push({ label: tr('since') + ' ' + formatMonth(months[0], 'short'), value, extra, tone: change > 0 ? 'up' : change < 0 ? 'down' : undefined })
  return list
})
const list = ref<InstanceType<typeof MonthList>>()
const entry = ref<{ line: ItemLine; month: string }>()
</script>

<template>
  <div class="history-filters-bar">
    <Select v-model="person" :options="options($t('allPeople'), people)" option-label="name" option-value="id" :aria-label="$t('filterByPerson')">
      <template #value><UsersRound /><span>{{ people.find(one => one.id === person)?.name ?? $t('allPeople') }}</span></template>
    </Select>
    <Select v-model="category" :options="options($t('allCategories'), categories)" option-label="name" option-value="id" :aria-label="$t('filterByCategory')">
      <template #value><Tags /><span>{{ chosen?.name ?? $t('allCategories') }}</span></template>
    </Select>
    <Select :model-value="null" :options="itemOptions" option-label="name" option-value="id" :aria-label="$t('filterByItem')" filter @update:model-value="openItem">
      <template #value><WalletCards /><span>{{ $t('allItems') }}</span></template>
    </Select>
  </div>
  <EmptyState v-if="!history && !points.length" icon="pi pi-chart-line" :title="$t('noRecordedEntriesYet')" :message="$t('useBalancesUpdateToRecordValuesThenReview')" />
  <p v-else-if="!history" class="none">{{ $t('noRecordedAmountsMatchTheFilters') }}</p>
  <template v-else>
    <section v-if="chart" class="wt-card total-card">
      <Figures :items="figures" />
      <p v-if="outside" class="outside-note"><span class="chip">{{ $t('notInNetWorth') }}</span></p>
      <HistoryChart :label="title" v-bind="chart" clickable @open="list?.reveal($event)" />
    </section>
    <MonthList ref="list" v-model:open="open" :rows="history.rows" @edit="(line, month) => entry = { line, month }" />
  </template>
  <AmountDialog v-if="entry" :item="entry.line.item" :month="entry.month" :debt="entry.line.item.debt" :value="entry.line.amount" :entry="entry.line.entry?.id" @close="entry = undefined" />
</template>

<style scoped>
.history-filters-bar { display: flex; flex-wrap: wrap; gap: .5rem; margin-bottom: var(--panel-gap); padding: .45rem .8rem; border: 1px solid var(--wt-surface-border); border-radius: var(--card-radius); background: var(--wt-surface); }
.history-filters-bar .p-select { flex: 0 1 14rem; min-width: 0; min-height: 2.75rem; }
.history-filters-bar :deep(.p-select-label) { display: flex; align-items: center; gap: .45rem; font-size: .865rem; padding-inline: .7rem .1rem; }
.history-filters-bar :deep(.p-select-label span) { overflow: hidden; text-overflow: ellipsis; }
.history-filters-bar svg { width: 1rem; height: 1rem; color: var(--wt-text-muted); flex: none; }
.total-card { padding: var(--panel-pad); margin-bottom: var(--panel-gap); min-width: 0; }
.outside-note { margin-bottom: .75rem; }
.none { padding: 3rem 1rem; text-align: center; color: var(--wt-text-muted); }
@media (max-width: 640px) {
  .history-filters-bar { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); padding: 0; border: 0; background: none; }
  .history-filters-bar > :last-child { grid-column: 1/-1; }
}
</style>
