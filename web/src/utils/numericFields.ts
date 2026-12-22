import { tr } from '../i18n'
import { parseAmount } from './format'

function numericField(target: EventTarget | null) {
  if (!(target instanceof HTMLInputElement) || target.closest('.p-inputnumber')) return
  if (target.type === 'number' || target.inputMode === 'decimal' || target.inputMode === 'numeric') return target
}

function allowed(input: HTMLInputElement, text: string) {
  const minus = input.min === '' || Number(input.min) < 0
  if (input.inputMode === 'numeric') return /^\d*$/.test(text)
  if (input.inputMode === 'decimal' && /^[-−]?\d{1,3}(?:\.\d{3})+,\d{0,2}$/.test(text)) {
    return minus || !/^[-−]/.test(text)
  }
  return (minus ? /^[-−]?\d*(?:[.,]\d*)?$/ : /^\d*(?:[.,]\d*)?$/).test(text)
}

export function installNumericFields(root: Document) {
  root.addEventListener('beforeinput', event => {
    const field = numericField(event.target)
    if (!field || !event.data || event.isComposing || !event.inputType.startsWith('insert')) return
    const next = field.selectionStart === null ? event.data
      : field.value.slice(0, field.selectionStart) + event.data + field.value.slice(field.selectionEnd!)
    if (!allowed(field, next)) event.preventDefault()
  }, true)
  root.addEventListener('paste', event => {
    const field = numericField(event.target)
    if (!field || !event.clipboardData) return
    const text = event.clipboardData.getData('text')
    if (!allowed(field, text)) event.preventDefault()
  }, true)
  root.addEventListener('input', event => {
    const field = numericField(event.target)
    if (!field || field.type === 'number') return
    if (!allowed(field, field.value)) field.value = ''
    if (field.value.includes(',')) field.value = field.value.replace(/\./g, '')
    field.setCustomValidity(Number.isNaN(parseAmount(field.value)) ? tr('invalidMoney') : '')
  }, true)
}
