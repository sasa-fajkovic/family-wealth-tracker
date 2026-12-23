import assert from 'node:assert/strict'
import test from 'node:test'
import { readableInk, relativeLuminance } from '../src/utils/color.ts'
import { itemColor } from '../src/utils/itemColor.ts'

test('an icon stays readable on any chosen color', () => {
  const contrast = (a, b) => {
    const [high, low] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x)
    return (high + .05) / (low + .05)
  }
  const steps = ['00', '33', '66', '99', 'cc', 'ff']
  for (const r of steps) for (const g of steps) for (const b of steps) {
    const color = '#' + r + g + b
    assert.ok(contrast(color, readableInk(color)) >= 3, color)
  }
  assert.equal(readableInk('#FEF9C3'), '#111827')
  assert.equal(readableInk('#111827'), '#ffffff')
})

test('an item keeps its own color and otherwise takes the one of its category', () => {
  const savings = { color: '#35736c' }
  assert.equal(itemColor({ icon_color: '#f97316' }, savings), '#f97316')
  assert.equal(itemColor({ icon_color: null }, savings), '#35736c')
  assert.equal(itemColor({}, savings), '#35736c')
  assert.equal(itemColor(undefined, undefined), undefined)
})
