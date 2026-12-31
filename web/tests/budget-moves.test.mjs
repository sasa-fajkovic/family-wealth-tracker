import assert from 'node:assert/strict'
import test from 'node:test'
import { balancePreview, endKey, endLabel, itemPlaces, lineForm, monthMoves, moveFrom, moveTo, withoutMove } from '../src/utils/budgetMoves.ts'

const data = {
  month: '2026-11',
  pockets: [{ id: 'holidays', name: 'Holidays', balance_cents: 83100 }, { id: 'gadgets', name: 'Gadgets', balance_cents: 15000 }],
  totals: { left_cents: 20000 },
}
const move = (from, to, amount = 10000, month = '2026-11') => ({ from, to, amount, month })
const after = (next, old) => balancePreview(withoutMove(data, old), next).map(row => [row.name, row.before, row.after])

test('both ends of a move survive the way through the form', () => {
  for (const end of [{ kind: 'pocket', id: 'holidays' }, { kind: 'wealth', id: 'etf' }]) {
    assert.deepEqual(moveFrom(endKey(end)), end)
    assert.deepEqual(moveTo(endKey(end), ''), end)
  }
  assert.deepEqual(moveFrom('available'), { kind: 'available' })
  assert.deepEqual(moveFrom('existing'), { kind: 'existing' })
  assert.deepEqual(moveTo('available', 'food'), { kind: 'available' })
  assert.deepEqual(moveTo(endKey({ kind: 'wealth' }), ''), { kind: 'wealth' })
  assert.deepEqual(moveTo('spent', ''), { kind: 'spent' })
  assert.deepEqual(moveTo('spent', 'food'), { kind: 'spent', category_id: 'food' })
})

test('the ends read as plain words', () => {
  assert.equal(endLabel({ kind: 'available' }), 'Income left')
  assert.equal(endLabel({ kind: 'spent' }), 'Spent')
  assert.equal(endLabel({ kind: 'spent', category: 'Children' }), 'Spent · Children')
  assert.equal(endLabel({ kind: 'pocket', id: 'holidays', label: 'Holidays' }), 'Holidays')
  assert.equal(endLabel({ kind: 'wealth' }), 'Investing & loans')
  assert.equal(endLabel({ kind: 'wealth', id: 'etf', label: 'World fund', owner: 'Aster' }), 'World fund · Aster')
})

test('the moves of a month include the costs that a pocket paid, with the amount being typed', () => {
  const line = (id, source, from, to, amount_cents) => ({ id, source, from: { kind: from }, to, amount_cents })
  const ledger = [
    line('income:lantern', 'plan', 'income', { kind: 'available' }, 90000), line('cost:rent', 'plan', 'available', { kind: 'cost', id: 'rent' }, 50000),
    line('cost:ferry', 'plan', 'pocket', { kind: 'cost', id: 'ferry' }, 2000), line('mv-1', 'move', 'existing', { kind: 'pocket', id: 'holidays' }, 3000),
  ]
  const shown = costs => monthMoves({ ledger, costs }).map(({ id, amount_cents }) => [id, amount_cents])
  assert.deepEqual(shown([{ id: 'ferry', amount_cents: 2000 }]), [['mv-1', 3000], ['cost:ferry', 2000]])
  assert.deepEqual(shown([{ id: 'ferry', amount_cents: 4500 }]), [['mv-1', 3000], ['cost:ferry', 4500]])
  assert.deepEqual(monthMoves({ ledger: ledger.slice(0, 2), costs: [] }), [])
})

test('a ledger line knows the form that edits it', () => {
  for (const form of ['income', 'cost', 'pocket', 'wealth']) {
    assert.deepEqual(lineForm({ id: form + ':lantern:2026-11', source: 'plan' }), { form, id: 'lantern' })
  }
  assert.deepEqual(lineForm({ id: 'mv-1', source: 'move' }), { form: 'move', id: 'mv-1' })
})

test('a move shows both balances before it is saved', () => {
  assert.deepEqual(after(move('pocket:holidays', 'pocket:gadgets')), [['Holidays', 83100, 73100], ['Gadgets', 15000, 25000]])
  assert.deepEqual(after(move('available', 'pocket:gadgets')), [['Income left', 20000, 10000], ['Gadgets', 15000, 25000]])
  assert.deepEqual(after(move('pocket:holidays', 'spent', 100000)), [['Holidays', 83100, -16900]])
  assert.deepEqual(after(move('existing', 'pocket:gadgets')), [['Gadgets', 15000, 25000]])
  assert.deepEqual(after(move('available', 'wealth:etf')), [['Income left', 20000, 10000]])
  assert.deepEqual(after(move('pocket:holidays', 'wealth')), [['Holidays', 83100, 73100]])
})

test('editing a move takes its old amount back first', () => {
  const old = move('pocket:holidays', 'pocket:gadgets')
  assert.deepEqual(after(move('pocket:holidays', 'pocket:gadgets', 4000), old), [['Holidays', 93100, 89100], ['Gadgets', 5000, 9000]])
  assert.deepEqual(after(move('pocket:holidays', 'spent', 93100), old), [['Holidays', 93100, 0]])
  assert.deepEqual(after(move('available', 'spent', 5000), move('available', 'spent')), [['Income left', 30000, 25000]])
})

test('moves of other months change pocket balances from then on, and the income left only in their own month', () => {
  assert.deepEqual(after(move('available', 'pocket:gadgets', 10000, '2026-10')), [['Income left', 20000, 20000], ['Gadgets', 15000, 25000]])
  assert.deepEqual(after(move('available', 'pocket:gadgets', 10000, '2026-12')), [['Income left', 20000, 20000], ['Gadgets', 15000, 15000]])
})

const household = {
  month: '2026-11',
  persons: [{ id: 'aster', name: 'Aster' }],
  categories: [{ id: 'fund', type: 'asset' }, { id: 'mortgage', type: 'liability' }, { id: 'work', type: 'cash-inflow' }],
  assets: [
    { id: 'etf', name: 'World fund', category_id: 'fund', person_id: 'aster' },
    { id: 'gold', name: 'Gold', category_id: 'fund', person_id: 'aster' },
    { id: 'sold', name: 'Old fund', category_id: 'fund', person_id: 'aster', closed_at: '2026-05' },
    { id: 'loan', name: 'Studio loan', category_id: 'mortgage', person_id: 'aster' },
    { id: 'salary', name: 'Salary', category_id: 'work', person_id: 'aster' },
  ],
  balances: [
    { asset_id: 'etf', value: 920.5 },
    { asset_id: 'gold', previous: { year_month: '2026-10', value: 40 } },
    { asset_id: 'loan', value: -300 },
  ],
}
const places = itemPlaces(household)
const withItems = next => balancePreview(data, next, places).map(row => [row.name, row.before, row.after])

test('money can go into every current asset and debt, with its latest value', () => {
  assert.deepEqual(places, [
    { value: 'wealth:etf', name: 'World fund', cents: 92050, debt: false },
    { value: 'wealth:gold', name: 'Gold', cents: 4000, debt: false },
    { value: 'wealth:loan', name: 'Studio loan', cents: 30000, debt: true },
  ])
})

test('buying raises the investment, selling lowers it and paying a debt lowers the debt to zero at most', () => {
  assert.deepEqual(withItems(move('pocket:holidays', 'wealth:etf')), [['Holidays', 83100, 73100], ['World fund', 92050, 102050]])
  assert.deepEqual(withItems(move('wealth:etf', 'pocket:holidays', 2050)), [['World fund', 92050, 90000], ['Holidays', 83100, 85150]])
  assert.deepEqual(withItems(move('wealth:etf', 'wealth:gold', 50)), [['World fund', 92050, 92000], ['Gold', 4000, 4050]])
  assert.deepEqual(withItems(move('pocket:holidays', 'wealth:loan')), [['Holidays', 83100, 73100], ['Studio loan', 30000, 20000]])
  assert.deepEqual(withItems(move('pocket:holidays', 'wealth:loan', 40000)), [['Holidays', 83100, 43100], ['Studio loan', 30000, 0]])
})
