export function moveBetweenAmounts(event: KeyboardEvent) {
  const field = event.target
  if (event.isComposing || !(field instanceof HTMLInputElement) || !field.closest('.amount-cell')) return
  const back = event.key === 'ArrowUp' || (event.key === 'Enter' && event.shiftKey)
  if (!back && !['Enter', 'ArrowDown'].includes(event.key) && (event.key !== 'Tab' || event.shiftKey)) return
  const fields = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLInputElement>('.amount-cell input')]
  const next = fields[fields.indexOf(field) + (back ? -1 : 1)]
  if (!next && event.key === 'Tab') return
  event.preventDefault()
  if (next) next.focus()
  else if (event.key === 'Enter') field.blur()
}
