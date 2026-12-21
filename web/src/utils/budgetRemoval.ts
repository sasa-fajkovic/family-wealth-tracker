import { tr } from '../i18n'
import type { DangerPrompt } from '../composables/useDangerConfirm'
import { monthName } from './budget'

export function budgetRemoval(action: 'skip' | 'end' | 'remove', label: string, month: string): DangerPrompt {
  const period = monthName(month)
  if (action === 'end') return {
    title: tr('endPaymentNamed', { label }),
    message: tr('stopPaymentsOn', { period }),
    action: tr('confirmEnd'),
  }
  if (action === 'skip') return {
    title: tr('skipPaymentNamed', { label }),
    message: tr('skipPaymentsOn', { period }),
    action: tr('confirmSkip'),
  }
  return {
    title: tr('removePaymentNamed', { label }),
    message: tr('removePaymentsOn', { period }),
    action: tr('confirmRemoval'),
  }
}
