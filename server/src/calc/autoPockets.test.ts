import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CostEdit, MonthEdit } from '../../../contracts/budget.js'
import { emptyBudget, type Budget, type MonthEntries } from '../models/budget.js'
import type { Database } from '../models/index.js'
import { budgetMonth } from './budget.js'
import { readBudget } from './budgetData.js'
import { clearMonth, copyMonth, patchMonth, withBudget, type Household } from './budgetEdit.js'

const NOW = '2026-12'
const base: Database = {
  persons: [{ id: 'alex', name: 'Alex' }],
  categories: [{ id: 'home', name: 'Home', type: 'expense', color: '#387adc', projected_yearly_growth: 0, icon: 'house' }],
  assets: [],
}
const internet = { id: 'internet', name: 'Internet', category_id: 'home', amount_cents: 1299, pocket_id: 'joint' }
const tyres = (first: string): CostEdit => ({ id: 'tyres', name: 'Tyres', category_id: 'home', amount_cents: 40201, pocket_id: 'joint', repeat: { every: 12, first } })
const line = (amount_cents: number) => ({ pocket_id: 'joint', amount_cents })

function month(entries: Partial<MonthEntries> = {}): MonthEntries {
  return { costs: [], pockets: [], wealth: [], ...entries }
}
function household(months: Budget['months'], more: Partial<Budget> = {}): Household {
  return { db: { ...base, budget: { ...emptyBudget(), months: JSON.parse(JSON.stringify(months)), pockets: [{ id: 'joint', name: 'Joint bills', pays_bills: true, open_from: '2026-01' }], ...more } }, points: [] }
}
const show = ({ db, points }: Household, key: string) => budgetMonth(readBudget(db, points, NOW), key)
const pocket = (source: Household, key: string) => show(source, key).pockets[0]
const edit = (source: Household, key: string, change: MonthEdit) => patchMonth(source, key, change, NOW)
const copy = (source: Household, key: string, from = NOW) => copyMonth(source, key, from, NOW)
const saved = ({ db }: Household) => Object.fromEntries(Object.entries(db.budget!.months).map(([key, { pockets }]) => [key, pockets.map(row => row.amount_cents)]))

test('a pocket for recurring costs gets the monthly share of each of them, rounded up to a whole euro', () => {
  const plan = edit(household({ [NOW]: month({ costs: [internet] }) }), NOW, { costs: [tyres('2027-11'), { name: 'Lamp', category_id: 'home', amount_cents: 1, pocket_id: 'joint', repeat: { every: 0 } }] })
  const { amount_cents, needed_cents, auto, short, expected_cents, bills } = pocket(plan, NOW)
  assert.deepEqual({ amount_cents, needed_cents, auto, short, expected_cents }, { amount_cents: 4700, needed_cents: 4700, auto: true, short: undefined, expected_cents: undefined })
  assert.deepEqual(bills?.map(bill => [bill.id, bill.share_cents]), [['internet', 1300], ['tyres', 3400]])
  const dearer = edit(plan, NOW, { costs: [{ id: 'internet', amount_cents: 2001 }] })
  assert.deepEqual(saved(dearer), { [NOW]: [5500] })
  assert.deepEqual(saved(edit(dearer, NOW, { costs: [{ id: 'tyres', amount_cents: null, later: true }] })), { [NOW]: [2100] })
})

test('the pocket gets more when a payment comes before enough was put aside, and only once', () => {
  let plan = edit(household({ [NOW]: month({ costs: [internet] }) }), NOW, { costs: [tyres('2027-02')] })
  const missing = 40201 + 3 * 1299 - 3 * 4700
  const raised = 4700 + Math.ceil(missing / 100) * 100
  assert.deepEqual(saved(plan), { [NOW]: [raised] })
  plan = copy(copy(plan, '2027-01'), '2027-02')
  assert.deepEqual(saved(plan), { [NOW]: [raised], '2027-01': [4700], '2027-02': [4700] })
  const spent = { ...plan, db: withBudget(plan.db, () => ({ movements: [{ id: 'out', date: '2027-01-10', from: { kind: 'pocket', id: 'joint' }, to: { kind: 'available' }, amount_cents: 5050, note: '' }] }), NOW) }
  assert.deepEqual(saved(spent), { [NOW]: [raised + 5100], '2027-01': [4700], '2027-02': [4700] })
  const without = edit(spent, '2027-02', { costs: [{ id: 'tyres', amount_cents: null, later: true }] })
  assert.deepEqual(saved(without), { [NOW]: [1300 + 5100], '2027-01': [1300], '2027-02': [1300] })
})

test('a later month with an old amount does not hide what this month needs', () => {
  const months = { [NOW]: month({ costs: [internet], pockets: [line(99900)] }), '2027-01': month({ costs: [internet], pockets: [line(88800)] }) }
  assert.deepEqual(saved(edit(household(months), NOW, { costs: [{ id: 'internet', amount_cents: 1300 }] })), { [NOW]: [1300], '2027-01': [1300] })
})

test('months before the current one keep their amount and can be changed by hand', () => {
  const plan = household({ '2026-11': month({ costs: [internet], pockets: [line(1234)] }), [NOW]: month({ costs: [internet] }) })
  const edited = edit(plan, '2026-11', { costs: [{ id: 'internet', amount_cents: 1400 }] })
  assert.deepEqual(saved(edited), { '2026-11': [1234], [NOW]: [1500] })
  assert.equal(pocket(edited, '2026-11').auto, undefined)
  assert.deepEqual(saved(edit(plan, '2026-11', { pockets: [line(5000)] })), { '2026-11': [5000], [NOW]: [1300] })
})

test('a new price from a later month on is not put aside ahead of time', () => {
  const plan = edit(household({ [NOW]: month({ costs: [internet] }) }), '2027-08', { costs: [{ id: 'internet', amount_cents: 2500, later: true }] })
  assert.deepEqual(saved(plan), { [NOW]: [1300] })
  assert.deepEqual([pocket(plan, '2027-07'), pocket(plan, '2027-08')].map(row => row.expected_cents), [1300, 2500])
})

test('the amount cannot be typed in, but its day and note can', () => {
  const plan = household({ [NOW]: month({ costs: [internet] }) })
  const fixed = /The pocket "Joint bills" gets its amount from the app\. Turn off "For recurring costs" first\./
  for (const amount_cents of [5000, 0, null]) assert.throws(() => edit(plan, NOW, { pockets: [{ pocket_id: 'joint', amount_cents }] }), fixed)
  assert.throws(() => edit(plan, NOW, { costs: [{ ...tyres('2027-03'), share_cents: 3400 }] }), fixed)
  const noted = edit(plan, NOW, { pockets: [{ pocket: 'joint bills', day: 3, note: 'Standing order' }] })
  const { day, note, amount_cents } = pocket(noted, NOW)
  assert.deepEqual({ day, note, amount_cents }, { day: 3, note: 'Standing order', amount_cents: 1300 })
  const changed = edit(noted, NOW, { costs: [{ id: 'internet', amount_cents: 2000 }] })
  assert.deepEqual(changed.db.budget!.months[NOW].pockets, [{ pocket_id: 'joint', day: 3, note: 'Standing order', amount_cents: 2000 }])
})

test('a month that is not filled yet shows the amount that saving it gives', () => {
  const plan = edit(household({ [NOW]: month({ costs: [internet] }) }), NOW, { costs: [tyres('2027-01')] })
  const ahead = pocket(plan, '2027-01')
  assert.deepEqual([ahead.amount_cents, ahead.expected_cents, ahead.auto], [0, 4700, true])
  assert.equal(pocket(copy(plan, '2027-01'), '2027-01').amount_cents, ahead.expected_cents)
  const old = household({ '2026-10': month({ costs: [internet] }) }, { repeats: { costs: [{ id: 'tyres', name: 'Tyres', category_id: 'home', amount_cents: 40201, pocket_id: 'joint', every: 12, first: '2028-12' }], income: [] } })
  for (const key of [NOW, '2027-03']) assert.equal(pocket(old, key).expected_cents, pocket(copy(old, key, '2026-10'), key).amount_cents, key)
  assert.equal(pocket(household({}), NOW).expected_cents, 0)
})

test('without recurring costs the pocket gets no line, and a cleared month stays empty', () => {
  const rent = { id: 'rent', name: 'Rent', category_id: 'home', amount_cents: 90000 }
  const plan = household({ [NOW]: month({ costs: [rent] }) })
  assert.deepEqual(saved(edit(plan, NOW, { costs: [{ id: 'rent', day: 2 }] })), { [NOW]: [] })
  const typed = household({ [NOW]: month({ costs: [rent], pockets: [line(20000)] }) })
  assert.deepEqual(saved(edit(typed, NOW, { costs: [{ id: 'rent', day: 2 }] })), { [NOW]: [0] })
  const billed = edit(plan, NOW, { costs: [{ id: 'rent', pocket_id: 'joint' }] })
  assert.deepEqual(saved(billed), { [NOW]: [90000] })
  assert.deepEqual(clearMonth(billed.db, NOW).budget!.months, {})
})

test('other pockets keep their own amounts, and so does this one once the switch is off', () => {
  const pockets = [{ id: 'joint', name: 'Joint bills', open_from: '2026-01' }, { id: 'trip', name: 'Trip', open_from: '2026-01' }]
  const plan = household({ [NOW]: month({ costs: [{ ...internet, pocket_id: 'trip' }, { ...internet, id: 'phone' }], pockets: [{ pocket_id: 'trip', amount_cents: 777 }, line(1)] }) }, { pockets })
  const switched = (source: Household, pays_bills?: true) => ({ ...source, db: withBudget(source.db, budget => ({ pockets: budget.pockets.map(row => row.id === 'joint' ? { ...row, pays_bills } : row) }), NOW) })
  const on = switched(plan, true)
  assert.deepEqual(saved(on), { [NOW]: [777, 1300] })
  const off = switched(on)
  assert.deepEqual(saved(off), { [NOW]: [777, 1300] })
  assert.deepEqual(saved(edit(off, NOW, { pockets: [line(2000)] })), { [NOW]: [777, 2000] })
})
