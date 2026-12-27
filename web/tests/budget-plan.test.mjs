import assert from 'node:assert/strict'
import test from 'node:test'
import { costGroups, inputCents, leftState, lineAmount, lineEdit, linesEdit, pocketWarning, typedCents, withAmounts } from '../src/utils/budgetAmounts.ts'
import { costLine, incomeLine, undoOf } from '../src/design/plan.ts'

const month = {
  month: '2026-11',
  income: [{ asset_id: 'lantern', amount_cents: 300000 }],
  costs: [
    { id: 'c1', category_id: 'housing', category: 'Housing', color: '#3b7dd8', amount_cents: 40000 },
    { id: 'c2', category_id: 'food', category: 'Food', color: '#0f8a6c', amount_cents: 62000 },
    { id: 'c3', category_id: 'housing', category: 'Housing', color: '#3b7dd8', amount_cents: 9500 },
  ],
  pockets: [{ id: 'holidays', amount_cents: 30000, in_cents: 35000, out_cents: 2000, balance_cents: 83000 }],
  wealth: [{ asset_id: 'etf', amount_cents: 60000 }],
  totals: {
    income_cents: 300000, costs_cents: 111500, from_pockets_cents: 0, pockets_cents: 30000, wealth_cents: 60000, moved_in_cents: 5000, moved_out_cents: 1000,
    left_cents: 102500, spent_cents: 113500, kept_cents: 186500,
  },
}

test('amounts can be typed the way people write them', () => {
  for (const [text, cents] of [
    ['1200', 120000], ['1.200,50', 120050], ['1200.5', 120050], ['1200,5', 120050], ['1.200', 120000], ['1.234.567,89', 123456789],
    [' 12 ', 1200], ['12,', 1200], ['0', 0], ['0,07', 7],
  ]) assert.equal(inputCents(text), cents, text)
})

test('unclear amounts are refused instead of guessed', () => {
  for (const text of ['', '-5', '900-5,10', '1,234,567', '12.345,678', '1.20.30', '12,345', 'ten', '1e3', '99999999999999999']) {
    assert.throws(() => inputCents(text), undefined, text)
  }
})

test('while typing, an empty or unfinished amount keeps the last total', () => {
  assert.equal(typedCents(''), undefined)
  assert.equal(typedCents('12,5'), 1250)
  assert.equal(typedCents('12,5x'), undefined)
})

test('one changed line produces an edit for only that line', () => {
  assert.deepEqual(lineEdit('income:lantern', 1), { income: [{ asset_id: 'lantern', amount_cents: 1 }] })
  assert.deepEqual(lineEdit('cost:c1', 0), { costs: [{ id: 'c1', amount_cents: 0 }] })
  assert.deepEqual(lineEdit('pocket:holidays', 2), { pockets: [{ pocket_id: 'holidays', amount_cents: 2 }] })
  assert.deepEqual(lineEdit('wealth:etf', null), { wealth: [{ asset_id: 'etf', amount_cents: null }] })
  assert.deepEqual(lineEdit('cost:c1', null, { later: true }), { costs: [{ id: 'c1', amount_cents: null, later: true }] })
  assert.deepEqual(lineEdit('cost:c1', null, { skip: true }), { costs: [{ id: 'c1', skip: true }] })
  assert.deepEqual(lineEdit('income:lantern', 5, { repeat: { every: 0 }, later: true }), { income: [{ asset_id: 'lantern', amount_cents: 5, repeat: { every: 0 }, later: true }] })
  assert.equal(lineAmount(month, 'pocket:holidays'), 30000)
  assert.equal(lineAmount(month, 'cost:gone'), undefined)
})

test('several changed lines go into one edit', () => {
  assert.deepEqual(linesEdit([
    { key: 'cost:c2', cents: 65000 }, { key: 'income:lantern', cents: 310000 }, { key: 'cost:c1', cents: 0 }, { key: 'wealth:etf', cents: 5 }, { key: 'pocket:holidays', cents: 2 },
  ]), {
    income: [{ asset_id: 'lantern', amount_cents: 310000 }],
    costs: [{ id: 'c2', amount_cents: 65000 }, { id: 'c1', amount_cents: 0 }],
    pockets: [{ pocket_id: 'holidays', amount_cents: 2 }],
    wealth: [{ asset_id: 'etf', amount_cents: 5 }],
  })
  assert.deepEqual(linesEdit([{ key: 'pocket:holidays', cents: 2 }]), { income: [], costs: [], pockets: [{ pocket_id: 'holidays', amount_cents: 2 }], wealth: [] })
})

test('unchanged amounts keep the totals of the server', () => {
  assert.deepEqual(withAmounts(month, () => undefined), month)
})

test('typed amounts update the totals and the pocket balance before they are saved', () => {
  const typed = { 'income:lantern': 310000, 'cost:c2': 0, 'pocket:holidays': 172500, 'wealth:etf': 70000 }
  const { totals, pockets, costs } = withAmounts(month, key => typed[key])
  assert.deepEqual(totals, {
    income_cents: 310000, costs_cents: 49500, from_pockets_cents: 0, pockets_cents: 172500, wealth_cents: 70000, moved_in_cents: 5000, moved_out_cents: 1000,
    left_cents: 22000, spent_cents: 51500, kept_cents: 258500,
  })
  assert.deepEqual(pockets[0], { id: 'holidays', amount_cents: 172500, in_cents: 177500, out_cents: 2000, balance_cents: 225500 })
  assert.equal(costs[1].amount_cents, 0)
  assert.equal(month.costs[1].amount_cents, 62000)
})

test('what a short pocket still needs follows the typed amounts', () => {
  const short = { month: '2027-02', amount_cents: 1000 }
  const bills = { ...month, pockets: [{ ...month.pockets[0], short }] }
  const missing = cents => withAmounts(bills, key => key === 'pocket:holidays' ? cents : undefined).pockets[0].short
  assert.deepEqual(withAmounts(bills, () => undefined), bills)
  assert.deepEqual(missing(30400), { ...short, amount_cents: 600 })
  assert.deepEqual(missing(29000), { ...short, amount_cents: 2000 })
  assert.equal(missing(31000), undefined)
})

test('a bill paid from a pocket changes the balance of the pocket and never what is left', () => {
  const ferry = { id: 'ferry', category_id: 'travel', category: 'Travel', color: '#8a63c7', pocket_id: 'holidays', amount_cents: 20000 }
  const paid = { ...month, costs: [...month.costs, ferry], totals: { ...month.totals, from_pockets_cents: 20000, spent_cents: 133500, kept_cents: 166500 } }
  assert.deepEqual(withAmounts(paid, () => undefined), paid)
  const { totals, pockets } = withAmounts(paid, key => key === 'cost:ferry' ? 25000 : undefined)
  assert.deepEqual(totals, { ...paid.totals, from_pockets_cents: 25000, spent_cents: 138500, kept_cents: 161500 })
  assert.deepEqual(pockets[0], { id: 'holidays', amount_cents: 30000, in_cents: 35000, out_cents: 7000, balance_cents: 78000 })
})

test('the left amount is over, open, done or not started', () => {
  const state = (income_cents, left_cents, moved_in_cents = 0) => leftState({ income_cents, moved_in_cents, left_cents })
  assert.equal(state(300000, -1), 'over')
  assert.equal(state(300000, 1), 'rest')
  assert.equal(state(300000, 0), 'done')
  assert.equal(state(0, 0, 5000), 'done')
  assert.equal(state(0, 0), 'none')
})

test('costs are grouped by category ID in the order of their names', () => {
  assert.deepEqual(costGroups(month.costs).map(({ id, name, total, rows }) => [id, name, total, rows.map(row => row.id)]), [
    ['food', 'Food', 62000, ['c2']],
    ['housing', 'Housing', 49500, ['c1', 'c3']],
  ])
  assert.deepEqual(costGroups([...month.costs, { ...month.costs[1], id: 'c4', skipped: true }]).map(({ total, rows }) => [total, rows.length]), [[62000, 2], [49500, 2]])
})

test('a removed line comes back with everything it had, a skipped one only gets its month back', () => {
  const row = { id: 'c9', name: 'Bakery', category_id: 'food', color: '#0f8a6c', amount_cents: 1200, day: 4, note: 'Bread', previous_cents: null, date: '2026-11-04' }
  const single = undoOf(costLine(row, '2026-11'), '2026-11')
  assert.deepEqual([single.key, single.month], ['cost:c9', '2026-11'])
  assert.deepEqual(JSON.parse(JSON.stringify(single.edit)), { costs: [{ id: 'c9', name: 'Bakery', category_id: 'food', amount_cents: 1200, day: 4, note: 'Bread' }] })
  const monthly = costLine({ ...row, every: 1 }, '2026-11')
  assert.equal(undoOf(monthly, '2026-11'), undefined)
  assert.deepEqual(undoOf(monthly, '2026-11', { skip: true }), { key: 'cost:c9', month: '2026-11', edit: { costs: [{ id: 'c9', skip: false }] } })
  assert.equal(undoOf(costLine(row, '2026-11'), '2026-11', { later: true }), undefined)
  assert.equal(undoOf({ ...costLine(row, '2026-11'), cents: 900 }, '2026-11').edit.costs[0].amount_cents, 900)
  assert.deepEqual(undoOf(incomeLine({ asset_id: 'lantern', name: 'Lantern', owner: 'Fern', color: '#0f8a6c', amount_cents: 300000, previous_cents: null, day: 1 }), '2026-11').edit.income[0].amount_cents, 300000)
})

test('a short pocket says how much to add and by when', () => {
  const short = { month: '2027-02', amount_cents: 6522 }
  assert.equal(pocketWarning({ short }, '2026-12'), 'Add 65,22\u00a0€ by February 2027')
  assert.equal(pocketWarning({ short }, '2027-02'), 'Add 65,22\u00a0€ now')
  assert.equal(pocketWarning({}, '2027-02'), undefined)
})
