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
    const skip = { label: tr('skipOnly', { month }), removed: { ...!income && { skip: true as const }, note: tr('nameSkippedIn', { name, month }) } }
    const others: { label: string; removed: Removed }[] = [
      ...listed ? [{ label: tr('keepThenStop', { month }), removed: { repeat: { every: 0 as const }, later: true as const, note: tr('nameEndsAfter', { name, month }) } }] : [],
      ...income && (!listed || (monthly && !continued)) ? [] : [skip],
    ]
    const answer = await confirm({
      title: tr('stopName', { name }),
      message: [
        monthly ? tr('monthlyKeepsEarlier') : tr(listed ? 'dueThenEvery' : 'nextDueThenEvery', { month, every: everyText(every) }), !monthly && pocket && tr('pocketShareStays', { name: pocket }),
        earlier && tr('alsoChangesEarlier', { month: monthName(earlier) }), income && listed && tr('removeIncomeDetails'),
      ].filter(Boolean).join(' '),
      action: tr('stopFrom', { month }), others: others.map(({ label }) => label),
    })
    if (typeof answer === 'number') return others[answer].removed
    return answer && { later: true, note: tr('nameRemovedFrom', { name, month }) }
  }
}
