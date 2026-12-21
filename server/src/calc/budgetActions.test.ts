import { test } from 'node:test'
import assert from 'node:assert/strict'
import { budgetSchema, type Budget } from '../models/budget.js'
import { budgetMonth } from './budget.js'
import { budgetOverview } from './budgetOverview.js'
import { resumeRule, setPocketAmount, setPocketArchive, setRuleEnd, stopRuleFrom } from '../shared/budgetSchedule.js'
import { applyMonthAction } from './budgetActions.js'

const pay = { label: 'Salary', category: 'Work', bucket: 'income', amount_cents: 400000 } as const
const bill = { label: 'Water', category: 'Home', bucket: 'fixed', amount_cents: 3200 } as const
const due = { day: 31, confidence: 'known' } as const
const plan: Budget = {
  rules: [
    { id: 'pay', frequency: 'monthly', revisions: [{ effective_from: '2027-01', ...pay, due }], exceptions: [] },
    { id: 'bill', frequency: 'monthly', revisions: [{ effective_from: '2027-01', ...bill }], exceptions: [] },
  ],
  one_offs: [{ id: 'coat', ...bill, label: 'Coat', timing: { month: '2027-01', due } }],
  pockets: [{ id: 'invest', name: 'Investing', targets: [{ month: '2027-01', amount_cents: 150000 }],
    overrides: [{ month: '2027-02', amount_cents: 175000 }],
    movements: [{ id: 'deposit', date: '2027-03-16', amount_cents: 125000, note: '' }] }],
}
const clear = (budget: Budget, month = '2027-03') => applyMonthAction(budget, { kind: 'clear', month })
const copy = (budget: Budget, month = '2027-03', carry = false, from = '2027-02') =>
  applyMonthAction(budget, { kind: 'copy', month, from, carry })

function stopped() {
  const budget = structuredClone(plan)
  for (const rule of budget.rules) rule.end_from = '2027-03'
  budget.pockets![0].archives = [{ from: '2027-03' }]
  return budget
}

function assertEmpty(budget: Budget, month: string) {
  const actual = budgetMonth(budget, month)
  assert.deepEqual(actual.pockets, [])
  assert.deepEqual(actual.occurrences, [])
  assert.equal(actual.unallocated_cents, 0)
}

test('item icons survive overrides and copying while category icons stay with the right section', () => {
  const budget = structuredClone(plan)
  budget.rules[0].icon = 'briefcase'
  budget.rules[1].icon = 'water'
  budget.rules[1].exceptions.push({ month: '2027-01', amount_cents: 5000 })
  budget.one_offs[0].icon = 'shirt'
  budget.category_icons = [{ section: 'income', name: 'Home', icon: 'bank' }, { section: 'costs', name: 'HOME', icon: 'key' }]
  const before = budgetOverview(budgetSchema.parse(budget), '2027-01')
  assert.deepEqual(before.history.at(-1)?.categories, [{ category: 'Home', amount_cents: 8200, icon: 'key' }])
  for (const carry of [true, false]) {
    const next = budgetSchema.parse(copy(budget, '2027-02', carry, '2027-01'))
    const month = budgetMonth(next, '2027-02')
    for (const { label, icon } of before.month.occurrences) {
      assert.equal(month.occurrences.find(item => item.label === label)?.icon, icon)
    }
    assert.equal(month.occurrences.find(item => item.label === 'Coat')?.icon, 'shirt')
    assert.equal(month.occurrences.find(item => item.label === 'Water')?.icon, 'water')
    assert.deepEqual(month.totals, before.month.totals)
    assert.deepEqual(next.category_icons, budget.category_icons)
    assert.deepEqual(budgetMonth(next, '2027-01').occurrences, before.month.occurrences)
    assertEmpty(clear(next), '2027-03')
  }
})

test('icon choices are optional, known IDs and unique per category and section', () => {
  assert.deepEqual(budgetSchema.parse(plan), plan)
  const category = { name: 'Home', section: 'costs', icon: 'house' }
  const invalid = [
    { rules: [{ ...plan.rules[0], icon: 'not-an-icon' }] },
    { one_offs: [{ ...plan.one_offs[0], icon: 'https://example.com/image' }] },
    { category_icons: [{ ...category, icon: '<svg/>' }] },
    { category_icons: [category, { ...category, name: ' home ', icon: 'key' }] },
    { category_icons: [{ ...category, section: 'unknown' }] },
  ]
  for (const change of invalid) assert.equal(budgetSchema.safeParse({ ...plan, ...change }).success, false)
})

test('clear affects only payments landing in the selected month and retains pocket activity', () => {
  const budget = structuredClone(plan)
  budget.rules[0].exceptions = [
    { month: '2027-02', timing: { month: '2027-03' } },
    { month: '2027-03', timing: { month: '2027-04' } },
  ]
  budget.rules[1].exceptions = [{ month: '2027-03', amount_cents: 2500 }]
  budget.one_offs.push({ id: 'shoe', ...bill, timing: { month: '2027-03' } })
  const original = structuredClone(budget)
  const result = clear(budget)
  assert.deepEqual(budget, original)
  assertEmpty(result, '2027-03')
  assert.deepEqual(result.pockets![0].movements, budget.pockets![0].movements)
  assert.equal(budgetMonth(result, '2027-03').archived_pockets[0].balance_cents, 125000)
  for (const month of ['2027-01', '2027-02', '2027-04', '2027-05']) {
    assert.deepEqual(budgetMonth(result, month), budgetMonth(budget, month))
  }
  assert.deepEqual(clear(result), result)
})

test('copy resumes ended rules once and keeps the original payment day across short months', () => {
  const budget = stopped()
  const single = copy(budget)
  const march = budgetMonth(single, '2027-03')
  assert.equal(march.occurrences.length, 2)
  assert.equal(march.occurrences[0].date, '2027-03-31')
  assert.equal(march.pockets[0].target_cents, 175000)
  assert.equal(march.pockets[0].deposits_cents, 125000)
  assertEmpty(single, '2027-04')
  assert.deepEqual(budgetMonth(single, '2027-02'), budgetMonth(budget, '2027-02'))
  const repeating = copy(budget, '2027-03', true)
  assert.equal(repeating.rules.length, 2)
  assert.deepEqual(copy(repeating, '2027-03', true), repeating)
  assert.equal(budgetMonth(repeating, '2027-05').occurrences.length, 2)
  assert.equal(budgetMonth(repeating, '2027-05').pockets[0].target_cents, 175000)
  const replaced = copy(clear(repeating), '2027-03', true)
  assert.deepEqual(budgetMonth(replaced, '2027-03'), budgetMonth(repeating, '2027-03'))
})

test('copies across gaps never fill intervening months, revive past moves or duplicate future schedules', () => {
  const budget = stopped()
  budget.rules[0].exceptions = [{ month: '2027-12', timing: { month: '2027-01' } }]
  const later = copy(budget, '2027-09', true)
  for (const m of ['2027-03', '2027-04', '2027-08']) assertEmpty(later, m)
  assert.deepEqual(budgetMonth(later, '2027-01'), budgetMonth(budget, '2027-01'))
  const earlier = copy(later, '2027-06')
  assertEmpty(earlier, '2027-05')
  assertEmpty(earlier, '2027-07')
  assert.deepEqual(earlier.rules[0].pauses, later.rules[0].pauses)
  assert.deepEqual(earlier.pockets![0].archives, later.pockets![0].archives)
  assert.equal(budgetMonth(earlier, '2027-06').occurrences.length, 2)
  const restored = copy(earlier, '2027-07', true)
  assert.equal(restored.rules.length, 2)
  for (const m of ['2027-06', '2027-07', '2027-08', '2027-09', '2027-10']) {
    assert.equal(budgetMonth(restored, m).occurrences.length, 2)
    assert.equal(budgetMonth(restored, m).pockets[0].target_cents, 175000)
  }
  assertEmpty(restored, '2027-05')
  assert.ok(!budgetSchema.safeParse({ ...restored, rules: [{ ...restored.rules[0], pauses: [{ from: '2027-01', until: '2026-03' }] }] }).success)
})

test('repeating a single-month copy with carry resumes the original rules and pockets', () => {
  for (const month of ['2027-03', '2027-04', '2027-08']) {
    const budget = stopped()
    const direct = copy(budget, month, true)
    const single = copy(budget, month)
    const repeated = copy(single, month, true)
    const afterClear = copy(clear(single, month), month, true)
    for (const date of ['2027-01', '2027-02', month, '2027-09', '2027-10']) {
      const expected = budgetMonth(direct, date)
      assert.deepEqual(budgetMonth(repeated, date), expected)
      assert.deepEqual(budgetMonth(afterClear, date), expected)
    }
  }
})

test('repeating a copy leaves an independently scheduled stop in the following month intact', () => {
  const budget = stopped()
  budget.rules[0].end_from = '2027-04'
  budget.pockets![0].archives = [{ from: '2027-04' }]
  const next = copy(copy(budget), '2027-03', true)
  const april = budgetMonth(next, '2027-04')
  assert.deepEqual(april.occurrences.map(o => o.source_id), ['bill'])
  assert.deepEqual(april.pockets, [])
})

test('clearing an active month before a planned stop keeps both stops when copying again', () => {
  const budget = stopped()
  budget.rules[0].end_from = '2027-04'
  budget.pockets![0].archives = [{ from: '2027-04' }]
  const empty = clear(budget)
  assertEmpty(empty, '2027-03')
  assert.deepEqual(empty.pockets![0].archives, budget.pockets![0].archives)
  const restored = copy(empty, '2027-03', true)
  assert.equal(budgetMonth(restored, '2027-03').occurrences.length, 2)
  assert.equal(budgetMonth(restored, '2027-03').pockets.length, 1)
  assert.deepEqual(budgetMonth(restored, '2027-04').occurrences.map(o => o.source_id), ['bill'])
  assert.deepEqual(budgetMonth(restored, '2027-04').pockets, [])
})

test('editing individual copied amounts can restart a schedule across a gap without changing earlier months', () => {
  const budget = copy(stopped(), '2027-06')
  const later = copy(budget, '2027-08')
  const rule = later.rules[0]
  const pocket = later.pockets![0]
  resumeRule(rule, '2027-08')
  rule.exceptions = rule.exceptions.filter(e => e.month !== '2027-08')
  setPocketAmount(pocket, { month: '2027-08', amount_cents: 8500 })
  const checked = budgetSchema.parse(later)
  for (const month of ['2027-01', '2027-02', '2027-03', '2027-06', '2027-07']) {
    assert.deepEqual(budgetMonth(checked, month), budgetMonth(budget, month))
  }
  const september = budgetMonth(checked, '2027-09')
  assert.deepEqual(september.occurrences.map(o => o.source_id), ['pay'])
  assert.equal(september.pockets[0].target_cents, 8500)
})

test('ending a single copy keeps earlier copies, does not fill the gap, and removes later copies', () => {
  const original = copy(copy(copy(stopped(), '2027-04'), '2027-06'), '2027-08')
  const budget = structuredClone(original)
  for (const rule of budget.rules) stopRuleFrom(rule, '2027-06')
  setPocketArchive(budget.pockets![0], '2027-06', true)
  const result = budgetSchema.parse(budget)
  for (const month of ['2027-02', '2027-03', '2027-04', '2027-05']) {
    assert.deepEqual(budgetMonth(result, month), budgetMonth(original, month))
  }
  for (const month of ['2027-06', '2027-07', '2027-08']) assertEmpty(result, month)
  setRuleEnd(result.rules[0])
  setPocketArchive(result.pockets![0], '2027-09', false)
  const september = budgetMonth(result, '2027-09')
  assert.equal(september.pockets.length, 1)
  assert.deepEqual(september.occurrences.map(o => o.source_id), ['pay'])
})

test('an active override respects cadence and cannot be combined with a skip', () => {
  const budget = stopped()
  const rule = budget.rules[0]
  rule.frequency = 'quarterly'
  for (const edit of [
    { month: '2027-03', active: true },
    { month: '2027-04', active: true, skip: true },
    { month: '2027-04', active: false },
  ]) assert.equal(budgetSchema.safeParse({ ...budget, rules: [{ ...rule, exceptions: [edit] }] }).success, false)
  rule.exceptions = [{ month: '2027-04', active: true }]
  assert.equal(budgetMonth(budgetSchema.parse(budget), '2027-04').occurrences.length, 1)
  for (const edit of [
    { month: '2027-04', skip: true, active: true },
    { month: '2027-04', skip: true, amount_cents: 10 },
    { month: '2027-04', amount_cents: 10, active: false },
  ]) assert.equal(budgetSchema.safeParse({ ...budget, pockets: [{ ...budget.pockets![0], overrides: [edit] }] }).success, false)
})

test('copy carries effective amounts on request and respects later amount changes', () => {
  const budget = structuredClone(plan)
  budget.rules[0].exceptions = [{ month: '2027-02', amount_cents: 425000 }]
  budget.rules[0].revisions.push({ effective_from: '2027-05', ...pay, amount_cents: 450000 })
  budget.pockets![0].targets.push({ month: '2027-05', amount_cents: 190000 })
  for (const carry of [false, true]) {
    const result = copy(budget, '2027-03', carry)
    assert.equal(budgetMonth(result, '2027-03').totals.income_cents, 425000)
    assert.equal(budgetMonth(result, '2027-04').totals.income_cents, carry ? 425000 : 400000)
    assert.equal(budgetMonth(result, '2027-04').pockets[0].target_cents, carry ? 175000 : 150000)
    for (const month of ['2027-02', '2027-05']) assert.deepEqual(budgetMonth(result, month), budgetMonth(budget, month))
  }
})

test('copy replaces existing one-offs, clamps their dates and leaves off-cycle bills as single payments', () => {
  const budget = structuredClone(plan)
  budget.rules[1].frequency = 'quarterly'
  budget.one_offs.push({ id: 'other', ...pay, timing: { month: '2027-02' } })
  const result = copy(budget, '2027-02', true, '2027-01')
  const rows = budgetMonth(result, '2027-02').occurrences
  assert.equal(rows.length, 3)
  assert.equal(rows.find(r => r.label === 'Coat')?.date, '2027-02-28')
  assert.equal(rows.find(r => r.label === 'Water')?.source, 'one-off')
  assert.deepEqual(budgetMonth(result, '2027-03'), budgetMonth(budget, '2027-03'))
  assert.deepEqual(budgetMonth(result, '2027-04'), budgetMonth(budget, '2027-04'))
})

test('only selected payments and pockets are copied or resumed with no effect on earlier months', () => {
  const budget = stopped()
  budget.rules.push({ id: 'week', frequency: 'weekly', first_date: '2027-01-11', end_from: '2027-03',
    revisions: [{ effective_from: '2027-01', ...bill, label: 'Weekly' }], exceptions: [] })
  const action = { kind: 'copy', from: '2027-01', month: '2027-03', carry: true } as const
  const selected = ['rule:week:2027-01', 'one-off:coat', 'pocket:invest']
  const result = applyMonthAction(budget, { ...action, selected })
  const march = budgetMonth(result, action.month)
  assert.deepEqual(march.occurrences.map(o => o.label), [...Array(5).fill('Weekly'), 'Coat'])
  assert.equal(march.pockets[0].target_cents, 150000)
  const april = budgetMonth(result, '2027-04')
  assert.deepEqual(april.occurrences.map(o => o.label), Array(4).fill('Weekly'))
  assert.equal(april.pockets[0].target_cents, 150000)
  const payOnly = applyMonthAction(budget, { ...action, selected: ['rule:pay:2027-01'] })
  for (const month of ['2027-01', '2027-02']) {
    assert.deepEqual(budgetMonth(result, month), budgetMonth(budget, month))
    assert.deepEqual(budgetMonth(payOnly, month), budgetMonth(budget, month))
  }
  assert.deepEqual(budgetMonth(payOnly, action.month).occurrences.map(o => o.label), ['Salary'])
  assert.deepEqual(budgetMonth(payOnly, action.month).pockets, [])
  assert.deepEqual(payOnly.pockets![0].movements, budget.pockets![0].movements)
})

test('weekly copy rebuilds the destination calendar from the weekday, once per rule', () => {
  const budget = stopped()
  budget.rules = [{ id: 'week', frequency: 'weekly', first_date: '2027-02-15', end_from: '2027-03',
    revisions: [{ effective_from: '2027-02', ...bill }], exceptions: [] }]
  const result = copy(budget, '2027-03', true)
  assert.equal(budgetMonth(result, '2027-02').occurrences.length, 2)
  assert.deepEqual(budgetMonth(result, '2027-03').occurrences.map(o => o.date), [1, 8, 15, 22, 29].map(d => '2027-03-' + String(d).padStart(2, '0')))
  assert.equal(budgetMonth(result, '2027-04').occurrences.length, 4)
  assertEmpty(clear(result), '2027-03')
})

test('starting point belongs to one month and survives ordinary changes only', () => {
  const origin = { kind: 'estimate', detail: 'Built from a previous plan' } as const
  const original: Budget = { ...plan, origins: { '2027-02': origin, '2027-03': origin } }
  const next = copy(original, '2027-03', true)
  assert.deepEqual(budgetMonth(next, '2027-02').origin, origin)
  assert.deepEqual(budgetMonth(next, '2027-03').origin, { kind: 'copy', from: '2027-02', carry: true })
  assert.equal(budgetMonth(next, '2027-04').origin, undefined)
  assert.deepEqual(clear(next).origins, { '2027-02': origin })
  assert.equal(clear(copy(plan)).origins, undefined)
  assert.deepEqual(budgetMonth(original, '2027-03').origin, origin)
  for (const origins of [
    { '2027-13': origin }, { '2027-01': { kind: 'estimate', detail: '' } },
    { '2027-03': { kind: 'copy', from: '2027-03', carry: false } },
  ]) assert.equal(budgetSchema.safeParse({ ...plan, origins }).success, false)
})
