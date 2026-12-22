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
  earlier?: string
  pocket?: string
}
export type Removed = LineScope & { note: string }

export function useRemoval() {
  const confirm = useDangerConfirm()
  return async ({ name, month: key, listed, income, every = 1, earlier, pocket }: Removal): Promise<Removed | false> => {
    const month = monthName(key)
    if (every < 2) {
      const sure = !income || await confirm({ title: tr('removeNameFromMonth', { name, month }), message: tr('removeIncomeDetails'), action: tr('remove') })
      return !!sure && { note: tr('nameRemoved', { name }) }
    }
    const answer = await confirm({
      title: tr('stopName', { name }),
      message: [
        tr(listed ? 'dueThenEvery' : 'nextDueThenEvery', { month, every: everyText(every) }), pocket && tr('pocketShareStays', { name: pocket }),
        earlier && tr('alsoChangesEarlier', { month: monthName(earlier) }), income && listed && tr('removeIncomeDetails'),
      ].filter(Boolean).join(' '),
      action: tr('removeAndLater', { month }), others: listed ? [tr('keepThenStop', { month }), tr('skipOnly', { month })] : [],
    })
    if (answer === 0) return { repeat: { every: 0 }, later: true, note: tr('nameEndsAfter', { name, month }) }
    if (answer === 1) return { note: tr('nameSkippedIn', { name, month }) }
    return answer === true && { later: true, note: tr('nameRemovedFrom', { name, month }) }
  }
}
