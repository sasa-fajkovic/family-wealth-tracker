import { test } from 'node:test'
import assert from 'node:assert/strict'
import { budgetOverview, recentPlan } from './budgetOverview.js'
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

test('pocket targets reserve income without inventing spending or deposits', () => {
  const budget: Budget = {
    rules: [{ id: 'pay', frequency: 'monthly', revisions: [{ ...salary, effective_from: '2026-12' }], exceptions: [] }],
    one_offs: [],
    pockets: [{
      id: 'travel', name: 'Travel',
      targets: [{ month: '2026-12', amount_cents: 5000 }, { month: '2027-03', amount_cents: 7000 }],
      overrides: [{ month: '2027-01', amount_cents: 0 }],
      movements: [
        { id: 'first', date: '2026-12-31', amount_cents: 6000, note: 'Opening' },
        { id: 'rail', date: '2027-01-03', amount_cents: -4000, note: 'Rail' },
        { id: 'more', date: '2027-02-01', amount_cents: 3000, note: '' },
      ],
    }],
  }
  assert.ok(budgetSchema.safeParse(budget).success)
  assert.deepEqual(budgetMonth(budget, '2026-11').pockets, [])
  const jan = budgetMonth(budget, '2027-01')
  assert.equal(jan.occurrences.length, 1)
  assert.equal(jan.unallocated_cents, 300000)
  assert.deepEqual(jan.pockets[0], { id: 'travel', name: 'Travel', target_cents: 0, usual_cents: 5000,
    opening_cents: 6000, deposits_cents: 0, withdrawals_cents: 4000, balance_cents: 2000 })
  const feb = budgetMonth(budget, '2027-02')
  assert.equal(feb.pockets[0].balance_cents, 5000)
  assert.equal(feb.totals.remaining_cents, 300000)
  assert.equal(feb.unallocated_cents, 295000)
  assert.equal(budgetMonth(budget, '2027-03').unallocated_cents, 293000)
  const pocket = budget.pockets![0]
  for (const fields of [
    { overrides: [...pocket.overrides, ...pocket.overrides] },
    { targets: [...pocket.targets].reverse() },
    { targets: [{ month: '2026-12', amount_cents: Number.MAX_SAFE_INTEGER }] },
    { movements: [{ ...pocket.movements[0], date: '2027-02-29' }] },
    { movements: [{ ...pocket.movements[0], date: '2026-11-30' }] },
    { movements: [{ ...pocket.movements[0], amount_cents: Number.MAX_SAFE_INTEGER }, pocket.movements[1]] },
  ]) assert.equal(budgetSchema.safeParse({ ...budget, pockets: [{ ...pocket, ...fields }] }).success, false)
})

test('pocket archives stop allocations across years and keep movements and balances through restoration', () => {
  const pocket = {
    id: 'travel', name: 'Travel',
    targets: [{ month: '2026-11', amount_cents: 5000 }, { month: '2027-01', amount_cents: 7000 }],
    overrides: [{ month: '2026-12', amount_cents: 2000 }, { month: '2027-02', amount_cents: 5500 }],
    movements: [
      { id: 'train', date: '2026-11-30', amount_cents: 12000, note: '' },
      { id: 'fee', date: '2027-01-03', amount_cents: -3000, note: '' },
    ],
    archives: [{ from: '2026-12', until: '2027-02' }, { from: '2027-04' }],
  }
  const budget = budgetSchema.parse({ ...plan, pockets: [pocket] })
  for (const [month, target] of [['2026-11', 5000], ['2027-02', 5500], ['2027-03', 7000]] as const) {
    const active = budgetMonth(budget, month)
    assert.equal(active.pockets[0].target_cents, target)
    assert.deepEqual(active.archived_pockets, [])
    assert.equal(active.unallocated_cents, active.totals.remaining_cents - target)
  }
  for (const month of ['2026-12', '2027-01', '2027-04', '2028-04']) {
    const inactive = budgetMonth(budget, month)
    assert.deepEqual(inactive.pockets, [])
    assert.equal(inactive.archived_pockets[0].target_cents, 0)
    assert.equal(inactive.archived_pockets[0].archived_from, month < '2027-02' ? '2026-12' : '2027-04')
    assert.equal(inactive.unallocated_cents, inactive.totals.remaining_cents)
  }
  assert.equal(budgetMonth(budget, '2027-01').archived_pockets[0].balance_cents, 9000)
  assert.equal(budgetMonth(budget, '2027-02').pockets[0].opening_cents, 9000)
  for (const archives of [
    [{ from: '2026-10' }], [{ from: '2027-13' }], [{ from: '2026-12', until: '2026-12' }],
    [{ from: '2026-11' }, { from: '2027-03' }], [{ from: '2026-11', until: '2027-02' }, { from: '2027-01' }],
    [{ from: '2026-12', until: '2027-01' }, { from: '2027-01' }],
  ]) assert.equal(budgetSchema.safeParse({ ...plan, pockets: [{ ...pocket, archives }] }).success, false)
  assert.equal(budgetMonth({ ...plan, pockets: [{ ...pocket, archives: [{ from: '2026-11' }] }] }, '2026-11').pockets.length, 0)
})

const weekly: Budget['rules'][number] = {
  id: 'class', frequency: 'weekly', first_date: '2026-12-18',
  revisions: [{ effective_from: '2026-12', ...fee }, { effective_from: '2027-03', ...fee, amount_cents: 1500 }],
  exceptions: [{ month: '2027-02', amount_cents: 700 }, { month: '2027-04', skip: true }],
  end_from: '2027-06',
}

test('weekly costs start on a real date and repeat every seven days through year and revision boundaries', () => {
  const budget = budgetSchema.parse({ rules: [weekly], one_offs: [] })
  const month = (m: string) => budgetMonth(budget, m)
  assert.equal(month('2026-11').occurrences.length, 0)
  assert.deepEqual(month('2026-12').occurrences.map(o => o.date), ['2026-12-18', '2026-12-25'])
  const jan = month('2027-01')
  assert.deepEqual(jan.occurrences.map(o => o.id), ['01', '08', '15', '22', '29'].map(day => 'rule:class:2027-01-' + day))
  assert.ok(jan.occurrences.every(o => o.confidence === 'known' && o.amount_cents === 1000 && o.scheduled_month === '2027-01'))
  assert.ok(jan.occurrences.every(o => o.source_id === 'class' && o.plan_id === 'rule:class:2027-01'))
  assert.equal(jan.totals.fixed_cents, 5000)
  assert.equal(jan.unallocated_cents, -5000)
  const feb = month('2027-02')
  assert.ok(feb.occurrences.every(o => o.source === 'override' && o.amount_cents === 700))
  assert.equal(feb.totals.fixed_cents, 2800)
  assert.deepEqual(month('2027-03').occurrences.map(o => o.date), ['2027-03-05', '2027-03-12', '2027-03-19', '2027-03-26'])
  assert.equal(month('2027-03').totals.fixed_cents, 6000)
  assert.equal(month('2027-04').occurrences.length, 0)
  assert.equal(month('2027-05').totals.fixed_cents, 6000)
  assert.equal(month('2027-06').occurrences.length, 0)
})

test('weekly dates include leap day and respect the five-payment safe cents limit', () => {
  const rule = { ...weekly, first_date: '2024-01-25', revisions: [{ effective_from: '2024-01', ...salary }] }
  const feb = budgetMonth({ rules: [rule], one_offs: [] }, '2024-02')
  assert.equal(feb.occurrences.at(-1)?.date, '2024-02-29')
  assert.equal(feb.totals.income_cents, 5 * salary.amount_cents)
  for (const change of [
    { first_date: undefined }, { first_date: '2024-01-32' }, { first_date: '2024-02-01' }, { frequency: 'monthly' },
    { revisions: [{ ...rule.revisions[0], due }] },
    { exceptions: [{ month: '2024-02', timing: { month: '2024-03' } }] },
    { exceptions: [{ month: '2024-02', amount_cents: Math.floor(Number.MAX_SAFE_INTEGER / 4) }] },
  ]) assert.equal(budgetSchema.safeParse({ rules: [{ ...rule, ...change }], one_offs: [] }).success, false)
})

test('overview uses the same dates, costs, overrides and targets without spending pocket balances', () => {
  const example = budgetSchema.parse({
    ...plan,
    one_offs: [
      { id: 'guest', ...fee, timing: { month: '2024-04' }, bucket: 'flexible' },
      { id: 'gift', ...salary, timing: { month: '2024-04' } },
    ],
    pockets: [{ id: 'trip', name: 'Holiday', targets: [{ month: '2024-01', amount_cents: 50000 }],
      overrides: [{ month: '2024-04', amount_cents: 0 }], movements: [{ id: 'deposit', date: '2024-01-03', amount_cents: 600, note: 'Gift' }] }],
  })
  const { history, month, following } = budgetOverview(example, '2024-04')
  assert.equal(history[0].month, '2023-05')
  assert.equal(history[0].has_plan, false)
  assert.equal(history.at(-1)?.has_plan, true)
  assert.equal(history.at(-2)?.unallocated_cents, 249000)
  assert.deepEqual(history.at(-1)?.categories, [{ category: 'Leisure', amount_cents: 2200 }])
  for (const point of history) {
    const full = budgetMonth(example, point.month)
    assert.deepEqual(point.totals, full.totals)
    assert.equal(point.unallocated_cents, full.unallocated_cents)
  }
  assert.equal(month.unallocated_cents, 597800)
  assert.ok(!('balance_cents' in month.pockets[0]))
  assert.deepEqual(following.map(row => row.date), ['2024-05-31'])
  const once = month.occurrences.find(row => row.source_id === 'gift')
  assert.equal(once?.plan_id, 'one-off:gift')
})

test('overview keeps a zero plan distinct from no plan, including calendar boundaries', () => {
  const blank = { rules: [], one_offs: [{ id: 'gift', ...salary, amount_cents: 0, timing: { month: '0000-01' } }] }
  const first = budgetOverview(blank, '0000-01')
  assert.equal(first.history.length, 1)
  assert.equal(first.history[0].has_plan, true)
  assert.equal(first.history[0].unallocated_cents, 0)
  const last = budgetOverview(plan, '9999-12')
  assert.deepEqual(last.following, [])
  assert.equal(last.history[0].month, '9999-01')
})

test('copy suggests the latest populated month across gaps without inventing schedules', () => {
  const prior: Budget = {
    rules: [],
    one_offs: [{
      id: 'netflix', label: 'Netflix', bucket: 'fixed', category: 'Subscriptions', amount_cents: 1600,
      timing: { month: '2027-03' },
    }],
    pockets: [],
  }
  assert.equal(recentPlan(prior, '2027-03'), undefined)
  assert.equal(recentPlan(prior, '2027-04'), '2027-03')
  assert.equal(recentPlan(prior, '2028-03'), '2027-03')
  assert.equal(recentPlan(prior, '2028-04'), undefined)
  assert.equal(recentPlan(prior, '0000-01'), undefined)
  prior.pockets = [{
    id: 'bike', name: 'Bike', targets: [{ month: '2027-06', amount_cents: 5000 }], movements: [], overrides: [],
  }]
  assert.equal(recentPlan(prior, '2027-07'), '2027-06')
})
