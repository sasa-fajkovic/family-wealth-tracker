import { tr } from '../i18n'
import { monthName } from '../utils/budget'
import { useDangerConfirm } from './useDangerConfirm'

interface Removal {
  name: string
  month: string
  listed?: boolean
  income?: boolean
  repeats?: boolean
  earlier?: string
}

export function useRemoval() {
  const confirm = useDangerConfirm()
  return async ({ name, month: key, listed, income, repeats, earlier }: Removal): Promise<{ later?: true } | false> => {
    const month = monthName(key)
    const details = income && listed ? tr('removeIncomeDetails') : ''
    if (!repeats) return (!income || await confirm({ title: tr('removeNameFromMonth', { name, month }), message: details, action: tr('remove') })) && {}
    const also = earlier ? tr('alsoChangesEarlier', { month: monthName(earlier) }) : ''
    const answer = await confirm({
      title: tr('removeName', { name }), message: [tr('stopRepeatingDetails', { month }), also, details].filter(Boolean).join(' '),
      action: tr('stopRepeating'), other: listed ? tr('onlyMonth', { month }) : undefined,
    })
    return answer === 'other' ? {} : answer && { later: true }
  }
}
