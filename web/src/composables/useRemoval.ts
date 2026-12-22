import { tr } from '../i18n'
import { monthName } from '../utils/budget'
import { useDangerConfirm } from './useDangerConfirm'

interface Removal {
  name: string
  month: string
  listed?: boolean
  income?: boolean
  repeats?: boolean
}

export function useRemoval() {
  const confirm = useDangerConfirm()
  return async ({ name, month: key, listed, income, repeats }: Removal): Promise<{ later?: true } | false> => {
    const month = monthName(key)
    const details = income && listed ? tr('removeIncomeDetails') : ''
    if (!repeats) return (!income || await confirm({ title: tr('removeNameFromMonth', { name, month }), message: details, action: tr('remove') })) && {}
    const answer = await confirm({
      title: tr('removeName', { name }), message: `${tr('stopRepeatingDetails', { month })} ${details}`.trim(),
      action: tr('stopRepeating'), other: listed ? tr('onlyMonth', { month }) : undefined,
    })
    return answer === 'other' ? {} : answer && { later: true }
  }
}
