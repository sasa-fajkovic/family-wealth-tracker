import { shallowRef } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { tr } from '../i18n'
import { monthName } from '../utils/budget'
import type { LineKey, LineScope } from '../utils/budgetAmounts'
import { endLabel, everyText, type Interval } from '../utils/repeats'
import { chosenMonth } from './chosenMonth'
import { useDangerConfirm } from './useDangerConfirm'

interface Removal {
  name: string
  month: string
  listed?: boolean
  income?: boolean
  every?: Interval
  running?: boolean
  continued?: boolean
  earlier?: string
  pocket?: string
  next?: string
}
export type Removed = { scope: LineScope; label: string; note: string }

export const planRemoval = shallowRef<{ key: LineKey; month: string; removed: Removed }>()

export function useRemoval() {
  const confirm = useDangerConfirm()
  return async ({ name, month: key, listed, income, every = 1, running, continued, earlier, pocket, next }: Removal): Promise<Removed | false> => {
    const month = monthName(key)
    const monthly = every === 1 && !!running
    if (every < 2 && !monthly) return { scope: {}, label: tr('lineRemoved'), note: tr('nameRemoved', { name }) }
    const skip: Removed = { scope: income ? {} : { skip: true }, label: tr('skippedThisMonth'), note: tr('nameSkippedIn', { name, month }) }
    const end: Removed = { scope: { repeat: { every: 0 }, later: true }, label: endLabel(key), note: tr('nameEndsAfter', { name, month }) }
    const others = next ? [] : [
      ...listed ? [{ action: tr('keepThenStop', { month }), removed: end }] : [],
      ...income && (!listed || (monthly && !continued)) ? [] : [{ action: tr('skipOnly', { month }), removed: skip }],
    ]
    const answer = await confirm({
      title: tr('stopName', { name }),
      message: [
        monthly ? tr('monthlyKeepsEarlier') : tr(listed ? 'dueThenEvery' : 'nextDueThenEvery', { month: next ? monthName(next) : month, every: everyText(every) }), !monthly && pocket && tr('pocketShareStays', { name: pocket }),
        earlier && tr('alsoChangesEarlier', { month: monthName(earlier) }), income && listed && tr('removeIncomeDetails'),
      ].filter(Boolean).join(' '),
      action: tr('stopFrom', { month }), others: others.map(({ action }) => action),
    })
    if (typeof answer === 'number') return others[answer].removed
    return answer && { scope: { later: true }, label: tr('lineRemovedFrom', { month }), note: tr('nameRemovedFrom', { name, month }) }
  }
}

export function usePlanRemoval(close: () => void) {
  const route = useRoute()
  const router = useRouter()
  return async (key: LineKey, month: string, removed: Removed): Promise<false> => {
    close()
    planRemoval.value = { key, month, removed }
    const shown = route.path === '/budget' && chosenMonth(route.query.month) === month
    if (!shown && await router.push({ path: '/budget', query: { month } })) planRemoval.value = undefined
    return false
  }
}
