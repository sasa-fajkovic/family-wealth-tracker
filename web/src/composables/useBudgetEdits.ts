import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch, type Ref } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import { editBudgetMonth, isSigningIn, previewBudgetMonth, updateAsset, updatePocket } from '../api/client'
import { chosenMonth } from './chosenMonth'
import { tr } from '../i18n'
import type { BudgetMonth, MonthEdit } from '../types/budget'
import { amountInput, budgetMoney, shiftMonth } from '../utils/budget'
import { isOpenCost, lineAmount, lineEdit, lineKey, linesEdit, typedCents, withAmounts, type LineKey } from '../utils/budgetAmounts'
import { joined, type PlanLine, type Undo } from '../design/plan'
import type { Removed } from './useRemoval'
import { changeBudgetMonth, isEmptyMonth, monthCopies, refreshBudget, startedMonths } from './useBudgetMonth'
import { useDataRefresh } from './useDataRefresh'
import { useUnsavedChoice } from './useUnsavedChoice'

const patience = 4000
const typingPause = 250
const visibleFor = 8000

export type BudgetEdits = ReturnType<typeof useBudgetEdits>

export function useBudgetEdits(month: Ref<string>, data: Ref<BudgetMonth | undefined>) {
  const typed = reactive(new Map<LineKey, string>())
  const removed = reactive(new Map<LineKey, Removed>())
  const running = ref(0)
  const problem = shallowRef<{ text: string; again?: () => unknown }>()
  const saved = ref(false)
  const note = ref('')
  const undo = shallowRef<Undo>()
  const { asking, ask, choose, leaveField } = useUnsavedChoice()
  const { notifyReferenceDataChanged } = useDataRefresh()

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
  const edited = (key: LineKey) => !!written(key) && amount(key) !== recorded(key)
  const changed = (key: LineKey) => removed.has(key) || edited(key)
  const isGone = (key: LineKey) => removed.has(key) && !removed.get(key)!.scope.repeat
  const changeText = (key: LineKey) => joined(edited(key) && tr('wasAmount', { amount: budgetMoney(recorded(key)) }), removed.get(key)?.label)
  const worked = shallowRef(new Map<LineKey, number>())
  const view = computed(() => data.value && withAmounts(data.value, key => isGone(key) ? 0 : worked.value.get(key) ?? amount(key)))
  const changes = computed(() => [...new Set([...typed.keys(), ...removed.keys()])].filter(changed))
  const editOf = (keys: LineKey[]) => linesEdit(keys.map(key => ({ key, cents: amount(key) ?? recorded(key), scope: removed.get(key)?.scope, open: isOpenCost(data.value!, key) })))
  const recurring = computed(() => {
    const { filled, pockets = [], costs = [], open_costs = [] } = data.value ?? {}
    const payers = pockets.filter(({ auto }) => filled && auto).map(({ id }) => id)
    return [...costs, ...open_costs].filter(({ pocket_id }) => pocket_id && payers.includes(pocket_id)).map(({ id }) => lineKey('cost', id)).filter(key => changed(key) && !invalid(key))
  })
  const working = ref(false)
  watch([data, () => recurring.value.length ? JSON.stringify(editOf(recurring.value)) : ''], ([current, edit], _, invalidate) => {
    working.value = !!edit
    if (!current || !edit) {
      worked.value = new Map()
      return
    }
    let live = true
    const timer = setTimeout(async () => {
      const next = await previewBudgetMonth(current.month, JSON.parse(edit) as MonthEdit).catch(() => undefined)
      if (!live) return
      worked.value = new Map(next?.pockets.filter(({ auto }) => auto).map(({ id, amount_cents }) => [lineKey('pocket', id), amount_cents]))
      working.value = false
    }, typingPause)
    invalidate(() => {
      live = false
      clearTimeout(timer)
    })
  })
  const balanced = computed(() => !view.value || isEmptyMonth(view.value) || !view.value.totals.left_cents)
  const status = computed(() => {
    if (running.value) return 'saving'
    if (problem.value) return 'error'
    if (changes.value.some(invalid)) return 'invalid'
    if (changes.value.length) return 'draft'
    return saved.value ? 'saved' : 'idle'
  })

  async function attempt(task: () => Promise<unknown>) {
    note.value = ''
    running.value++
    try {
      await task()
      showSaved('')
      problem.value = undefined
    } catch (cause) {
      return cause instanceof Error && cause.message || tr('couldNotSaveYourChange')
    } finally {
      running.value--
    }
  }

  const send = (edit: MonthEdit, period = month.value) => attempt(async () => {
    await changeBudgetMonth(period, revision => {
      const empty = !data.value || isEmptyMonth(data.value)
      if (edit.costs?.some(row => row.skip === undefined && !row.later && !row.reopen && !(empty && row.amount_cents === null)) || edit.pockets?.length || edit.wealth?.length) startedMonths.add(period)
      return editBudgetMonth(period, { ...edit, revision })
    })
    if (period !== month.value) await refreshBudget()
  })

  async function save() {
    await settled(working)
    if (running.value || !balanced.value || changes.value.some(invalid)) return
    const lines = changes.value.map(key => ({ key, text: typed.get(key), removal: removed.get(key) }))
    if (!lines.length) return
    undo.value = undefined
    const reason = await send(editOf(lines.map(({ key }) => key)))
    if (reason) problem.value = { text: reason }
    else for (const { key, text, removal } of lines) {
      if (typed.get(key) === text) typed.delete(key)
      if (removed.get(key) === removal) removed.delete(key)
    }
  }

  function type(key: LineKey, text: string) {
    typed.set(key, text)
    if (!problem.value?.again) problem.value = undefined
  }

  function leave(key: LineKey) {
    if (!edited(key)) typed.delete(key)
  }

  function setAmount(key: LineKey, cents: number) {
    type(key, amountInput(cents))
    leave(key)
  }

  function settleProblem() {
    if (!typed.size && !removed.size && !problem.value?.again) problem.value = undefined
  }
  function cancel(key: LineKey) {
    typed.delete(key)
    settleProblem()
  }
  function remove(key: LineKey, removal: Removed) {
    if (!removal.scope.repeat) typed.delete(key)
    removed.set(key, removal)
    if (!problem.value?.again) problem.value = undefined
  }
  function keep(key: LineKey) {
    removed.delete(key)
    settleProblem()
  }

  function discard() {
    typed.clear()
    removed.clear()
    problem.value = undefined
  }

  async function apply(task: () => Promise<string | undefined>, done = '', step?: Undo) {
    undo.value = undefined
    problem.value = undefined
    const reason = await task()
    if (reason) problem.value = { text: reason, again: () => apply(task, done, step) }
    else {
      showSaved(done)
      undo.value = step
    }
  }

  const applyEdit = (edit: MonthEdit, period = month.value) => apply(() => send(edit, period))
  const bringBack = ({ key }: PlanLine) => applyEdit(lineEdit(key, null, { skip: false }))
  const skip = ({ key }: PlanLine, message: string) => apply(() => send(lineEdit(key, null, { skip: true })), message, { key, month: month.value })
  const goOn = ({ key, cents, last, expected }: PlanLine) => applyEdit(lineEdit(key, expected ? cents : recorded(key), { later: true }), shiftMonth(last!, 1))
  const openAgain = ({ kind, id }: PlanLine) => kind === 'cost' ? applyEdit({ costs: [{ id, reopen: true }] }) : apply(() => attempt(async () => {
    await (kind === 'pocket' ? updatePocket : updateAsset)(id, { closed_at: null })
    notifyReferenceDataChanged()
    await refreshBudget()
  }))

  function settle(message = '', step?: Undo) {
    undo.value = step
    showSaved(message)
  }

  async function restore() {
    const step = undo.value
    if (!step) return
    undo.value = undefined
    problem.value = undefined
    const reason = await send(lineEdit(step.key, null, { skip: false }), step.month)
    if (!reason) return
    undo.value = step
    problem.value = { text: reason, again: restore }
  }

  function dropLines() {
    for (const lines of [typed, removed]) for (const key of [...lines.keys()].filter(key => !key.startsWith('income:'))) lines.delete(key)
    problem.value = undefined
    note.value = ''
    undo.value = undefined
  }
  watch(monthCopies, dropLines)
  watch(data, next => {
    for (const lines of [typed, removed]) for (const key of [...lines.keys()]) if (next && lineAmount(next, key) === undefined) lines.delete(key)
  })

  async function settled(busy: Ref<number | boolean>, wait = Infinity) {
    const end = Date.now() + wait
    while (busy.value && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 20))
  }
  const finished = (wait?: number) => settled(running, wait)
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
    view, typed, removed, changes, balanced, problem, status, note, undo, asking, choose,
    recorded, invalid, edited, changed, isGone, changeText, type, leave, cancel, escape, setAmount, save, discard, remove, keep, skip, bringBack, goOn, openAgain, restore, settle, dropLines,
  }
}
