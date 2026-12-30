<script setup lang="ts">
import { tr } from '../../i18n'
import { computed, inject, ref, shallowRef, watch } from 'vue'
import { useRoute } from 'vue-router'
import { Pencil, Plus } from '@lucide/vue'
import Button from 'primevue/button'
import EditItemDialog from '../../components/admin/EditItemDialog.vue'
import { getBudgetMonth } from '../../api/client'
import { budgetVersion } from '../../composables/useBudgetMonth'
import type { DataPoint } from '../../types'
import type { BudgetMonth } from '../../types/budget'
import { currentMonth, isMonth, shiftMonth } from '../../utils/budget'
import { lineKey } from '../../utils/budgetAmounts'
import { formatEur, formatMonth, formatMonthRange } from '../../utils/format'
import { isActiveItem } from '../../utils/household'
import { origin } from '../../utils/pocketWealth'
import Glyph from '../Glyph.vue'
import { joined, lineBack } from '../plan'
import WideChart from '../wealth/WideChart.vue'
import { inventoryKey } from '../../composables/useInventory'
import { chosenMonth } from '../../composables/chosenMonth'
import { balanceTrace } from '../trace'
import AmountDialog from './AmountDialog.vue'
import Figures, { type Figure } from './Figures.vue'
import ItemFrame from './ItemFrame.vue'
import LinkedMoney from './LinkedMoney.vue'
import MonthList from './MonthList.vue'
import Payments from './Payments.vue'
import { endFigure, incomeRows, lastYear, monthsBetween, reached, sinceFigure, wealthHistory, type HistoryItem, type ItemLine, type MonthRow } from './history'

const props = defineProps<{ item: HistoryItem; points: DataPoint[] }>()
const { items } = inject(inventoryKey)!
const route = useRoute()
const today = currentMonth()
const asset = computed(() => props.item.asset)
const income = computed(() => props.item.category?.type === 'cash-inflow')
const active = computed(() => isActiveItem(asset.value, today))
const owner = computed(() => items.value.find(({ id }) => id === asset.value.property_id))
const line = computed(() => lineKey(income.value ? 'income' : 'wealth', props.item.id))
const back = computed(() => origin(route.query) ?? (['plan', 'calendar', 'income', 'wealth'].includes(String(route.query.from))
  ? lineBack(line.value, chosenMonth(route.query.month), route.query.from)
  : income.value ? { to: { path: '/admin', query: { view: 'income' } }, label: tr('allIncomeSources') }
  : origin({ ...route.query, from: 'overview' })!))
const status = computed(() => asset.value.archived ? tr('archived')
  : asset.value.closed_at ? tr(active.value ? 'closesAfter' : 'closed') + ' ' + formatMonth(asset.value.closed_at, 'short') : '')

const history = computed(() => wealthHistory([props.item], props.points))
const rows = computed(() => income.value ? incomeRows(props.points, props.item.id) : history.value?.rows ?? [])
const entries = computed(() => rows.value.filter(row => !row.lines[0]?.ended))
const recorded = computed(() => {
  const past = entries.value.filter(row => row.month <= today)
  return past.length ? past : entries.value.slice(0, 1)
})
const latest = computed(() => recorded.value[recorded.value.length - 1])
const plan = shallowRef<BudgetMonth>()
const mine = (row: { asset_id: string }) => row.asset_id === props.item.id
const noted = computed(() => [...plan.value?.income ?? [], ...plan.value?.wealth.filter(({ amount_cents }) => !amount_cents) ?? []].find(mine)?.note)
const expected = computed((): MonthRow | undefined => {
  const row = plan.value?.expected?.income.find(mine)
  return row && { month: plan.value!.month, amount: row.amount_cents / 100, change: null, lines: [] }
})
const chosen = computed(() => income.value ? entries.value.find(row => row.month === route.query.month) ?? expected.value ?? latest.value : latest.value)
watch([() => route.query.month, budgetVersion], async ([month], _, invalidate) => {
  if (!isMonth(month)) return
  let current = true
  invalidate(() => { current = false })
  await getBudgetMonth(month).show(result => { if (current) plan.value = result }).catch(() => undefined)
}, { immediate: true })
const until = computed(() => active.value && latest.value.month < today ? today : latest.value.month)
const planned = computed(() => props.item.debt ? asset.value.expected_end : undefined)
const end = computed(() => active.value ? planned.value : undefined)

const trace = computed(() => {
  if (!latest.value) return
  const amounts = new Map(entries.value.map(row => [row.month, row.amount]))
  const last = [until.value, entries.value[entries.value.length - 1].month].sort().pop()!
  const months = history.value?.months.filter(month => month <= last) ?? monthsBetween(entries.value[0].month, last)
  const shown = balanceTrace({ months, values: months.map(month => amounts.get(month) ?? null), debt: props.item.debt, income: income.value, end: end.value })
  if (!shown) return
  const at = shown.months.indexOf(income.value ? chosen.value.month : until.value)
  return {
    months: shown.months, values: shown.values, today: Math.min(shown.now, reached(shown.months, today)),
    known: { last: shown.last, now: shown.now },
    marked: at < 0 ? undefined : shown.values[at] === null ? shown.months.indexOf(chosen.value.month) : at,
  }
})

const figures = computed((): Figure[] => {
  const row = chosen.value
  if (!row) return []
  const month = formatMonth(row.month, 'short')
  if (income.value) {
    const { start, total, average } = lastYear(recorded.value, until.value)
    return [
      { label: month, value: formatEur(row.amount) },
      { label: tr('last12Months'), value: formatEur(total), extra: formatMonthRange(start, until.value) },
      { label: tr('monthlyAverage'), value: formatEur(average) },
    ]
  }
  const [first] = recorded.value
  const list: Figure[] = [{ label: tr(props.item.debt ? 'amountOwed' : 'amountLabel') + ' · ' + month, value: formatEur(row.amount) }]
  if (first !== row) list.push(sinceFigure(props.item.debt, first.month, first.amount, row.amount))
  if (planned.value) list.push(endFigure(planned.value, active.value ? undefined : asset.value.closed_at))
  return list
})

const editing = ref(false)
const entry = ref<{ line: ItemLine; month: string }>()
const adding = ref(false)
const own = computed(() => props.points.filter(point => point.asset_id === props.item.id))
const list = ref<InstanceType<typeof MonthList>>()
const added = ref<string>()
const saved = ref<string>()
const start = computed(() => {
  const end = active.value ? today : asset.value.closed_at ?? today
  const before = saved.value ?? latest.value?.month
  return income.value && before && before < end ? shiftMonth(before, 1) : end
})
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
      {{ item.category?.name }} · {{ item.person }}<template v-if="owner"> · <RouterLink :to="{ path: '/data-points', query: { asset: owner.id } }">{{ owner.name }}</RouterLink></template>
      <span v-if="status" class="chip">{{ status }}</span>
      <span v-if="!income && !item.counted" class="chip">{{ $t('notInNetWorth') }}</span>
    </template>
    <template #actions>
      <Button severity="secondary" outlined @click="adding = true"><Plus aria-hidden="true" />{{ $t(income ? 'addIncome' : 'addValue') }}</Button>
      <Button severity="secondary" outlined @click="editing = true"><Pencil aria-hidden="true" />{{ $t('edit') }}</Button>
    </template>
    <template v-if="trace">
      <Figures v-slot="{ covers }" :items="figures">
        <WideChart :label="$t('recordedBalancesFor') + ' ' + item.name" v-bind="trace" :covers="covers" joined bridged :from-zero="income || item.debt" @open="list?.reveal($event)" />
      </Figures>
    </template>
    <p v-else class="none">{{ $t('noEntriesYet') }}</p>
    <template #side>
      <LinkedMoney v-if="!income && !item.debt" :asset="asset" />
      <Payments v-if="!income" :id="item.id" :items="items" />
      <section v-if="noted" class="wt-card notes">
        <h2>{{ joined($t('note'), formatMonth(plan!.month)) }}</h2>
        <p class="note-text">{{ noted }}</p>
      </section>
      <section v-if="asset.notes" class="wt-card notes">
        <h2>{{ $t('notes') }}</h2>
        <p class="note-text">{{ asset.notes }}</p>
      </section>
    </template>
    <template #list>
      <MonthList ref="list" :rows="rows" single :debt="item.debt" :line="income ? line : undefined" @edit="(line, month) => entry = { line, month }" />
    </template>
  </ItemFrame>
  <EditItemDialog v-if="editing" :item="asset" @close="editing = false" />
  <AmountDialog v-if="adding" :item="item" :month="start" :debt="item.debt" :points="own" :until="asset.closed_at" :several="income" @saved="added = saved = $event" @close="adding = false" />
  <AmountDialog v-if="entry" :item="item" :month="entry.month" :debt="item.debt" :value="entry.line.amount" :entry="entry.line.entry?.derived ? undefined : entry.line.entry?.id" @close="entry = undefined" />
</template>

<style scoped>
.notes { padding: var(--panel-pad); min-width: 0; }
.notes h2 { margin-bottom: .5rem; }
.notes p { font-size: .92rem; line-height: 1.55; }
.none { padding: 2.5rem 1rem; text-align: center; color: var(--wt-text-muted); }
</style>
