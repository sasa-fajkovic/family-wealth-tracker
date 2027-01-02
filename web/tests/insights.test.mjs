import assert from 'node:assert/strict'
import test from 'node:test'
import { costEntries, incomeEntries, monthsOf, moneyView, pocketEntries, wealthEntries } from '../src/design/insights/money.ts'

const people = [{ id: 'a', name: 'Alex' }, { id: 'b', name: 'Blair' }]
const months = ['2026-10', '2026-11', '2026-12', '2027-01']

function source(asset_id, person_id, values, category = 'Salary') {
  return {
    person_id, asset_id, asset_name: 'Job', category_id: category.toLowerCase(), category_name: category,
    values: values.map(n => n ?? 0), observation_status: values.map(n => n === null ? 'missing' : 'observed'),
  }
}
const income = incomeEntries({ months, asset_series: [
  source('first', 'a', [10.1, null, 0, null]),
  source('second', 'a', [0.2, null, -1.02, 50], 'Side'),
  source('third', 'b', [5, null, null, null]),
  source('never', 'b', [null, null, null, null]),
] }, people, [{ id: 'first', closed_at: '2026-11' }, { id: 'second', closed_at: '2026-12', show_until: '2026-12' }, { id: 'third', show_until: '2026-10' }], '2026-12')
const view = (entries, change = {}) => moneyView(entries, { months, end: 3, grouping: 'person', hidden: new Set(), ...change })
const rows = ({ rows }) => rows.map(({ id, total, state }) => [id, total, state])

test('income keeps cents, signed amounts and months without an entry apart, and averages only the months up to now', () => {
  const all = view(income)
  assert.deepEqual(all.values, [15.3, null, -1.02, 50])
  assert.deepEqual([all.total, all.average, all.latest, all.previous], [64.28, 7.14, -1.02, null])
  assert.deepEqual([all.recorded, all.expected], [2, 3])
  assert.deepEqual(rows(all), [['a', 59.28, 'on'], ['b', 5, 'on']])
  assert.deepEqual(monthsOf(income), { first: '2026-10', last: '2027-01' })
})

test('a crossed out person stays crossed out in every grouping', () => {
  const hidden = new Set(view(income).rows[0].entries)
  assert.deepEqual(rows(view(income, { hidden })), [['a', 59.28, 'off'], ['b', 5, 'on']])
  assert.equal(view(income, { hidden }).total, 5)
  assert.deepEqual(rows(view(income, { hidden, grouping: 'source' })), [['first', 10.1, 'off'], ['second', 49.18, 'off'], ['third', 5, 'on']])
  assert.deepEqual(rows(view(income, { hidden, grouping: 'category' })), [['salary', 5, 'part'], ['side', 49.18, 'off']])
  assert.equal(view(income, { hidden: new Set(['first', 'second', 'third']) }).nothing, true)
})

test('a source has ended once its last month has passed', () => {
  assert.deepEqual(income.map(({ id, ended }) => [id, ended]), [['first', true], ['second', false], ['third', true]])
})

test('one year counts only its own months, also the ones after this month', () => {
  const year = view(income, { months: months.slice(3), end: 0 })
  assert.deepEqual(year.values, [50])
  assert.deepEqual([year.total, year.average, year.latest], [50, 50, null])
  assert.deepEqual(rows(year), [['a', 50, 'on']])
})

const categories = [{ id: 'home', name: 'Home' }, { id: 'daily', name: 'Day to day' }]
const budget = (months, movements = []) => ({ months, movements, pockets: [{ id: 'car', name: 'Car', person_id: 'b' }, { id: 'trip', name: 'Trip' }] })
const fromPocket = (pocket, date, amount_cents, to) => ({ id: date, date, from: { kind: 'pocket', id: pocket }, to, amount_cents, note: '' })
const cost = (id, category_id, amount_cents, more) => ({ id, name: id, category_id, amount_cents, ...more })

test('costs add up by category and count what pockets pay, with a row for each payer', () => {
  const costs = costEntries(budget({
    '2026-10': { costs: [cost('rent', 'home', 60000), cost('power', 'home', 30000), cost('food', 'daily', 30050)] },
    '2026-12': { costs: [cost('rent', 'home', 95000), cost('fuel', 'daily', 40000, { pocket_id: 'car' })] },
  }, [
    fromPocket('car', '2026-11-03', 1000, { kind: 'spent' }), fromPocket('trip', '2026-12-30', 2500, { kind: 'spent', category_id: 'daily' }),
    fromPocket('trip', '2026-12-30', 700, { kind: 'pocket', id: 'car' }), { ...fromPocket('', '2026-12-30', 900, { kind: 'spent' }), from: { kind: 'available' } },
  ]), categories, [], people)
  const all = view(costs, { grouping: 'category' })
  assert.deepEqual(all.values, [1200.5, 10, 1375, null])
  assert.deepEqual(all.rows.map(({ name, total }) => [name, total]), [['Day to day', 725.5], ['Home', 1850], ['No category', 10]])
  assert.deepEqual(all.pocketed, { total: 435, latest: 425 })
  const paid = view(costs, { grouping: 'payer' })
  assert.deepEqual(paid.rows.map(({ name, total }) => [name, total]), [['Car', 410], ['Income', 2150.5], ['Trip', 25]])
  assert.deepEqual(view(costs, { grouping: 'person' }).rows.map(({ name, total }) => [name, total]), [['Blair', 10], ['Shared', 2575.5]])
  const income = view(costs, { hidden: new Set(paid.rows.filter(({ name }) => name !== 'Income').flatMap(({ entries }) => entries)) })
  assert.deepEqual([income.total, income.pocketed.total], [2150.5, null])
})

test('every cost has a row of its own that follows its category', () => {
  const costs = costEntries(budget({
    '2026-10': { costs: [cost('rent', 'home', 60000), cost('power', 'home', 3000), cost('food', 'daily', 20000)] },
    '2026-11': { costs: [cost('rent', 'home', 61000, { name: 'New rent' }), cost('food', 'daily', 10000)] },
  }), categories, [], [])
  const names = change => view(costs, change).rows.map(({ name, total, state }) => [name, total, state])
  assert.deepEqual(names({ grouping: 'cost' }), [['food', 300, 'on'], ['New rent', 1210, 'on'], ['power', 30, 'on']])
  const [, home] = view(costs, { grouping: 'category' }).rows
  assert.deepEqual(names({ grouping: 'cost', hidden: new Set(home.entries) }), [['food', 300, 'on'], ['New rent', 1210, 'off'], ['power', 30, 'off']])
  const power = view(costs, { grouping: 'cost' }).rows[2]
  assert.deepEqual(names({ grouping: 'category', hidden: new Set(power.entries) }), [['Day to day', 300, 'on'], ['Home', 1210, 'part']])
})

test('a cost that moved to another category counts in both and stays one cost', () => {
  const costs = costEntries(budget({
    '2026-10': { costs: [cost('food', 'home', 1000)] }, '2026-11': { costs: [cost('food', 'daily', 2000)] },
  }), categories, [], [])
  assert.deepEqual(rows(view(costs, { grouping: 'category' })), [['daily', 20, 'on'], ['home', 10, 'on']])
  assert.deepEqual(view(costs, { grouping: 'cost' }).rows.map(({ name, total }) => [name, total]), [['food', 30]])
})

test('costs with the same name show what they belong to', () => {
  const costs = costEntries(budget({ '2026-10': { costs: [
    cost('a', 'home', 100, { name: 'Power', property_id: 'flat' }), cost('b', 'home', 200, { name: 'Power' }), cost('c', 'daily', 300, { name: 'Food' }),
  ] } }), categories, [{ id: 'flat', name: 'Harbour flat' }, { id: 'home', name: 'Home account' }], [])
  assert.deepEqual(view(costs, { grouping: 'cost' }).rows.map(({ name }) => name), ['Food', 'Power · Harbour flat', 'Power · Home'])
})

test('costs are shown per person, with one row for what the household shares', () => {
  const people = [{ id: 'aster', name: 'Aster' }, { id: 'reed', name: 'Reed' }]
  const lesson = (id, more) => cost(id, 'daily', 1000, { name: 'Lessons', ...more })
  const costs = costEntries(budget({
    '2026-10': { costs: [lesson('a', { person_id: 'aster' }), lesson('b', { person_id: 'reed' }), cost('c', 'home', 5000, { name: 'Rent' })] },
    '2026-11': { costs: [lesson('a', { person_id: 'aster' }), lesson('b'), lesson('d', { person_id: 'aster', property_id: 'flat' })] },
  }), categories, [{ id: 'flat', name: 'Harbour flat' }], people)
  const totals = grouping => view(costs, { grouping }).rows.map(({ name, total }) => [name, total])
  assert.deepEqual(totals('person'), [['Aster', 30], ['Reed', 10], ['Shared', 60]])
  assert.deepEqual(totals('cost'), [['Lessons · Aster · Day to day', 20], ['Lessons · Aster · Harbour flat', 10], ['Lessons · Shared', 20], ['Rent', 50]])
})

test('a cost typed again in another month is one row', () => {
  const costs = costEntries(budget({
    '2026-10': { costs: [cost('a', 'daily', 1000, { name: 'Clothes' })] }, '2026-11': { costs: [cost('b', 'daily', 2000, { name: 'Clothes' })] },
  }), categories, [], [])
  assert.deepEqual(view(costs, { grouping: 'cost' }).rows.map(({ name, total }) => [name, total]), [['Clothes', 30]])
})

test('pockets show what the plan puts into them, and every pocket that is open in the period', () => {
  const line = (pocket_id, amount_cents) => ({ pocket_id, amount_cents })
  const pockets = pocketEntries({ months: {
    '2026-10': { pockets: [line('trip', 20000), line('car', 5000)] }, '2026-11': { pockets: [line('trip', 25050)] }, '2026-12': { pockets: [] },
  }, pockets: [
    { id: 'trip', name: 'Trip', open_from: '2026-10' }, { id: 'car', name: 'Car', open_from: '2026-10', closed_at: '2026-10' },
    { id: 'new', name: 'New', open_from: '2026-11' }, { id: 'old', name: 'Old', open_from: '2025-01', closed_at: '2026-09' }, { id: 'later', name: 'Later', open_from: '2027-02' },
  ] })
  const all = view(pockets, { grouping: 'pocket' })
  assert.deepEqual(all.values, [250, 250.5, null, null])
  assert.deepEqual(rows(all), [['car', 50, 'on'], ['new', 0, 'on'], ['trip', 450.5, 'on']])
  assert.deepEqual([all.average, all.recorded, all.first], [250.25, 2, '2026-10'])
  const quiet = view(pockets, { grouping: 'pocket', months: ['2026-12'], end: 1 })
  assert.deepEqual([rows(quiet), quiet.values, quiet.total, quiet.empty, quiet.nothing], [[['new', 0, 'on'], ['trip', 0, 'on']], [null], null, true, true])
})

test('a pocket for recurring costs shows what stays in it after the costs it paid', () => {
  const line = (pocket_id, amount_cents) => ({ pocket_id, amount_cents })
  const paid = (id, pocket_id, amount_cents) => cost(id, 'home', amount_cents, { pocket_id })
  const entries = pocketEntries({ months: {
    '2026-10': { pockets: [line('joint', 6000), line('trip', 1000)], costs: [paid('a', 'joint', 2500), paid('b', 'trip', 400)] }, '2026-11': { pockets: [line('joint', 6000)], costs: [paid('a', 'joint', 9000)] },
  }, pockets: [{ id: 'joint', name: 'Joint', open_from: '2026-10', pays_bills: true }, { id: 'trip', name: 'Trip', open_from: '2026-10' }] })
  const all = view(entries, { grouping: 'pocket' })
  assert.deepEqual(all.values, [45, -30, null, null])
  assert.deepEqual(rows(all), [['joint', 5, 'on'], ['trip', 10, 'on']])
})

test('investing and loans show what income and pockets pay into each item, also when it is closed', () => {
  const line = (asset_id, amount_cents) => ({ asset_id, amount_cents })
  const wealth = wealthEntries(budget({
    '2026-10': { wealth: [line('loan', 23400), line('fund-a', 10000)] }, '2026-11': { wealth: [line('loan', 23400), line('fund-b', 5050)] }, '2026-12': { wealth: [] },
  }, [
    fromPocket('trip', '2026-10-09', 10000, { kind: 'wealth', id: 'loan' }), fromPocket('trip', '2026-10-19', 500, { kind: 'wealth', id: 'loan' }), fromPocket('car', '2026-12-01', 50000, { kind: 'wealth', id: 'fund-b' }),
    fromPocket('car', '2026-12-02', 1, { kind: 'wealth' }), { ...fromPocket('', '2026-12-02', 2, { kind: 'pocket', id: 'car' }), from: { kind: 'wealth', id: 'loan' } },
  ]), [{ id: 'loan', name: 'Flat loan', person_id: 'a', closed_at: '2026-11' }, { id: 'fund-a', name: 'Fund', person_id: 'a' }, { id: 'fund-b', name: 'Fund', person_id: 'b' }, { id: 'house', name: 'House', person_id: 'a' }], people)
  const all = view(wealth, { grouping: 'item' })
  assert.deepEqual(all.values, [439, 284.5, 500, null])
  assert.deepEqual(all.rows.map(({ name, total }) => [name, total]), [['Flat loan', 573], ['Fund · Alex', 100], ['Fund · Blair', 550.5]])
  assert.deepEqual(all.pocketed, { total: 605, latest: 500 })
  assert.deepEqual(view(wealth, { grouping: 'payer' }).rows.map(({ name, total }) => [name, total]), [['Car', 500], ['Income', 618.5], ['Trip', 105]])
})
