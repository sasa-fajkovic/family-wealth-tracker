import { hasKeyboard } from './keyboard'

export function focusMonth() {
  const triggers = document.querySelectorAll<HTMLElement>('[data-month-trigger], .months [aria-current]')
  ;[...triggers].find(trigger => trigger.checkVisibility())?.focus({ preventScroll: true })
}

export function focusPlan() {
  const amount = hasKeyboard() && document.querySelector<HTMLElement>('.amount-cell input')
  if (amount) amount.focus()
  else focusMonth()
}

export function moveBetweenAmounts(event: KeyboardEvent) {
  const field = event.target
  if (event.isComposing || !(field instanceof HTMLInputElement) || !field.closest('.amount-cell, .entry-cell')) return
  const back = event.key === 'ArrowUp' || (event.key === 'Enter' && event.shiftKey)
  if (!back && !['Enter', 'ArrowDown'].includes(event.key) && (event.key !== 'Tab' || event.shiftKey)) return
  const fields = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLInputElement>(':is(.amount-cell, .entry-cell) input:enabled')]
  const next = fields[fields.indexOf(field) + (back ? -1 : 1)]
  if (!next && event.key === 'Tab') return
  event.preventDefault()
  if (next) {
    next.focus({ preventScroll: true })
    next.closest('li, article')?.scrollIntoView({ block: 'nearest' })
  }
  else if (event.key === 'Enter') field.blur()
}
