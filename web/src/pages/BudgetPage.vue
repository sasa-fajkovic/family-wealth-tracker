<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ChevronsDownUp, ChevronsUpDown, Search } from '@lucide/vue'
import Button from 'primevue/button'
import { clearBudgetMonth } from '../api/client'
import BudgetLayout from '../components/budget/BudgetLayout.vue'
import CostGroup from '../components/budget/CostGroup.vue'
import EmptyMonth from '../components/budget/EmptyMonth.vue'
import MonthMoves from '../components/budget/MonthMoves.vue'
import MonthTools from '../components/budget/MonthTools.vue'
import PlanBar from '../components/budget/PlanBar.vue'
import PlanRow from '../components/budget/PlanRow.vue'
import PlanSection from '../components/budget/PlanSection.vue'
import UnsavedDialog from '../components/ui/UnsavedDialog.vue'
import { useActionDialog, type BudgetAction } from '../composables/useActionDialog'
import { useBudgetEdits } from '../composables/useBudgetEdits'
import { changeBudgetMonth, expectedIn, isEmptyMonth, lastSaved, startedMonths, useBudgetMonth } from '../composables/useBudgetMonth'
import { useDangerConfirm } from '../composables/useDangerConfirm'
import { provideFullCard } from '../composables/useFullCard'
import { planRemoval, useRemoval } from '../composables/useRemoval'
import type { LineAction } from '../design/family/BudgetActions.vue'
import BudgetFunnel from '../design/BudgetFunnel.vue'
import { closedLine, costLine, expectedLines, incomeLine, joined, linePage, openCostLine, paidFromPockets, planParts, pocketLine, wealthLine, type PlanLine, type PlanPart } from '../design/plan'
import { pocketColors } from '../design/planColors'
import { tr } from '../i18n'
import type { CostRow, PocketRow } from '../types/budget'
import { budgetMoney, currentMonth, monthName, shiftMonth } from '../utils/budget'
import { costGroups, fullTotals, lineKey, recurringPaid, sumCents, unplannedItems, type LineKey } from '../utils/budgetAmounts'
import { focusMonth, moveBetweenAmounts } from '../utils/budgetInput'
import { monthMoves } from '../utils/budgetMoves'
import { formatMonth } from '../utils/format'
import { goToElement, highlight, revealElement } from '../utils/reveal'
import { startsWords } from '../utils/search'

const searchable = 15
const route = useRoute()
const router = useRouter()
const { open, show } = useActionDialog()
const confirm = useDangerConfirm()
const removal = useRemoval()
const { month, selectMonth, data, switching, error, reload } = useBudgetMonth()
const edits = useBudgetEdits(month, data)
const { view, status, undo } = edits
const query = ref('')
const card = provideFullCard(() => [...planParts.filter(part => shows.value[part]), ...showsMoves.value ? ['moves'] : []])

const planned = computed(() => !!view.value && !isEmptyMonth(view.value))
const waiting = computed(() => view.value && expectedIn(view.value))
const grey = computed(() => waiting.value && expectedLines(waiting.value, view.value!.month))
const closed = computed(() => view.value?.closed ?? {})
const started = computed(() => !!view.value && (planned.value || !!waiting.value || view.value.income.length > 0 || view.value.ledger.length > 0))
const before = computed(() => {
  const { month, copy_from } = view.value ?? {}
  return month && copy_from && copy_from !== shiftMonth(month, -1) ? formatMonth(copy_from) : undefined
})
const pocketColor = computed(() => pocketColors(view.value?.pockets ?? []))
const saved = ({ key, cents, expected, skipped, paid }: PlanLine) => (expected || skipped ? cents : edits.recorded(key)) + paidFromPockets({ paid })
const ordered = (lines: PlanLine[]) => [...lines].sort((a, b) => saved(b) - saved(a))
const income = computed(() => ordered([...view.value?.income.map(row => incomeLine(row)) ?? [], ...grey.value?.income ?? [], ...closed.value.income?.map(row => closedLine(incomeLine(row))) ?? []]))
const pockets = computed(() => {
  const { month = '', pockets = [], costs = [], open_costs = [] } = view.value ?? {}
  const line = (row: PocketRow) => pocketLine(row, pocketColor.value(row), month, [...costs, ...open_costs])
  const expected = (row: PocketRow): PlanLine => {
    const { flow, ...rest } = line({ ...row, amount_cents: row.expected_cents ?? row.previous_cents ?? 0 })
    return { ...rest, ...(!row.auto && { flow }), warning: undefined, expected: true }
  }
  const lines = (recurring: boolean) => ordered(pockets.filter(({ pays_bills }) => !!pays_bills === recurring).map(waiting.value ? expected : line))
  return [...lines(true), ...lines(false)]
})
const wealth = computed(() => {
  if (!view.value) return []
  const planning = planned.value || !!grey.value
  const lines = grey.value?.wealth ?? view.value.wealth.map(row => wealthLine(row))
  const others = unplannedItems(view.value).filter(row => !lines.some(({ id }) => id === row.asset_id) && (planning || row.paid))
    .map((row): PlanLine => ({ ...wealthLine(row), unplanned: true, expected: !!grey.value && !row.paid, fixed: !planned.value }))
  const all = [...lines, ...others, ...planning ? closed.value.wealth?.map(row => closedLine(wealthLine(row))) ?? [] : []]
  return ordered(all.some(({ paid }) => paid) ? all.map(line => line.paid || !line.cents ? line : { ...line, detail: joined(line.detail, tr('fromIncome')) }) : all)
})
const blocked = computed(() => {
  if (edits.changes.value.some(edits.invalid)) return tr('invalidMoney')
  if (!view.value || edits.balanced.value) return
  const left = view.value.totals.left_cents
  return `${tr(left < 0 ? 'morePlannedThanIncome' : 'incomeLeft')}: ${budgetMoney(left)}. ${tr('youCanSaveAt', { amount: budgetMoney(0) })}.`
})
const totalOf = (lines: PlanLine[]) => lines.reduce((sum, line) => sum + line.cents + paidFromPockets(line), 0)
type ShownCost = CostRow & { skipped?: boolean; open?: boolean; closed?: boolean }
const allCosts = computed((): ShownCost[] => {
  const { filled, costs = [], skipped = [], open_costs = [] } = view.value ?? {}
  return [
    ...waiting.value?.costs ?? costs, ...filled || waiting.value ? skipped.map(row => ({ ...row, skipped: true })) : [],
    ...planned.value || waiting.value ? [...open_costs.map(row => ({ ...row, open: true })), ...closed.value.costs?.map(row => ({ ...row, closed: true })) ?? []] : [],
  ]
})
const long = computed(() => allCosts.value.length > searchable)
const searching = computed(() => long.value && !!query.value.trim())
const costs = computed(() => {
  const rows = allCosts.value
  return searching.value ? rows.filter(row => startsWords(query.value, row.name, row.category, row.pocket, row.owner)) : rows
})
const groups = computed(() => {
  const size = (group: Group) => linesOf(group).reduce((sum, line) => line.skipped ? sum : sum + saved(line), 0)
  return costGroups(costs.value).sort((a, b) => size(b) - size(a))
})
type Group = ReturnType<typeof costGroups<ShownCost>>[number]
function shownCostLine({ skipped, open, closed, ...row }: ShownCost): PlanLine {
  const { month, later } = view.value!
  if (closed) return closedLine(openCostLine(row, month))
  const line = open ? openCostLine(row, month, later.costs.find(({ id }) => id === row.id)?.next) : costLine(row, month)
  return { ...line, skipped, expected: !skipped && !!waiting.value }
}
const linesOf = ({ rows }: Group) => ordered(rows.map(shownCostLine))
const changedLines = computed(() => [...income.value, ...allCosts.value.map(shownCostLine), ...wealth.value, ...pockets.value].filter(({ key }) => edits.changed(key)))
const spread = computed(() => searching.value || !!card.value)
const opened = reactive(new Set<string>())
const shut = reactive(new Set<string>())
const unsaved = ({ rows }: Group) => rows.some(row => edits.changed(lineKey('cost', row.id)))
const isOpen = (group: Group) => unsaved(group) || (spread.value ? !shut.has(group.id) : opened.has(group.id))
function setOpen(group: Group, open: boolean) {
  if (open) return spread.value ? shut.delete(group.id) : opened.add(group.id)
  if (!unsaved(group)) return spread.value ? shut.add(group.id) : opened.delete(group.id)
}
const allOpen = computed(() => groups.value.every(isOpen))
function toggleAll() {
  const open = !allOpen.value
  for (const group of groups.value) setOpen(group, open)
}

const paidOut = computed(() => recurringPaid(view.value?.pockets ?? [], allCosts.value))
const partTotals = computed(() => ({
  income: totalOf(income.value), costs: sumCents(allCosts.value), pockets: totalOf(pockets.value) - paidOut.value, wealth: totalOf(wealth.value),
}))
const pocketsSum = computed(() => {
  const { pockets: rest } = partTotals.value
  return paidOut.value && tr(rest < 0 ? 'pocketsFell' : 'pocketsSum', { in: budgetMoney(rest + paidOut.value), out: budgetMoney(paidOut.value), rest: budgetMoney(Math.abs(rest)) })
})
const shows = computed(() => ({
  income: started.value,
  costs: planned.value || (!!waiting.value && allCosts.value.length > 0),
  pockets: planned.value || (!!waiting.value && pockets.value.length > 0),
  wealth: planned.value || wealth.value.length > 0,
}))
const showsMoves = computed(() => planned.value || !!view.value && monthMoves(view.value).length > 0)
const head = (part: PlanPart) => ({ part, month: month.value, total: partTotals.value[part] })
const page = (line: PlanLine) => linePage(line, month.value, planParts.find(part => part === card.value))
const forms = { income: 'income', costs: 'cost', pockets: 'pocket', wealth: 'wealth' } as const
function openForm(request: Omit<BudgetAction, 'kind' | 'month'>, opener: HTMLElement) {
  show({ kind: 'budget', month: month.value, ...request }, opener)
}
function add(part: PlanPart, opener: HTMLElement, category?: string) {
  openForm({ form: forms[part], category }, opener)
}
function edit(line: PlanLine, opener: HTMLElement) {
  openForm({ form: line.kind, id: line.id, amount: edits.edited(line.key) ? edits.typed.get(line.key) : undefined }, opener)
}
function openNote(line: PlanLine, opener: HTMLElement) {
  openForm({ form: 'note', id: line.key }, opener)
}
function openPayment(id: string, opener: HTMLElement) {
  openForm({ form: 'move', id }, opener)
}
function payFromPocket({ kind, key }: PlanLine): LineAction[] {
  if (kind !== 'wealth' || !view.value?.pockets.length) return []
  return [{ label: tr('payFromPocket'), icon: 'wallet', run: opener => openForm({ form: 'move', to: key, pay: true }, opener) }]
}
async function remove(line: PlanLine) {
  const { name, every, running, continued, earlier, pocket, next } = line
  const removed = await removal({ name, month: month.value, listed: !next, next, income: line.kind === 'income', every, running, continued, earlier, pocket })
  if (removed) edits.remove(line.key, removed)
}
function skip(line: PlanLine) {
  return edits.skip(line, tr('nameSkippedIn', { name: line.name, month: monthName(month.value) }))
}
function goOn(line: PlanLine): LineAction[] {
  if (edits.removed.has(line.key)) return [{ label: tr('keepAfter', { month: monthName(month.value) }), icon: 'undo', run: () => edits.keep(line.key) }]
  return line.last ? [{ label: tr('keepAfter', { month: monthName(line.last) }), icon: 'undo', run: () => void edits.goOn(line) }] : []
}
const bringBack = ({ key }: PlanLine): LineAction => ({ label: tr('bringBack'), icon: 'undo', run: () => edits.keep(key) })
function removeOpen(line: PlanLine): LineAction[] {
  if (line.kind !== 'cost' || (line.next && line.continued)) return []
  return [{ label: tr(line.next ? 'stopOrRemove' : 'remove'), icon: 'trash', danger: true, run: () => void remove(line) }]
}
function greyActions(line: PlanLine): LineAction[] {
  if (line.skipped) return [{ label: tr('bringBack'), icon: 'undo', run: () => void edits.bringBack(line) }]
  if (line.unplanned) return edits.isGone(line.key) ? [bringBack(line)] : [{ label: tr('edit'), icon: 'pencil', run: opener => edit(line, opener) }, ...removeOpen(line)]
  const from = view.value!.copy_from!
  return [
    ...(line.kind === 'cost' ? [{ label: tr('skipOnly', { month: monthName(month.value) }), icon: 'forward', run: () => void skip(line) }] : []),
    ...goOn(line),
    ...payFromPocket(line),
    line.kind === 'cost' || line.repeats ? { label: tr('edit'), icon: 'pencil', run: opener => edit(line, opener) }
      : { label: tr('editIn', { month: monthName(from) }), icon: 'pencil', run: opener => show({ kind: 'budget', month: from, form: line.kind, id: line.id }, opener) },
  ]
}
function openAgain(line: PlanLine): LineAction[] {
  return line.closed && !edits.isGone(line.key) ? [{ label: tr('openAgain'), icon: 'undo', run: () => void edits.openAgain(line) }] : []
}
const actions = (line: PlanLine) => [...openAgain(line), ...lineActions(line)]
function lineActions(line: PlanLine): LineAction[] {
  if (line.fixed) return line.closed && !line.paid ? [] : payFromPocket(line)
  if (line.expected || line.skipped) return greyActions(line)
  if (edits.isGone(line.key)) return [bringBack(line)]
  const change = { label: tr(line.kind === 'pocket' ? 'editPocket' : 'edit'), icon: 'pencil', run: (opener: HTMLElement) => edit(line, opener) }
  const note = line.kind === 'income' || view.value?.filled ? [{ label: tr(line.note ? 'editNote' : 'addNote'), icon: 'comment', run: (opener: HTMLElement) => openNote(line, opener) }] : []
  const back = edits.edited(line.key) ? [{ label: tr('backTo', { amount: budgetMoney(edits.recorded(line.key)) }), icon: 'undo', run: () => edits.cancel(line.key) }] : []
  const left = view.value?.totals.left_cents ?? 0
  const balance = line.kind !== 'income' && !line.pocket && left && line.cents + left >= 0
    ? [{ label: tr(left > 0 ? 'addTheRest' : 'takeOff', { amount: budgetMoney(Math.abs(left)) }), icon: left > 0 ? 'plus' : 'minus', run: () => edits.setAmount(line.key, line.cents + left) }] : []
  if (line.unplanned) return [...back, ...balance, ...payFromPocket(line), change, ...note, ...removeOpen(line)]
  if (line.kind !== 'pocket') return [...back, ...balance, ...goOn(line), ...payFromPocket(line), change, ...note, { label: tr(line.repeats || (line.running && line.every !== 0) ? 'stopOrRemove' : 'remove'), icon: 'trash', danger: true, run: () => void remove(line) }]
  const needed = view.value?.pockets.find(({ id }) => id === line.id)?.needed_cents ?? 0
  const amounts = [...(needed > line.cents ? [{ label: tr('setTo', { amount: budgetMoney(needed) }), icon: 'equals', run: () => edits.setAmount(line.key, needed) }] : []), ...balance]
  return [
    ...back,
    ...line.auto ? [] : amounts,
    { label: tr('moveMoney'), icon: 'arrow-right-arrow-left', run: opener => openForm({ form: 'move', from: line.key }, opener) },
    change,
    ...note,
  ]
}
const copyMonth = (opener: HTMLElement) => openForm({ form: 'copy' }, opener)
const clearable = computed(() => !!data.value?.filled || startedMonths.has(month.value))
const clearError = ref('')
async function clear() {
  const period = month.value
  if (data.value?.filled && !await confirm({ title: tr('clearMonthQuestion', { month: monthName(period) }), message: [tr('clearMonthDetails'), period >= currentMonth() && tr('repeatingItemsStay')].filter(Boolean).join(' '), action: tr('clearMonth') })) return
  clearError.value = ''
  try {
    if (data.value?.filled) await changeBudgetMonth(period, revision => clearBudgetMonth(period, revision))
    startedMonths.delete(period)
    edits.dropLines()
    void nextTick(focusMonth)
  } catch (cause) {
    clearError.value = cause instanceof Error ? cause.message : tr('couldNotSaveYourChange')
  }
}

function openPart(target: PlanPart | 'moves') {
  if (target === 'moves') void reveal(target)
  else void router.push({ query: { month: month.value, card: target } })
}
function jump(part: PlanPart) {
  const section = document.getElementById('plan-' + part)
  if (section) void goToElement(section, { focus: section.querySelector('h2') })
}
async function reveal(target: string) {
  await nextTick()
  const part = planParts.find(name => name === target)
  if (part) return jump(part)
  const moves = target === 'moves' && document.getElementById('moves-title')?.closest('section')
  if (moves) return goToElement(moves)
  const row = await findRow(target)
  if (row) void (row.dataset.group ? goToElement : revealElement)(row, { focus: row.querySelector('a, button') })
}
async function findRow(target: string) {
  const holds = (group: Group) => group.id === target || group.rows.some(row => lineKey('cost', row.id) === target)
  const shown = () => document.querySelector<HTMLElement>(`[data-line="${CSS.escape(target)}"], [data-group="${CSS.escape(target)}"]`)
  if (!groups.value.some(holds) && !shown()) query.value = ''
  const group = groups.value.find(holds)
  if (group) setOpen(group, true)
  await nextTick()
  return shown()
}
function savedMonth(key?: LineKey) {
  const later = view.value?.later
  const next = later?.costs.find(row => lineKey('cost', row.id) === key) ?? later?.income.find(row => lineKey('income', row.id) === key)
  return next && tr('savedForMonth', { month: monthName(next.next) })
}
async function showRow(key: LineKey) {
  const row = await findRow(key)
  row?.scrollIntoView({ block: 'nearest' })
  if (row) highlight(row)
}
watch(lastSaved, async saved => {
  edits.settle(saved?.movedIn ? '' : saved?.note ?? savedMonth(saved?.key), saved?.undo)
  if (!saved?.key) return
  edits.cancel(saved.key)
  edits.keep(saved.key)
  await showRow(saved.key)
}, { flush: 'post' })
const ready = computed(() => !!view.value && !switching.value)
watch([planRemoval, ready, month], async ([request]) => {
  if (!request || !ready.value || request.month !== month.value) return
  planRemoval.value = undefined
  edits.remove(request.key, request.removed)
  await showRow(request.key)
}, { immediate: true, flush: 'post' })
watch([() => route.fullPath, ready], ([path, ready]) => {
  if (!ready) return
  const { add: form, item, copy, focus } = route.query
  if (![form, item, copy, focus].some(Boolean)) return
  void router.replace({ query: { month: month.value, card: card.value } })
  if (!open(path) && typeof focus === 'string') void reveal(focus)
}, { immediate: true, flush: 'post' })
watch([query, card], () => shut.clear())
watch(month, () => { query.value = ''; clearError.value = '' })
</script>

<template>
  <BudgetLayout :bare="!!card" :month="month" :switching="switching" :data="data" @select="selectMonth">
    <template v-if="data && !isEmptyMonth(data)" #tools>
      <MonthTools :clearable="clearable" @copy="copyMonth" @clear="clear" />
    </template>
    <BudgetFunnel v-if="view && planned && !card" :totals="fullTotals(view)" @select="openPart" />
    <div class="wide-field">
      <p v-if="error || clearError" role="alert" class="plan-error">{{ error || clearError }} <Button v-if="error" :label="$t('retry')" text @click="reload" /></p>
      <p v-if="!view && !error" role="status">{{ $t('loadingBudget') }}</p>
      <template v-if="view">
        <EmptyMonth v-if="!planned && !card" :data="view" />
        <div v-if="started" class="plan" @keydown="moveBetweenAmounts">
          <div class="plan-columns" :class="{ single: card || (!planned && !waiting && !shows.wealth) }">
            <PlanSection v-bind="head('income')" :class="{ grey: waiting && !view.income.length }" :add-label="$t('addIncome')" @add="add('income', $event)">
              <ul v-if="income.length">
                <PlanRow v-for="line in income" :key="line.key" :line="line" :edits="edits" :actions="actions(line)" :to="page(line)" @note="openNote(line, $event)" />
              </ul>
              <p v-else>{{ $t('noIncomeYet') }}</p>
            </PlanSection>
            <div class="plan-column">
              <PlanSection v-if="shows.costs" v-bind="head('costs')" :class="{ grey: waiting }" :add-label="waiting ? undefined : $t('addCost')" @add="add('costs', $event)">
                <template v-if="long || groups.length > 1" #tool>
                  <button type="button" class="plan-all" :disabled="groups.length < 2" :aria-label="$t(allOpen ? 'closeAll' : 'openAll')" :title="$t(allOpen ? 'closeAll' : 'openAll')" @click="toggleAll">
                    <component :is="allOpen ? ChevronsDownUp : ChevronsUpDown" aria-hidden="true" />
                  </button>
                </template>
                <label v-if="long" class="plan-search">
                  <Search aria-hidden="true" /><input v-model="query" type="search" :placeholder="$t('findACost')" :aria-label="$t('findACost')" @keydown.esc="query = ''; ($event.target as HTMLElement).blur()">
                </label>
                <div class="cost-groups">
                  <CostGroup v-for="group in groups" :key="group.id" :group="group" :open="isOpen(group)" :fixed="!!waiting" @toggle="setOpen(group, !isOpen(group))" @add="add('costs', $event, group.id)">
                    <PlanRow v-for="line in linesOf(group)" :key="line.key" :line="line" :before="before" :edits="edits" :actions="actions(line)" :to="page(line)" @note="openNote(line, $event)" />
                  </CostGroup>
                </div>
                <p v-if="!costs.length" role="status">{{ searching ? $t('noCostMatches') : $t('noCostsYet') }}</p>
              </PlanSection>
              <PlanSection v-if="shows.wealth" v-bind="head('wealth')" :class="{ grey: waiting }" :add-label="planned ? $t('addInvestmentOrPayment') : undefined" @add="add('wealth', $event)">
                <ul v-if="wealth.length">
                  <PlanRow v-for="line in wealth" :key="line.key" :line="line" :before="before" :edits="edits" :actions="actions(line)" :to="page(line)" @note="openNote(line, $event)" @payment="openPayment" />
                </ul>
                <p v-else>{{ $t('noWealthLinesYet') }}</p>
              </PlanSection>
            </div>
            <div class="plan-column">
              <PlanSection v-if="shows.pockets" v-bind="head('pockets')" :class="{ grey: waiting }" :add-label="waiting ? undefined : $t('addPocket')" @add="add('pockets', $event)">
                <p v-if="pocketsSum" class="pockets-sum">{{ pocketsSum }}</p>
                <ul v-if="pockets.length">
                  <PlanRow v-for="line in pockets" :key="line.key" :line="line" :edits="edits" :actions="actions(line)" :to="page(line)" @note="openNote(line, $event)" />
                </ul>
                <p v-else>{{ $t('noPocketsYet') }}</p>
              </PlanSection>
              <MonthMoves v-if="showsMoves" :data="view" />
            </div>
          </div>
        </div>
        <PlanBar v-if="planned || status !== 'idle' || undo" :month="view.month" :totals="planned ? view.totals : undefined" :lines="changedLines" :edits="edits" @restored="findRow" />
        <UnsavedDialog :visible="edits.asking.value" :blocked="blocked" @choose="edits.choose" />
      </template>
    </div>
  </BudgetLayout>
</template>
