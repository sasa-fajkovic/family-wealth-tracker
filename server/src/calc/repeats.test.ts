import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CostEdit, MonthEdit, RepeatEdit } from '../../../contracts/budget.js'
import { emptyBudget, type Budget, type MonthEntries } from '../models/budget.js'
import type { Asset, Database, DataPoint } from '../models/index.js'
import { budgetMonth, budgetOverview, pocketHistory } from './budget.js'
import { readBudget } from './budgetData.js'
import { clearMonth, copyMonth, patchMonth, type Household } from './budgetEdit.js'
import { carriedMonth, isDue } from './repeats.js'
import { monthRange } from './utils.js'

const NOW = '2026-12'
const time = '2024-01-01T00:00:00Z'
function item(id: string, category_id: string, name: string): Asset {
  return { id, name, category_id, person_id: 'alex', projected_yearly_growth: null, created_at: time }
}
const base: Database = {
  persons: [{ id: 'alex', name: 'Alex' }],
  categories: [
    { id: 'salary', name: 'Salary', type: 'cash-inflow', color: '#089981', projected_yearly_growth: 0, icon: 'briefcase' },
    { id: 'home', name: 'Home', type: 'expense', color: '#387adc', projected_yearly_growth: 0, icon: 'house' },
    { id: 'funds', name: 'Funds', type: 'asset', color: '#825bce', projected_yearly_growth: 0 },
  ],
  assets: [item('lantern', 'salary', 'Lantern Works'), item('bonus', 'salary', 'Lantern bonus'), item('fund', 'funds', 'World Fund')],
}
function point(asset_id: string, year_month: string, value: number): DataPoint {
  return { id: asset_id + year_month, asset_id, year_month, value, created_at: time, updated_at: time }
}
function month(entries: Partial<MonthEntries> = {}): MonthEntries {
  return { costs: [], pockets: [], wealth: [], ...entries }
}
const rent = { id: 'rent', name: 'Rent', category_id: 'home', amount_cents: 100000, day: 1 }
const fee = { id: 'fee', name: 'Broadcast fee', category_id: 'home', amount_cents: 5508, day: 15 }
function household(budget: Partial<Budget> = {}, points: DataPoint[] = []): Household {
  return { db: { ...base, budget: { ...emptyBudget(), pockets: [{ id: 'bills', name: 'Bills', open_from: '2026-01' }], ...budget } }, points }
}
function filled(keys: string[], costs: MonthEntries['costs'] = [rent]) {
  return Object.fromEntries(keys.map(key => [key, month({ costs: structuredClone(costs) })]))
}
const read = ({ db, points }: Household) => readBudget(db, points, NOW)
const show = (source: Household, key: string) => budgetMonth(read(source), key)
const expected = (source: Household, key: string) => {
  const rows = show(source, key).expected
  return rows && [...rows.income, ...rows.costs, ...rows.wealth].map(row => ({ item_id: 'id' in row ? row.id : row.asset_id, amount_cents: row.amount_cents }))
}
const edit = (source: Household, key: string, change: MonthEdit) => patchMonth(source, key, change, NOW)
const schedule = (source: Household, key: string, repeat: RepeatEdit, values = {}) => edit(source, key, { costs: [{ ...fee, ...values, repeat }] })
const ids = (source: Household, key: string) => show(source, key).costs.map(row => row.id)
const withFee = (source: Household) => Object.keys(source.db.budget!.months).filter(key => ids(source, key).includes('fee'))
const amounts = (source: Household) => Object.fromEntries(withFee(source).map(key => [key, show(source, key).costs.find(row => row.id === 'fee')!.amount_cents]))
const received = (source: Household, id = 'bonus') => source.points.filter(p => p.asset_id === id).map(p => p.year_month).sort()

test('a repeat is due every so many months from its first month, also over a year end', () => {
  const due = (every: number, first: string) => monthRange('2026-10', '2029-01').filter(key => isDue({ every, first }, key))
  assert.deepEqual(due(2, '2026-11').slice(0, 4), ['2026-11', '2027-01', '2027-03', '2027-05'])
  assert.deepEqual(due(3, '2026-12').slice(0, 3), ['2026-12', '2027-03', '2027-06'])
  assert.deepEqual(due(6, '2026-12'), ['2026-12', '2027-06', '2027-12', '2028-06', '2028-12'])
  assert.deepEqual(due(12, '2026-12'), ['2026-12', '2027-12', '2028-12'])
  assert.deepEqual(due(24, '2026-12'), ['2026-12', '2028-12'])
  assert.equal(isDue({ every: 3, first: '2027-01' }, '2026-10'), false)
  assert.equal(isDue({ every: 0 }, '2026-10'), false)
})

test('any month brings the monthly lines and only what is due, never twice', () => {
  const once = { ...rent, id: 'sofa', name: 'Sofa', every: 0 as const }
  let plan = schedule(household({ months: { '2026-12': month({ costs: [rent, once] }) } }), '2026-12', { every: 3, first: '2027-01' })
  assert.deepEqual([withFee(plan), plan.db.budget?.repeats?.costs[0]], [[], { ...fee, every: 3, first: '2027-01' }])
  for (const [key, from] of [['2027-01', '2026-12'], ['2027-02', '2027-01'], ['2027-03', '2027-01'], ['2027-04', '2027-01'], ['2027-05', '2027-04']]) plan = copyMonth(plan, key, from)
  assert.deepEqual(['2027-01', '2027-02', '2027-03', '2027-04', '2027-05'].map(key => ids(plan, key)), [['rent', 'fee'], ['rent'], ['rent'], ['rent', 'fee'], ['rent']])
  assert.deepEqual(show(plan, '2027-04').costs[1], { ...fee, every: 3, category: 'Home', color: '#387adc', category_icon: 'house', previous_cents: null, date: '2027-04-15' })

  assert.deepEqual(ids(copyMonth(plan, '2026-10', '2027-04'), '2026-10'), ['rent'])
  assert.deepEqual(ids(copyMonth(plan, '2027-04', '2027-02'), '2027-04'), ['rent', 'fee'])
  assert.deepEqual(ids(copyMonth(plan, '2027-02', '2027-04'), '2027-02'), ['rent'])

  const stopped = { ...plan, db: { ...plan.db, budget: { ...plan.db.budget!, repeats: undefined } } }
  assert.deepEqual(ids(copyMonth(stopped, '2027-07', '2027-04'), '2027-07'), ['rent'])
})

test('a cost that was monthly before it began to repeat is not copied from an old month', () => {
  const plan = schedule(household({ months: filled(['2026-12', '2027-01', '2027-02'], [rent, fee]) }), '2027-02', { every: 6, first: '2027-02' })
  assert.deepEqual([withFee(plan), show(plan, '2026-12').costs[1].every], [['2026-12', '2027-01', '2027-02'], undefined])
  assert.deepEqual(ids(copyMonth(plan, '2027-03', '2026-12'), '2027-03'), ['rent'])
  assert.deepEqual(ids(copyMonth(plan, '2027-08', '2026-12'), '2027-08'), ['rent', 'fee'])
})

test('a new schedule leaves an earlier month that is not filled as it was', () => {
  let plan = household({ months: filled(['2026-12', '2027-02'], [rent, fee]) }, [point('lantern', '2026-12', 3000), point('lantern', '2027-02', 3000), point('bonus', '2026-12', 100), point('bonus', '2027-02', 100)])
  const january = expected(plan, '2027-01')
  assert.equal(january?.length, 4)
  plan = edit(plan, '2027-02', { costs: [{ id: 'fee', amount_cents: 36000, repeat: { every: 3, first: '2027-02' } }], income: [
    { asset_id: 'lantern', amount_cents: 900000, repeat: { every: 3, first: '2027-02' } }, { asset_id: 'bonus', amount_cents: 20000, repeat: { every: 0 } }] })
  assert.deepEqual([expected(plan, '2027-01'), expected(plan, '2027-03')?.map(row => row.item_id)], [january, ['rent']])
  assert.deepEqual([show(plan, '2026-12').income.map(row => row.every), show(plan, '2027-02').income.map(row => row.every)], [[undefined, undefined], [3, 0]])
  assert.deepEqual(show(copyMonth(plan, '2027-01', '2026-12'), '2027-01').costs.map(row => [row.id, row.amount_cents, row.every]), [['rent', 100000, undefined], ['fee', 5508, undefined]])

  const older = edit(plan, '2026-12', { costs: [{ id: 'fee', amount_cents: 6000 }], income: [{ asset_id: 'lantern', amount_cents: 310000 }] })
  assert.deepEqual([older.db.budget?.repeats, expected(older, '2027-01')?.map(row => row.amount_cents)], [plan.db.budget?.repeats, [310000, 10000, 100000, 6000]])
  const moved = edit(plan, '2026-12', { costs: [{ id: 'fee', repeat: { every: 3, first: '2027-02' } }] })
  assert.deepEqual([ids(moved, '2026-12'), expected(moved, '2027-01')?.map(row => row.item_id)], [['rent'], ['lantern', 'bonus', 'rent']])
})

test('a repeating line names the first earlier month that is not filled and changes too', () => {
  const income = { asset_id: 'bonus', amount_cents: 90000, repeat: { every: 3 as const, first: '2026-10' } }
  let plan = schedule(household({ months: filled(['2026-10', '2026-12']) }), '2026-10', { every: 3, first: '2026-10' })
  plan = copyMonth(edit(plan, '2026-10', { income: [income] }), '2027-04', '2026-12')
  const earlier = (source: Household, key: string) => { const { costs, income: rows } = show(source, key); return [...costs, ...rows].map(row => row.earlier) }
  assert.deepEqual([earlier(plan, '2026-10'), earlier(plan, '2027-04')], [[undefined, undefined, undefined], [undefined, '2027-01', '2027-01']])
  const changed = edit(plan, '2027-04', { costs: [{ id: 'fee', amount_cents: 6000 }] })
  assert.equal(expected(changed, '2027-01')?.find(row => row.item_id === 'fee')?.amount_cents, 6000)
  assert.deepEqual(earlier(copyMonth(plan, '2027-01', '2026-12'), '2027-04'), [undefined, undefined, undefined])
  assert.deepEqual(earlier(edit(plan, '2027-01', { income: [{ asset_id: 'bonus', amount_cents: 80000 }] }), '2027-04'), [undefined, '2027-01', undefined])
})

test('a later item names the month in which to change it', () => {
  const plan = schedule(household({ months: filled(['2026-12', '2027-02', '2027-03']) }), '2026-12', { every: 24, first: '2027-02' })
  const change = (source: Household, key: string, part: 'costs' | 'income' = 'costs') => { const { next, change_in, continued } = show(source, key).later[part][0]; return [next, change_in, continued] }
  assert.deepEqual(['2026-12', '2027-01', '2027-03', '2027-04', '2029-02'].map(key => change(plan, key)), [
    ['2027-02', '2027-02', undefined], ['2027-02', '2027-02', undefined], ['2029-02', '2027-03', undefined], ['2029-02', '2027-04', undefined], ['2029-02', '2027-04', undefined]])

  const gap = schedule(household({ months: filled(['2026-12', '2027-02', '2027-04']) }), '2026-12', { every: 3, first: '2027-01' })
  assert.deepEqual(['2026-12', '2027-01', '2027-02', '2027-05', '2027-07'].map(key => change(gap, key)), [
    ['2027-01', '2026-12', true], ['2027-01', '2027-01', true], ['2027-04', '2027-04', undefined], ['2027-07', '2027-01', undefined], ['2027-07', '2027-01', undefined]])

  const far = schedule(household({ months: filled(['2031-01']) }), '2031-01', { every: 3, first: '2031-02' })
  assert.deepEqual([change(far, '2031-05'), change(household({ repeats: { costs: [{ ...fee, every: 3, first: '2027-01' }], income: [] } }), '2027-04')], [['2031-05', '2031-02', undefined], ['2027-04', '2026-12', undefined]])

  const recorded = edit(household({ months: filled(['2026-12']) }), '2027-03', { income: [{ asset_id: 'bonus', amount_cents: 50000, repeat: { every: 12, first: '2027-03' } }] })
  assert.deepEqual(['2026-12', '2027-04', '2028-03'].map(key => change(recorded, key, 'income')), [['2027-03', '2027-03', undefined], ['2028-03', '2027-04', undefined], ['2028-03', '2027-04', undefined]])
  const march = edit(recorded, '2027-03', { income: [{ asset_id: 'bonus', amount_cents: 65000 }] })
  assert.deepEqual([show(march, '2027-03').income[0].amount_cents, expected(march, '2028-03')?.find(row => row.item_id === 'bonus')?.amount_cents], [65000, 65000])
})

test('a new schedule fills the due months, keeps their values and leaves earlier months alone', () => {
  const plan = household({ months: { ...filled(['2027-01', '2027-02', '2027-04'], [rent, fee]), ...filled(['2027-03', '2027-05', '2027-07']) } })
  const april = edit(plan, '2027-04', { costs: [{ id: 'fee', amount_cents: 6000 }] })
  const quarterly = schedule(april, '2027-02', { every: 3, first: '2027-04' }, { amount_cents: 5700 })
  assert.deepEqual(amounts(quarterly), { '2027-01': 5508, '2027-04': 6000, '2027-07': 5700 })
  assert.deepEqual(['2027-01', '2027-04', '2027-07'].map(key => show(quarterly, key).costs.find(row => row.id === 'fee')!.every), [undefined, 3, 3])

  const moved = edit(quarterly, '2027-04', { costs: [{ id: 'fee', repeat: { every: 3, first: '2027-05' } }] })
  assert.deepEqual([amounts(moved), moved.db.budget?.repeats?.costs[0].first], [{ '2027-01': 5508, '2027-05': 5700 }, '2027-05'])

  const monthly = edit(quarterly, '2027-05', { costs: [{ id: 'fee', repeat: { every: 1 } }] })
  assert.deepEqual([withFee(monthly), monthly.db.budget?.repeats], [['2027-01', '2027-04', '2027-05', '2027-07'], undefined])
  assert.deepEqual(['2027-04', '2027-05', '2027-07'].map(key => show(monthly, key).costs.find(row => row.id === 'fee')!.every), [3, undefined, undefined])
  assert.deepEqual(ids(copyMonth(monthly, '2027-08', '2027-07'), '2027-08'), ['rent', 'fee'])

  const once = edit(quarterly, '2027-04', { costs: [{ id: 'fee', repeat: { every: 0 } }] })
  assert.deepEqual([withFee(once), show(once, '2027-04').costs.find(row => row.id === 'fee')?.every, once.db.budget?.repeats], [['2027-01', '2027-04'], 0, undefined])
})

test('a note stays in its month when the line changes in others, repeats, stops or comes back', () => {
  const note = (source: Household, key: string, id = 'fee') => show(source, key).costs.find(row => row.id === id)?.note
  const keys = ['2026-12', '2027-01', '2027-02', '2027-03']
  const monthly = edit(household({ months: filled(keys, [rent, fee]) }), '2027-01', { costs: [{ id: 'fee', note: 'Paid late' }] })
  const both = edit(monthly, '2026-12', { costs: [{ id: 'fee', note: 'First bill' }] })
  const notes = (source: Household) => keys.map(key => note(source, key))
  assert.deepEqual(notes(both), ['First bill', 'Paid late', undefined, undefined])

  const renamed = edit(both, '2026-12', { costs: [{ id: 'fee', name: 'Radio', amount_cents: 6000, day: 3 }] })
  assert.deepEqual(notes(renamed), ['First bill', 'Paid late', undefined, undefined])

  const repeating = edit(both, '2026-12', { costs: [{ id: 'fee', repeat: { every: 2, first: '2026-12' }, note: 'Every second month' }] })
  assert.deepEqual([notes(repeating), withFee(repeating)], [['Every second month', undefined, undefined, undefined], ['2026-12', '2027-02']])
  assert.deepEqual(repeating.db.budget?.repeats?.costs, [{ ...fee, every: 2, first: '2026-12' }])
  assert.equal(note(copyMonth(repeating, '2027-04', '2026-12'), '2027-04'), undefined)

  const everyMonth = edit(repeating, '2026-12', { costs: [{ id: 'fee', repeat: { every: 1 } }] })
  assert.deepEqual([notes(everyMonth), withFee(everyMonth)], [['Every second month', undefined, undefined, undefined], ['2026-12', '2027-02']])
  const once = edit(both, '2026-12', { costs: [{ id: 'fee', later: true, repeat: { every: 0 } }] })
  assert.deepEqual([notes(once), withFee(once)], [['First bill', undefined, undefined, undefined], ['2026-12']])

  const noted = edit(repeating, '2027-02', { costs: [{ id: 'fee', note: 'Second bill' }] })
  const removed = edit(noted, '2026-12', { costs: [{ id: 'fee', amount_cents: null }] })
  assert.ok(show(removed, '2026-12').later.costs.every(row => row.next === '2027-02' && !('note' in row)))
  const back = edit(removed, '2026-12', { costs: [{ id: 'fee', repeat: { every: 2, first: '2026-12' } }] })
  assert.deepEqual([notes(back), withFee(back)], [[undefined, undefined, 'Second bill', undefined], ['2026-12', '2027-02']])
})

test('a note on repeating income stays in its month', () => {
  const months = filled(['2026-12', '2027-01', '2027-02', '2027-03'])
  const plan = edit(household({ months }), '2026-12', { income: [{ asset_id: 'bonus', amount_cents: 90000, note: 'Year end', repeat: { every: 3, first: '2026-12' } }] })
  const notes = (source: Household) => Object.fromEntries(received(source).map(key => [key, show(source, key).income.find(row => row.asset_id === 'bonus')?.note]))
  assert.deepEqual(notes(plan), { '2026-12': 'Year end', '2027-03': undefined })
  const changed = edit(plan, '2027-03', { income: [{ asset_id: 'bonus', amount_cents: 95000, note: 'Spring' }] })
  assert.deepEqual(notes(edit(changed, '2026-12', { income: [{ asset_id: 'bonus', amount_cents: 91000 }] })), { '2026-12': 'Year end', '2027-03': 'Spring' })
  const moved = edit(changed, '2026-12', { income: [{ asset_id: 'bonus', amount_cents: 90000, note: 'Later', repeat: { every: 3, first: '2027-01' } }] })
  assert.deepEqual([notes(moved), moved.db.budget?.months['2026-12'].income_notes], [{ '2027-01': undefined }, undefined])
})

test('only a note on income leaves its amount, its day and its repeat alone', () => {
  const plan = edit(household({ months: filled(['2026-12']) }), '2026-12', { income: [{ asset_id: 'bonus', amount_cents: 90000, day: 5, repeat: { every: 3, first: '2026-12' } }] })
  const recorded = { ...plan, points: [point('bonus', '2026-12', 950.1)] }
  const noted = edit(recorded, '2026-12', { income: [{ asset_id: 'bonus', note: 'Year end' }] })
  const [row] = show(noted, '2026-12').income
  assert.deepEqual([row.amount_cents, row.day, row.note, noted.db.budget!.repeats], [95010, 5, 'Year end', plan.db.budget!.repeats])
  assert.equal(show(edit(noted, '2026-12', { income: [{ asset_id: 'bonus', note: '' }] }), '2026-12').income[0].note, undefined)
  assert.throws(() => edit(noted, '2027-01', { income: [{ asset_id: 'bonus', note: 'Too early' }] }), /Enter an amount for this income/)
})

test('the first line in an awaited month brings what is due without notes', () => {
  let plan = edit(household({ months: filled(['2026-12']) }), '2026-12', { costs: [{ ...fee, note: 'First bill', repeat: { every: 2, first: '2026-12' } }] })
  plan = edit(plan, '2027-02', { costs: [{ id: 'sofa', name: 'Sofa', category_id: 'home', amount_cents: 1, note: 'New' }] })
  assert.deepEqual(show(plan, '2027-02').costs.map(row => [row.id, row.note]), [['sofa', 'New'], ['fee', undefined]])
})

test('a note on a repeating cost is kept when the same edit fills its awaited month', () => {
  const plan = edit(household({ months: filled(['2026-12']) }), '2026-12', { costs: [{ ...fee, repeat: { every: 2, first: '2026-12' } }] })
  const noted = edit(plan, '2027-02', { costs: [{ id: 'fee', note: 'Paid late' }], pockets: [{ pocket_id: 'bills', amount_cents: 100 }] })
  assert.deepEqual(show(noted, '2027-02').costs.map(row => [row.id, row.note]), [['fee', 'Paid late']])
  assert.deepEqual([show(noted, '2026-12').costs.map(row => row.note), noted.db.budget?.repeats], [[undefined, undefined], plan.db.budget?.repeats])
  const waiting = edit(plan, '2027-02', { costs: [{ id: 'fee', note: 'Paid late' }] })
  assert.deepEqual(waiting.db.budget, plan.db.budget)
})

test('a changed schedule leaves a month that is not filled yet to the copy', () => {
  const plan = schedule(household({ months: filled(['2026-12']) }), '2026-12', { every: 3, first: '2027-01' })
  const moved = schedule(plan, '2027-01', { every: 6, first: '2027-01' }, { amount_cents: 6000 })
  assert.deepEqual([show(moved, '2027-01').filled, expected(moved, '2027-01')?.map(row => [row.item_id, row.amount_cents])], [false, [['rent', 100000], ['fee', 6000]]])
  assert.deepEqual(ids(copyMonth(moved, '2027-01', '2026-12'), '2027-01'), ['rent', 'fee'])
  assert.deepEqual(ids(schedule(plan, '2027-01', { every: 1 }), '2027-01'), ['fee'])
  assert.deepEqual(ids(schedule(household(), '2027-01', { every: 6, first: '2027-01' }), '2027-01'), ['fee'])
})

test('a next due month outside one period is refused also when it fits the rhythm', () => {
  const plan = schedule(household({ months: filled(['2026-12']) }), '2026-12', { every: 12, first: '2027-04' })
  for (const first of ['2028-04', '2026-04']) assert.throws(() => schedule(plan, '2026-12', { every: 12, first }), /Choose the next due month from 2026-12 to 2027-11/)
  const paid = edit(plan, '2026-12', { income: [{ asset_id: 'bonus', amount_cents: 100, repeat: { every: 3, first: '2027-01' } }] })
  assert.throws(() => edit(paid, '2026-12', { income: [{ asset_id: 'bonus', amount_cents: 200, repeat: { every: 3, first: '2027-04' } }] }), /Choose the next due month from 2026-12 to 2027-02/)
})

test('the next due month must be within one period', () => {
  const plan = household()
  for (const repeat of [{ every: 3 }, { every: 3, first: '2026-12' }, { every: 3, first: '2027-04' }, { every: 24, first: '2029-01' }] as RepeatEdit[]) {
    assert.throws(() => schedule(plan, '2027-01', repeat), /Choose the next due month from 2027-01 to 20/)
  }
  assert.deepEqual(withFee(schedule(plan, '2027-01', { every: 24, first: '2028-12' })), [])
  assert.deepEqual(withFee(schedule(plan, '2027-01', { every: 24, first: '2027-01' })), ['2027-01'])
})

test('a changed amount counts for its month and later months without a line', () => {
  let plan = schedule(household({ months: filled(['2027-01', '2027-04']) }), '2027-01', { every: 3, first: '2027-01' })
  plan = edit(plan, '2027-01', { costs: [{ id: 'fee', amount_cents: 1000, day: null }] })
  assert.deepEqual([amounts(plan), plan.db.budget?.repeats?.costs[0].amount_cents], [{ '2027-01': 1000, '2027-04': 5508 }, 5508])
  plan = edit(plan, '2027-04', { costs: [{ id: 'fee', amount_cents: 6100, name: 'Radio fee', icon: 'tv', day: null }] })
  assert.deepEqual(plan.db.budget?.repeats?.costs, [{ id: 'fee', name: 'Radio fee', category_id: 'home', amount_cents: 6100, icon: 'tv', every: 3, first: '2027-01' }])
  assert.equal(show(copyMonth(plan, '2027-07', '2027-01'), '2027-07').costs[1].amount_cents, 6100)

  const coming = edit(plan, '2027-05', { costs: [{ id: 'fee', amount_cents: 7000 }] })
  assert.deepEqual([withFee(coming), coming.db.budget?.repeats?.costs[0].amount_cents], [['2027-01', '2027-04'], 7000])
  const same = edit(plan, '2027-07', { costs: [{ id: 'fee', amount_cents: 7000, repeat: { every: 3, first: '2027-07' } }] })
  assert.deepEqual([withFee(same), show(same, '2027-07').filled, expected(same, '2027-07')?.find(row => row.item_id === 'fee')?.amount_cents], [['2027-01', '2027-04'], false, 7000])
})

test('a later item shows what its next month has when that month is filled', () => {
  let plan = schedule(household({ months: filled(['2026-12', '2027-01', '2027-04']) }), '2027-01', { every: 3, first: '2027-01' })
  plan = edit(plan, '2027-01', { costs: [{ id: 'fee', amount_cents: 6000, name: 'Radio fee' }] })
  const next = (key: string) => show(plan, key).later.costs.map(row => [row.next, row.name, row.amount_cents])
  assert.deepEqual([next('2026-12'), next('2027-02'), next('2027-05')], [[['2027-01', 'Radio fee', 6000]], [['2027-04', 'Broadcast fee', 5508]], [['2027-07', 'Broadcast fee', 5508]]])
  plan = edit(household({}, [point('bonus', '2027-02', 800)]), '2026-12', { income: [{ asset_id: 'bonus', amount_cents: 90000, repeat: { every: 2, first: '2026-12' } }] })
  assert.deepEqual([show(plan, '2027-01').later.income[0].amount_cents, show(plan, '2027-03').later.income[0].amount_cents], [80000, 90000])
})

test('one month or every later month can be removed and a removed line can come back', () => {
  const plan = schedule(household({ months: filled(['2027-01', '2027-04', '2027-07']) }), '2027-01', { every: 3, first: '2027-01' })
  const april = edit(plan, '2027-04', { costs: [{ id: 'fee', amount_cents: null }] })
  assert.deepEqual([withFee(april), show(april, '2027-04').later.costs[0].next, show(april, '2027-08').later.costs[0].next], [['2027-01', '2027-07'], '2027-07', '2027-10'])
  assert.deepEqual(withFee(edit(april, '2027-01', { costs: [{ id: 'fee', amount_cents: 9, repeat: { every: 3, first: '2027-01' } }] })), ['2027-01', '2027-07'])
  assert.deepEqual(withFee(schedule(april, '2027-04', { every: 3, first: '2027-04' })), ['2027-01', '2027-04', '2027-07'])
  const stopped = edit(plan, '2027-04', { costs: [{ id: 'fee', amount_cents: null, later: true }] })
  assert.deepEqual([withFee(stopped), stopped.db.budget?.repeats], [['2027-01'], undefined])
  assert.deepEqual(withFee(copyMonth(stopped, '2027-10', '2027-01')), ['2027-01'])
  assert.deepEqual(edit(plan, '2027-02', { costs: [{ id: 'fee', amount_cents: null, later: true }] }).db.budget?.repeats, undefined)
})

test('a line can stay in its month while its repeats end', () => {
  const plan = edit(schedule(household({ months: filled(['2027-01', '2027-04', '2027-07']) }), '2027-01', { every: 3, first: '2027-01' }), '2027-01', {
    income: [{ asset_id: 'bonus', amount_cents: 100, repeat: { every: 3, first: '2027-01' } }],
  })
  const ended = edit(plan, '2027-04', { costs: [{ id: 'fee', repeat: { every: 0 }, later: true }], income: [{ asset_id: 'bonus', amount_cents: 100, repeat: { every: 0 }, later: true }] })
  assert.deepEqual([withFee(ended), received(ended), ended.db.budget?.repeats?.costs], [['2027-01', '2027-04'], ['2027-01', '2027-04'], []])
  assert.deepEqual(expected(ended, '2027-10')?.map(row => row.item_id), ['rent'])
})

test('an older line of a bill that no longer repeats says so', () => {
  const plan = schedule(household({ months: filled(['2026-12']) }), '2026-12', { every: 3, first: '2026-12' })
  const line = (source: Household) => show(source, '2026-12').costs.find(row => row.id === 'fee')
  assert.deepEqual([line(plan)?.every, line(plan)?.ended], [3, undefined])
  const stopped = edit(plan, '2027-03', { costs: [{ id: 'fee', amount_cents: null, later: true }] })
  assert.deepEqual([line(stopped)?.every, line(stopped)?.ended], [3, true])
})

test('a monthly cost ends after a month and stays in the earlier ones', () => {
  const plan = household({ months: filled(['2026-11', '2026-12']) })
  const rent = (source: Household, month: string) => show(source, month).costs.find(row => row.id === 'rent')
  const stopped = edit(plan, '2026-12', { costs: [{ id: 'rent', repeat: { every: 0 }, later: true }] })
  assert.deepEqual([rent(stopped, '2026-11')?.every, rent(stopped, '2026-11')?.ended], [undefined, undefined])
  assert.deepEqual([rent(stopped, '2026-12')?.every, rent(stopped, '2026-12')?.ended], [0, true])
  assert.equal(rent(copyMonth(stopped, '2027-01', '2026-12'), '2027-01'), undefined)
  const again = edit(stopped, '2026-12', { costs: [{ id: 'rent', repeat: { every: 1 } }] })
  assert.deepEqual([rent(again, '2026-12')?.every, rent(again, '2026-12')?.ended], [undefined, undefined])
  const once = edit(household({ months: filled(['2026-12']) }), '2026-12', { costs: [{ id: 'rent', repeat: { every: 0 } }] })
  assert.deepEqual([rent(once, '2026-12')?.every, rent(once, '2026-12')?.ended], [0, undefined])
})

test('a cost of another month is added to one month and leaves the others alone', () => {
  const keys = ['2027-01', '2027-02', '2027-03', '2027-04', '2027-05']
  const flights = { id: 'fee', name: 'Flights', category_id: 'home', amount_cents: 20000, repeat: { every: 0 as const } }
  const line = (source: Household, key: string) => show(source, key).costs.find(row => row.id === 'fee')
  const lines = (source: Household) => withFee(source).map(key => [key, line(source, key)!.amount_cents, line(source, key)!.every, line(source, key)!.ended])
  const april = edit(household({ months: filled(keys) }), '2027-04', { costs: [flights] })
  const twice = edit(april, '2027-02', { costs: [{ ...flights, amount_cents: 15000 }] })
  const often = edit(twice, '2027-05', { costs: [{ ...flights, amount_cents: 9000 }] })
  assert.deepEqual(lines(often), [['2027-02', 15000, 0, undefined], ['2027-04', 20000, 0, undefined], ['2027-05', 9000, 0, undefined]])

  const monthly = edit(april, '2027-02', { costs: [{ ...flights, repeat: { every: 1 } }] })
  assert.deepEqual(lines(monthly), [['2027-02', 20000, undefined, undefined], ['2027-04', 20000, 0, undefined]])
  const before = edit(household({ months: { ...filled(keys.slice(0, 3)), ...filled(keys.slice(3), [rent, fee]) }, changes: [{ id: 'fee', from: '2027-08', amount_cents: 6000 }] }), '2027-02', { costs: [flights] })
  assert.deepEqual([lines(before), before.db.budget?.changes?.length], [[['2027-02', 20000, 0, undefined], ['2027-04', 5508, undefined, undefined], ['2027-05', 5508, undefined, undefined]], 1])

  const second = edit(often, '2027-02', { costs: [{ id: 'fee', repeat: { every: 3, first: '2027-02' } }] })
  assert.deepEqual(lines(second), [['2027-02', 15000, 3, undefined], ['2027-04', 20000, 0, undefined], ['2027-05', 9000, 0, undefined]])
  assert.equal(edit(second, '2027-05', { costs: [{ id: 'fee', amount_cents: 1 }] }).db.budget?.repeats?.costs[0].amount_cents, 15000)
  assert.deepEqual(withFee(edit(often, '2027-02', { costs: [{ id: 'fee', repeat: { every: 0 }, later: true }] })), ['2027-02'])
})

test('a payment after the end of a cost does not move that end', () => {
  const keys = ['2027-01', '2027-02', '2027-03', '2027-04', '2027-05', '2027-06', '2027-07']
  const ended = (source: Household) => withFee(source).filter(key => show(source, key).costs.find(row => row.id === 'fee')!.ended)
  const again = { ...fee, repeat: { every: 0 as const } }
  const monthly = edit(household({ months: filled(keys, [rent, fee]) }), '2027-02', { costs: [{ id: 'fee', repeat: { every: 0 }, later: true }] })
  assert.deepEqual([ended(monthly), ended(edit(monthly, '2027-05', { costs: [again] })), ended(edit(monthly, '2027-03', { costs: [again] }))], [['2027-02'], ['2027-02'], ['2027-02']])
  const quarterly = edit(schedule(household({ months: filled(keys) }), '2027-01', { every: 3, first: '2027-01' }), '2027-01', { costs: [{ id: 'fee', repeat: { every: 0 }, later: true }] })
  assert.deepEqual([ended(quarterly), ended(edit(quarterly, '2027-07', { costs: [again] }))], [[], []])
  const removed = edit(schedule(household({ months: filled(keys) }), '2027-01', { every: 3, first: '2027-01' }), '2027-04', { costs: [{ id: 'fee', amount_cents: null, later: true }] })
  assert.deepEqual(ended(edit(removed, '2027-07', { costs: [again] })), ['2027-01'])
})

test('a line that comes back to its month leaves the coming months alone', () => {
  let plan = schedule(household({ months: filled(['2026-12', '2027-01', '2027-04', '2027-07']) }), '2027-01', { every: 3, first: '2027-01' })
  plan = edit(plan, '2027-07', { costs: [{ id: 'fee', amount_cents: 6000 }] })
  plan = edit(edit(plan, '2027-04', { costs: [{ id: 'fee', amount_cents: null }] }), '2027-01', { costs: [{ id: 'fee', amount_cents: null }] })
  const back = edit(plan, '2027-01', { costs: [{ id: 'fee', amount_cents: 5700, repeat: { every: 3, first: '2027-01' } }] })
  assert.deepEqual([amounts(back), show(back, '2027-01').costs[1].every, back.db.budget?.repeats?.costs], [{ '2027-01': 5700, '2027-07': 6000 }, 3, plan.db.budget?.repeats?.costs])
  assert.equal(expected(back, '2027-10')?.find(row => row.item_id === 'fee')?.amount_cents, 6000)
  const last = edit(edit(plan, '2027-07', { costs: [{ id: 'fee', amount_cents: null }] }), '2027-07', { costs: [{ id: 'fee', amount_cents: 6500, repeat: { every: 3, first: '2027-07' } }] })
  assert.deepEqual([amounts(last), last.db.budget?.repeats?.costs[0].amount_cents], [{ '2027-07': 6500 }, 6500])
})

test('a line tells whether a later filled month has it too', () => {
  const plan = schedule(household({ months: filled(['2027-01', '2027-02', '2027-04', '2027-07']) }, [point('lantern', '2027-01', 3000), point('lantern', '2027-05', 3000)]), '2027-01', { every: 3, first: '2027-01' })
  const continued = (source: Household, key: string) => show(source, key).costs.filter(row => row.continued).map(row => row.id)
  assert.deepEqual([continued(plan, '2027-01'), continued(plan, '2027-02'), continued(plan, '2027-07')], [['rent', 'fee'], ['rent'], []])
  assert.deepEqual(continued(edit(plan, '2027-07', { costs: [{ id: 'fee', amount_cents: null }] }), '2027-04'), ['rent'])
  assert.deepEqual([show(plan, '2027-01').income[0].continued, show(plan, '2027-05').income[0].continued], [true, undefined])
})

test('the first line added by hand to an awaited month brings everything else that is due', () => {
  const once = { name: 'Birthday gift', category_id: 'home', amount_cents: 3000, repeat: { every: 0 as const } }
  let plan = schedule(household({ months: filled(['2026-12']) }), '2026-12', { every: 12, first: '2027-03' })
  plan = schedule(plan, '2026-12', { every: 2, first: '2027-01' }, { id: 'club', name: 'Club fee' })
  plan = edit(plan, '2026-12', { income: [{ asset_id: 'bonus', amount_cents: 90000, day: 20, repeat: { every: 6, first: '2027-03' } }, { asset_id: 'lantern', amount_cents: 100, repeat: { every: 6, first: '2027-03' } }] })
  plan = edit(plan, '2027-03', { income: [{ asset_id: 'lantern', amount_cents: 200, day: null }] })
  assert.deepEqual([show(plan, '2027-03').filled, expected(plan, '2027-03')?.map(row => row.item_id)], [false, ['bonus', 'rent', 'fee', 'club']])

  const march = show(edit(plan, '2027-03', { costs: [once] }), '2027-03')
  assert.deepEqual([march.filled, march.costs.map(row => [row.name, row.every, row.amount_cents])], [true, [['Birthday gift', 0, 3000], ['Broadcast fee', 12, 5508], ['Club fee', 2, 5508]]])
  assert.deepEqual(march.income.map(row => [row.asset_id, row.amount_cents, row.day]).sort(), [['bonus', 90000, 20], ['lantern', 200, undefined]])
  for (const line of [{ pockets: [{ pocket_id: 'bills', amount_cents: 0 }] }, { wealth: [{ asset_id: 'fund', amount_cents: 1 }] }]) {
    assert.deepEqual(ids(edit(plan, '2027-03', line), '2027-03'), ['fee', 'club'])
  }
  const without = edit(plan, '2027-03', { costs: [once, { id: 'fee', amount_cents: null }], income: [{ asset_id: 'bonus', amount_cents: null }] })
  assert.deepEqual([show(without, '2027-03').costs.map(row => row.name), received(without)], [['Birthday gift', 'Club fee'], []])

  assert.deepEqual([show(edit(plan, '2026-11', { costs: [once] }), '2026-11').costs.length, show(edit(plan, '2026-12', { costs: [once] }), '2026-12').costs.length], [1, 2])
  const changed = edit(plan, '2027-03', { costs: [{ id: 'fee', amount_cents: 6000 }], income: [{ asset_id: 'lantern', amount_cents: 300 }] })
  assert.deepEqual([show(changed, '2027-03').filled, received(changed)], [false, []])
})

test('the first line by hand skips closed and archived income and a closed pocket', () => {
  const plan = household({
    months: filled(['2026-12']), pockets: [{ id: 'bills', name: 'Bills', open_from: '2026-12', closed_at: '2026-12' }],
    repeats: { costs: [{ ...fee, amount_cents: 0, every: 3, first: '2027-01' }], income: [
      { asset_id: 'bonus', every: 3, first: '2027-01', amount_cents: 100 }, { asset_id: 'lantern', every: 3, first: '2027-01', amount_cents: 100 }] },
  })
  plan.db.assets = plan.db.assets.map(asset => asset.id === 'bonus' ? { ...asset, closed_at: '2026-12' } : asset.id === 'lantern' ? { ...asset, archived: true } : asset)
  const january = show(edit(plan, '2027-01', { costs: [rent] }), '2027-01')
  assert.deepEqual([january.costs.map(row => [row.id, row.pocket_id]), january.income], [[['rent', undefined], ['fee', undefined]], []])
})

test('a monthly share is added to the pocket in its month only', () => {
  const plan = household({ months: {
    '2026-12': month({ costs: [rent], pockets: [{ pocket_id: 'bills', amount_cents: 1000 }] }), '2027-01': month({ costs: [rent], pockets: [{ pocket_id: 'bills', amount_cents: 2000 }] }), '2027-03': month({ costs: [rent] }),
  } })
  const put = (source: Household) => Object.fromEntries(Object.entries(source.db.budget!.months).map(([key, { pockets }]) => [key, pockets.map(line => line.amount_cents)]))
  const saved = edit(plan, '2027-01', { costs: [{ ...fee, pocket_id: 'bills', repeat: { every: 3, first: '2027-02' }, share_cents: 1836 }] })
  assert.deepEqual(put(saved), { '2026-12': [1000], '2027-01': [3836], '2027-03': [] })
  assert.deepEqual(put(edit(saved, '2027-03', { costs: [{ id: 'fee', share_cents: 64 }], pockets: [{ pocket_id: 'bills', amount_cents: 1900 }] })), { '2026-12': [1000], '2027-01': [3836], '2027-03': [1964] })
  for (const values of [{ id: 'fee', pocket_id: null }, { id: 'fee', amount_cents: null }, { id: 'fee', repeat: { every: 1 } }, { id: 'rent', pocket_id: 'bills' }] as CostEdit[]) {
    assert.throws(() => edit(saved, '2027-01', { costs: [{ ...values, share_cents: 100 }] }), /A monthly share needs a pocket and a repeat of 2 months or more/)
  }
  const continued = schedule(household({ months: filled(['2026-12', '2027-03']) }), '2026-12', { every: 3, first: '2026-12' })
  const only = edit(continued, '2026-12', { costs: [{ id: 'fee', pocket_id: 'bills', share_cents: 1836 }] })
  assert.deepEqual(put(only), { '2026-12': [1836], '2027-03': [] })
  assert.deepEqual([...['2026-12', '2027-03'].map(key => show(only, key).costs[1]), only.db.budget!.repeats!.costs[0]].map(row => row.pocket_id), ['bills', undefined, 'bills'])
})

test('a monthly share leaves the months that are already filled as they are', () => {
  const months = monthRange('2027-01', '2027-06')
  const plan = household({ months: filled(months, [rent, { ...fee, amount_cents: 12000 }]), pockets: [{ id: 'bills', name: 'Bills', open_from: '2026-01' }] })
  const change = { id: 'fee', amount_cents: 36000, pocket_id: 'bills', repeat: { every: 3 as const, first: '2027-01' } }
  const bills = (source: Household) => months.flatMap(key => show(source, key).costs.filter(row => row.id === 'fee').map(row => [key, row.amount_cents, row.pocket_id]))
  const saved = edit(plan, '2027-01', { costs: [{ ...change, share_cents: 12000 }] })
  assert.deepEqual([bills(saved), months.map(key => show(saved, key).pockets[0].balance_cents)], [[['2027-01', 36000, 'bills'], ['2027-04', 12000, undefined]], months.map(() => -24000)])
  assert.deepEqual(bills(edit(plan, '2027-01', { costs: [change] })), bills(saved))
})

const share = { pocket_id: 'bills', amount_cents: 1836 }
function paidFromBills() {
  let plan = household({ months: { '2027-01': month({ costs: [rent], pockets: [share] }) }, movements: [
    { id: 'start', date: '2026-12-31', from: { kind: 'existing' }, to: { kind: 'pocket', id: 'bills' }, amount_cents: 1000, note: '' },
  ] }, [point('lantern', '2027-01', 3000), point('lantern', '2027-04', 3000)])
  plan = schedule(plan, '2027-02', { every: 3, first: '2027-04' }, { pocket_id: 'bills' })
  for (const [key, from] of [['2027-02', '2027-01'], ['2027-03', '2027-02'], ['2027-04', '2027-03']]) plan = copyMonth(plan, key, from)
  return plan
}

test('a bill paid from a pocket lowers the pocket and is spent, but takes nothing from the income of its month', () => {
  const plan = paidFromBills()
  const april = show(plan, '2027-04')
  assert.deepEqual(april.totals, {
    income_cents: 300000, costs_cents: 100000, from_pockets_cents: 5508, pockets_cents: 1836, wealth_cents: 0, moved_in_cents: 0, moved_out_cents: 0,
    left_cents: 198164, spent_cents: 105508, kept_cents: 194492,
  })
  const { opening_cents, in_cents, out_cents, balance_cents } = april.pockets[0]
  assert.deepEqual([opening_cents, in_cents, out_cents, balance_cents], [6508, 1836, 5508, 2836])
  assert.equal(april.costs[1].pocket, 'Bills')
  const line = april.ledger.find(row => row.id === 'cost:fee:2027-04')
  assert.deepEqual([line?.from, line?.to], [{ kind: 'pocket', id: 'bills', label: 'Bills' }, { kind: 'cost', id: 'fee', label: 'Broadcast fee', category: 'Home' }])
  assert.deepEqual(pocketHistory(read(plan), 'bills')?.lines.map(row => [row.id, row.date, row.delta_cents, row.balance_cents]), [
    ['cost:fee:2027-04', '2027-04-15', -5508, 2836], ['pocket:bills:2027-04', null, 1836, 8344], ['pocket:bills:2027-03', null, 1836, 6508],
    ['pocket:bills:2027-02', null, 1836, 4672], ['pocket:bills:2027-01', null, 1836, 2836], ['start', '2026-12-31', 1000, 1000],
  ])
  const summary = budgetOverview(read(plan), '2027-04').history.at(-1)!
  assert.deepEqual([summary.categories.map(row => row.amount_cents), summary.totals.costs_cents], [[100000], 100000])
})

test('a pocket names its bills, the monthly share and the first month it is short', () => {
  const plan = edit(paidFromBills(), '2027-04', { costs: [
    { id: 'cover', name: 'Tyre cover', category_id: 'home', amount_cents: 300, pocket_id: 'bills' },
    { id: 'gift', name: 'Gift', category_id: 'home', amount_cents: 100, pocket_id: 'bills', repeat: { every: 0 } },
    { id: 'check', name: 'Car check', category_id: 'home', amount_cents: 24001, pocket_id: 'bills', repeat: { every: 24, first: '2028-11' } },
  ] })
  const april = show(plan, '2027-04').pockets[0]
  assert.deepEqual(april.bills?.map(bill => [bill.id, bill.every, bill.next, bill.share_cents]), [['cover', 1, '2027-04', 300], ['fee', 3, '2027-04', 1836], ['check', 24, '2028-11', 1001]])
  assert.equal(april.needed_cents, 3137)
  assert.equal(april.balance_cents, 2436)
  assert.deepEqual(april.short, { month: '2028-11', amount_cents: 6 * 5508 + 24001 - 2436 - 19 * (3137 - 300) })
  assert.equal(show(edit(plan, '2027-04', { pockets: [{ pocket_id: 'bills', amount_cents: 1836 + 710 }] }), '2027-04').pockets[0].short, undefined)

  const later = copyMonth(plan, '2027-07', '2027-04')
  const spent = { ...later, db: { ...later.db, budget: { ...later.db.budget!, movements: [...later.db.budget!.movements,
    { id: 'out', date: '2027-06-02', from: { kind: 'pocket' as const, id: 'bills' }, to: { kind: 'available' as const }, amount_cents: 9000, note: '' }] } } }
  assert.deepEqual(show(spent, '2027-04').pockets[0].short, { month: '2027-06', amount_cents: 9000 + 6 * 5508 + 24001 - 2436 - 1536 - 18 * 2837 })
  const ahead = show(plan, '2027-06').pockets[0]
  assert.deepEqual([ahead.bills?.map(bill => bill.next), ahead.short], [['2027-06', '2027-07', '2028-11'], april.short])
  assert.equal(show(household(), '2027-04').pockets[0].bills, undefined)
})

test('one top-up covers every bill of the next 24 months', () => {
  const card = (id: string, amount_cents: number, first: string) => ({ ...fee, id, amount_cents, pocket_id: 'bills', repeat: { every: 12 as const, first } })
  let plan = edit(household({ months: filled(['2026-12']) }), '2026-12', { costs: [card('tyres', 12000, '2027-02'), card('club', 24000, '2027-06')] })
  const short = (source: Household, key = '2026-12') => show(source, key).pockets[0].short
  assert.deepEqual(short(plan), { month: '2027-02', amount_cents: 36000 - 6 * 3000 })
  assert.deepEqual(short(plan, '2027-03'), short(plan))
  plan = edit(plan, '2026-12', { pockets: [{ pocket_id: 'bills', amount_cents: 18000 }] })
  assert.equal(short(plan), undefined)
  for (const key of ['2027-01', '2027-02', '2027-03']) {
    plan = copyMonth(plan, key, '2026-12')
    assert.equal(short(plan, key), undefined, key)
  }
  const less = edit(plan, '2027-03', { pockets: [{ pocket_id: 'bills', amount_cents: 0 }] })
  assert.equal(short(less, '2027-03'), undefined)
  const spent = edit(household({ months: filled(['2026-12']) }), '2026-12', { costs: [card('tyres', 12000, '2026-12')] })
  assert.deepEqual(short(spent), { month: '2026-12', amount_cents: 12000 })
  assert.deepEqual(short(household({ months: filled(['2026-12'], [{ ...rent, pocket_id: 'bills' }]) }), '2027-01'), { month: '2027-01', amount_cents: 100000 })
})

test('a pocket looks 24 months ahead and not further, and a bill can be due later than that', () => {
  const plan = edit(household({ months: filled(['2026-12']) }), '2026-12', {
    costs: [{ ...fee, amount_cents: 2400, pocket_id: 'bills', repeat: { every: 24, first: '2028-11' } }], pockets: [{ pocket_id: 'bills', amount_cents: 100 }],
  })
  const spend = (date: string) => {
    const source = structuredClone(plan)
    source.db.budget!.movements.push({ id: 'out', date, from: { kind: 'pocket', id: 'bills' }, to: { kind: 'available' }, amount_cents: 5000, note: '' })
    return show(source, '2026-12').pockets[0].short
  }
  assert.deepEqual([show(plan, '2026-12').pockets[0].short, spend('2028-12-31'), spend('2029-01-01')], [undefined, { month: '2028-12', amount_cents: 4900 }, undefined])
  const early = show(plan, '2026-08')
  assert.deepEqual([early.later.costs[0].next, early.pockets[0].bills?.[0].next, show(plan, '2028-12').later.costs[0].next], ['2028-11', '2028-11', '2030-11'])
})

test('a pocket bill shows the amount of the month it names', () => {
  let plan = schedule(household({ months: filled(['2026-12', '2027-01', '2027-04']) }), '2027-01', { every: 3, first: '2027-01' }, { pocket_id: 'bills' })
  plan = edit(plan, '2027-04', { costs: [{ id: 'fee', amount_cents: 6000 }] })
  const bill = (key: string) => { const { next, amount_cents, share_cents } = show(plan, key).pockets[0].bills![0]; return [next, amount_cents, share_cents] }
  assert.deepEqual(['2026-12', '2027-01', '2027-02', '2027-05'].map(bill), [['2027-01', 5508, 2000], ['2027-01', 5508, 2000], ['2027-04', 6000, 2000], ['2027-07', 6000, 2000]])
})

test('a cost already paid from a closed pocket can still be changed, its amount only while the pocket ends at 0', () => {
  const plan = household({ pockets: [{ id: 'bills', name: 'Bills', open_from: '2026-12', closed_at: '2027-01' }], movements: [
    { id: 'start', date: '2026-12-31', from: { kind: 'existing' }, to: { kind: 'pocket', id: 'bills' }, amount_cents: 5508, note: '' }],
  months: { '2027-01': month({ costs: [{ ...fee, pocket_id: 'bills' }] }) } })
  assert.equal(show(edit(plan, '2027-01', { costs: [{ id: 'fee', name: 'Radio fee', pocket_id: 'bills' }] }), '2027-01').costs[0].name, 'Radio fee')
  assert.throws(() => edit(plan, '2027-01', { costs: [{ id: 'fee', amount_cents: 6000 }] }), /The pocket "Bills" has -4\.92 EUR at the end of 2027-01\. It must be 0 to close/)
})

test('a closed pocket no longer pays a copied cost and no repeating one', () => {
  const plan = household({ pockets: [{ id: 'bills', name: 'Bills', open_from: '2027-01', closed_at: '2027-01' }], months: { '2027-01': month({ costs: [{ ...rent, amount_cents: 0, pocket_id: 'bills' }] }) } })
  const copied = copyMonth(plan, '2027-02', '2027-01')
  assert.deepEqual([copied.db.budget?.months['2027-02'].costs[0].pocket_id, expected(plan, '2027-02')?.length], [undefined, 1])
  assert.throws(() => edit(plan, '2027-02', { costs: [{ ...fee, pocket: 'bills' }] }), /The pocket "Bills" was closed in 2027-01\. Open it again first\./)
  assert.throws(() => schedule(plan, '2027-01', { every: 3, first: '2027-01' }, { amount_cents: 0, pocket: 'bills' }), /The pocket "Bills" was closed in 2027-01/)
})

test('a month that is not filled yet shows what a copy would bring', () => {
  const plan = edit(schedule(household({ months: { '2026-12': month({ costs: [rent], wealth: [{ asset_id: 'fund', amount_cents: 500 }], income_days: { lantern: 25 } }) } },
    [point('lantern', '2026-12', 3000), point('lantern', '2027-02', 3100)]), '2026-12', { every: 3, first: '2027-01' }),
  '2026-12', { income: [{ asset_id: 'bonus', amount_cents: 90000, day: 20, repeat: { every: 12, first: '2027-01' } }] })
  const salary = { owner_id: 'alex', owner: 'Alex', category_id: 'salary', category: 'Salary', color: '#089981', icon: 'briefcase' }
  const home = { category: 'Home', color: '#387adc', category_icon: 'house' }
  assert.deepEqual(show(plan, '2027-01').expected, {
    income: [
      { asset_id: 'lantern', name: 'Lantern Works', ...salary, amount_cents: 300000, previous_cents: 300000, day: 25, date: '2027-01-25', continued: true },
      { asset_id: 'bonus', name: 'Lantern bonus', ...salary, amount_cents: 90000, previous_cents: null, day: 20, date: '2027-01-20', every: 12 },
    ],
    costs: [
      { ...rent, ...home, previous_cents: 100000, date: '2027-01-01' },
      { ...fee, every: 3, ...home, previous_cents: null, date: '2027-01-15' },
    ],
    wealth: [{ asset_id: 'fund', name: 'World Fund', owner: 'Alex', kind: 'asset', color: '#825bce', amount_cents: 500, previous_cents: 500, date: null }],
  })
  const copied = copyMonth(plan, '2027-01', '2026-12')
  assert.deepEqual([show(copied, '2027-01').income.length + show(copied, '2027-01').costs.length + show(copied, '2027-01').wealth.length, expected(copied, '2027-01')], [5, undefined])
  assert.deepEqual(expected(plan, '2027-02')?.map(row => row.item_id), ['rent', 'fund'])
  assert.deepEqual([expected(plan, '2026-11'), expected(plan, '2026-12')], [undefined, undefined])

  const { later, monthly_income } = show(plan, '2026-12')
  assert.deepEqual(monthly_income, ['lantern'])
  assert.deepEqual([later.costs.map(row => [row.id, row.next, row.category]), later.income], [[['fee', '2027-01', 'Home']], [
    { id: 'bonus', name: 'Lantern bonus', every: 12, next: '2027-01', change_in: '2026-12', day: 20, amount_cents: 90000, category_id: 'salary', category: 'Salary', color: '#089981', icon: 'briefcase' }]])
  const cleared = { ...plan, db: clearMonth(plan.db, '2026-12') }
  assert.deepEqual(expected(cleared, '2027-01')?.map(row => row.item_id), ['bonus', 'fee'])
  assert.deepEqual(expected(cleared, '2026-12'), [])
})

test('income repeats with its amounts and keeps what is already recorded', () => {
  const current = '2027-05'
  const months = filled(['2027-01', '2027-02', '2027-04', '2027-06', '2027-07', '2027-10'])
  const points = ['2027-01', '2027-02', '2027-06', '2027-07'].map(key => point('bonus', key, 500))
  const change = (source: Household, key: string, income: NonNullable<MonthEdit['income']>[number]) => patchMonth(source, key, { income: [income] }, current)
  const quarterly = change(household({ months }, points), '2027-01', { asset_id: 'bonus', amount_cents: 70000, day: 9, repeat: { every: 3, first: '2027-01' } })
  assert.deepEqual(quarterly.points.sort((a, b) => a.year_month.localeCompare(b.year_month)).map(p => [p.year_month, p.value]),
    [['2027-01', 700], ['2027-02', 500], ['2027-04', 700], ['2027-07', 500], ['2027-10', 700]])
  assert.deepEqual(quarterly.db.budget?.repeats?.income, [{ asset_id: 'bonus', every: 3, first: '2027-01', amount_cents: 70000, day: 9 }])
  assert.deepEqual([show(quarterly, '2027-04').income[0].date, show(quarterly, '2027-04').income[0].every], ['2027-04-09', 3])
  assert.deepEqual(received(copyMonth(quarterly, '2027-08', '2027-07')), received(quarterly))
  assert.equal(copyMonth(quarterly, '2028-01', '2027-06').points.find(p => p.year_month === '2028-01')?.value, 700)

  const older = change(quarterly, '2027-01', { asset_id: 'bonus', amount_cents: 1000 })
  const newest = change(older, '2027-10', { asset_id: 'bonus', amount_cents: 80000, day: null })
  assert.deepEqual([older, newest].map(({ db }) => db.budget?.repeats?.income[0]), [
    { asset_id: 'bonus', every: 3, first: '2027-01', amount_cents: 70000, day: 9 }, { asset_id: 'bonus', every: 3, first: '2027-01', amount_cents: 80000 }])
  const coming = change(newest, '2027-11', { asset_id: 'bonus', amount_cents: 90000 })
  assert.deepEqual([received(coming), coming.db.budget?.repeats?.income[0].amount_cents], [received(newest), 90000])

  assert.deepEqual(received(change(newest, '2027-07', { asset_id: 'bonus', amount_cents: 80000, repeat: { every: 3, first: '2027-08' } })), ['2027-01', '2027-02', '2027-04'])
  const stopped = change(newest, '2027-01', { asset_id: 'bonus', amount_cents: null, later: true })
  assert.deepEqual([received(stopped), stopped.db.budget?.repeats?.income], [['2027-02', '2027-04'], [{ asset_id: 'bonus', every: 0 }]])
  assert.deepEqual(received(copyMonth(stopped, '2027-05', '2027-04')), received(stopped))
  const never = change(household({ months: filled(['2027-05']) }), '2027-06', { asset_id: 'bonus', amount_cents: 5000, repeat: { every: 12, first: '2027-09' } })
  assert.equal(change(never, '2027-09', { asset_id: 'bonus', amount_cents: null, later: true }).db.budget?.repeats, undefined)
  const monthly = change(newest, '2027-07', { asset_id: 'bonus', amount_cents: 80000, repeat: { every: 1 } })
  assert.deepEqual([received(monthly), monthly.db.budget?.repeats, received(copyMonth(monthly, '2027-11', '2027-10')).at(-1)], [received(newest), undefined, '2027-11'])
  const once = change(newest, '2027-07', { asset_id: 'bonus', amount_cents: 80000, repeat: { every: 0 } })
  assert.deepEqual([received(once), once.db.budget?.repeats?.income, received(copyMonth(once, '2027-11', '2027-10')).at(-1)], [received(newest), [{ asset_id: 'bonus', every: 0 }], '2027-10'])
  assert.deepEqual([quarterly, monthly, once].map(plan => show(plan, '2027-12').monthly_income), [[], ['bonus'], []])
})

test('income that is not recorded yet is recorded in its due month', () => {
  const plan = edit(household({ months: filled(['2026-12']) }), '2026-12', { income: [{ asset_id: 'bonus', amount_cents: 90000, day: 20, repeat: { every: 12, first: '2027-06' } }] })
  assert.deepEqual([received(plan), plan.db.budget?.repeats?.income[0].first], [[], '2027-06'])
  const june = edit(plan, '2027-06', { income: [{ asset_id: 'bonus', amount_cents: 95000 }] })
  assert.deepEqual([show(june, '2027-06').income[0].date, show(june, '2027-06').filled, june.db.budget?.repeats?.income[0].amount_cents], ['2027-06-20', false, 95000])
  const copied = copyMonth(june, '2027-06', '2026-12')
  assert.deepEqual([show(copied, '2027-06').income[0].day, show(copied, '2027-06').costs.length], [20, 1])
})

test('income that comes just once ignores a first month', () => {
  for (const first of ['2026-10', '2027-01']) {
    const plan = household({ repeats: { costs: [], income: [{ asset_id: 'bonus', every: 0, first }] } }, [point('bonus', '2027-01', 500)])
    const { income: [row], later } = show(plan, '2027-01')
    assert.deepEqual([row.amount_cents, row.earlier, later.income], [50000, undefined, []])
  }
})

test('a source that closes gets no amount after its last month', () => {
  const plan = household({ months: filled(['2027-01', '2027-03', '2027-05']) })
  plan.db.assets = plan.db.assets.map(asset => asset.id === 'bonus' ? { ...asset, closed_at: '2027-03' } : asset)
  const income = (first: string) => ({ income: [{ asset_id: 'bonus', amount_cents: 50000, repeat: { every: 2 as const, first } }] })
  assert.deepEqual(received(edit(plan, '2027-01', income('2027-01'))), ['2027-01', '2027-03'])
  assert.throws(() => edit(plan, '2027-05', income('2027-05')), /"Lantern bonus" was closed in 2027-03/)
})

test('a copy keeps a payment day that is already there', () => {
  const plan = edit(household({ months: filled(['2026-12']) }, [point('lantern', '2026-12', 3000)]), '2027-01', { income: [{ asset_id: 'lantern', amount_cents: 310000, day: 28 }] })
  assert.deepEqual(show(copyMonth(plan, '2027-01', '2026-12'), '2027-01').income.map(row => [row.amount_cents, row.day]), [[310000, 28]])
})

test('closed, archived and hidden income sources stop repeating', () => {
  const repeats = { costs: [], income: [{ asset_id: 'bonus', every: 3 as const, first: '2027-01', amount_cents: 100 }] }
  for (const state of [{ closed_at: '2026-12' }, { archived: true }, { show_until: '2026-12' }]) {
    const plan = household({ months: filled(['2026-12']), repeats })
    plan.db.assets = plan.db.assets.map(asset => asset.id === 'bonus' ? { ...asset, ...state } : asset)
    assert.deepEqual([[...carriedMonth(read(plan), '2027-01').income], show(plan, '2026-12').later.income], [[], []], JSON.stringify(state))
  }
})

const choir = { id: 'choir', name: 'Choir lessons', category_id: 'home', amount_cents: 9500, day: 5 }
const skip = (source: Household, key: string, id = 'choir', left = true) => edit(source, key, { costs: [{ id, skip: left }] })
const skipped = (source: Household, key: string) => show(source, key).skipped?.map(row => [row.id, row.amount_cents])

test('a monthly cost skipped in one month comes back in the next copy with its amount', () => {
  const noted = { ...choir, pocket_id: 'bills', note: 'New teacher' }
  let plan = household({ months: { '2026-11': month({ costs: [rent, { ...noted, amount_cents: 9000 }] }), '2026-12': month({ costs: [rent, noted], pockets: [{ pocket_id: 'bills', amount_cents: 20000 }] }) } })
  const before = show(plan, '2026-12')
  plan = skip(plan, '2026-12')
  const december = show(plan, '2026-12')
  assert.deepEqual([ids(plan, '2026-12'), skipped(plan, '2026-12'), december.skipped![0].previous_cents], [['rent'], [['choir', 9500]], 9000])
  assert.deepEqual([before.totals.from_pockets_cents, december.totals.from_pockets_cents, before.pockets[0].balance_cents, december.pockets[0].balance_cents], [9500, 0, 1500, 11000])
  assert.equal(december.ledger.some(line => line.to.kind === 'cost' && line.to.id === 'choir'), false)
  assert.deepEqual(expected(plan, '2027-01'), [{ item_id: 'rent', amount_cents: 100000 }, { item_id: 'choir', amount_cents: 9500 }])
  assert.equal(show(plan, '2027-01').expected!.costs[1].previous_cents, 9500)
  const january = show(copyMonth(plan, '2027-01', '2026-12'), '2027-01')
  assert.deepEqual([january.costs.map(row => [row.id, row.amount_cents, row.note]), january.skipped], [[['rent', 100000, undefined], ['choir', 9500, undefined]], undefined])
  assert.deepEqual(skip(plan, '2026-12', 'choir', false).db.budget!.months['2026-12'].costs, [rent, noted])
})

test('a cost can be skipped ahead in a month that is not filled yet, and a copy keeps it skipped', () => {
  const plan = household({ months: filled(['2026-12'], [rent, choir]) })
  const july = skip(plan, '2027-07')
  assert.deepEqual([show(july, '2027-07').filled, show(july, '2027-07').filled_months, expected(july, '2027-07'), skipped(july, '2027-07')],
    [false, ['2026-12'], [{ item_id: 'rent', amount_cents: 100000 }], [['choir', 9500]]])
  assert.deepEqual([expected(july, '2027-06')?.length, expected(july, '2027-08')?.length], [2, 2])
  assert.deepEqual(skip(july, '2027-07', 'choir', false).db, plan.db)

  let filledYear = edit(july, '2026-12', { costs: [{ id: 'choir', amount_cents: 9900 }] })
  assert.deepEqual(skipped(filledYear, '2027-07'), [['choir', 9900]])
  for (const [key, from] of [['2027-06', '2026-12'], ['2027-07', '2027-06'], ['2027-08', '2027-07']]) filledYear = copyMonth(filledYear, key, from)
  assert.deepEqual(['2027-06', '2027-07', '2027-08'].map(key => ids(filledYear, key)), [['rent', 'choir'], ['rent'], ['rent', 'choir']])
  assert.deepEqual([skipped(filledYear, '2027-07'), show(filledYear, '2027-08').costs[1].amount_cents], [[['choir', 9900]], 9900])
  assert.deepEqual(ids(skip(filledYear, '2027-07', 'choir', false), '2027-07'), ['rent', 'choir'])
})

test('clearing a month keeps what is skipped in it, and an empty one is removed', () => {
  let plan = skip(copyMonth(household({ months: filled(['2026-12'], [rent, choir]) }), '2027-01', '2026-12'), '2027-01')
  plan = { ...plan, db: clearMonth(plan.db, '2027-01') }
  assert.deepEqual([show(plan, '2027-01').filled, expected(plan, '2027-01'), skipped(plan, '2027-01')], [false, [{ item_id: 'rent', amount_cents: 100000 }], [['choir', 9500]]])
  plan = skip(plan, '2027-01', 'choir', false)
  assert.equal(plan.db.budget!.months['2027-01'], undefined)
  assert.equal(expected(plan, '2027-01')?.length, 2)
})

test('a skipped cost that ends or gets another schedule is no longer skipped', () => {
  const months = filled(['2026-11', '2026-12'], [rent, choir])
  const plan = skip(household({ months }), '2026-12')
  const ended = edit(plan, '2026-11', { costs: [{ id: 'choir', amount_cents: 9500, repeat: { every: 0 }, later: true }] })
  assert.deepEqual([ids(ended, '2026-12'), skipped(ended, '2026-12'), ids(ended, '2026-11'), expected(ended, '2027-01')?.length], [['rent'], undefined, ['rent', 'choir'], 1])
  const stopped = edit(plan, '2026-11', { costs: [{ id: 'choir', amount_cents: null, later: true }] })
  assert.deepEqual([ids(stopped, '2026-11'), skipped(stopped, '2026-12'), expected(stopped, '2027-01')?.length], [['rent'], undefined, 1])
  const quarterly = edit(plan, '2026-11', { costs: [{ id: 'choir', repeat: { every: 3, first: '2026-11' } }] })
  assert.deepEqual([skipped(quarterly, '2026-12'), show(quarterly, '2026-12').later.costs.map(row => [row.id, row.next])], [undefined, [['choir', '2027-02']]])
  const monthly = edit(plan, '2026-11', { costs: [{ id: 'choir', amount_cents: 9900, repeat: { every: 1 } }] })
  assert.deepEqual([ids(monthly, '2026-12'), skipped(monthly, '2026-12')], [['rent'], [['choir', 9500]]])
})

test('a repeating cost skipped in its due month is next due one period later', () => {
  const plan = schedule(household({ months: filled(['2026-12']) }), '2026-12', { every: 3, first: '2027-01' })
  const next = (source: Household) => show(source, '2026-12').later.costs.map(row => row.next)
  const january = skip(plan, '2027-01', 'fee')
  assert.deepEqual([next(plan), next(january), skipped(january, '2027-01'), expected(january, '2027-01')?.length, expected(january, '2027-04')?.length], [['2027-01'], ['2027-04'], [['fee', 5508]], 1, 2])
  assert.deepEqual([january.db.budget!.repeats, next(skip(january, '2027-01', 'fee', false))], [plan.db.budget!.repeats, ['2027-01']])
  const first = edit(january, '2027-01', { costs: [{ name: 'Lamp', category_id: 'home', amount_cents: 4000, repeat: { every: 0 } }] })
  assert.deepEqual([show(first, '2027-01').costs.map(row => row.name), skipped(first, '2027-01')], [['Lamp'], [['fee', 5508]]])
})

test('only a cost of the month can be skipped, and only a skipped one can come back', () => {
  const plan = household({ months: filled(['2026-11', '2026-12'], [rent, choir]) })
  assert.throws(() => skip(plan, '2026-12', 'sofa'), /Choose a cost of this month to skip/)
  assert.throws(() => skip(plan, '2026-10'), /Choose a cost of this month to skip/)
  assert.throws(() => skip(skip(plan, '2026-12'), '2026-12'), /Choose a cost of this month to skip/)
  assert.throws(() => skip(plan, '2026-12', 'choir', false), /This cost is not skipped in this month/)
})

const changeFrom = (source: Household, key: string, amount_cents: number | null, id = 'choir') => edit(source, key, { costs: [{ id, amount_cents, later: true }] })
const costIn = (source: Household, key: string, id = 'choir') => { const { costs, expected } = show(source, key); return [...costs, ...expected?.costs ?? []].find(row => row.id === id) }
const priceIn = (source: Household, key: string) => costIn(source, key)?.amount_cents
const upcomingChange = (source: Household, key: string) => costIn(source, key)?.next_change

test('a monthly cost gets a new price from a month that is not filled yet, and earlier months keep the old one', () => {
  const plan = household({ months: filled(['2026-11', '2026-12'], [rent, choir]) })
  const august = changeFrom(plan, '2027-08', 12000)
  assert.deepEqual(august.db.budget!.changes, [{ id: 'choir', from: '2027-08', amount_cents: 12000 }])
  assert.deepEqual([show(august, '2027-08').filled, show(august, '2027-08').filled_months, august.db.budget!.months], [false, ['2026-11', '2026-12'], plan.db.budget!.months])
  assert.deepEqual(['2026-12', '2027-07', '2027-08', '2028-01'].map(key => priceIn(august, key)), [9500, 9500, 12000, 12000])
  assert.deepEqual(['2026-11', '2026-12', '2027-07', '2027-08'].map(key => upcomingChange(august, key)), [undefined, { from: '2027-08', amount_cents: 12000 }, { from: '2027-08', amount_cents: 12000 }, undefined])
  assert.equal(costIn(august, '2027-08')?.previous_cents, 9500)

  const copies = ['2027-07', '2027-08', '2027-09'].reduce((source, key, index) => copyMonth(source, key, index ? ['2027-07', '2027-08'][index - 1] : '2026-12'), august)
  assert.deepEqual(['2027-07', '2027-08', '2027-09', '2027-10'].map(key => priceIn(copies, key)), [9500, 12000, 12000, 12000])
  const cleared = { ...copies, db: clearMonth(clearMonth(copies.db, '2027-08'), '2027-09') }
  assert.deepEqual([priceIn(cleared, '2027-08'), priceIn(cleared, '2027-10')], [12000, 12000])
})

test('a planned price follows a later rename and can be changed again or taken back', () => {
  const plan = household({ months: filled(['2026-12'], [rent, choir]) })
  let later = changeFrom(changeFrom(plan, '2027-08', 12000), '2028-02', 13000)
  assert.deepEqual(['2027-07', '2027-08', '2028-01', '2028-02'].map(key => priceIn(later, key)), [9500, 12000, 12000, 13000])
  later = edit(later, '2026-12', { costs: [{ id: 'choir', name: 'Choir and piano', amount_cents: 9800, day: 7, repeat: { every: 1 } }] })
  assert.deepEqual(['2027-07', '2027-08'].map(key => { const row = costIn(later, key)!; return [row.name, row.amount_cents, row.date] }), [['Choir and piano', 9800, '2027-07-07'], ['Choir and piano', 12000, '2027-08-07']])
  const again = changeFrom(later, '2027-08', 11000)
  assert.deepEqual(again.db.budget!.changes?.map(change => [change.from, change.amount_cents]), [['2027-08', 11000], ['2028-02', 13000]])
  const back = changeFrom(again, '2027-08', 9800)
  assert.deepEqual([back.db.budget!.changes?.map(change => change.from), priceIn(back, '2027-08'), upcomingChange(back, '2027-01')], [['2028-02'], 9800, { from: '2028-02', amount_cents: 13000 }])
  assert.equal(changeFrom(back, '2028-02', 9800).db.budget!.changes, undefined)
})

test('a monthly cost can end from a month that is not filled yet, and go on again', () => {
  const plan = skip(changeFrom(household({ months: filled(['2026-12'], [rent, choir]) }), '2027-08', 12000), '2027-06')
  const ended = changeFrom(plan, '2027-05', null)
  assert.deepEqual(['2027-04', '2027-05', '2027-06', '2027-08'].map(key => priceIn(ended, key)), [9500, undefined, undefined, undefined])
  assert.deepEqual([show(ended, '2027-05').filled, skipped(ended, '2027-06'), upcomingChange(ended, '2027-01')], [false, undefined, { from: '2027-05', amount_cents: null }])
  assert.deepEqual(ids(copyMonth(ended, '2027-05', '2026-12'), '2027-05'), ['rent'])
  assert.deepEqual(changeFrom(ended, '2027-05', 9500).db, plan.db)
})

test('in a filled month a stop also ends the planned changes, and another schedule replaces them', () => {
  const plan = changeFrom(changeFrom(household({ months: filled(['2026-11', '2026-12'], [rent, choir]) }), '2027-02', 12000), '2027-08', null)
  const other = changeFrom(plan, '2027-03', 90000, 'rent')
  assert.deepEqual(changeFrom(other, '2026-12', null).db.budget!.changes, [{ id: 'rent', from: '2027-03', amount_cents: 90000 }])
  assert.equal(edit(plan, '2026-12', { costs: [{ id: 'choir', amount_cents: 9500, repeat: { every: 0 }, later: true }] }).db.budget!.changes, undefined)
  const quarterly = edit(plan, '2026-12', { costs: [{ id: 'choir', repeat: { every: 3, first: '2026-12' } }] })
  assert.deepEqual([quarterly.db.budget!.changes, priceIn(quarterly, '2027-03')], [undefined, 9500])
  assert.deepEqual(changeFrom(plan, '2026-12', 9900).db.budget!.changes, plan.db.budget!.changes)
  assert.equal(priceIn(changeFrom(plan, '2026-12', 9900), '2027-01'), 9900)
  assert.deepEqual(edit(plan, '2026-12', { costs: [{ id: 'choir', amount_cents: null }] }).db.budget!.changes, plan.db.budget!.changes)
})

test('a planned price counts in the pocket that pays it, and a repeating cost keeps its own amount', () => {
  const months = { '2026-12': month({ costs: [{ ...choir, pocket_id: 'bills' }], pockets: [{ pocket_id: 'bills', amount_cents: 9500 }] }) }
  const plan = changeFrom(household({ months }), '2027-08', 12000)
  const pocket = (key: string) => show(plan, key).pockets[0]
  assert.deepEqual([pocket('2026-12').short, pocket('2027-07').needed_cents, pocket('2027-08').needed_cents, pocket('2027-08').bills?.[0].amount_cents], [{ month: '2027-08', amount_cents: 42500 }, 9500, 12000, 12000])
  const repeating = schedule(household({ months: filled(['2026-12']) }), '2026-12', { every: 3, first: '2027-01' })
  const dearer = changeFrom(repeating, '2027-04', 6000, 'fee')
  assert.deepEqual([dearer.db.budget!.changes, dearer.db.budget!.repeats!.costs[0].amount_cents], [undefined, 6000])
  assert.throws(() => changeFrom(plan, '2027-08', 1, 'sofa'), /Enter a name, a category and an amount/)
})

const sofa = { id: 'sofa', name: 'Sofa', category_id: 'home', amount_cents: 80000, day: 9, every: 0 as const, note: 'Grey' }
const open = (source: Household, key: string) => show(source, key).open_costs?.map(row => row.id)
const openIn = (source: Household, id: string, keys: string[]) => keys.filter(key => open(source, key)?.includes(id))
const nulls = (source: Household) => source.db.budget?.changes?.map(({ id, from }) => [id, from])

test('every cost that began stays listed with an amount of 0 in the months without it', () => {
  const months = { ...filled(['2026-10', '2026-11', '2026-12', '2027-01']), '2026-11': month({ costs: [rent, sofa] }) }
  const plan = schedule(household({ months }), '2026-12', { every: 12, first: '2026-12' })
  assert.deepEqual(['2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-12'].map(key => open(plan, key)), [undefined, undefined, ['sofa'], ['fee', 'sofa'], ['fee', 'sofa'], ['sofa']])
  const january = show(plan, '2027-01')
  assert.deepEqual(january.open_costs, [
    { ...fee, amount_cents: 0, every: 12, category: 'Home', color: '#387adc', category_icon: 'house', previous_cents: 5508, date: '2027-01-15' },
    { id: 'sofa', name: 'Sofa', category_id: 'home', amount_cents: 0, day: 9, every: 0, category: 'Home', color: '#387adc', category_icon: 'house', previous_cents: null, date: '2027-01-09' },
  ])
  assert.deepEqual([january.costs.length, january.ledger.length, january.totals.costs_cents, show(plan, '2027-02').filled], [1, 1, 100000, false])
  const ahead = schedule(household({ months: filled(['2026-11', '2026-12']) }), '2026-12', { every: 12, first: '2027-06' })
  assert.deepEqual(['2026-11', '2026-12', '2027-01', '2027-06', '2027-07'].map(key => open(ahead, key)), [undefined, ['fee'], ['fee'], undefined, ['fee']])
})

test('a monthly cost is listed in a gap and no longer after its last month', () => {
  const months = { ...filled(['2026-08', '2026-10'], [rent, fee]), ...filled(['2026-09', '2026-11', '2026-12']) }
  assert.deepEqual(openIn(household({ months }), 'fee', ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01']), ['2026-09'])
})

test('a stopped cost is not listed any more, but stays in the months before', () => {
  const keys = ['2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01']
  const quarterly = schedule(household({ months: filled(keys) }), '2026-08', { every: 3, first: '2026-08' })
  assert.deepEqual(openIn(quarterly, 'fee', keys), ['2026-09', '2026-10', '2026-12', '2027-01'])
  const stopped = edit(quarterly, '2026-12', { costs: [{ id: 'fee', amount_cents: null, later: true }] })
  assert.deepEqual([openIn(stopped, 'fee', keys), nulls(stopped), withFee(stopped)], [['2026-09', '2026-10'], [['fee', '2026-12']], ['2026-08', '2026-11']])
  const kept = edit(quarterly, '2026-08', { costs: [{ id: 'fee', repeat: { every: 0 }, later: true }] })
  assert.deepEqual([openIn(kept, 'fee', keys), nulls(kept)], [[], [['fee', '2026-09']]])
  const monthly = edit(household({ months: filled(keys, [rent, fee]) }), '2026-10', { costs: [{ id: 'fee', repeat: { every: 0 }, later: true }] })
  assert.deepEqual([openIn(monthly, 'fee', keys), monthly.db.budget?.changes], [[], undefined])
})

test('a cost of just once is removed for good and can come back', () => {
  const keys = ['2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02']
  const plan = household({ months: { ...filled(keys), '2026-09': month({ costs: [rent, sofa] }), '2026-12': month({ costs: [rent, { ...sofa, amount_cents: 100 }] }) } })
  const remove = (source: Household, key: string) => edit(source, key, { costs: [{ id: 'sofa', amount_cents: null }] })
  assert.deepEqual(openIn(plan, 'sofa', keys), ['2026-10', '2026-11', '2027-01', '2027-02'])
  assert.deepEqual(openIn(remove(plan, '2026-11'), 'sofa', keys), ['2026-10', '2027-01', '2027-02'])
  const line = remove(plan, '2026-12')
  assert.deepEqual([ids(line, '2026-12'), openIn(line, 'sofa', keys), nulls(line)], [['rent'], ['2026-10', '2026-11'], [['sofa', '2026-12']]])
  assert.deepEqual(nulls(remove(plan, '2026-09')), undefined)
  assert.deepEqual(openIn(remove(remove(plan, '2027-01'), '2027-01'), 'sofa', keys), ['2026-10', '2026-11'])
  const { note: _note, every: _every, ...bought } = sofa
  const again = edit(line, '2026-12', { costs: [{ ...bought, repeat: { every: 0 } }] })
  assert.deepEqual([ids(again, '2026-12'), openIn(again, 'sofa', keys), nulls(again)], [['rent', 'sofa'], ['2026-10', '2026-11', '2027-01', '2027-02'], undefined])
})

test('an amount for a listed cost adds its line to this month only', () => {
  const months = { ...filled(['2026-10', '2026-11', '2026-12', '2027-01']), '2026-10': month({ costs: [rent, { ...sofa, pocket_id: 'bills' }, { ...fee, id: 'gap', name: 'Gap' }] }), '2027-01': month({ costs: [rent, { ...fee, id: 'gap', name: 'Gap' }] }) }
  const plan = schedule(household({ months }), '2026-11', { every: 12, first: '2026-11' })
  const added = edit(plan, '2026-12', { costs: [{ id: 'fee', amount_cents: 700, add: true, note: 'Extra' }, { id: 'sofa', amount_cents: 900, add: true }, { id: 'gap', amount_cents: 0, add: true }] })
  assert.deepEqual(added.db.budget!.months['2026-12'].costs.slice(1), [
    { ...fee, amount_cents: 700, every: 0, note: 'Extra' }, { id: 'sofa', name: 'Sofa', category_id: 'home', amount_cents: 900, day: 9, every: 0, pocket_id: 'bills' }, { ...fee, id: 'gap', name: 'Gap', amount_cents: 0 },
  ])
  assert.deepEqual([added.db.budget!.repeats, amounts(added), open(added, '2026-12'), open(added, '2027-01')], [plan.db.budget!.repeats, { '2026-11': 5508, '2026-12': 700 }, undefined, ['fee', 'sofa']])
  const without = edit(added, '2026-12', { costs: [{ id: 'fee', amount_cents: null }] })
  assert.deepEqual([open(without, '2026-12'), nulls(without)], [['fee'], undefined])
  assert.equal(edit(added, '2026-12', { costs: [{ id: 'fee', amount_cents: 800, add: true }] }).db.budget!.repeats!.costs[0].amount_cents, 5508)
  assert.throws(() => edit(plan, '2026-12', { costs: [{ id: 'boat', amount_cents: 1, add: true }] }), /not in the list of this month/)
  const closed = { ...plan, db: { ...plan.db, budget: { ...plan.db.budget!, pockets: [{ id: 'bills', name: 'Bills', open_from: '2026-01', closed_at: '2026-11' }] } } }
  assert.deepEqual(['2026-11', '2026-12'].map(key => show(closed, key).open_costs!.find(row => row.id === 'sofa')!.pocket), ['Bills', undefined])
})

const ahead = ['2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03']
const closed = (source: Household, id = 'fee', keys = ahead) => keys.filter(key => show(source, key).closed?.costs?.some(row => row.id === id))
const stop = (source: Household, key: string, id = 'fee') => edit(source, key, { costs: [{ id, amount_cents: null, later: true }] })
const keepThenStop = (source: Household, key: string) => edit(source, key, { costs: [{ id: 'fee', repeat: { every: 0 }, later: true }] })
const reopen = (source: Household, key: string, id = 'fee') => edit(source, key, { costs: [{ id, reopen: true }] })

test('a stopped cost is shown as closed with an amount of 0 in the month it stops from, and only there', () => {
  const plan = household({ months: filled(ahead.slice(0, 5), [rent, { ...fee, note: 'Old' }]) })
  const stopped = stop(plan, '2026-11')
  assert.deepEqual([closed(stopped), openIn(stopped, 'fee', ahead), nulls(stopped)], [['2026-11'], [], undefined])
  const november = show(stopped, '2026-11')
  assert.deepEqual(november.closed, { costs: [{ ...fee, amount_cents: 0, category: 'Home', color: '#387adc', category_icon: 'house', previous_cents: 5508, date: '2026-11-15' }] })
  assert.deepEqual([ids(stopped, '2026-11'), november.ledger.length, november.totals.costs_cents], [['rent'], 1, 100000])
  assert.deepEqual(ids(copyMonth(stopped, '2027-01', '2026-11'), '2027-01'), ['rent'])
  assert.deepEqual(closed(keepThenStop(plan, '2026-10')), ['2026-11'])
  const coming = stop(plan, '2027-02')
  assert.deepEqual([closed(coming), nulls(coming), show(coming, '2027-02').filled, expected(coming, '2027-01')?.length, expected(coming, '2027-02')?.length], [['2027-02'], [['fee', '2027-02']], false, 2, 1])
  assert.deepEqual(closed(keepThenStop(plan, '2026-12')), ['2027-01'])
})

test('a stopped repeating cost is closed in its month, and one that ended long ago in the first filled month after it', () => {
  const plan = schedule(household({ months: filled(ahead.slice(0, 5)) }), '2026-09', { every: 3, first: '2026-09' })
  const stopped = stop(plan, '2026-11')
  assert.deepEqual([closed(stopped), openIn(stopped, 'fee', ahead), show(stopped, '2026-11').closed!.costs![0].every], [['2026-11'], ['2026-10'], 3])
  assert.deepEqual(closed(household({ months: { ...filled(['2026-08'], [rent, fee]), ...filled(['2026-11', '2026-12']) } })), ['2026-11'])
  const gap = household({ months: { ...filled(['2026-08', '2026-10'], [rent, fee]), ...filled(['2026-09', '2026-11', '2026-12']) } })
  assert.deepEqual([closed(gap), openIn(gap, 'fee', ahead)], [['2026-11'], ['2026-09']])
})

test('a cost that is not due, skipped or of one month and never stopped is not closed', () => {
  const plan = skip(schedule(household({ months: { ...filled(ahead.slice(0, 5)), '2026-08': month({ costs: [rent, sofa] }) } }), '2026-09', { every: 3, first: '2026-09' }), '2026-12', 'rent')
  assert.deepEqual(['fee', 'sofa', 'rent'].map(id => closed(plan, id)), [[], [], []])
})

test('a cost of just once is closed in the month it is stopped from, and opens again without an amount', () => {
  const plan = household({ months: { ...filled(ahead.slice(0, 5)), '2026-08': month({ costs: [rent, sofa] }), '2026-09': month({ costs: [rent, { ...sofa, amount_cents: 100 }] }) } })
  const stopped = stop(plan, '2026-11', 'sofa')
  assert.deepEqual([closed(stopped, 'sofa'), openIn(stopped, 'sofa', ahead), nulls(stopped)], [['2026-11'], ['2026-10'], [['sofa', '2026-11']]])
  const { note: _note, ...bare } = sofa
  assert.deepEqual(show(stopped, '2026-11').closed!.costs, [{ ...bare, amount_cents: 0, category: 'Home', color: '#387adc', category_icon: 'house', previous_cents: null, date: '2026-11-09' }])
  assert.deepEqual([show(stopped, '2026-11').totals.costs_cents, ids(stopped, '2026-11')], [100000, ['rent']])
  const back = reopen(stopped, '2026-11', 'sofa')
  assert.deepEqual([back.db.budget!.months, back.db.budget!.repeats, nulls(back)], [plan.db.budget!.months, plan.db.budget!.repeats, undefined])
  assert.deepEqual([closed(back, 'sofa'), openIn(back, 'sofa', ahead)], [[], ahead.slice(2)])
  assert.deepEqual(closed(stop(plan, '2027-02', 'sofa'), 'sofa'), ['2027-02'])
})

test('a closed monthly cost opens again with its last amount in its month only', () => {
  const plan = household({ months: filled(ahead.slice(0, 5), [rent, fee]) })
  const back = reopen(stop(plan, '2026-10'), '2026-10')
  assert.deepEqual([withFee(back), amounts(back)['2026-10'], closed(back)], [['2026-08', '2026-09', '2026-10'], 5508, ['2026-11']])
  assert.deepEqual(reopen(stop(plan, '2027-02'), '2027-02').db, plan.db)
  assert.deepEqual(reopen(keepThenStop(plan, '2026-12'), '2027-01').db, plan.db)
  const filledMonth = reopen(keepThenStop(plan, '2026-10'), '2026-11')
  assert.deepEqual([withFee(filledMonth), filledMonth.db.budget!.months['2026-10'].costs[1].every, closed(filledMonth)], [['2026-08', '2026-09', '2026-10', '2026-11'], undefined, ['2026-12']])
  assert.throws(() => reopen(plan, '2026-10'), /Choose a cost that was closed in this month/)
  assert.throws(() => reopen(stop(plan, '2026-10'), '2026-11'), /Choose a cost that was closed in this month/)
})

test('a closed repeating cost opens again with its rhythm', () => {
  const plan = schedule(household({ months: filled(ahead.slice(0, 5)) }), '2026-09', { every: 3, first: '2026-09' })
  const back = reopen(stop(plan, '2026-11'), '2026-11')
  assert.deepEqual([back.db.budget!.repeats!.costs, nulls(back), withFee(back)], [[{ ...fee, every: 3, first: '2026-12' }], undefined, ['2026-09']])
  const due = reopen(stop(plan, '2026-12'), '2026-12')
  assert.deepEqual([withFee(due), closed(due), due.db.budget!.repeats!.costs[0].first], [['2026-09', '2026-12'], [], '2026-12'])
  const august = schedule(household({ months: filled(ahead.slice(0, 5)) }), '2026-08', { every: 3, first: '2026-08' })
  const kept = reopen(keepThenStop(august, '2026-11'), '2026-12')
  assert.deepEqual([kept.db.budget!.repeats!.costs[0].first, kept.db.budget!.months, nulls(kept)], ['2027-02', august.db.budget!.months, undefined])
  assert.deepEqual(closed(keepThenStop(plan, '2026-09')), ['2026-10'])
  const monthly = schedule(household({ months: filled(['2026-08', '2026-09', '2026-10'], [rent, fee]) }), '2026-10', { every: 3, first: '2026-10' })
  assert.deepEqual(reopen(stop(monthly, '2026-12'), '2026-12').db.budget!.repeats!.costs, [{ ...fee, every: 3, first: '2027-01', since: '2026-12' }])
})

test('a cost that was closed while it was missing opens again without a line', () => {
  const months = { ...filled(ahead.slice(0, 5)), '2026-08': month({ costs: [rent, fee] }), '2026-09': month({ costs: [rent, { ...fee, every: 0 as const }] }) }
  const plan = household({ months })
  const stopped = edit(household({ months: { ...months, '2026-10': month({ costs: [rent, { ...fee, every: 0 as const }] }) } }), '2026-11', { costs: [{ id: 'fee', amount_cents: null }] })
  assert.deepEqual([closed(plan), closed(stopped), nulls(stopped)], [['2026-10'], ['2026-11'], [['fee', '2026-11']]])
  const back = reopen(stopped, '2026-11')
  assert.deepEqual([withFee(back), openIn(back, 'fee', ahead), nulls(back)], [['2026-08', '2026-09', '2026-10'], ['2026-11', '2026-12', '2027-01', '2027-02', '2027-03'], undefined])
})

test('a closed income source and a closed asset are shown with 0 in their closing month', () => {
  const close = (source: Household, id: string, closed_at: string) => ({ ...source, db: { ...source.db, assets: source.db.assets.map(asset => asset.id === id ? { ...asset, closed_at } : asset) } })
  const months = { ...filled(ahead.slice(0, 5)), '2026-10': month({ costs: [rent], wealth: [{ asset_id: 'fund', amount_cents: 20000 }] }) }
  const plan = household({ months }, [point('lantern', '2026-10', 3000), point('bonus', '2026-12', 100)])
  const source = close(close(plan, 'lantern', '2026-12'), 'fund', '2026-12')
  const rows = (key: string) => show(source, key).closed
  const december = rows('2026-12')!
  assert.deepEqual([december.income!.map(row => [row.name, row.amount_cents]), december.wealth!.map(row => [row.name, row.amount_cents, row.previous_cents]), december.costs], [[['Lantern Works', 0]], [['World Fund', 0, null]], undefined])
  assert.deepEqual([rows('2026-11'), rows('2027-01'), show(source, '2026-12').totals], [undefined, undefined, show(plan, '2026-12').totals])
  const paid = show(close(plan, 'bonus', '2026-12'), '2026-12')
  assert.deepEqual([paid.income.map(row => [row.name, row.amount_cents, row.closed]), paid.closed], [[['Lantern bonus', 10000, true]], undefined])
  const last = show(close(plan, 'fund', '2026-10'), '2026-10')
  assert.deepEqual([last.wealth.map(row => [row.amount_cents, row.closed]), last.closed], [[[20000, true]], undefined])
  assert.equal(show(close(household({ months: filled(['2026-12']) }), 'fund', '2026-12'), '2026-12').closed, undefined)
})
