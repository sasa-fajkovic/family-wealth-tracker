import { test } from 'node:test'
import assert from 'node:assert/strict'
import { budgetMonth, budgetOverview, pocketHistory } from './budget.js'
import { readBudget } from './budgetData.js'
import { clearMonth, copyMonth, patchMonth, withBudget, type Household } from './budgetEdit.js'
import { monthRange } from './utils.js'
import { emptyBudget, type Budget, type MonthEntries, type Movement, type Pocket } from '../models/budget.js'
import type { Asset, Database, DataPoint } from '../models/index.js'

const time = '2024-01-01T00:00:00Z'
function item(id: string, category_id: string, name: string, person_id = 'alex'): Asset {
  return { id, name, category_id, person_id, projected_yearly_growth: null, created_at: time }
}
const base: Database = {
  persons: [{ id: 'alex', name: 'Alex' }, { id: 'sam', name: 'Sam' }],
  categories: [
    { id: 'salary', name: 'Salary', type: 'cash-inflow', color: '#089981', projected_yearly_growth: 0, icon: 'briefcase' },
    { id: 'home', name: 'Home', type: 'expense', color: '#387adc', projected_yearly_growth: 0, icon: 'house' },
    { id: 'food', name: 'Food', type: 'expense', color: '#be8119', projected_yearly_growth: 0 },
    { id: 'funds', name: 'Funds', type: 'asset', color: '#825bce', projected_yearly_growth: 0 },
    { id: 'loans', name: 'Loans', type: 'liability', color: '#dc5d57', projected_yearly_growth: 0 },
  ],
  assets: [
    item('lantern', 'salary', 'Lantern Works'), item('studio', 'salary', 'Willow Studio', 'sam'),
    item('fund', 'funds', 'World Fund'), item('loan', 'loans', 'Home Loan', 'sam'),
  ],
}
function point(asset_id: string, year_month: string, value: number): DataPoint {
  return { id: asset_id + year_month, asset_id, year_month, value, created_at: time, updated_at: time }
}
function month(entries: Partial<MonthEntries>): MonthEntries {
  return { costs: [], pockets: [], wealth: [], ...entries }
}
function household(budget: Partial<Budget>, points: DataPoint[] = []): Household {
  return { db: { ...base, budget: { ...emptyBudget(), ...budget } }, points }
}
function show({ db, points }: Household, key: string) {
  return budgetMonth(readBudget(db, points), key)
}
function move(id: string, date: string, from: Movement['from'], to: Movement['to'], amount_cents: number): Movement {
  return { id, date, from, to, amount_cents, note: '' }
}
function balances(source: Household, key: string) {
  return Object.fromEntries(show(source, key).pockets.map(row => [row.id, row.balance_cents]))
}
const pockets: Pocket[] = [{ id: 'holiday', name: 'Holiday', open_from: '2020-01' }, { id: 'car', name: 'Car', open_from: '2020-01' }]
const available = { kind: 'available' } as const
const existing = { kind: 'existing' } as const
const holiday = { kind: 'pocket', id: 'holiday' } as const
const car = { kind: 'pocket', id: 'car' } as const
const fund = { kind: 'wealth', id: 'fund' } as const
const loan = { kind: 'wealth', id: 'loan' } as const
const investing = { kind: 'wealth' } as const
const spent = { kind: 'spent', category_id: 'food' } as const

test('every euro of income gets a purpose and left is what remains', () => {
  const plan = household({
    pockets,
    months: { '2024-05': month({
      costs: [{ id: 'rent', name: 'Rent', category_id: 'home', amount_cents: 120000, day: 1 }, { id: 'groceries', name: 'Groceries', category_id: 'food', amount_cents: 60050 }],
      pockets: [{ pocket_id: 'holiday', amount_cents: 40000 }],
      wealth: [{ asset_id: 'fund', amount_cents: 50000 }, { asset_id: 'loan', amount_cents: 80000, day: 5 }],
    }) },
  }, [point('lantern', '2024-05', 3500.1), point('studio', '2024-05', 700.2), point('fund', '2024-05', 9000), point('lantern', '2024-06', 1)])
  assert.deepEqual(show(plan, '2024-05').totals, {
    income_cents: 420030, costs_cents: 180050, from_pockets_cents: 0, pockets_cents: 40000, wealth_cents: 130000, moved_in_cents: 0, moved_out_cents: 0,
    left_cents: 69980, spent_cents: 180050, kept_cents: 239980,
  })
  const complete = patchMonth(plan, '2024-05', { pockets: [{ pocket_id: 'car', amount_cents: 69980 }] })
  assert.equal(show(complete, '2024-05').totals.left_cents, 0)
  const over = patchMonth(plan, '2024-05', { pockets: [{ pocket_id: 'car', amount_cents: 70000 }] })
  assert.equal(show(over, '2024-05').totals.left_cents, -20)
})

test('filled months that are not at zero are listed with what is left', () => {
  const costs = [{ id: 'rent', name: 'Rent', category_id: 'home', amount_cents: 120000 }]
  const plan = household({ months: { '2024-05': month({ costs }), '2024-06': month({ costs }), '2024-07': month({ costs }) } },
    [point('lantern', '2024-05', 1200), point('lantern', '2024-06', 1250), point('lantern', '2024-07', 1100), point('lantern', '2024-08', 10)])
  assert.deepEqual(show(plan, '2024-01').unbalanced_months, [{ month: '2024-06', left_cents: 5000 }, { month: '2024-07', left_cents: -10000 }])
})

test('a copied month tells how much the moves of its source month explain', () => {
  const costs = [{ id: 'rent', name: 'Rent', category_id: 'home', amount_cents: 120000 }]
  const plan = household({ pockets, months: { '2024-05': month({ costs }) }, movements: [
    move('trip', '2024-05-03', available, spent, 7000), move('back', '2024-05-09', holiday, available, 2000), move('start', '2024-05-01', existing, holiday, 9000),
  ] }, [point('lantern', '2024-05', 1250)])
  const june = show(copyMonth(plan, '2024-06', '2024-05'), '2024-06')
  assert.deepEqual([show(plan, '2024-05').totals.left_cents, june.totals.left_cents, june.uncopied_moves_cents, show(plan, '2024-05').uncopied_moves_cents], [0, 5000, 5000, undefined])
})

test('the ledger names the owner of items that share their name', () => {
  const plan = household({ months: { '2024-05': month({ wealth: [{ asset_id: 'fund', amount_cents: 100 }, { asset_id: 'loan', amount_cents: 100 }] }) },
    movements: [move('extra', '2024-05-02', existing, { kind: 'wealth', id: 'fund-sam' }, 100)] })
  plan.db.assets = [...base.assets, item('fund-sam', 'funds', 'World Fund', 'sam'), item('loan-two', 'loans', 'Home Loan', 'sam')]
  assert.deepEqual(show(plan, '2024-05').ledger.map(line => [line.to.id, line.to.owner]), [['fund', 'Alex'], ['loan', undefined], ['fund-sam', 'Sam']])
})

test('moves between every pair of places change only the figures they touch', () => {
  const cases: [Movement['from'], Movement['to'], Partial<Record<'moved_in' | 'moved_out' | 'left' | 'spent' | 'kept' | 'holiday' | 'car', number>>][] = [
    [available, holiday, { moved_out: 700, left: -700, holiday: 700 }],
    [available, fund, { moved_out: 700, left: -700 }],
    [available, loan, { moved_out: 700, left: -700 }],
    [available, investing, { moved_out: 700, left: -700 }],
    [available, spent, { moved_out: 700, left: -700, spent: 700, kept: -700 }],
    [existing, available, { moved_in: 700, left: 700 }],
    [existing, holiday, { holiday: 700 }],
    [existing, fund, {}],
    [existing, investing, {}],
    [existing, spent, { spent: 700, kept: -700 }],
    [holiday, available, { moved_in: 700, left: 700, holiday: -700 }],
    [holiday, car, { holiday: -700, car: 700 }],
    [holiday, fund, { holiday: -700 }],
    [holiday, investing, { holiday: -700 }],
    [holiday, spent, { spent: 700, kept: -700, holiday: -700 }],
    [fund, available, { moved_in: 700, left: 700 }],
    [fund, holiday, { holiday: 700 }],
    [fund, loan, {}],
    [fund, spent, { spent: 700, kept: -700 }],
  ]
  const points = [point('lantern', '2024-05', 1000), point('fund', '2024-05', 9000), point('loan', '2024-05', -5000)]
  const entries = { '2024-05': month({ pockets: [{ pocket_id: 'holiday', amount_cents: 20000 }] }) }
  const before = { moved_in: 0, moved_out: 0, left: 80000, spent: 0, kept: 100000, holiday: 20000, car: 0 }
  for (const [from, to, changes] of cases) {
    const { totals, ledger, pockets: rows } = show(household({ pockets, months: entries, movements: [move('m', '2024-05-10', from, to, 700)] }, points), '2024-05')
    const [first, second] = rows
    const expected = Object.fromEntries(Object.entries(before).map(([key, value]) => [key, value + (changes[key as keyof typeof changes] ?? 0)]))
    assert.deepEqual({
      moved_in: totals.moved_in_cents, moved_out: totals.moved_out_cents, left: totals.left_cents, spent: totals.spent_cents, kept: totals.kept_cents,
      holiday: first.balance_cents, car: second.balance_cents,
    }, expected, `${from.kind} to ${to.kind}`)
    const line = ledger.find(row => row.source === 'move')!
    assert.deepEqual([line.from.kind, line.to.kind, line.amount_cents, line.date], [from.kind, to.kind, 700, '2024-05-10'])
    if (to === investing) assert.deepEqual(line.to, { kind: 'wealth' })
  }
})

test('pocket balances run across months and years, including copied months and an overdraft', () => {
  let plan = household({
    pockets,
    months: { '2023-11': month({ pockets: [{ pocket_id: 'holiday', amount_cents: 10000 }, { pocket_id: 'car', amount_cents: 2500 }] }) },
    movements: [
      move('start', '2023-10-31', existing, holiday, 5000), move('trip', '2024-01-15', holiday, spent, 38000),
      move('fix', '2024-02-01', car, holiday, 1000), move('later', '2024-06-01', existing, car, 99),
    ],
  })
  for (const [target, source] of [['2023-12', '2023-11'], ['2024-01', '2023-12'], ['2024-02', '2024-01']]) plan = copyMonth(plan, target, source)
  assert.deepEqual(['2023-10', '2023-11', '2023-12', '2024-01', '2024-02', '2024-03', '2024-06'].map(key => balances(plan, key)), [
    { holiday: 5000, car: 0 }, { holiday: 15000, car: 2500 }, { holiday: 25000, car: 5000 }, { holiday: -3000, car: 7500 },
    { holiday: 8000, car: 9000 }, { holiday: 8000, car: 9000 }, { holiday: 8000, car: 9099 },
  ])
  const { opening_cents, in_cents, out_cents, balance_cents, amount_cents, previous_cents } = show(plan, '2024-01').pockets[0]
  assert.deepEqual({ opening_cents, in_cents, out_cents, balance_cents, amount_cents, previous_cents },
    { opening_cents: 25000, in_cents: 10000, out_cents: 38000, balance_cents: -3000, amount_cents: 10000, previous_cents: 10000 })
  assert.deepEqual(balances({ ...plan, db: clearMonth(plan.db, '2023-12') }, '2024-02'), { holiday: -2000, car: 6500 })
})

test('a pocket is shown in every month from its first to its last one, with or without money', () => {
  const plan = household({
    pockets: [{ id: 'holiday', name: 'Holiday', open_from: '2020-03', closed_at: '2022-01' }, { id: 'car', name: 'Car', open_from: '2021-12' }],
    months: { '2020-06': month({ pockets: [{ pocket_id: 'holiday', amount_cents: 500 }] }) },
    movements: [move('out', '2020-08-02', holiday, available, 500)],
  })
  const shown = (key: string) => show(plan, key).pockets.map(row => row.id)
  assert.deepEqual(['2020-02', '2022-02', '2036-01'].map(shown), [[], ['car'], ['car']])
  for (const key of monthRange('2020-03', '2021-11')) assert.deepEqual(shown(key), ['holiday'], key)
  assert.deepEqual(['2021-12', '2022-01'].map(shown), [['holiday', 'car'], ['holiday', 'car']])
  const { opening_cents, in_cents, out_cents, balance_cents, amount_cents } = show(plan, '2020-03').pockets[0]
  assert.deepEqual([opening_cents, in_cents, out_cents, balance_cents, amount_cents], [0, 0, 0, 0, 0])
})

test('money before a pocket is open or after it is closed is refused, also an amount of 0', () => {
  const period = { open_from: '2024-02', closed_at: '2024-04' }
  const plan = household({ pockets: [{ ...pockets[0], ...period }, pockets[1]] })
  const early = /The pocket "Holiday" is open from 2024-02\. Set "Open from" to 2024-01 or earlier first\./
  const late = /The pocket "Holiday" was closed in 2024-04\. Open it again first\./
  for (const [key, message] of [['2024-01', early], ['2024-05', late]] as const) {
    for (const amount_cents of [100, 0]) assert.throws(() => patchMonth(plan, key, { pockets: [{ pocket_id: 'holiday', amount_cents }] }), message)
    assert.throws(() => patchMonth(plan, key, { costs: [{ id: 'food', name: 'Food', category_id: 'food', amount_cents: 5, pocket_id: 'holiday' }] }), message)
    assert.throws(() => withBudget(plan.db, () => ({ movements: [move('m', key + '-03', existing, holiday, 5)] })), message)
  }
  assert.throws(() => patchMonth(plan, '2024-03', { pockets: [{ pocket_id: 'holiday', amount_cents: 1234 }] }),
    /The pocket "Holiday" has 12\.34 EUR at the end of 2024-04\. It must be 0 to close\. Move the money or keep the pocket open\./)
  const open = household({ pockets: [{ ...pockets[0], open_from: '2024-02' }] })
  assert.equal(balances(patchMonth(open, '2024-02', { pockets: [{ pocket_id: 'holiday', amount_cents: 1234 }] }), '2024-05').holiday, 1234)
})

test('a copied month leaves out the pockets that are not open in it', () => {
  const plan = household({
    pockets: [{ ...pockets[0], open_from: '2024-02', closed_at: '2024-04' }, pockets[1]],
    months: { '2024-02': month({
      costs: [{ id: 'flight', name: 'Flight', category_id: 'food', amount_cents: 300, pocket_id: 'holiday' }],
      pockets: [{ pocket_id: 'holiday', amount_cents: 300 }, { pocket_id: 'car', amount_cents: 200 }],
    }) },
  })
  const copied = (key: string) => { const { costs, pockets: rows } = show(copyMonth(plan, key, '2024-02'), key); return [costs[0].pocket_id, rows.map(row => [row.id, row.amount_cents])] }
  assert.deepEqual(['2024-01', '2024-04', '2024-05'].map(copied), [[undefined, [['car', 200]]], ['holiday', [['holiday', 300], ['car', 200]]], [undefined, [['car', 200]]]])
})

test('day 31 stays 31 when it is copied through February and is shown clamped', () => {
  let plan = household({ months: { '2024-01': month({
    costs: [{ id: 'rent', name: 'Rent', category_id: 'home', amount_cents: 100, day: 31 }], wealth: [{ asset_id: 'loan', amount_cents: 200, day: 30 }], income_days: { lantern: 31 },
  }) } }, [point('lantern', '2024-01', 10)])
  plan = copyMonth(copyMonth(copyMonth(plan, '2024-02', '2024-01'), '2024-03', '2024-02'), '2023-02', '2024-03')
  const days = (key: string) => {
    const { costs, wealth, income } = show(plan, key)
    return [costs[0], wealth[0], income[0]].map(row => [row.day, row.date])
  }
  assert.deepEqual(days('2024-02'), [[31, '2024-02-29'], [30, '2024-02-29'], [31, '2024-02-29']])
  assert.deepEqual(days('2024-03'), [[31, '2024-03-31'], [30, '2024-03-30'], [31, '2024-03-31']])
  assert.deepEqual(days('2023-02'), [[31, '2023-02-28'], [30, '2023-02-28'], [31, '2023-02-28']])
})

test('a debt without a line is listed from its first balance through its closing month', () => {
  const { db, points } = household({ pockets, months: {
    '2024-03': month({ wealth: [{ asset_id: 'loan', amount_cents: 500 }] }), '2024-04': month({ wealth: [{ asset_id: 'fund', amount_cents: 100 }] }),
  } }, [point('fund', '2024-01', 5), point('loan', '2024-02', -900), point('loan', '2024-06', 0)])
  const closing = (closed_at?: string) => ({ points, db: { ...db, assets: db.assets.map(asset => asset.id === 'loan' ? { ...asset, expected_end: '2024-05', closed_at } : asset) } })
  const debts = (source: Household, key: string) => show(source, key).open_debts?.map(row => [row.name, row.owner, row.kind, row.amount_cents, row.previous_cents])
  const row = (previous: number | null) => [['Home Loan', 'Sam', 'liability', 0, previous]]
  const months = ['2024-01', '2024-02', '2024-03', '2024-04', '2024-06', '2024-07']
  assert.deepEqual(months.map(key => debts(closing('2024-06'), key)), [undefined, row(null), undefined, row(500), row(null), undefined])
  assert.deepEqual(debts(closing(), '2024-07'), row(null))
  const february = show(closing(), '2024-02')
  assert.deepEqual([february.filled, february.wealth, february.ledger, february.totals.wealth_cents], [false, [], [], 0])
})

test('what pockets pay for an investment or a debt is listed with it and never changes what is left', () => {
  const plan = {
    pockets, months: {
      '2024-02': month({ wealth: [{ asset_id: 'loan', amount_cents: 100000 }], pockets: [{ pocket_id: 'car', amount_cents: 90000 }] }),
      '2024-03': month({ wealth: [{ asset_id: 'loan', amount_cents: 100000 }] }),
    },
  }
  const points = [point('loan', '2024-01', -9000), point('lantern', '2024-02', 1900), point('lantern', '2024-03', 1000)]
  const without = household(plan, points)
  const paid = household({ ...plan, movements: [
    move('late', '2024-02-20', holiday, loan, 2500), move('early', '2024-02-03', car, loan, 10000), move('fund', '2024-02-05', car, fund, 50000),
    move('other', '2024-02-06', existing, loan, 700), move('general', '2024-02-07', car, investing, 100), move('next', '2024-04-01', car, loan, 50000),
  ] }, points)
  const payments = (rows?: { paid?: object[] }[]) => rows?.map(({ paid }) => paid)
  const early = { id: 'early', date: '2024-02-03', pocket_id: 'car', pocket: 'Car', amount_cents: 10000, note: '' }
  const february = show(paid, '2024-02')
  assert.deepEqual(february.totals, show(without, '2024-02').totals)
  assert.deepEqual(february.wealth.map(row => row.amount_cents), [100000])
  assert.deepEqual(payments(february.wealth), [[early, { ...early, id: 'late', date: '2024-02-20', pocket_id: 'holiday', pocket: 'Holiday', amount_cents: 2500 }]])
  assert.deepEqual(february.paid_items?.map(row => [row.name, row.kind, row.amount_cents, row.paid?.length]), [['World Fund', 'asset', 0, 1]])
  assert.equal(february.open_debts, undefined)

  const march = show(paid, '2024-03')
  assert.deepEqual([march.wealth[0].previous_cents, march.wealth[0].paid, march.paid_items], [112500, undefined, undefined])
  assert.equal(show(without, '2024-03').wealth[0].previous_cents, 100000)
  const april = show(paid, '2024-04')
  assert.deepEqual([april.filled, april.paid_items], [false, undefined])
  assert.deepEqual(april.open_debts?.map(row => [row.amount_cents, row.previous_cents, row.paid?.[0].amount_cents]), [[0, 100000, 50000]])
})

test('a month that waits for a copy keeps what a pocket already paid', () => {
  const now = readBudget(household({ pockets, months: { '2024-02': month({ wealth: [{ asset_id: 'loan', amount_cents: 1000 }] }) }, movements: [move('m', '2024-03-02', car, loan, 500)] }).db, [], '2024-03')
  const { filled, expected } = budgetMonth(now, '2024-03')
  assert.equal(filled, false)
  assert.deepEqual(expected?.wealth.map(row => [row.amount_cents, row.paid?.map(({ pocket, amount_cents }) => [pocket, amount_cents])]), [[1000, [['Car', 500]]]])
})

test('previous amounts come from the last filled month, for income from the month before', () => {
  const line = { id: 'power', name: 'Power', category_id: 'home' }
  const plan = household({ pockets, months: {
    '2024-01': month({ costs: [{ ...line, amount_cents: 4500 }], pockets: [{ pocket_id: 'car', amount_cents: 100 }], wealth: [{ asset_id: 'fund', amount_cents: 300 }] }),
    '2024-04': month({
      costs: [{ ...line, amount_cents: 4700 }, { id: 'new', name: 'New', category_id: 'home', amount_cents: 1 }],
      pockets: [{ pocket_id: 'holiday', amount_cents: 50 }], wealth: [{ asset_id: 'fund', amount_cents: 400 }, { asset_id: 'loan', amount_cents: 1 }],
    }),
  } }, [point('lantern', '2024-01', 30), point('studio', '2024-03', 20), point('lantern', '2024-04', 40), point('studio', '2024-04', 25)])
  const april = show(plan, '2024-04')
  assert.deepEqual(april.costs.map(row => row.previous_cents), [4500, null])
  assert.deepEqual(april.wealth.map(row => row.previous_cents), [300, null])
  assert.deepEqual(april.pockets.map(row => row.previous_cents), [null, 100])
  assert.deepEqual(april.income.map(row => [row.asset_id, row.previous_cents]), [['lantern', null], ['studio', 2000]])
  assert.deepEqual(['2023-12', '2024-01', '2024-02', '2024-04', '2024-09'].map(key => {
    const { filled, copy_from, filled_months } = show(plan, key)
    return [filled, copy_from, filled_months.length]
  }), [[false, '2024-01', 2], [true, '2024-04', 2], [false, '2024-01', 2], [true, '2024-01', 2], [false, '2024-04', 2]])
  assert.equal(show(household({}), '2024-01').copy_from, undefined)
})

test('the ledger lists undated plan lines by section, then everything by date', () => {
  const plan = household({
    pockets,
    months: { '2024-02': month({
      costs: [{ id: 'rent', name: 'Rent', category_id: 'home', amount_cents: 1000, day: 3 }, { id: 'food', name: 'Food', category_id: 'food', amount_cents: 500 }],
      pockets: [{ pocket_id: 'holiday', amount_cents: 200 }, { pocket_id: 'car', amount_cents: 0 }],
      wealth: [{ asset_id: 'fund', amount_cents: 300 }, { asset_id: 'loan', amount_cents: 400, day: 1 }],
      income_days: { studio: 2 },
    }) },
    movements: [move('late', '2024-02-20', holiday, spent, 50), move('early', '2024-02-02', existing, available, 60), move('other', '2024-03-01', existing, available, 1)],
  }, [point('lantern', '2024-02', 20), point('studio', '2024-02', 10)])
  const { ledger } = show(plan, '2024-02')
  assert.deepEqual(ledger.map(line => [line.id, line.source, line.date]), [
    ['income:lantern:2024-02', 'plan', null], ['cost:food:2024-02', 'plan', null], ['pocket:holiday:2024-02', 'plan', null], ['wealth:fund:2024-02', 'plan', null],
    ['wealth:loan:2024-02', 'plan', '2024-02-01'], ['income:studio:2024-02', 'plan', '2024-02-02'], ['early', 'move', '2024-02-02'],
    ['cost:rent:2024-02', 'plan', '2024-02-03'], ['late', 'move', '2024-02-20'],
  ])
  assert.deepEqual(ledger[0].from, { kind: 'income', id: 'lantern', label: 'Lantern Works', category: 'Salary' })
  assert.deepEqual(ledger[4].to, { kind: 'wealth', id: 'loan', label: 'Home Loan', category: 'Loans' })
  assert.deepEqual([ledger[8].from, ledger[8].to], [{ kind: 'pocket', id: 'holiday', label: 'Holiday' }, { kind: 'spent', id: 'food', category: 'Food' }])
  assert.deepEqual(ledger[6].from, { kind: 'existing' })
})

test('rows, the ledger and the pocket history carry the note and the day of a line', () => {
  const plan = household({ pockets, months: { '2024-02': month({
    costs: [{ id: 'tent', name: 'Tent', category_id: 'home', amount_cents: 100, pocket_id: 'holiday', day: 20, note: 'Two people' }, { id: 'food', name: 'Food', category_id: 'food', amount_cents: 50 }],
    pockets: [{ pocket_id: 'holiday', amount_cents: 200, day: 31, note: 'For June' }, { pocket_id: 'car', amount_cents: 0, note: 'Nothing this month' }],
    wealth: [{ asset_id: 'loan', amount_cents: 400, day: 1, note: 'Extra payment' }],
    income_days: { lantern: 25 }, income_notes: { lantern: 'With bonus' },
  }) } }, [point('lantern', '2024-02', 20), point('studio', '2024-02', 10)])
  const { income, costs, pockets: rows, wealth, ledger } = show(plan, '2024-02')
  assert.deepEqual([...income, ...costs, ...rows, ...wealth].map(row => row.note), ['With bonus', undefined, 'Two people', undefined, 'For June', 'Nothing this month', 'Extra payment'])
  assert.deepEqual(rows.map(row => [row.day, row.date]), [[31, '2024-02-29'], [undefined, null]])
  assert.deepEqual(ledger.map(line => [line.id, line.date, line.note]), [
    ['income:studio:2024-02', null, ''], ['cost:food:2024-02', null, ''], ['wealth:loan:2024-02', '2024-02-01', 'Extra payment'],
    ['cost:tent:2024-02', '2024-02-20', 'Two people'], ['income:lantern:2024-02', '2024-02-25', 'With bonus'], ['pocket:holiday:2024-02', '2024-02-29', 'For June'],
  ])
  assert.deepEqual(pocketHistory(readBudget(plan.db, plan.points), 'holiday')?.lines.map(line => [line.id, line.date, line.note, line.balance_cents]), [
    ['pocket:holiday:2024-02', '2024-02-29', 'For June', 100], ['cost:tent:2024-02', '2024-02-20', 'Two people', -100],
  ])
})

test('a copied month takes the days of its source and never a note', () => {
  const plan = household({ pockets, months: {
    '2024-05': month({
      costs: [{ id: 'rent', name: 'Rent', category_id: 'home', amount_cents: 100, note: 'New lease' }],
      pockets: [{ pocket_id: 'holiday', amount_cents: 200, day: 12, note: 'For June' }], wealth: [{ asset_id: 'fund', amount_cents: 300, note: 'Extra' }],
      income_days: { lantern: 25 }, income_notes: { lantern: 'With bonus', studio: 'Late' },
    }),
    '2024-06': month({ costs: [{ id: 'rent', name: 'Rent', category_id: 'home', amount_cents: 90, note: 'Replaced' }], income_notes: { studio: 'Paid twice' } }),
  } }, [point('lantern', '2024-05', 20), point('studio', '2024-05', 10), point('studio', '2024-06', 11)])
  const { db } = copyMonth(plan, '2024-06', '2024-05')
  assert.deepEqual(db.budget?.months['2024-06'], {
    copied_from: '2024-05', costs: [{ id: 'rent', name: 'Rent', category_id: 'home', amount_cents: 100 }],
    pockets: [{ pocket_id: 'holiday', amount_cents: 200, day: 12 }], wealth: [{ asset_id: 'fund', amount_cents: 300 }],
    income_days: { lantern: 25 }, income_notes: { studio: 'Paid twice' },
  })
  assert.deepEqual(db.budget?.months['2024-05'], plan.db.budget?.months['2024-05'])
})

test('a month with only a note on its income is not filled', () => {
  const costs = [{ id: 'rent', name: 'Rent', category_id: 'home', amount_cents: 100 }]
  const plan = household({ months: { '2024-05': month({ costs }), '2024-06': month({ income_notes: { lantern: 'First salary' } }) } }, [point('lantern', '2024-06', 20)])
  const june = show(plan, '2024-06')
  assert.deepEqual([june.filled, june.filled_months, june.copy_from, june.income[0].note], [false, ['2024-05'], '2024-05', 'First salary'])
  const { db } = patchMonth(plan, '2024-06', { income: [{ asset_id: 'lantern', amount_cents: 2000, note: '' }] })
  assert.deepEqual(Object.keys(db.budget!.months), ['2024-05'])
})

test('pocket history keeps a running balance, newest first', () => {
  const plan = household({
    pockets,
    months: { '2024-01': month({ pockets: [{ pocket_id: 'holiday', amount_cents: 300 }] }), '2024-02': month({ pockets: [{ pocket_id: 'holiday', amount_cents: 0 }, { pocket_id: 'car', amount_cents: 9 }] }),
      '2024-03': month({ pockets: [{ pocket_id: 'holiday', amount_cents: 200 }] }) },
    movements: [move('out', '2024-03-04', holiday, car, 450), move('start', '2023-12-31', existing, holiday, 100)],
  })
  const data = readBudget(plan.db, plan.points)
  assert.deepEqual(pocketHistory(data, 'holiday')?.lines.map(line => [line.id, line.month, line.delta_cents, line.balance_cents]), [
    ['out', '2024-03', -450, 150], ['pocket:holiday:2024-03', '2024-03', 200, 600], ['pocket:holiday:2024-01', '2024-01', 300, 400], ['start', '2023-12', 100, 100],
  ])
  assert.equal(pocketHistory(data, 'car')?.lines[0].balance_cents, balances(plan, '2024-03').car)
  assert.equal(pocketHistory(data, 'missing'), undefined)
})

test('the overview has the month, its categories and the totals of twelve months', () => {
  const costs = Array.from({ length: 3 }, (_, i) => ({ id: 'c' + i, name: 'Cost ' + i, category_id: i % 2 ? 'food' : 'home', amount_cents: 100 + i, day: 20 - i }))
  const plan = household({ months: { '2023-07': month({ costs }), '2024-05': month({ costs }), '2024-06': month({ costs }) } }, [point('lantern', '2024-05', 9)])
  const overview = budgetOverview(readBudget(plan.db, plan.points), '2024-05')
  assert.deepEqual([overview.history.length, overview.history[0].month, overview.history.at(-1)?.month, overview.history[1].filled], [12, '2023-06', '2024-05', true])
  assert.deepEqual(overview.history.at(-1)?.categories, [
    { category_id: 'home', category: 'Home', color: '#387adc', icon: 'house', amount_cents: 202 }, { category_id: 'food', category: 'Food', color: '#be8119', amount_cents: 101 },
  ])
  assert.deepEqual(overview.month, show(plan, '2024-05'))
})

test('sixty filled months and 1,300 entries are edited and copied quickly', () => {
  const months = Array.from({ length: 60 }, (_, i) => `${2020 + Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`)
  const costs = Array.from({ length: 25 }, (_, i) => ({ id: 'cost-' + i, name: 'Cost ' + i, category_id: 'home', amount_cents: 1000 + i }))
  const items = Array.from({ length: 20 }, (_, i) => item('item-' + i, i < 4 ? 'salary' : 'funds', 'Item ' + i))
  const plan: Household = {
    db: { ...base, assets: [...base.assets, ...items], budget: { ...emptyBudget(), pockets, months: Object.fromEntries(months.map(key => [key, month({ costs, pockets: [{ pocket_id: 'car', amount_cents: 100 }] })])) } },
    points: items.flatMap(({ id }) => [...months, '2025-01', '2025-02', '2025-03', '2025-04', '2025-05'].map(key => point(id, key, 1234))),
  }
  assert.equal(plan.points.length, 1300)
  const start = performance.now()
  for (let run = 0; run < 10; run++) {
    show(patchMonth(plan, '2024-12', { costs: [{ id: 'cost-3', amount_cents: run }], income: [{ asset_id: 'item-1', amount_cents: run }] }), '2024-12')
    show(copyMonth(plan, '2025-12', '2024-12'), '2025-12')
  }
  const each = (performance.now() - start) / 20
  assert.ok(each < 100, `${each.toFixed(1)} ms per edit`)
})
