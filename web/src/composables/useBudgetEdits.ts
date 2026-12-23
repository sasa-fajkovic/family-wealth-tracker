import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowReactive, shallowRef, watch, type Ref } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import { editBudgetMonth, isSigningIn } from '../api/client'
import { householdMonth } from '../design/month'
import { tr } from '../i18n'
import type { BudgetMonth, MonthEdit } from '../types/budget'
import { lineAmount, lineEdit, typedCents, withAmounts, type LineKey } from '../utils/budgetAmounts'
import type { PlanLine } from '../design/plan'
import type { Removed } from './useRemoval'
import { changeBudgetMonth, monthCopies, startedMonths } from './useBudgetMonth'
import { useDangerConfirm } from './useDangerConfirm'

const patience = 4000

export type BudgetEdits = ReturnType<typeof useBudgetEdits>

export function useBudgetEdits(month: Ref<string>, data: Ref<BudgetMonth | undefined>) {
  const typed = reactive(new Map<LineKey, string>())
  const waiting = shallowReactive(new Map<LineKey, { amount: number }>())
  const failed = reactive(new Map<LineKey, string>())
  const running = ref(0)
  const problem = shallowRef<{ text: string; again: () => unknown }>()
  const saved = ref(false)
  const note = ref('')
  const undo = shallowRef<{ key: LineKey; edit: MonthEdit }>()
  const confirm = useDangerConfirm()

  const recorded = (key: LineKey) => waiting.get(key)?.amount ?? (data.value && lineAmount(data.value, key)) ?? 0
  const written = (key: LineKey) => typed.get(key)?.trim() ?? ''
  const invalid = (key: LineKey) => !!written(key) && typedCents(written(key)) === undefined
  const view = computed(() => data.value && withAmounts(data.value, key => typedCents(written(key)) ?? waiting.get(key)?.amount))
  const drafted = computed(() => [...typed.keys()].some(key => written(key) && typedCents(written(key)) !== recorded(key)))
  const unsaved = computed(() => waiting.size > 0 || drafted.value)
  const error = computed(() => problem.value?.text ?? [...failed.values()].pop())
  const status = computed(() => {
    if (running.value) return 'saving'
    if (error.value) return 'error'
    if ([...typed.keys()].some(invalid)) return 'invalid'
    if (drafted.value) return 'draft'
    return saved.value ? 'saved' : 'idle'
  })

  async function send(edit: MonthEdit) {
    const period = month.value
    note.value = ''
    running.value++
    try {
      await changeBudgetMonth(period, revision => {
        if (!edit.income) startedMonths.add(period)
        return editBudgetMonth(period, { ...edit, revision })
      })
      saved.value = true
      problem.value = undefined
    } catch (cause) {
      return cause instanceof Error && cause.message || tr('couldNotSaveYourChange')
    } finally {
      running.value--
    }
  }

  async function save(key: LineKey) {
    const line = waiting.get(key)
    if (!line) return
    failed.delete(key)
    const reason = await send(lineEdit(key, line.amount))
    if (waiting.get(key) !== line) return
    if (reason) failed.set(key, reason)
    else waiting.delete(key)
  }

  function setAmount(key: LineKey, amount: number) {
    typed.delete(key)
    undo.value = undefined
    if (amount === recorded(key) && !failed.has(key)) return
    waiting.set(key, { amount })
    void save(key)
  }

  function commit(key: LineKey) {
    if (typed.has(key) && !written(key)) return cancel(key)
    const amount = typedCents(written(key))
    if (amount === undefined) return
    setAmount(key, amount)
  }

  function cancel(key: LineKey) {
    typed.delete(key)
    if (failed.delete(key)) waiting.delete(key)
  }

  function retry() {
    void problem.value?.again()
    for (const key of [...failed.keys()]) void save(key)
  }

  async function remove(line: PlanLine, removed: Removed) {
    const { key, cents, restore } = line
    const { note: done, ...scope } = removed
    cancel(key)
    undo.value = undefined
    problem.value = undefined
    const reason = await send(lineEdit(key, scope.repeat ? cents : null, scope))
    if (reason) problem.value = { text: reason, again: () => remove(line, removed) }
    else {
      note.value = done
      if (restore && !scope.later) undo.value = { key, edit: restore }
    }
  }

  function settle(message = '') {
    saved.value = true
    note.value = message
    undo.value = undefined
  }

  async function restore() {
    const step = undo.value
    if (!step) return
    undo.value = undefined
    problem.value = undefined
    const reason = await send(step.edit)
    if (!reason) return
    undo.value = step
    problem.value = { text: reason, again: restore }
  }

  function dropLines() {
    for (const key of [...typed.keys(), ...waiting.keys()].filter(key => !key.startsWith('income:'))) {
      typed.delete(key)
      waiting.delete(key)
      failed.delete(key)
    }
    problem.value = undefined
    note.value = ''
    undo.value = undefined
  }
  watch(monthCopies, dropLines)
  watch(data, next => {
    for (const key of typed.keys()) if (next && lineAmount(next, key) === undefined) typed.delete(key)
  })

  async function mayLeave() {
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur()
    const end = Date.now() + patience
    while (running.value && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 20))
    if (unsaved.value && !await confirm({
      title: tr('leaveWithoutSaving'), message: tr('someAmountsAreNotSaved'), action: tr('leave'), settled: () => !unsaved.value,
    })) return false
    typed.clear()
    waiting.clear()
    failed.clear()
    problem.value = undefined
    saved.value = false
    note.value = ''
    undo.value = undefined
    return true
  }

  function warn(event: BeforeUnloadEvent) {
    if (unsaved.value && !isSigningIn()) event.preventDefault()
  }
  onBeforeRouteLeave(mayLeave)
  onBeforeRouteUpdate(to => householdMonth(to.query.month) === month.value || mayLeave())
  onMounted(() => window.addEventListener('beforeunload', warn))
  onBeforeUnmount(() => window.removeEventListener('beforeunload', warn))

  return { view, typed, waiting, failed, error, status, note, undo, invalid, commit, cancel, setAmount, retry, remove, restore, settle, dropLines }
}
