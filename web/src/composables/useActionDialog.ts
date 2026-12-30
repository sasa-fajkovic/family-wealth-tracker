import { inject, nextTick, provide, shallowRef, watch, type InjectionKey } from 'vue'
import { useRoute, useRouter, type RouteLocationRaw } from 'vue-router'
import { chosenMonth } from './chosenMonth'
import type { Category } from '../types'
import { currentMonth } from '../utils/budget'
import { focusMonth, focusPlan } from '../utils/budgetInput'

const budgetForms = ['income', 'cost', 'wealth', 'pocket', 'move', 'copy'] as const
export type BudgetForm = typeof budgetForms[number] | 'note'
export type ItemAction = { kind: Exclude<Category['type'], 'expense'>; month: string; person?: string; category?: string }
export interface BudgetAction {
  kind: 'budget'
  month: string
  form: BudgetForm
  id?: string
  amount?: string
  category?: string
  day?: number
  from?: string
  to?: string
  pay?: true
}
const key: InjectionKey<ReturnType<typeof provideActionDialog>> = Symbol('action-dialog')
const text = (value: unknown) => typeof value === 'string' ? value : undefined
const budgetForm = (value?: string) => budgetForms.find(form => form === value)

export function provideActionDialog() {
  const route = useRoute()
  const router = useRouter()
  const action = shallowRef<ItemAction | BudgetAction>()
  let trigger: HTMLElement | undefined

  function show(request: ItemAction | BudgetAction, opener?: HTMLElement) {
    if (action.value) return
    trigger = opener ?? (document.activeElement instanceof HTMLElement ? document.activeElement : undefined)
    action.value = request
  }
  function open(to: RouteLocationRaw, opener?: HTMLElement) {
    const { path, query } = router.resolve(to)
    const month = chosenMonth(query.month ?? route.query.month)
    if (path === '/budget') {
      const [kind, id] = text(query.item)?.split(':') ?? []
      const form = query.copy ? 'copy' : budgetForm(text(query.add) ?? kind)
      if (!form) return false
      show({
        kind: 'budget', month, form, id: text(query.copy) ?? id,
        category: text(query.category), from: text(query.from), to: text(query.to),
      }, opener)
      return true
    }
    if (path !== '/admin' || !query.add || !['income', 'debts', 'assets'].includes(String(query.view))) return false
    const kind = query.view === 'income' ? 'cash-inflow' : query.view === 'debts' ? 'liability' : 'asset'
    show({ kind, month: route.path === '/admin' ? currentMonth() : month, category: text(query.category), person: text(query.person) }, opener)
    return true
  }
  function close() {
    const copying = action.value?.kind === 'budget' && action.value.form === 'copy'
    action.value = undefined
    const opener = trigger
    trigger = undefined
    void nextTick(() => {
      if (opener?.isConnected && opener !== document.body) opener.focus({ preventScroll: true })
      else if (copying) focusPlan()
      else focusMonth()
    })
  }
  watch(() => route.path, () => { action.value = undefined; trigger = undefined })
  const service = { action, open, show, close }
  provide(key, service)
  return service
}

export function useActionDialog() {
  return inject(key)!
}
