import assert from 'node:assert/strict'
import test from 'node:test'
import { openCostLine, paidFromPockets, pocketLine, pocketToday, wealthLine } from '../src/design/plan.ts'
import { costGroups, fullTotals, inputCents, leftState, lineAmount, lineEdit, linesEdit, noteEdit, pocketWarning, typedCents, withAmounts } from '../src/utils/budgetAmounts.ts'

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

test('a note goes with nothing else, only a line without an amount starts at 0', () => {
  const plan = { ...month, open_debts: [{ asset_id: 'boat', amount_cents: 0 }] }
  assert.deepEqual(noteEdit(plan, 'income:lantern', 'n'), { income: [{ asset_id: 'lantern', note: 'n' }] })
  assert.deepEqual(noteEdit(plan, 'cost:c2', ''), { costs: [{ id: 'c2', note: '' }] })
  assert.deepEqual(noteEdit(plan, 'pocket:holidays', 'n'), { pockets: [{ pocket_id: 'holidays', note: 'n' }] })
  assert.deepEqual(noteEdit(plan, 'wealth:boat', 'n'), { wealth: [{ asset_id: 'boat', note: 'n', amount_cents: 0 }] })
})

test('unchanged amounts keep the totals of the server', () => {
  assert.deepEqual(withAmounts(month, () => undefined), month)
})

test('an open debt without a line counts only once it has an amount', () => {
  const plan = { ...month, open_debts: [{ asset_id: 'boat', amount_cents: 0 }] }
  assert.deepEqual(withAmounts(plan, () => undefined), plan)
  assert.equal(lineAmount(plan, 'wealth:boat'), 0)
  const { totals } = withAmounts(plan, key => key === 'wealth:boat' ? 2500 : undefined)
  assert.deepEqual([totals.wealth_cents, totals.left_cents], [62500, 100000])
})

const concert = { id: 'concert', name: 'Concert', category_id: 'food', category: 'Food', color: '#0f8a6c', amount_cents: 0, every: 0 }

test('a listed cost without a line counts only once it has an amount', () => {
  const plan = { ...month, open_costs: [concert, { ...concert, id: 'boiler', pocket_id: 'holidays' }] }
  assert.deepEqual(withAmounts(plan, () => undefined), plan)
  assert.deepEqual([lineAmount(plan, 'cost:concert'), lineAmount(plan, 'cost:c2')], [0, 62000])
  const typed = withAmounts(plan, key => ({ 'cost:concert': 2500, 'cost:boiler': 3000 })[key])
  const { costs_cents, from_pockets_cents, left_cents, spent_cents } = typed.totals
  assert.deepEqual([costs_cents, from_pockets_cents, left_cents, spent_cents], [114000, 3000, 100000, 119000])
  assert.deepEqual([typed.pockets[0].out_cents, typed.pockets[0].balance_cents, typed.costs], [5000, 80000, month.costs])
  assert.deepEqual(linesEdit([{ key: 'cost:concert', cents: 2500, open: true }, { key: 'cost:boiler', cents: 0, scope: {}, open: true }]).costs, [{ id: 'concert', amount_cents: 2500, add: true }, { id: 'boiler', amount_cents: null }])
  assert.deepEqual(noteEdit(plan, 'cost:concert', 'n'), { costs: [{ id: 'concert', note: 'n', amount_cents: 0, add: true }] })
})

test('a listed cost says how often it comes and when it is due next', () => {
  const show = (row, next) => {
    const { detail, date, unplanned } = openCostLine({ ...concert, date: '2027-01-09', ...row }, '2027-01', next)
    return [detail, date, unplanned]
  }
  assert.deepEqual(show({}), ['', null, true])
  assert.deepEqual(show({ every: 12, pocket: 'Bills', pocket_id: 'bills' }, '2027-12'), ['from Bills · every year · next December 2027', null, true])
})

test('a pocket line shows start, in, out and now, also when they are zero, and no last month', () => {
  const show = row => {
    const { detail, flow, previous } = pocketLine({ id: 'holidays', name: 'Holidays', owner: 'Robin', date: null, amount_cents: 0, previous_cents: 70000, ...row }, '#111111', '2027-01', [])
    return [detail, flow.replace(/\u00a0/g, ' '), previous]
  }
  assert.deepEqual(show({ amount_cents: 210000, opening_cents: 220000, in_cents: 210000, out_cents: 400000, balance_cents: 30000 }), ['Robin', 'Start 2.200,00 € · In 2.100,00 € · Out 4.000,00 € · Now 300,00 €', null])
  assert.deepEqual(show({ opening_cents: -5000, in_cents: 0, out_cents: 0, balance_cents: -5000 }), ['Robin', 'Start −50,00 € · In 0,00 € · Out 0,00 € · Now −50,00 €', null])
  assert.deepEqual(show({ opening_cents: 0, in_cents: 1000, out_cents: 0, balance_cents: 1000, needed_cents: 2500 })[1], 'Start 0,00 € · In 10,00 € · Out 0,00 € · Now 10,00 € · recurring costs need 25,00 €')
})

test('a pocket for recurring costs says what to move and what is still to pay', () => {
  const bills = [{ id: 'internet', next: '2031-02' }, { id: 'tyres', next: '2031-02' }, { id: 'tax', next: '2031-11' }]
  const row = { id: 'joint', name: 'Joint', owner: 'Robin', date: null, amount_cents: 6400, previous_cents: null, opening_cents: 3600, in_cents: 6400, out_cents: 9000, balance_cents: 1000, auto: true, bills }
  const show = more => {
    const { detail, flow } = pocketLine({ ...row, ...more }, '#111111', '2031-02', [])
    return [detail, flow.replace(/\u00a0/g, ' ')]
  }
  assert.deepEqual(show({}), ['Robin · Move this month · 3 recurring costs, 2 due in February', 'Start 36,00 € · In 64,00 € · Costs 90,00 € · End of February 10,00 €'])
  assert.equal(show({ bills: [bills[2]] })[0], 'Robin · Move this month · 1 recurring cost, 0 due in February')
  assert.equal(show({ bills: undefined })[0], 'Robin · No recurring costs are paid from it yet')
  const costs = [
    { id: 'internet', pocket_id: 'joint', amount_cents: 2000, date: '2031-02-03' }, { id: 'tyres', pocket_id: 'joint', amount_cents: 7000, date: '2031-02-20' },
    { id: 'rent', amount_cents: 50000, date: '2031-02-28' }, { id: 'fee', pocket_id: 'joint', amount_cents: 0, date: null },
  ]
  assert.deepEqual(pocketToday(row, costs, '2031-02-10'), { count: 1, toPay_cents: 7000, coming_cents: 0, today_cents: 8000 })
  assert.deepEqual(pocketToday({ ...row, date: '2031-02-15' }, costs, '2031-02-10'), { count: 1, toPay_cents: 7000, coming_cents: 6400, today_cents: 1600 })
  assert.deepEqual(pocketToday(row, [{ ...costs[1], date: null }], '2031-02-28'), { count: 1, toPay_cents: 7000, coming_cents: 0, today_cents: 8000 })
})

test('a pocket for recurring costs counts only what stays in it', () => {
  const plan = {
    ...month, costs: [...month.costs, { id: 'c4', category_id: 'housing', category: 'Housing', color: '#3b7dd8', amount_cents: 2500, pocket_id: 'joint' }, { id: 'c5', category_id: 'food', category: 'Food', color: '#0f8a6c', amount_cents: 700, pocket_id: 'holidays' }],
    pockets: [...month.pockets, { id: 'joint', pays_bills: true, amount_cents: 6000, in_cents: 6000, out_cents: 2500, balance_cents: 3500 }],
  }
  const view = withAmounts(plan, () => undefined)
  const { costs_cents, pockets_cents, from_pockets_cents, left_cents } = fullTotals(view)
  assert.deepEqual([costs_cents, pockets_cents, from_pockets_cents], [114700, 33500, 700])
  assert.equal(view.totals.income_cents + view.totals.moved_in_cents - view.totals.moved_out_cents - costs_cents - pockets_cents - view.totals.wealth_cents + from_pockets_cents, left_cents)
  assert.equal(fullTotals(withAmounts(plan, key => key === 'cost:c4' ? 9000 : undefined)).pockets_cents, 27000)
})

test('what pockets paid comes on top of the planned amount and changes no total', () => {
  const paid = [{ id: 'm1', date: '2027-01-03', pocket_id: 'holidays', pocket: 'Holidays', amount_cents: 20000, note: '' }, { id: 'm2', date: '2027-01-09', pocket_id: 'reserve', pocket: 'Reserve', amount_cents: 5000, note: '' }]
  const row = { asset_id: 'boat', name: 'Boat', owner: 'Robin', kind: 'liability', color: '#111111', date: null, amount_cents: 100000, previous_cents: null, paid }
  const line = wealthLine(row)
  assert.deepEqual([line.cents, line.detail, paidFromPockets(line), paidFromPockets({})], [100000, 'Robin', 25000, 0])
  const plan = { ...month, open_debts: [{ asset_id: 'boat', amount_cents: 0, paid }], paid_items: [{ asset_id: 'bonds', amount_cents: 0, paid }] }
  assert.deepEqual(withAmounts(plan, () => undefined), plan)
  assert.equal(lineAmount(plan, 'wealth:bonds'), 0)
  const { totals, paid_items } = withAmounts(plan, key => key === 'wealth:bonds' ? 2500 : undefined)
  assert.deepEqual([totals.wealth_cents, totals.left_cents, paid_items[0].amount_cents, paid_items[0].paid], [62500, 100000, 2500, paid])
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

test('the full totals count what pockets paid on both sides and leave the same amount', () => {
  const ferry = { id: 'ferry', category_id: 'travel', category: 'Travel', color: '#8a63c7', pocket_id: 'holidays', amount_cents: 20000 }
  const paid = amount_cents => [{ id: 'm1', date: '2026-11-03', pocket_id: 'holidays', pocket: 'Holidays', amount_cents, note: '' }]
  const plan = {
    ...month, costs: [...month.costs, ferry], totals: { ...month.totals, from_pockets_cents: 20000 },
    wealth: [{ ...month.wealth[0], paid: paid(7000) }], open_debts: [{ asset_id: 'boat', amount_cents: 0, paid: paid(500) }], paid_items: [{ asset_id: 'bonds', amount_cents: 0, paid: paid(30) }],
  }
  assert.deepEqual(fullTotals(month), month.totals)
  assert.deepEqual(fullTotals(plan), { ...plan.totals, costs_cents: 131500, wealth_cents: 67530, from_pockets_cents: 27530 })
  const typed = { 'cost:ferry': 25000, 'cost:c1': 0, 'wealth:etf': 1000, 'pocket:holidays': 45000 }
  for (const view of [plan, withAmounts(plan, key => typed[key])]) {
    const { income_cents, from_pockets_cents, moved_in_cents, costs_cents, wealth_cents, pockets_cents, moved_out_cents, left_cents } = fullTotals(view)
    assert.equal(left_cents, view.totals.left_cents)
    assert.equal(income_cents + from_pockets_cents + moved_in_cents, costs_cents + wealth_cents + pockets_cents + moved_out_cents + left_cents)
  }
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

test('amounts and removals of one month are saved together', () => {
  assert.deepEqual(linesEdit([
    { key: 'income:lantern', cents: 0, scope: {} },
    { key: 'cost:rent', cents: 110000, scope: { repeat: { every: 0 }, later: true } },
    { key: 'cost:choir', cents: 0, scope: { skip: true } },
    { key: 'cost:fee', cents: 0, scope: { later: true } },
    { key: 'pocket:holidays', cents: 200 },
    { key: 'wealth:fund', cents: 0, scope: {} },
  ]), {
    income: [{ asset_id: 'lantern', amount_cents: null }],
    costs: [{ id: 'rent', amount_cents: 110000, repeat: { every: 0 }, later: true }, { id: 'choir', skip: true }, { id: 'fee', amount_cents: null, later: true }],
    pockets: [{ pocket_id: 'holidays', amount_cents: 200 }],
    wealth: [{ asset_id: 'fund', amount_cents: null }],
  })
  assert.deepEqual(lineEdit('cost:choir', null, { skip: false }), { costs: [{ id: 'choir', skip: false }] })
})

test('a short pocket says how much to add and by when', () => {
  const short = { month: '2027-02', amount_cents: 6522 }
  assert.equal(pocketWarning({ short }, '2026-12'), 'Add 65,22\u00a0€ by February 2027')
  assert.equal(pocketWarning({ short }, '2027-02'), 'Add 65,22\u00a0€ now')
  assert.equal(pocketWarning({}, '2027-02'), undefined)
})
