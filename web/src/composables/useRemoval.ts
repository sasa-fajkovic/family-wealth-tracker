import { tr } from '../i18n'
import { monthName } from '../utils/budget'
import type { LineScope } from '../utils/budgetAmounts'
import { everyText, type Interval } from '../utils/repeats'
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
}
export type Removed = LineScope & { note: string }

export function useRemoval() {
  const confirm = useDangerConfirm()
  return async ({ name, month: key, listed, income, every = 1, running, continued, earlier, pocket }: Removal): Promise<Removed | false> => {
    const month = monthName(key)
    const monthly = every === 1 && !!running
    if (every < 2 && !monthly) {
      const sure = !income || await confirm({ title: tr('removeNameFromMonth', { name, month }), message: tr('removeIncomeDetails'), action: tr('remove') })
      return !!sure && { note: tr('nameRemoved', { name }) }
    }
    const answer = await confirm({
      title: tr('stopName', { name }),
      message: [
        monthly ? tr('monthlyKeepsEarlier') : tr(listed ? 'dueThenEvery' : 'nextDueThenEvery', { month, every: everyText(every) }), !monthly && pocket && tr('pocketShareStays', { name: pocket }),
        earlier && tr('alsoChangesEarlier', { month: monthName(earlier) }), income && listed && tr('removeIncomeDetails'),
      ].filter(Boolean).join(' '),
      action: tr('stopFrom', { month }), others: listed ? [tr('keepThenStop', { month }), ...monthly && !continued ? [] : [tr('skipOnly', { month })]] : [],
    })
    if (answer === 0) return { repeat: { every: 0 }, later: true, note: tr('nameEndsAfter', { name, month }) }
    if (answer === 1) return { note: tr('nameSkippedIn', { name, month }) }
    return answer === true && { later: true, note: tr('nameRemovedFrom', { name, month }) }
  }
}
