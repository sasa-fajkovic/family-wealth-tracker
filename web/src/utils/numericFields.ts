import { tr } from '../i18n'
import { parseAmount } from './format'
import { pastedAmount, plainAmount } from './typedAmount'

function numericField(target: EventTarget | null) {
  if (!(target instanceof HTMLInputElement) || target.closest('.p-inputnumber')) return
  if (target.type === 'number' || target.inputMode === 'decimal' || target.inputMode === 'numeric') return target
}

function allowed(input: HTMLInputElement, text: string) {
  if (input.inputMode === 'numeric') return /^\d*$/.test(text)
  if (input.min !== '' && Number(input.min) >= 0 && /^[-−]/.test(text)) return false
  return (input.type === 'number' ? /^[-−]?\d*(?:[.,]\d*)?$/ : /^[-−+\d.,]*$/).test(text)
}

export function checkAmount(field?: HTMLInputElement | null) {
  field?.setCustomValidity(Number.isNaN(parseAmount(field.value)) ? tr('invalidMoney') : '')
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
    const plain = field.type === 'number' ? text : pastedAmount(text)
    if (plain === text && allowed(field, text)) return
    event.preventDefault()
    if (plain === text || !allowed(field, plain)) return
    field.setRangeText(plain, field.selectionStart!, field.selectionEnd!, 'end')
    field.dispatchEvent(new Event('input', { bubbles: true }))
  }, true)
  root.addEventListener('input', event => {
    const field = numericField(event.target)
    if (!field || field.type === 'number') return
    if (!allowed(field, field.value)) field.value = ''
    const plain = plainAmount(field.value)
    if (plain !== field.value) field.value = plain
    checkAmount(field)
  }, true)
}
