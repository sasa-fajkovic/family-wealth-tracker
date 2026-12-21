import assert from 'node:assert/strict'
import test from 'node:test'
import { planRows, previousAmounts } from '../src/utils/budgetPlan.ts'

function payment(rule, month, cents = 100, changes = {}) {
  const id = 'rule:' + rule + ':' + month
  return { id, plan_id: id, month, source_id: rule, source: 'rule', scheduled_month: month, amount_cents: cents, ...changes }
}

test('amounts follow recurring sources and pocket IDs even when names change, including zero', () => {
  const before = {
    occurrences: [
      payment('a', '2026-12', 0, { label: 'Old name', source: 'override' }),
      payment('b', '2026-12', 1250),
      payment('c', '2026-12', 120, { scheduled_month: '2026-11' }),
      payment('d', '2026-12', 150, { source: 'one-off' }),
      payment('e', '2026-12'),
    ],
    pockets: [{ id: 'travel', target_cents: 0 }, { id: 'bills', target_cents: 500 }],
  }
  const rows = [
    payment('a', '2027-01', 100, { label: 'New name' }),
    payment('b', '2027-01'), payment('c', '2027-01'), payment('d', '2027-01'),
    payment('e', '2027-01', 100, { scheduled_month: '2027-02' }),
    payment('f', '2027-01', 100, { label: 'Old name' }),
  ]
  const amounts = previousAmounts(before, rows, [{ id: 'travel' }, { id: 'new' }])
  assert.deepEqual([...amounts], [['rule:a:2027-01', 0], ['rule:b:2027-01', 1250], ['travel', 0]])
})

test('a receipt changes spendable income without becoming the next monthly expectation', () => {
  for (const received of [0, 515000]) {
    const link = { kind: 'income', expected_cents: 500000, received_cents: received }
    const before = { occurrences: [payment('salary', '2027-01', received, { link })], pockets: [] }
    const next = payment('salary', '2027-02', 500000)
    assert.equal(previousAmounts(before, [next], []).get(next.id), 500000)
  }
})

test('a change in the number of weekly payments compares like-for-like per payment', () => {
  function weekly(month, count, amount) {
    return { occurrences: Array.from({ length: count }, (_, i) => payment('class', month, amount, { id: 'class-' + i })), pockets: [] }
  }
  const before = weekly('2027-03', 5, 800)
  const { rows, weeklyCounts } = planRows(weekly('2027-04', 4, 750))
  assert.equal(rows.length, 1)
  assert.equal(weeklyCounts.get(rows[0].id), 4)
  assert.equal(previousAmounts(before, rows, []).get(rows[0].id), 800)
})
