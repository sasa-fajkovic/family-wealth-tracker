<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Copy, Search } from '@lucide/vue'
import Button from 'primevue/button'
import { clearBudgetMonth } from '../api/client'
import BudgetLayout from '../components/budget/BudgetLayout.vue'
import CostGroup from '../components/budget/CostGroup.vue'
import EmptyMonth from '../components/budget/EmptyMonth.vue'
import MonthMoves from '../components/budget/MonthMoves.vue'
import PlanBar from '../components/budget/PlanBar.vue'
import PlanRow from '../components/budget/PlanRow.vue'
import PlanSection from '../components/budget/PlanSection.vue'
import PlanTiles from '../components/budget/PlanTiles.vue'
import UnsavedDialog from '../components/ui/UnsavedDialog.vue'
import { useActionDialog, type BudgetAction } from '../composables/useActionDialog'
import { useBudgetEdits } from '../composables/useBudgetEdits'
import { changeBudgetMonth, isEmptyMonth, lastSaved, startedMonths, useBudgetMonth } from '../composables/useBudgetMonth'
import { useDangerConfirm } from '../composables/useDangerConfirm'
import { useRemoval } from '../composables/useRemoval'
import BudgetActions, { type LineAction } from '../design/family/BudgetActions.vue'
import BudgetFlow from '../design/BudgetFlow.vue'
import { costLine, incomeLine, linePage, planParts, pocketLine, wealthLine, type PlanLine, type PlanPart } from '../design/plan'
import { pocketColors } from '../design/planColors'
import { onPhone } from '../design/size'
import { tr } from '../i18n'
import { budgetMoney, monthName } from '../utils/budget'
import { costGroups, lineKey, sumCents, type LineKey } from '../utils/budgetAmounts'
import { focusMonth, moveBetweenAmounts } from '../utils/budgetInput'
import { highlight, revealElement } from '../utils/reveal'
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
const bar = ref<InstanceType<typeof PlanBar>>()
const query = ref('')

const planned = computed(() => !!view.value && !isEmptyMonth(view.value))
const started = computed(() => !!view.value && (planned.value || view.value.income.length > 0 || view.value.ledger.length > 0))
const pocketColor = computed(() => pocketColors(view.value?.pockets ?? []))
const income = computed(() => view.value?.income.map(row => incomeLine(row)) ?? [])
const pockets = computed(() => view.value?.pockets.map(row => pocketLine(row, pocketColor.value(row), view.value!.month)) ?? [])
const wealth = computed(() => view.value?.wealth.map(wealthLine) ?? [])
const long = computed(() => !!view.value && view.value.costs.length > searchable)
const searching = computed(() => long.value && !!query.value.trim())
const costs = computed(() => {
  const rows = view.value?.costs ?? []
  return searching.value ? rows.filter(row => startsWords(query.value, row.name, row.category, row.pocket)) : rows
})
const groups = computed(() => {
  const paid = costs.value.filter(row => row.pocket_id)
  return [
    ...costGroups(costs.value.filter(row => !row.pocket_id)),
    ...paid.length ? [{ id: '', name: tr('paidFromPockets'), color: 'var(--chart-fund)', rows: paid, total: sumCents(paid) }] : [],
  ]
})
type Group = typeof groups.value[number]
const opened = reactive(new Set<string>())
const shut = reactive(new Set<string>())
const unsaved = ({ rows }: Group) => rows.some(row => edits.changed(lineKey('cost', row.id)))
const isOpen = (group: Group) => unsaved(group) || (searching.value ? !shut.has(group.id) : opened.has(group.id))
function setOpen(group: Group, open: boolean) {
  if (open) return searching.value ? shut.delete(group.id) : opened.add(group.id)
  if (!unsaved(group)) return searching.value ? shut.add(group.id) : opened.delete(group.id)
}
const allOpen = computed(() => groups.value.every(isOpen))
function toggleAll() {
  const open = !allOpen.value
  for (const group of groups.value) setOpen(group, open)
}

const forms = { income: 'income', costs: 'cost', pockets: 'pocket', wealth: 'wealth' } as const
const parts = { income: 'income', cost: 'costs', pocket: 'pockets', wealth: 'wealth' } as const
function openForm(request: Omit<BudgetAction, 'kind' | 'month'>, opener: HTMLElement) {
  show({ kind: 'budget', month: month.value, ...request }, opener)
}
function add(part: PlanPart, opener: HTMLElement, category?: string) {
  openForm({ form: forms[part], category }, opener)
}
function edit(line: PlanLine, opener: HTMLElement) {
  openForm({ form: line.kind, id: line.id, amount: edits.changed(line.key) ? edits.typed.get(line.key) : undefined }, opener)
}
async function remove(line: PlanLine) {
  const { name, every, running, continued, earlier, pocket } = line
  const removed = await removal({ name, month: month.value, listed: true, income: line.kind === 'income', every, running, continued, earlier, pocket })
  if (!removed) return
  await edits.remove(line, removed)
  await nextTick()
  if (document.activeElement !== document.body) return
  if (undo.value) bar.value?.focusUndo()
  else focusHeading(parts[line.kind])
}
function actions(line: PlanLine): LineAction[] {
  const change = { label: tr(line.kind === 'pocket' ? 'editPocket' : 'edit'), icon: 'pencil', run: (opener: HTMLElement) => edit(line, opener) }
  const back = edits.changed(line.key) ? [{ label: tr('backTo', { amount: budgetMoney(edits.recorded(line.key)) }), icon: 'undo', run: () => edits.cancel(line.key) }] : []
  const left = view.value?.totals.left_cents ?? 0
  const balance = ['pocket', 'wealth'].includes(line.kind) && left && line.cents + left >= 0
    ? [{ label: tr(left > 0 ? 'addTheRest' : 'takeOff', { amount: budgetMoney(Math.abs(left)) }), icon: left > 0 ? 'plus' : 'minus', run: () => edits.setAmount(line.key, line.cents + left) }] : []
  if (line.kind !== 'pocket') return [...back, ...balance, change, { label: tr(line.repeats || (line.running && line.every !== 0) ? 'stopOrRemove' : 'remove'), icon: 'trash', danger: true, run: () => void remove(line) }]
  const needed = view.value?.pockets.find(({ id }) => id === line.id)?.needed_cents ?? 0
  return [
    ...back,
    ...(needed > line.cents ? [{ label: tr('setTo', { amount: budgetMoney(needed) }), icon: 'equals', run: () => edits.setAmount(line.key, needed) }] : []),
    ...balance,
    { label: tr('moveMoney'), icon: 'arrow-right-arrow-left', run: opener => openForm({ form: 'move', from: line.key }, opener) },
    change,
  ]
}
const copyMonth = (opener: HTMLElement) => openForm({ form: 'copy' }, opener)
const monthActions = computed<LineAction[]>(() => [
  ...(onPhone.value ? [{ label: tr('copyFromAnotherMonth'), icon: 'copy', run: copyMonth }] : []),
  { label: tr('clearMonth'), icon: 'trash', danger: true, disabled: !data.value?.filled && !startedMonths.has(month.value), run: () => void clear() },
])
const clearError = ref('')
async function clear() {
  const period = month.value
  if (data.value?.filled && !await confirm({ title: tr('clearMonthQuestion', { month: monthName(period) }), message: tr('clearMonthDetails'), action: tr('clearMonth') })) return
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

function focusHeading(part: PlanPart) {
  document.querySelector<HTMLElement>(`#plan-${part} h2`)?.focus({ preventScroll: true })
}
function jump(part: PlanPart) {
  const section = document.getElementById('plan-' + part)
  if (section) void revealElement(section, { focus: section.querySelector('h2') })
}
async function reveal(target: string) {
  await nextTick()
  const part = planParts.find(name => name === target)
  if (part) return jump(part)
  const row = await findRow(target)
  if (row) void revealElement(row, { focus: row.querySelector('a, button') })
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
watch(lastSaved, async saved => {
  edits.settle(saved?.movedIn ? '' : saved?.note ?? savedMonth(saved?.key))
  if (!saved?.key) return
  edits.cancel(saved.key)
  const row = await findRow(saved.key)
  row?.scrollIntoView({ block: 'nearest' })
  if (row) highlight(row)
}, { flush: 'post' })
watch([() => route.fullPath, () => !!view.value && !switching.value], ([path, ready]) => {
  if (!ready) return
  const { add: form, item, copy, focus } = route.query
  if (![form, item, copy, focus].some(Boolean)) return
  void router.replace({ query: { month: month.value } })
  if (!open(path) && typeof focus === 'string') void reveal(focus)
}, { immediate: true, flush: 'post' })
watch(query, () => shut.clear())
watch(month, () => { query.value = ''; clearError.value = '' })
</script>

<template>
  <BudgetLayout :month="month" :switching="switching" :data="data" @select="selectMonth">
    <template v-if="data && !isEmptyMonth(data)" #tools>
      <Button v-if="!onPhone" severity="secondary" outlined @click="copyMonth($event.currentTarget as HTMLElement)">
        <Copy aria-hidden="true" /><span>{{ $t('copyFromAnotherMonth') }}</span>
      </Button>
      <BudgetActions :name="monthName(month)" :actions="monthActions" />
    </template>
    <p v-if="error || clearError" role="alert" class="plan-error">{{ error || clearError }} <Button v-if="error" :label="$t('retry')" text @click="reload" /></p>
    <p v-if="!view && !error" role="status">{{ $t('loadingBudget') }}</p>
    <template v-if="view">
      <EmptyMonth v-if="!planned" :data="view" />
      <div v-if="started" class="plan" @keydown="moveBetweenAmounts">
        <template v-if="planned">
          <PlanTiles :data="view" @select="jump" />
          <BudgetFlow :data="view" :pocket-color="pocketColor" @select="jump" />
        </template>
        <div class="plan-columns" :class="{ single: !planned }">
          <div class="plan-column">
            <PlanSection part="income" :title="$t('income')" :total="view.totals.income_cents" :add-label="$t('addIncome')" @add="add('income', $event)">
              <ul v-if="income.length">
                <PlanRow v-for="line in income" :key="line.key" :line="line" :edits="edits" :actions="actions(line)" :to="linePage(line, month)" />
              </ul>
              <p v-else>{{ $t('noIncomeYet') }}</p>
            </PlanSection>
            <PlanSection v-if="planned" part="costs" :title="$t('costs')" :total="view.totals.costs_cents" :add-label="$t('addCost')" @add="add('costs', $event)">
              <div v-if="long || groups.length > 1" class="cost-tools">
                <label v-if="long" class="plan-search">
                  <Search aria-hidden="true" /><input v-model="query" type="search" :placeholder="$t('findACost')" :aria-label="$t('findACost')" @keydown.esc="query = ''">
                </label>
                <button type="button" :disabled="groups.length < 2" @click="toggleAll">{{ $t(allOpen ? 'closeAll' : 'openAll') }}</button>
              </div>
              <CostGroup v-for="group in groups" :key="group.id" :group="group" :open="isOpen(group)" @toggle="setOpen(group, !isOpen(group))" @add="add('costs', $event, group.id)">
                <PlanRow v-for="line in group.rows.map(row => costLine(row, month))" :key="line.key" :line="line" :edits="edits" :actions="actions(line)" :to="linePage(line, month)" />
              </CostGroup>
              <p v-if="!costs.length" role="status">{{ searching ? $t('noCostMatches') : $t('noCostsYet') }}</p>
            </PlanSection>
          </div>
          <div class="plan-column">
            <template v-if="planned">
              <PlanSection part="pockets" :title="$t('pockets')" :total="view.totals.pockets_cents" :add-label="$t('addPocket')" @add="add('pockets', $event)">
                <ul v-if="pockets.length">
                  <PlanRow v-for="line in pockets" :key="line.key" :line="line" :edits="edits" :actions="actions(line)" :to="linePage(line, month)" />
                </ul>
                <p v-else>{{ $t('noPocketsYet') }}</p>
              </PlanSection>
              <PlanSection part="wealth" :title="$t('investingAndLoans')" :total="view.totals.wealth_cents" :add-label="$t('addInvestmentOrPayment')" @add="add('wealth', $event)">
                <ul v-if="wealth.length">
                  <PlanRow v-for="line in wealth" :key="line.key" :line="line" :edits="edits" :actions="actions(line)" :to="linePage(line, month)" />
                </ul>
                <p v-else>{{ $t('noWealthLinesYet') }}</p>
              </PlanSection>
            </template>
            <MonthMoves :data="view" />
          </div>
        </div>
      </div>
      <PlanBar v-if="planned || status !== 'idle' || undo" ref="bar" :month="view.month" :totals="planned ? view.totals : undefined" :edits="edits" @restored="findRow" />
      <UnsavedDialog :visible="edits.asking.value" @choose="edits.choose" />
    </template>
  </BudgetLayout>
</template>
