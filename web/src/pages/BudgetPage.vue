<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Copy, Plus, Search } from '@lucide/vue'
import Button from 'primevue/button'
import { clearBudgetMonth } from '../api/client'
import BudgetLayout from '../components/budget/BudgetLayout.vue'
import EmptyMonth from '../components/budget/EmptyMonth.vue'
import LaterList from '../components/budget/LaterList.vue'
import OtherMoney from '../components/budget/OtherMoney.vue'
import PlanBar from '../components/budget/PlanBar.vue'
import PlanRow from '../components/budget/PlanRow.vue'
import PlanSection from '../components/budget/PlanSection.vue'
import PlanTiles from '../components/budget/PlanTiles.vue'
import SpentLine from '../components/budget/SpentLine.vue'
import { useActionDialog, type BudgetAction } from '../composables/useActionDialog'
import { useBudgetEdits } from '../composables/useBudgetEdits'
import { changeBudgetMonth, isEmptyMonth, startedMonths, useBudgetMonth } from '../composables/useBudgetMonth'
import { useDangerConfirm } from '../composables/useDangerConfirm'
import { useRemoval } from '../composables/useRemoval'
import BudgetActions, { type LineAction } from '../design/family/BudgetActions.vue'
import BudgetFlow from '../design/BudgetFlow.vue'
import { costLine, incomeLine, planParts, pocketLine, wealthLine, type PlanLine, type PlanPart } from '../design/plan'
import { pocketColors } from '../design/planColors'
import { tr } from '../i18n'
import type { RepeatRow } from '../types/budget'
import { budgetMoney, monthName } from '../utils/budget'
import { costGroups, sumCents } from '../utils/budgetAmounts'
import { moveBetweenAmounts } from '../utils/budgetInput'
import { repeatMonth } from '../utils/repeats'

const searchable = 15
const route = useRoute()
const router = useRouter()
const { open, show } = useActionDialog()
const confirm = useDangerConfirm()
const removal = useRemoval()
const { month, selectMonth, data, switching, error, reload } = useBudgetMonth()
const edits = useBudgetEdits(month, data)
const { view, failed, status, undo } = edits
const bar = ref<InstanceType<typeof PlanBar>>()
const query = ref('')

const planned = computed(() => !!view.value && !isEmptyMonth(view.value))
const started = computed(() => !!view.value && (planned.value || view.value.income.length > 0 || view.value.ledger.length > 0))
const pocketColor = computed(() => pocketColors(view.value?.pockets ?? []))
const income = computed(() => view.value?.income.map(row => incomeLine(row, view.value!.month)) ?? [])
const pockets = computed(() => view.value?.pockets.map(row => pocketLine(row, pocketColor.value(row))) ?? [])
const wealth = computed(() => view.value?.wealth.map(wealthLine) ?? [])
const costs = computed(() => {
  const text = query.value.trim().toLowerCase()
  const rows = view.value?.costs ?? []
  return text && rows.length > searchable ? rows.filter(row => [row.name, row.category].some(name => name.toLowerCase().includes(text))) : rows
})
const groups = computed(() => {
  const paid = costs.value.filter(row => row.pocket_id)
  return [
    ...costGroups(costs.value.filter(row => !row.pocket_id)),
    ...paid.length ? [{ id: '', name: tr('paidFromPockets'), color: 'var(--chart-fund)', rows: paid, total: sumCents(paid) }] : [],
  ]
})

const forms = { income: 'income', costs: 'cost', pockets: 'pocket', wealth: 'wealth' } as const
function openForm(request: Omit<BudgetAction, 'kind' | 'month'> & { month?: string }, opener: HTMLElement) {
  show({ kind: 'budget', month: month.value, ...request }, opener)
}
function add(part: PlanPart, opener: HTMLElement, category?: string) {
  openForm({ form: forms[part], category }, opener)
}
function edit(line: PlanLine, opener: HTMLElement) {
  if (!failed.has(line.key)) openForm({ form: line.kind, id: line.id }, opener)
}
function editLater(form: 'income' | 'cost', { id, next }: RepeatRow, opener: HTMLElement) {
  openForm({ form, id, month: repeatMonth(data.value!, next) }, opener)
}
async function remove(line: PlanLine) {
  const scope = await removal({ name: line.name, month: month.value, listed: true, income: line.kind === 'income', repeats: line.repeats })
  if (!scope) return
  await edits.remove(line.key, line.name, line.restore, scope)
  await nextTick()
  if (document.activeElement === document.body) bar.value?.focusUndo()
}
function actions(line: PlanLine): LineAction[] {
  const change = { label: tr(line.kind === 'pocket' ? 'editPocket' : 'edit'), icon: 'pencil', disabled: failed.has(line.key), run: (opener: HTMLElement) => edit(line, opener) }
  if (line.kind !== 'pocket') return [change, { label: tr('remove'), icon: 'trash', danger: true, run: () => void remove(line) }]
  const left = view.value?.totals.left_cents ?? 0
  const needed = view.value?.pockets.find(({ id }) => id === line.id)?.needed_cents ?? line.cents
  return [
    ...(needed !== line.cents ? [{ label: tr('setTo', { amount: budgetMoney(needed) }), icon: 'equals', run: () => edits.setAmount(line.key, needed) }] : []),
    ...(left > 0 ? [{ label: tr('addTheRest', { amount: budgetMoney(left) }), icon: 'plus', run: () => edits.setAmount(line.key, line.cents + left) }] : []),
    { label: tr('moveMoney'), icon: 'arrow-right-arrow-left', run: opener => openForm({ form: 'move', from: line.key }, opener) },
    change,
  ]
}
const monthActions = computed<LineAction[]>(() => [{ label: tr('clearMonth'), icon: 'trash', danger: true, disabled: !data.value?.filled, run: () => void clear() }])
const clearError = ref('')
async function clear() {
  const period = month.value
  if (!await confirm({ title: tr('clearMonthQuestion', { month: monthName(period) }), message: tr('clearMonthDetails'), action: tr('clearMonth') })) return
  clearError.value = ''
  try {
    await changeBudgetMonth(period, revision => clearBudgetMonth(period, revision))
    startedMonths.delete(period)
    edits.dropLines()
    void nextTick(() => document.querySelector<HTMLElement>('[data-month-trigger]')?.focus())
  } catch (cause) {
    clearError.value = cause instanceof Error ? cause.message : tr('couldNotSaveYourChange')
  }
}

function jump(part: PlanPart) {
  const section = document.getElementById('plan-' + part)
  section?.scrollIntoView({ block: 'start' })
  section?.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true })
}
function reveal(target: string) {
  const part = planParts.find(name => name === target)
  if (part) return jump(part)
  const row = document.querySelector<HTMLElement>(`[data-line="${CSS.escape(target)}"], [data-group="${CSS.escape(target)}"]`)
  row?.scrollIntoView({ block: 'center' })
  row?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })
}
watch([() => route.fullPath, () => !!view.value && !switching.value], ([path, ready]) => {
  if (!ready) return
  const { add: form, item, copy, focus } = route.query
  if (![form, item, copy, focus].some(Boolean)) return
  void router.replace({ query: { month: month.value } })
  if (!open(path) && typeof focus === 'string') void nextTick(() => reveal(focus))
}, { immediate: true, flush: 'post' })
watch(month, () => { query.value = ''; clearError.value = '' })
</script>

<template>
  <BudgetLayout :month="month" :switching="switching" :filled="data?.filled_months ?? []" @select="selectMonth">
    <template v-if="data && !isEmptyMonth(data)" #tools>
      <Button severity="secondary" outlined @click="openForm({ form: 'copy' }, $event.currentTarget as HTMLElement)">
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
          <PlanTiles :totals="view.totals" @select="jump" />
          <SpentLine class="plan-spent" :data="view" />
          <BudgetFlow :data="view" :pocket-color="pocketColor" @select="jump" />
        </template>
        <div class="plan-columns" :class="{ single: !planned }">
          <PlanSection part="income" :title="$t('income')" :total="view.totals.income_cents" :add-label="$t('addIncome')" @add="add('income', $event)">
            <ul v-if="income.length">
              <PlanRow v-for="line in income" :key="line.key" :line="line" :edits="edits" :actions="actions(line)" @edit="edit(line, $event)" />
            </ul>
            <p v-else>{{ $t('noIncomeYet') }}</p>
            <LaterList v-if="planned" part="income" :rows="view.later.income" @edit="(row, opener) => editLater('income', row, opener)" />
          </PlanSection>
          <template v-if="planned">
            <PlanSection part="costs" :title="$t('costs')" :total="view.totals.costs_cents" :add-label="$t('addCost')" @add="add('costs', $event)">
              <label v-if="view.costs.length > searchable" class="plan-search">
                <Search aria-hidden="true" /><input v-model="query" type="search" :placeholder="$t('findACost')" :aria-label="$t('findACost')" @keydown.esc="query = ''">
              </label>
              <div v-for="group in groups" :key="group.id" class="cost-group" :data-group="group.id" :style="{ '--tint': group.color }">
                <h3>
                  <span>{{ group.name }}</span><b>{{ budgetMoney(group.total) }}</b>
                  <button v-if="group.id" type="button" :aria-label="$t('addCostTo', { name: group.name })" :title="$t('addCostTo', { name: group.name })" @click="add('costs', $event.currentTarget as HTMLElement, group.id)">
                    <Plus aria-hidden="true" />
                  </button>
                </h3>
                <ul>
                  <PlanRow v-for="line in group.rows.map(row => costLine(row, view!.month))" :key="line.key" :line="line" :edits="edits" :actions="actions(line)" @edit="edit(line, $event)" />
                </ul>
              </div>
              <p v-if="!costs.length" role="status">{{ view.costs.length ? $t('noCostMatches') : $t('noCostsYet') }}</p>
              <LaterList part="costs" :rows="view.later.costs" @edit="(row, opener) => editLater('cost', row, opener)" />
            </PlanSection>
            <PlanSection part="pockets" :title="$t('pockets')" :total="view.totals.pockets_cents" :add-label="$t('addPocket')" @add="add('pockets', $event)">
              <ul v-if="pockets.length">
                <PlanRow v-for="line in pockets" :key="line.key" :line="line" :edits="edits" :actions="actions(line)" @edit="edit(line, $event)" />
              </ul>
              <p v-else>{{ $t('noPocketsYet') }}</p>
            </PlanSection>
            <PlanSection part="wealth" :title="$t('investAndPayOff')" :total="view.totals.wealth_cents" :add-label="$t('addInvestmentOrPayment')" @add="add('wealth', $event)">
              <ul v-if="wealth.length">
                <PlanRow v-for="line in wealth" :key="line.key" :line="line" :edits="edits" :actions="actions(line)" @edit="edit(line, $event)" />
              </ul>
              <p v-else>{{ $t('noWealthLinesYet') }}</p>
            </PlanSection>
          </template>
          <OtherMoney :data="view" />
        </div>
        <PlanBar v-if="planned || status !== 'idle' || undo" ref="bar" :totals="planned ? view.totals : undefined" :edits="edits" />
      </div>
    </template>
  </BudgetLayout>
</template>
