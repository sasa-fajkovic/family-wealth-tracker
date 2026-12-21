import { tr } from '../i18n'
import { computed, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { getBudgetSnapshot } from '../api/client'
import type { BudgetSnapshot, BudgetTarget } from '../types/budget'
import { isMonth } from '../utils/budget'
import { householdMonth } from '../design/month'

export const budgetVersion = ref(0)

export function refreshBudget() {
  budgetVersion.value++
}

export function usePlanningMonth() {
  const route = useRoute()
  const router = useRouter()
  const month = computed(() => householdMonth(route.query.month))
  function selectMonth(value: string) {
    if (isMonth(value)) void router.replace({ query: { ...route.query, month: value } })
  }
  return { month, selectMonth }
}

export function useBudgetMonth() {
  const { month: requestedMonth, selectMonth } = usePlanningMonth()
  const snapshot = shallowRef<BudgetSnapshot>()
  const data = computed(() => snapshot.value?.month)
  const month = computed(() => data.value?.month ?? requestedMonth.value)
  const switching = computed(() => month.value !== requestedMonth.value)
  const state = computed(() => snapshot.value?.state)
  const copyFrom = computed(() => snapshot.value?.copy_from)
  const target = shallowRef<BudgetTarget>()
  const error = ref('')
  const retry = ref(0)

  let opener: HTMLElement | undefined

  function openEditor(editor: BudgetTarget, event: Event | HTMLElement) {
    const trigger = event instanceof HTMLElement ? event : event.currentTarget
    opener = trigger instanceof HTMLElement ? trigger : undefined
    target.value = editor
  }

  watch([target, data, error], ([editor, rows, problem]) => {
    if (!opener || editor || (!rows && !problem)) return
    const key = opener.dataset.budgetOpener
    const control = opener.isConnected ? opener : key && document.querySelector<HTMLElement>(`[data-budget-opener="${CSS.escape(key)}"]`)
    const fallback = document.querySelector<HTMLElement>('[data-budget-opener], [data-month-trigger]')
    const focusTarget = control && control.getClientRects().length ? control : fallback
    focusTarget?.focus()
    opener = undefined
  }, { flush: 'post' })

  let refreshPending = false
  watch([budgetVersion, target], ([updatedVersion, editor], [previousVersion]) => {
    if (updatedVersion !== previousVersion) refreshPending = true
    if (refreshPending && !editor) {
      refreshPending = false
      retry.value++
    }
  }, { flush: 'sync' })

  watch([requestedMonth, retry], async ([requested], [previous], invalidate) => {
    let current = true
    invalidate(() => { current = false })
    target.value = undefined
    if (requested === previous) snapshot.value = undefined
    error.value = ''
    try {
      const result = await getBudgetSnapshot(requested)
      if (!current) return
      if (result.month.month !== requested) throw new Error(tr('theServerReturnedADifferentMonth'))
      snapshot.value = result
    } catch (e) {
      if (!current) return
      snapshot.value = undefined
      error.value = e instanceof Error ? e.message : tr('couldNotLoadTheBudget')
    }
  }, { immediate: true, flush: 'sync' })

  return { month, requestedMonth, switching, selectMonth, data, state, copyFrom, target, openEditor, error, reload: () => retry.value++ }
}
