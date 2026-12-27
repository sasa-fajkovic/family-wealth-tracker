import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch, type Ref } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import { editBudgetMonth, isSigningIn } from '../api/client'
import { chosenMonth } from './chosenMonth'
import { tr } from '../i18n'
import type { BudgetMonth, MonthEdit } from '../types/budget'
import { amountInput, shiftMonth } from '../utils/budget'
import { lineAmount, lineEdit, linesEdit, removalEdit, typedCents, withAmounts, type LineKey } from '../utils/budgetAmounts'
import type { PlanLine } from '../design/plan'
import type { Removed } from './useRemoval'
import { changeBudgetMonth, isEmptyMonth, monthCopies, refreshBudget, startedMonths } from './useBudgetMonth'
import { useUnsavedChoice } from './useUnsavedChoice'

const patience = 4000
const visibleFor = 8000

export type BudgetEdits = ReturnType<typeof useBudgetEdits>

export function useBudgetEdits(month: Ref<string>, data: Ref<BudgetMonth | undefined>) {
  const typed = reactive(new Map<LineKey, string>())
  const running = ref(0)
  const problem = shallowRef<{ text: string; again?: () => unknown }>()
  const saved = ref(false)
  const note = ref('')
  const undo = shallowRef<{ key: LineKey; edit: MonthEdit }>()
  const { asking, ask, choose, leaveField } = useUnsavedChoice()

  let fading: ReturnType<typeof setTimeout> | undefined
  function showSaved(message: string) {
    saved.value = true
    note.value = message
    clearTimeout(fading)
    fading = setTimeout(() => {
      if (undo.value) return
      saved.value = false
      note.value = ''
    }, visibleFor)
  }

  const recorded = (key: LineKey) => (data.value && lineAmount(data.value, key)) ?? 0
  const written = (key: LineKey) => typed.get(key)?.trim() ?? ''
  const amount = (key: LineKey) => typedCents(written(key))
  const invalid = (key: LineKey) => !!written(key) && amount(key) === undefined
  const changed = (key: LineKey) => !!written(key) && amount(key) !== recorded(key)
  const view = computed(() => data.value && withAmounts(data.value, amount))
  const changes = computed(() => [...typed.keys()].filter(changed))
  const balanced = computed(() => !view.value || isEmptyMonth(view.value) || !view.value.totals.left_cents)
  const status = computed(() => {
    if (running.value) return 'saving'
    if (problem.value) return 'error'
    if (changes.value.some(invalid)) return 'invalid'
    if (changes.value.length) return 'draft'
    return saved.value ? 'saved' : 'idle'
  })

  async function send(edit: MonthEdit, period = month.value) {
    note.value = ''
    running.value++
    try {
      await changeBudgetMonth(period, revision => {
        if (edit.costs?.some(row => row.skip === undefined && !row.later) || edit.pockets?.length || edit.wealth?.length) startedMonths.add(period)
        return editBudgetMonth(period, { ...edit, revision })
      })
      if (period !== month.value) await refreshBudget()
      showSaved('')
      problem.value = undefined
    } catch (cause) {
      return cause instanceof Error && cause.message || tr('couldNotSaveYourChange')
    } finally {
      running.value--
    }
  }

  async function save() {
    if (running.value || !balanced.value || changes.value.some(invalid)) return
    const lines = changes.value.map(key => ({ key, text: typed.get(key), cents: amount(key)! }))
    if (!lines.length) return
    undo.value = undefined
    const reason = await send(linesEdit(lines))
    if (reason) problem.value = { text: reason }
    else for (const { key, text } of lines) if (typed.get(key) === text) typed.delete(key)
  }

  function type(key: LineKey, text: string) {
    typed.set(key, text)
    if (!problem.value?.again) problem.value = undefined
  }

  function leave(key: LineKey) {
    if (!changed(key)) typed.delete(key)
  }

  function setAmount(key: LineKey, cents: number) {
    type(key, amountInput(cents))
    leave(key)
  }

  function cancel(key: LineKey) {
    typed.delete(key)
    if (!typed.size && !problem.value?.again) problem.value = undefined
  }

  function discard() {
    typed.clear()
    problem.value = undefined
  }

  async function apply(edit: MonthEdit, done = '', step?: typeof undo.value, period?: string) {
    undo.value = undefined
    problem.value = undefined
    const reason = await send(edit, period)
    if (reason) problem.value = { text: reason, again: () => apply(edit, done, step, period) }
    else {
      showSaved(done)
      undo.value = step
    }
  }

  const unskip = (id: string): MonthEdit => ({ costs: [{ id, skip: false }] })
  const bringBack = ({ id }: PlanLine) => apply(unskip(id))
  const goOn = ({ key, cents, last, expected }: PlanLine) => apply(lineEdit(key, expected ? cents : recorded(key), { later: true }), '', undefined, shiftMonth(last!, 1))

  async function remove({ key, id, restore }: PlanLine, { note: done, ...scope }: Removed) {
    const cents = recorded(key)
    cancel(key)
    const back = scope.skip ? unskip(id) : scope.later ? undefined : restore
    await apply(removalEdit(key, cents, scope), done, back && { key, edit: back })
  }

  function settle(message = '') {
    undo.value = undefined
    showSaved(message)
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
    for (const key of [...typed.keys()].filter(key => !key.startsWith('income:'))) typed.delete(key)
    problem.value = undefined
    note.value = ''
    undo.value = undefined
  }
  watch(monthCopies, dropLines)
  watch(data, next => {
    for (const key of typed.keys()) if (next && lineAmount(next, key) === undefined) typed.delete(key)
  })

  async function finished(wait = Infinity) {
    const end = Date.now() + wait
    while (running.value && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 20))
  }
  watch(changes, list => { if (asking.value && !list.length) choose('save') })

  async function escape(key: LineKey, field: HTMLElement) {
    cancel(key)
    field.blur()
    await finished(patience)
    await leaveField(field, { left: () => changes.value.length > 0, save, discard })
  }

  async function mayLeave() {
    await finished(patience)
    if (changes.value.length) {
      const choice = await ask()
      if (choice === 'save') await finished().then(save)
      if (choice === 'stay' || (choice === 'save' && changes.value.length)) return false
    }
    discard()
    saved.value = false
    note.value = ''
    undo.value = undefined
    return true
  }

  function warn(event: BeforeUnloadEvent) {
    if ((changes.value.length || running.value) && !isSigningIn()) event.preventDefault()
  }
  onBeforeRouteLeave(mayLeave)
  onBeforeRouteUpdate(to => chosenMonth(to.query.month) === month.value || mayLeave())
  onMounted(() => window.addEventListener('beforeunload', warn))
  onBeforeUnmount(() => {
    clearTimeout(fading)
    window.removeEventListener('beforeunload', warn)
  })

  return {
    view, typed, changes, balanced, problem, status, note, undo, asking, choose,
    recorded, invalid, changed, type, leave, cancel, escape, setAmount, save, discard, remove, bringBack, goOn, restore, settle, dropLines,
  }
}
