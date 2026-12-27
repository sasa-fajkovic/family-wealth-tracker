import { computed, nextTick, reactive, ref, shallowRef, watch, type Ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ApiError, copyBudgetMonth, editBudgetMonth, getBudgetMonth } from '../api/client'
import { tr } from '../i18n'
import type { BudgetMonth, MonthEdit } from '../types/budget'
import type { LineKey } from '../utils/budgetAmounts'
import type { Undo } from '../design/plan'
import { isMonth } from '../utils/budget'
import { chosenMonth } from './chosenMonth'
import { useDataRefresh } from './useDataRefresh'

export const budgetVersion = ref(0)
const startedKey = 'wealthtrack-started-months'
export const startedMonths = reactive(new Set((localStorage.getItem(startedKey) ?? '').split(',').filter(isMonth)))
watch(startedMonths, months => localStorage.setItem(startedKey, [...months].join(',')))
export const monthCopies = ref(0)
export interface Saved {
  key?: LineKey
  note?: string
  movedIn?: string
  undo?: Undo
}
export const lastSaved = shallowRef<Saved>()
const loaded = shallowRef<BudgetMonth>()
watch(loaded, month => { if (month?.filled) startedMonths.delete(month.month) }, { flush: 'sync' })
let queue: Promise<unknown> = Promise.resolve()

export function isEmptyMonth({ month, filled }: BudgetMonth) {
  return !filled && !startedMonths.has(month)
}

export function expectedIn(data: BudgetMonth) {
  const { expected, skipped = [] } = data
  return expected && isEmptyMonth(data) && [...expected.income, ...expected.costs, ...expected.wealth, ...skipped].length ? expected : undefined
}

export function usePlanningMonth() {
  const route = useRoute()
  const router = useRouter()
  const month = computed(() => chosenMonth(route.query.month))
  function selectMonth(value: string) {
    if (isMonth(value)) void router.replace({ query: { ...route.query, month: value } })
  }
  return { month, selectMonth }
}

function inBudgetQueue<T>(task: () => Promise<T>): Promise<T> {
  const result = queue.then(task)
  queue = result.catch(() => undefined)
  return result
}

export async function refreshBudget() {
  budgetVersion.value++
  await nextTick()
  await queue
}

function show(next: BudgetMonth) {
  if (!loaded.value || loaded.value.month === next.month) loaded.value = next
  return next
}

export function openBudgetMonth(month: string) {
  return inBudgetQueue(async () => show(await getBudgetMonth(month).load()))
}

export function changeBudgetMonth(month: string, change: (revision: string) => Promise<BudgetMonth>) {
  return inBudgetQueue(async () => {
    const { revision } = loaded.value?.month === month ? loaded.value : await getBudgetMonth(month).load()
    const next = await change(revision).catch((cause: unknown) => {
      if (cause instanceof ApiError && cause.status === 409) return undefined
      throw cause
    })
    if (next) return show(next)
    show(await getBudgetMonth(month).load())
    throw new Error(tr('budgetChangedElsewhere'))
  })
}

export function editMonth(month: string, edit: MonthEdit) {
  return changeBudgetMonth(month, revision => editBudgetMonth(month, { ...edit, revision }))
}

export async function copyMonth(month: string, from: string) {
  await changeBudgetMonth(month, revision => copyBudgetMonth(month, { revision, from }))
  monthCopies.value++
  useDataRefresh().notifyDataPointsChanged()
}

export function useMonthPlan(month: Readonly<Ref<string>>) {
  const plan = shallowRef<BudgetMonth>()
  const error = ref('')
  const { referenceDataVersion } = useDataRefresh()
  watch([month, budgetVersion, referenceDataVersion], async ([requested], _, invalidate) => {
    let current = true
    invalidate(() => { current = false })
    try {
      await getBudgetMonth(requested).show(result => {
        if (!current) return
        plan.value = result
        error.value = ''
      })
    } catch (cause) {
      if (!current) return
      plan.value = undefined
      error.value = cause instanceof Error ? cause.message : tr('couldNotLoadTheBudget')
    }
  }, { immediate: true })
  return { plan, error }
}

export function useBudgetMonth() {
  const { month, selectMonth } = usePlanningMonth()
  if (loaded.value?.month !== month.value) loaded.value = undefined
  const data = computed(() => loaded.value)
  const switching = computed(() => !!data.value && data.value.month !== month.value)
  const error = ref('')
  const retry = ref(0)

  watch([month, budgetVersion, retry], async ([requested], _, invalidate) => {
    const load = new AbortController()
    invalidate(() => load.abort())
    error.value = ''
    const answer = getBudgetMonth(requested)
    if (answer.known) loaded.value = answer.known
    try {
      await inBudgetQueue(async () => {
        if (load.signal.aborted) return
        const result = await answer.load(load.signal)
        if (!load.signal.aborted) loaded.value = result
      })
    } catch (cause) {
      if (load.signal.aborted) return
      if (switching.value) loaded.value = undefined
      error.value = cause instanceof Error ? cause.message : tr('couldNotLoadTheBudget')
    }
  }, { immediate: true })

  return { month, selectMonth, data, switching, error, reload: () => { retry.value++ } }
}
