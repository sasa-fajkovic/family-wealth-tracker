<script setup lang="ts">
import { tr } from '../../i18n'
import { computed, inject, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { Pencil, Plus } from '@lucide/vue'
import Button from 'primevue/button'
import EditItemDialog from '../../components/admin/EditItemDialog.vue'
import { properties } from '../../../../server/src/shared/itemRoles'
import type { DataPoint } from '../../types'
import { currentMonth } from '../../utils/budget'
import { lineKey } from '../../utils/budgetAmounts'
import { formatEur, formatMonth, formatMonthRange } from '../../utils/format'
import { isActiveItem } from '../../utils/household'
import { itemColor } from '../../utils/itemColor'
import Glyph from '../Glyph.vue'
import { inventoryKey } from '../inventory'
import { householdMonth } from '../month'
import { balanceTrace } from '../trace'
import AmountDialog from './AmountDialog.vue'
import Figures, { type Figure } from './Figures.vue'
import HistoryChart from './HistoryChart.vue'
import ItemFrame from './ItemFrame.vue'
import MonthList from './MonthList.vue'
import PropertyMoney from './PropertyMoney.vue'
import { incomeRows, lastYear, monthsBetween, sinceFigure, wealthHistory, type HistoryItem, type ItemLine } from './history'

const props = defineProps<{ item: HistoryItem; points: DataPoint[] }>()
const { categories, items } = inject(inventoryKey)!
const route = useRoute()
const today = currentMonth()
const asset = computed(() => props.item.asset)
const income = computed(() => props.item.category?.type === 'cash-inflow')
const active = computed(() => isActiveItem(asset.value, today))
const homes = computed(() => properties(categories.value, items.value))
const isProperty = computed(() => homes.value.some(home => home.id === props.item.id))
const home = computed(() => homes.value.find(home => home.id === asset.value.property_id))
const line = computed(() => lineKey(income.value ? 'income' : 'wealth', props.item.id))
const back = computed(() => route.query.from === 'plan'
  ? { to: { path: '/budget', query: { month: householdMonth(route.query.month), focus: line.value } }, label: tr('budget') }
  : income.value ? { to: { path: '/admin', query: { view: 'income' } }, label: tr('allIncomeSources') }
  : { to: { path: '/data-points', query: { ...route.query, asset: undefined } }, label: tr('allHistory') })
const status = computed(() => asset.value.archived ? tr('archived')
  : asset.value.closed_at ? tr(active.value ? 'closesAfter' : 'closed') + ' ' + formatMonth(asset.value.closed_at, 'short') : '')

const history = computed(() => wealthHistory([props.item], props.points))
const rows = computed(() => income.value ? incomeRows(props.points, props.item.id) : history.value?.rows ?? [])
const entries = computed(() => rows.value.filter(row => !row.changed[0]?.ended))
const recorded = computed(() => entries.value.filter(row => row.month <= today))
const planned = computed(() => entries.value.filter(row => row.month > today).map(row => ({ year_month: row.month, value: row.amount })))
const latest = computed(() => recorded.value[recorded.value.length - 1])
const end = computed(() => props.item.debt && active.value ? asset.value.expected_end : undefined)

const trace = computed(() => {
  if (!latest.value) return
  const amounts = new Map(recorded.value.map(row => [row.month, row.amount]))
  const last = active.value ? today : latest.value.month
  const months = history.value?.months.filter(month => month <= last) ?? monthsBetween(recorded.value[0].month, last)
  return balanceTrace({ months, values: months.map(month => amounts.get(month) ?? null), debt: props.item.debt, income: income.value, end: end.value, planned: planned.value })
})

const figures = computed((): Figure[] => {
  const row = latest.value
  if (!row) return []
  const month = formatMonth(row.month, 'short')
  if (income.value) {
    const { start, total, average } = lastYear(recorded.value, active.value ? today : row.month)
    return [
      { label: month, value: formatEur(row.amount) },
      { label: tr('last12Months'), value: formatEur(total), extra: formatMonthRange(start, active.value ? today : row.month) },
      { label: tr('monthlyAverage'), value: formatEur(average) },
    ]
  }
  const [first] = recorded.value
  const list: Figure[] = [{ label: tr(props.item.debt ? 'amountOwed' : 'amountLabel') + ' · ' + month, value: formatEur(row.amount) }]
  if (first !== row) list.push(sinceFigure(props.item.debt, first.month, first.amount, row.amount))
  if (end.value) list.push({ label: tr('expectedEnd'), value: formatMonth(end.value) })
  return list
})

const editing = ref(false)
const entry = ref<{ line: ItemLine; month: string }>()
const adding = ref(false)
const own = computed(() => props.points.filter(point => point.asset_id === props.item.id))
const list = ref<InstanceType<typeof MonthList>>()
const added = ref<string>()
watch(() => props.points, () => {
  if (added.value) void list.value?.reveal(added.value, 'nearest')
  added.value = undefined
}, { flush: 'post' })
</script>

<template>
  <ItemFrame :name="item.name" :back="back">
    <template #glyph>
      <Glyph :name="item.name + ' ' + item.category?.name" :icon="asset.icon ?? item.category?.icon" :color="item.category?.color" :item-color="asset.icon_color"
        :type="income ? 'income' : item.debt ? 'liability' : 'asset'" />
    </template>
    <template #facts>
      {{ item.category?.name }} · {{ item.person }}<template v-if="home"> · <RouterLink :to="{ path: '/data-points', query: { asset: home.id } }">{{ home.name }}</RouterLink></template>
      <span v-if="status" class="chip">{{ status }}</span>
      <span v-if="!income && !item.counted" class="chip">{{ $t('notInNetWorth') }}</span>
    </template>
    <template #actions>
      <Button v-if="!income" @click="adding = true"><Plus aria-hidden="true" />{{ $t('addValue') }}</Button>
      <Button severity="secondary" outlined @click="editing = true"><Pencil aria-hidden="true" />{{ $t('edit') }}</Button>
    </template>
    <template v-if="trace">
      <Figures :items="figures" />
      <HistoryChart :label="$t('recordedBalancesFor') + ' ' + item.name" v-bind="trace" :color="itemColor(asset, item.category)" :join="!income" :zero="income || item.debt" />
    </template>
    <p v-else class="none">{{ $t(planned.length ? 'onlyPlannedYet' : 'noEntriesYet') }}</p>
    <template v-if="asset.notes || isProperty" #side>
      <PropertyMoney v-if="isProperty" :property="asset" />
      <section v-if="asset.notes" class="wt-card notes">
        <h2>{{ $t('notes') }}</h2>
        <p class="note-text">{{ asset.notes }}</p>
      </section>
    </template>
  </ItemFrame>
  <MonthList ref="list" :rows="rows" single :debt="item.debt" :line="income ? line : undefined" @edit="(line, month) => entry = { line, month }" />
  <EditItemDialog v-if="editing" :item="asset" @close="editing = false" />
  <AmountDialog v-if="adding" :item="item" :month="active ? today : asset.closed_at ?? today" :debt="item.debt" :points="own" :until="asset.closed_at" @saved="added = $event" @close="adding = false" />
  <AmountDialog v-if="entry" :item="item" :month="entry.month" :debt="item.debt" :value="entry.line.amount" :entry="entry.line.entry?.id" @close="entry = undefined" />
</template>

<style scoped>
.notes { padding: var(--panel-pad); min-width: 0; }
.notes h2 { margin-bottom: .5rem; }
.notes p { font-size: .92rem; line-height: 1.55; }
.none { padding: 2.5rem 1rem; text-align: center; color: var(--wt-text-muted); }
</style>
