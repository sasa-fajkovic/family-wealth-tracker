import assert from 'node:assert/strict'
import test from 'node:test'
import { formatAxisValue } from '../src/utils/formatters.ts'

test('nearby balances keep their own labels at each scale', () => {
  for (const [base, step] of [[1_300_000, 50_000], [1_305_000, 25], [2_000, 0.01], [0, 0.1], [-530_020, -5]]) {
    const labels = Array.from({ length: 6 }, (_, index) => formatAxisValue(base + index * step, step))
    assert.equal(new Set(labels).size, 6)
  }
})

test('chart labels keep useful precision and suppress floating point noise near zero', () => {
  assert.equal(formatAxisValue(1_350_000, 50_000), '1.35M')
  assert.equal(formatAxisValue(12_500, 2_500), '12.5K')
  assert.equal(formatAxisValue(0.1 + 0.2, 0.1), '0.3')
  assert.equal(formatAxisValue(-1e-14, 0.1), '0')
})
