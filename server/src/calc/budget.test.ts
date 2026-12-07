import { test } from 'node:test'
import assert from 'node:assert/strict'
import { budgetMonth } from './budget.js'
import { budgetSchema } from '../models/budget.js'
import type { Budget, BudgetTerms } from '../models/budget.js'

const salary: BudgetTerms = { label: 'Salary', category: 'Work', bucket: 'income', amount_cents: 300000 }
const fee: BudgetTerms = { label: 'Membership', category: 'Leisure', bucket: 'fixed', amount_cents: 1000 }
const due = { day: 31, confidence: 'estimated' } as const
const plan: Budget = {
  rules: [
    { id: 'salary', frequency: 'monthly', revisions: [{ effective_from: '2024-01', ...salary }], exceptions: [] },
    { id: 'fee', frequency: 'monthly', end_from: '2025-04', revisions: [
      { effective_from: '2024-01', ...fee, due },
      { effective_from: '2024-04', ...fee, amount_cents: 1200, due },
    ], exceptions: [] },
  ],
  one_offs: [],
}

test('income persists and price changes apply from their effective month until ended', () => {
  for (const [month, expense, date] of [
    ['2024-01', 1000, '2024-01-31'], ['2024-02', 1000, '2024-02-29'],
    ['2024-03', 1000, '2024-03-31'], ['2024-04', 1200, '2024-04-30'],
    ['2025-02', 1200, '2025-02-28'],
  ] as const) {
    const { occurrences, totals } = budgetMonth(plan, month)
    assert.deepEqual(totals, { income_cents: 300000, fixed_cents: expense, flexible_cents: 0, remaining_cents: 300000 - expense })
    assert.deepEqual(occurrences.map(row => [row.date, row.confidence]), [[date, 'estimated'], [null, null]])
  }
  assert.equal(budgetMonth(plan, '2025-04').occurrences.length, 1)
  assert.deepEqual(budgetMonth(plan, '2023-12').occurrences, [])
})

test('skip, edit one occurrence, move across months and end using scheduled identities', () => {
  const budget = structuredClone(plan)
  const rule = budget.rules[1]
  rule.exceptions = [
    { month: '2024-01', skip: true },
    { month: '2024-02', amount_cents: 0, timing: { month: '2024-03', due: { day: 1, confidence: 'known' } } },
    { month: '2024-03', timing: { month: '2024-03' } },
    { month: '2024-04', amount_cents: 500, timing: { month: '2024-06' } },
  ]
  rule.end_from = '2024-05'
  for (const month of ['2024-01', '2024-02', '2024-04', '2024-05']) {
    assert.equal(budgetMonth(budget, month).occurrences.length, 1)
  }
  const march = budgetMonth(budget, '2024-03').occurrences.filter(row => row.bucket === 'fixed')
  assert.deepEqual(march.map(row => [row.id, row.amount_cents, row.date, row.source]), [
    ['rule:fee:2024-02', 0, '2024-03-01', 'override'], ['rule:fee:2024-03', 1000, null, 'override'],
  ])
  const june = budgetMonth(budget, '2024-06')
  assert.equal(june.totals.fixed_cents, 500)
  assert.ok(june.occurrences.some(row => row.id === 'rule:fee:2024-04'))
})

test('quarterly and yearly cadence stay anchored across revisions, with one-offs counted once', () => {
  const budget = structuredClone(plan)
  budget.rules[0].frequency = 'quarterly'
  budget.rules[0].revisions.push({ effective_from: '2024-02', ...salary, amount_cents: 320000 })
  budget.rules[1].frequency = 'yearly'
  budget.one_offs.push({ id: 'trip', ...fee, bucket: 'flexible', timing: { month: '2024-04' }, amount_cents: 325000 })
  assert.equal(budgetMonth(budget, '2024-01').occurrences.length, 2)
  assert.equal(budgetMonth(budget, '2024-02').occurrences.length, 0)
  const april = budgetMonth(budget, '2024-04')
  assert.deepEqual(april.totals, { income_cents: 320000, fixed_cents: 0, flexible_cents: 325000, remaining_cents: -5000 })
  assert.equal(april.occurrences.find(row => row.source === 'one-off')?.id, 'one-off:trip')
  assert.equal(budgetMonth(budget, '2025-01').totals.fixed_cents, 1200)
})

test('reject invalid civil dates, duplicate identities, unordered revisions and edits outside cadence', () => {
  const rule = plan.rules[1]
  const invalidRules = [
    { ...rule, revisions: [...rule.revisions].reverse() },
    { ...rule, frequency: 'quarterly', exceptions: [{ month: '2024-02', skip: true }] },
    { ...rule, exceptions: [{ month: '2024-01', skip: true }, { month: '2024-01', amount_cents: 0 }] },
    { ...rule, exceptions: [{ month: '2024-01', timing: { month: '2025-02', due: { day: 29, confidence: 'known' } } }] },
    { ...rule, exceptions: [{ month: '2024-00', skip: true }] },
    { ...rule, exceptions: [{ month: '2024-01', skip: true, amount_cents: 0 }] },
    { ...rule, revisions: [{ ...rule.revisions[0], amount_cents: 0.1 }] },
  ]
  for (const invalid of invalidRules) assert.equal(budgetSchema.safeParse({ ...plan, rules: [invalid] }).success, false)
  assert.equal(budgetSchema.safeParse({ ...plan, rules: [rule, rule] }).success, false)
  assert.equal(budgetSchema.safeParse(plan).success, true)
})

test('reject plans whose potential monthly totals exceed safe integer cents', () => {
  const large = structuredClone(plan)
  large.rules[0].revisions[0].amount_cents = Number.MAX_SAFE_INTEGER
  assert.equal(budgetSchema.safeParse(large).success, false)
  large.rules.pop()
  assert.equal(budgetSchema.safeParse(large).success, true)
  large.rules[0].exceptions = [{ month: '2024-01', timing: { month: '2024-03' } }]
  assert.equal(budgetSchema.safeParse(large).success, false)
})
