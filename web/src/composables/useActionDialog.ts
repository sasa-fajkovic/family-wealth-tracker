import { inject, nextTick, provide, ref, shallowRef, watch, type InjectionKey } from 'vue'
import { useRoute, useRouter, type RouteLocationRaw } from 'vue-router'
import { householdMonth } from '../design/month'
import type { Category } from '../types'

export type ItemAction = { kind: Exclude<Category['type'], 'expense'>; month: string; person?: string; category?: string }
export type BudgetAction = { kind: 'budget'; month: string; add?: string; item?: string; asset?: string; expense?: string; copy?: string }
const key: InjectionKey<ReturnType<typeof provideActionDialog>> = Symbol('action-dialog')
const text = (value: unknown) => typeof value === 'string' ? value : undefined

export function provideActionDialog() {
  const route = useRoute()
  const router = useRouter()
  const action = shallowRef<ItemAction | BudgetAction>()
  const blocked = ref(false)
  let trigger: HTMLElement | undefined

  function open(to: RouteLocationRaw, opener?: HTMLElement) {
    const { path, query } = router.resolve(to)
    const month = householdMonth(query.month ?? route.query.month)
    let request: ItemAction | BudgetAction
    if (path === '/budget' && (query.add || query.item || query.copy)) {
      request = { kind: 'budget', month, add: text(query.add), item: text(query.item), asset: text(query.asset), expense: text(query.expense), copy: text(query.copy) }
    } else if (path === '/admin' && query.add && ['income', 'debts', 'assets'].includes(String(query.view))) {
      const kind = query.view === 'income' ? 'cash-inflow' : query.view === 'debts' ? 'liability' : 'asset'
      request = { kind, month, category: text(query.category), person: text(query.person) }
    } else return false
    if (blocked.value || action.value) return true
    trigger = opener ?? (document.activeElement instanceof HTMLElement ? document.activeElement : undefined)
    action.value = request
    return true
  }
  function close() {
    action.value = undefined
    const opener = trigger
    trigger = undefined
    void nextTick(() => opener?.focus({ preventScroll: true }))
  }
  watch(() => route.path, () => { action.value = undefined; trigger = undefined })
  const service = { action, open, close, blocked }
  provide(key, service)
  return service
}

export function useActionDialog() {
  return inject(key)!
}
