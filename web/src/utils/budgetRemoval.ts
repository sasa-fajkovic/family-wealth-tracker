import type { DangerPrompt } from '../composables/useDangerConfirm'
import { monthName } from './budget'

export function budgetRemoval(action: 'skip' | 'end' | 'remove', label: string, month: string): DangerPrompt {
  const period = monthName(month)
  if (action === 'end') return {
    title: `End “${label}”?`,
    message: `Stop payments from ${period} onward. Earlier months will stay unchanged.`,
    action: 'Confirm end',
  }
  if (action === 'skip') return {
    title: `Skip “${label}”?`,
    message: `Remove the payments scheduled for ${period} only. The rest of the schedule will stay unchanged.`,
    action: 'Confirm skip',
  }
  return {
    title: `Remove “${label}”?`,
    message: `This will permanently delete the one-off item from ${period}.`,
    action: 'Confirm removal',
  }
}
