import { computed, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { getBudgetMonth, getBudgetState } from '../api/client'
import type { BudgetMonth, BudgetState, BudgetTarget } from '../types/budget'
import { currentMonth, isMonth } from '../utils/budget'

const version = ref(0)

export function refreshBudget() {
  version.value++
}

export function usePlanningMonth() {
  const route = useRoute()
  const router = useRouter()
  const month = computed(() => isMonth(route.query.month) ? route.query.month : currentMonth())
  function selectMonth(value: string) {
    if (isMonth(value)) void router.replace({ query: { ...route.query, month: value } })
  }
  return { month, selectMonth }
}

export function useBudgetMonth() {
  const { month, selectMonth } = usePlanningMonth()
  const data = shallowRef<BudgetMonth>()
  const state = shallowRef<BudgetState>()
  const target = shallowRef<BudgetTarget>()
  const error = ref('')
  const retry = ref(0)

  let opener: HTMLElement | undefined

  function openEditor(editor: BudgetTarget, event: Event) {
    opener = event.currentTarget instanceof HTMLElement ? event.currentTarget : undefined
    target.value = editor
  }

  watch([target, data, error], ([editor, rows, problem]) => {
    if (!opener || editor || (!rows && !problem)) return
    const key = opener.dataset.budgetOpener
    const control = opener.isConnected ? opener : key && document.querySelector<HTMLElement>(`[data-budget-opener="${CSS.escape(key)}"]`)
    const fallback = document.querySelector<HTMLElement>('[data-budget-opener], input[aria-label="Budget month"]')
    const focusTarget = control && control.getClientRects().length ? control : fallback
    focusTarget?.focus()
    opener = undefined
  }, { flush: 'post' })

  let refreshPending = false
  watch([version, target], ([updatedVersion, editor], [previousVersion]) => {
    if (updatedVersion !== previousVersion) refreshPending = true
    if (refreshPending && !editor) {
      refreshPending = false
      retry.value++
    }
  }, { flush: 'sync' })

  watch([month, retry], async ([requested], _, invalidate) => {
    let current = true
    invalidate(() => { current = false })
    target.value = undefined
    state.value = undefined
    data.value = undefined
    error.value = ''
    try {
      const plan = await getBudgetState()
      if (!current) return
      const result = await getBudgetMonth(requested)
      if (!current) return
      if (result.month !== requested) throw new Error('The server returned a different month.')
      state.value = plan
      data.value = result
    } catch (e) {
      if (current) error.value = e instanceof Error ? e.message : 'Could not load the budget.'
    }
  }, { immediate: true, flush: 'sync' })

  return { month, selectMonth, data, state, target, openEditor, error, reload: () => retry.value++ }
}
