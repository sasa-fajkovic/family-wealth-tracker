import { computed, onMounted, onUnmounted, ref } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import { ApiError, saveBudgetState } from '../api/client'
import type { BudgetMonth, BudgetOccurrence, BudgetSave, BudgetState } from '../types/budget'
import { activeRevision, amountInput, inputCents, resumeRule, setBudgetRevision, setPocketAmount } from '../utils/budget'
import { planRows } from '../utils/budgetPlan'
import { monthGroups } from '../utils/budgetCategories'
import { refreshBudget } from './useBudgetMonth'

function canCarry(row: BudgetOccurrence) {
  return row.source !== 'one-off' && row.scheduled_month === row.month
}

function changeAmount(plan: BudgetState['budget'], row: BudgetOccurrence, cents: number, monthOnly: boolean) {
  const id = row.source_id
  if (row.source === 'one-off') {
    const item = plan.one_offs.find(o => o.id === id)
    if (!item) throw new Error('Reload the changed plan.')
    item.amount_cents = cents
    return
  }
  const rule = plan.rules.find(r => r.id === id)
  const month = row.scheduled_month
  const usual = rule && activeRevision(rule, month)
  if (!rule || !usual) throw new Error('Reload the changed plan.')
  const existing = rule.exceptions.find(e => e.month === month)
  if (existing && 'skip' in existing) throw new Error('Reload the changed plan.')
  const edit = { ...existing, month }
  if (!monthOnly && canCarry(row)) {
    resumeRule(rule, month)
    delete edit.active
    setBudgetRevision(rule, { ...usual, effective_from: month, amount_cents: cents })
    delete edit.amount_cents
  } else {
    edit.amount_cents = cents
  }
  rule.exceptions = rule.exceptions.filter(e => e.month !== month)
  if (Object.keys(edit).length > 1) rule.exceptions.push(edit)
}

export function useBudgetSheet(state: BudgetState, data: BudgetMonth) {
  const values = ref<Record<string, string>>(Object.create(null))
  const monthOnly = ref<Record<string, boolean>>(Object.create(null))
  const { rows, weeklyCounts } = planRows(data)
  const savedMonthOnly = new Set<string>()
  const rules = new Map(state.budget.rules.map(rule => [rule.id, rule]))
  for (const row of rows) {
    if (row.source !== 'override') continue
    const rule = rules.get(row.source_id)
    if (rule?.exceptions.some(e => e.month === row.scheduled_month && 'amount_cents' in e)) {
      savedMonthOnly.add(row.plan_id)
    }
  }
  for (const pocket of state.budget.pockets ?? []) {
    if (pocket.overrides.some(t => t.month === data.month)) savedMonthOnly.add(pocket.id)
  }
  const saving = ref(false)
  const problem = ref('')
  const conflict = ref(false)
  const items = [...rows, ...data.pockets.map(p => ({ id: p.id, amount_cents: p.target_cents }))]
  const original = new Map(items.map(item => [item.id, item.amount_cents]))
  const changed = (id: string) => id in values.value && parse(values.value[id]) !== original.get(id)
  const changes = computed(() => Object.keys(values.value).filter(changed))
  const dirty = computed(() => changes.value.length > 0)

  function setAmount(id: string, value: string | undefined) {
    if (value === undefined) return undoAmount(id)
    problem.value = ''
    values.value[id] = value
  }
  function undoAmount(id: string) {
    delete values.value[id]
    delete monthOnly.value[id]
    problem.value = ''
  }
  function useOnce(id: string, cents: number) {
    setAmount(id, amountInput(cents))
    monthOnly.value[id] = true
  }
  function parse(value: string) {
    try { return inputCents(value) } catch { return null }
  }
  const invalid = computed(() => Object.keys(values.value).filter(id => parse(values.value[id]) === null))
  function amount(id: string) {
    return parse(values.value[id] ?? '') ?? original.get(id)!
  }
  const monthlyAmount = (id: string) => amount(id) * (weeklyCounts.get(id) ?? 1)
  const sum = (items: { id: string }[]) => items.reduce((total, item) => total + monthlyAmount(item.id), 0)
  const overflow = computed(() => !Number.isSafeInteger(sum(items)))
  const sheet = { ...data, occurrences: rows }
  const income = monthGroups(state.budget, sheet, 'income')
  const groups = monthGroups(state.budget, sheet, 'costs')
  const earned = computed(() => income.reduce((total, [, rows]) => total + sum(rows), 0))
  const spending = computed(() => groups.reduce((total, [, rows]) => total + sum(rows), 0))
  const reserved = computed(() => sum(data.pockets))
  const left = computed(() => earned.value - spending.value - reserved.value)
  async function save(next?: BudgetSave) {
    if (saving.value || conflict.value || invalid.value.length || overflow.value) return
    saving.value = true
    problem.value = ''
    try {
      const updated = next ?? structuredClone(state)
      for (const row of rows) {
        if (changed(row.id)) changeAmount(updated.budget, row, amount(row.id), monthOnly.value[row.id])
      }
      for (const pocket of data.pockets) {
        if (!changed(pocket.id)) continue
        const plan = updated.budget.pockets?.find(p => p.id === pocket.id)
        if (!plan) throw new Error('Reload the changed plan.')
        setPocketAmount(plan, { month: data.month, amount_cents: amount(pocket.id) }, monthOnly.value[pocket.id])
      }
      await saveBudgetState(updated)
      discard()
      refreshBudget()
    } catch (e) {
      conflict.value = e instanceof ApiError && e.status === 409
      problem.value = conflict.value ? 'The plan changed. Reload and reapply your changes.'
        : e instanceof Error ? e.message : 'Could not save your plan.'
    } finally {
      saving.value = false
    }
  }

  function discard() {
    values.value = Object.create(null)
    monthOnly.value = Object.create(null)
    problem.value = ''
    conflict.value = false
  }
  function proceed() {
    return !saving.value && (!dirty.value || window.confirm('Discard unsaved budget changes?'))
  }
  onBeforeRouteLeave(proceed)
  onBeforeRouteUpdate(proceed)
  function guard(event: BeforeUnloadEvent) {
    if (dirty.value || saving.value) event.preventDefault()
  }
  onMounted(() => window.addEventListener('beforeunload', guard))
  onUnmounted(() => window.removeEventListener('beforeunload', guard))
  return { rows, changes, values, monthOnly, savedMonthOnly, undoAmount, canCarry, changed, dirty, saving, problem, conflict, invalid, overflow,
    groups, income, sum, weeklyCounts, monthlyAmount, earned, spending, reserved, left, amount, setAmount, useOnce, save, discard }
}
