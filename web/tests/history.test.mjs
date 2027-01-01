import assert from 'node:assert/strict'
import test from 'node:test'
import { byYear, costRows, costTrace, endFigure, historyItems, incomeRows, itemPayments, lastYear, monthlyEnd, pocketTrace, reached, rowNear, sinceFigure, wealthHistory } from '../src/design/history/history.ts'
import { balancePage, origin, pocketEntries, pocketGroup, pocketOf } from '../src/utils/pocketWealth.ts'

const categories = [
  { id: 'cash', name: 'Cash', type: 'asset' },
  { id: 'pension', name: 'Pension', type: 'asset', include_in_current_wealth: false },
  { id: 'loans', name: 'Loans', type: 'liability' },
]
const people = [{ id: 'alex', name: 'Alex' }]
const asset = (id, category_id, fields = {}) => ({ id, name: id, category_id, person_id: 'alex', ...fields })
const items = (...assets) => historyItems(assets, categories, people)
let stamp = 0
const point = (asset_id, year_month, value, updated_at = String(++stamp).padStart(4, '0')) => ({ id: `${asset_id}-${year_month}-${updated_at}`, asset_id, year_month, value, updated_at })
const names = lines => lines.map(line => line.item.id)

test('amounts carry forward, the newest entry of a month wins and a month without news has no row', () => {
  const history = wealthHistory(items(asset('account', 'cash'), asset('savings', 'cash')), [
    point('account', '2026-01', 90, '2026-01-01'),
    point('account', '2026-01', 95, '2026-01-02T12:00:00.500Z'),
    point('account', '2026-01', 100, '2026-01-02T12:00:00.500Z'),
    point('account', '2026-01', 97, '2026-01-02T12:00:00Z'),
    point('savings', '2026-02', 50.55),
    point('savings', '2026-04', 50.55),
    point('account', '2026-05', 80.1),
  ], { today: '2026-06' })
  assert.deepEqual(history.months, ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06'])
  assert.deepEqual(history.amounts, [100, 150.55, 150.55, 150.55, 130.65, 130.65])
  assert.deepEqual(history.rows.map(row => [row.month, row.amount, row.change]), [
    ['2026-01', 100, null], ['2026-02', 150.55, 50.55], ['2026-04', 150.55, 0], ['2026-05', 130.65, -19.9],
  ])
  const [first, second, third, fourth] = history.rows
  assert.deepEqual([first, second, third, fourth].map(row => names(row.lines)), [
    ['account'], ['account', 'savings'], ['account', 'savings'], ['account', 'savings'],
  ])
  assert.equal(third.lines[0].entry, undefined)
  assert.equal(third.lines[0].since, '2026-01')
  assert.equal(third.lines[1].entry.value, 50.55)
  assert.deepEqual([fourth.lines[0].amount, fourth.lines[0].change], [80.1, -19.9])
})

test('a debt is a minus next to what is owned and the amount owed on its own', () => {
  const [account, loan] = items(asset('account', 'cash'), asset('bike', 'loans'))
  const points = [point('account', '2026-01', 1000), point('bike', '2026-01', -600), point('bike', '2026-02', -450)]
  const history = wealthHistory([account, loan], points, { today: '2026-02' })
  assert.deepEqual(history.amounts, [400, 550])
  assert.deepEqual(history.rows[1].lines.map(line => [line.amount, line.change]), [[1000, 0], [-450, 150]])
  const own = wealthHistory([loan], points, { today: '2026-02' })
  assert.deepEqual([history.debt, own.debt], [false, true])
  assert.deepEqual(own.rows.map(row => [row.amount, row.change, row.lines[0].amount]), [[600, null, 600], [450, -150, 450]])
  const worth = wealthHistory([loan], points, { today: '2026-02', signed: true })
  assert.deepEqual([worth.debt, worth.amounts, worth.rows[1].change, worth.rows[1].lines[0].amount], [false, [-600, -450], 150, -450])
})

test('items outside net worth are listed without changing the total, alone they show their own amount', () => {
  const [account, plan, extra] = items(asset('account', 'cash'), asset('plan', 'pension'), asset('extra', 'cash', { include_in_current_wealth: false }))
  const points = [point('plan', '2025-11', 5000), point('account', '2026-01', 100), point('extra', '2026-01', 70), point('account', '2026-02', 130)]
  const history = wealthHistory([account, plan, extra], points, { today: '2026-02' })
  assert.deepEqual(history.amounts, [0, 0, 100, 130])
  assert.deepEqual(history.rows.map(row => [row.month, row.change]), [['2025-11', null], ['2026-01', null], ['2026-02', 30]])
  assert.deepEqual([account, plan, extra].map(item => item.counted), [true, false, false])
  assert.deepEqual(byYear(history.rows).map(year => [year.year, year.amount, year.change]), [['2026', 130, 30], ['2025', 0, null]])
  assert.equal(history.outside, false)
  const alone = wealthHistory([plan, ...items(asset('empty', 'cash'))], points, { today: '2026-02' })
  assert.deepEqual([alone.outside, alone.first, alone.amounts], [true, 0, [5000, 5000, 5000, 5000]])
})

test('a closed item counts through its closing month, an archived one keeps counting', () => {
  const points = [point('old', '2026-01', 300), point('kept', '2026-01', 20)]
  const history = wealthHistory(items(asset('old', 'cash', { closed_at: '2026-02' }), asset('kept', 'cash', { archived: true })), points, { today: '2026-04' })
  assert.deepEqual(history.amounts, [320, 320, 20, 20])
  const closing = history.rows[1]
  assert.deepEqual([closing.month, closing.change, closing.lines.map(({ ended }) => ended), names(closing.lines)], ['2026-03', -300, [false, true], ['kept', 'old']])
})

test('months after today are listed like the others and the figures stay at now', () => {
  const history = wealthHistory(items(asset('account', 'cash')), [point('account', '2026-01', 10), point('account', '2026-04', 40)], { today: '2026-02' })
  assert.equal(history.months[history.now], '2026-02')
  assert.equal(history.amounts[history.now], 10)
  assert.deepEqual(history.rows.map(row => row.month), ['2026-01', '2026-04'])
  assert.equal(wealthHistory(items(asset('account', 'cash')), [], { today: '2026-02' }), undefined)
})

test('years are newest first with the amount at their end and the change over the year', () => {
  const history = wealthHistory(items(asset('account', 'cash')), [
    point('account', '2023-05', 100), point('account', '2023-12', 150), point('account', '2024-03', 130), point('account', '2026-01', 180),
  ], { today: '2026-02' })
  const years = byYear(history.rows)
  assert.deepEqual(years.map(year => [year.year, year.amount, year.change]), [['2026', 180, 50], ['2024', 130, -20], ['2023', 150, 50]])
  assert.deepEqual(years[2].rows.map(row => row.month), ['2023-12', '2023-05'])
})

test('an income source lists what came in and its last twelve months', () => {
  const rows = incomeRows([point('job', '2024-06', 1000), point('job', '2025-04', 1200), point('job', '2026-02', 1300.5), point('other', '2026-01', 9)], 'job')
  assert.deepEqual(rows.map(row => [row.month, row.amount]), [['2024-06', 1000], ['2025-04', 1200], ['2026-02', 1300.5]])
  assert.deepEqual(byYear(rows, true).map(year => [year.year, year.amount, year.change]), [['2026', 1300.5, null], ['2025', 1200, null], ['2024', 1000, null]])
  assert.deepEqual(lastYear(rows, '2026-02'), { start: '2025-03', total: 2500.5, average: 208.38 })
  assert.deepEqual(lastYear(rows.slice(2), '2026-03'), { start: '2026-02', total: 1300.5, average: 650.25 })
})

test('a change since a month has a percentage above zero, and a debt that falls is paid off', () => {
  const figure = (debt, first, now) => Object.values(sinceFigure(debt, '2026-01', first, now)).map(text => text?.replace(/\s/g, ' '))
  assert.deepEqual(figure(false, 200, 250), ['Since Jan 2026', '+50,00 €', '+25 %', 'up'])
  assert.deepEqual(figure(false, 200, 100), ['Since Jan 2026', '−100,00 €', '−50 %', 'down'])
  assert.deepEqual(figure(false, -200, 100), ['Since Jan 2026', '+300,00 €', '', 'up'])
  assert.deepEqual(figure(true, 200, 100), ['Paid off since Jan 2026', '100,00 €', '50 %', 'up'])
  assert.deepEqual(figure(true, 200, 250), ['Since Jan 2026', '+50,00 €', '+25 %', 'down'])
  assert.deepEqual(figure(true, 200, 200), ['Since Jan 2026', '0,00 €', '', undefined])
})

test('a closed debt says how far from its planned end it was paid off', () => {
  const figure = closed => Object.values(endFigure('2030-10', closed))
  assert.deepEqual(figure(), ['Expected end', 'October 2030'])
  assert.deepEqual(figure('2030-10'), ['Expected end', 'October 2030,', 'paid off on time'])
  assert.deepEqual(['2028-02', '2029-10', '2030-09', '2030-10', '2030-11', '2032-11'].map(closed => figure(closed)[2]),
    ['paid off 2 years 8 months early', 'paid off 1 year early', 'paid off 1 month early', 'paid off on time', 'paid off 1 month late', 'paid off 2 years 1 month late'])
})

test('a cost has a row for every month it is in, with the months between them empty in the chart', () => {
  const costs = (...lines) => ({ costs: lines.map(([id, amount_cents]) => ({ id, amount_cents })), pockets: [], wealth: [] })
  const rows = costRows({ '2026-05': costs(['rent', 120050]), '2026-01': costs(['rent', 110000], ['bakery', 500]), '2026-02': costs(['bakery', 500]), '2026-03': costs(['rent', 110000]) }, 'rent')
  assert.deepEqual(rows.map(row => [row.month, row.amount]), [['2026-01', 1100], ['2026-03', 1100], ['2026-05', 1200.5]])
  assert.deepEqual(costRows({ '2026-02': costs(['bakery', 500]) }, 'rent'), [])
  assert.equal(rowNear(rows, '2026-04').month, '2026-03')
  assert.equal(rowNear(rows, '2026-05').month, '2026-05')
  assert.equal(rowNear(rows, '2025-12').month, '2026-01')
  assert.equal(rowNear([], '2026-01'), undefined)
  assert.deepEqual(costTrace(rows, '2026-04'), { months: ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05'], values: [1100, null, 1100, null, 1200.5], today: 4 })
  assert.deepEqual(costTrace(rows.slice(2), '2026-05'), { months: ['2026-05'], values: [1200.5], today: 0 })
  assert.deepEqual(costTrace(rows, '2026-06').months.at(-1), '2026-06')
})

test('only the months up to today are reached, months after it stay ahead', () => {
  const rows = [{ month: '2026-01', amount: 100 }, { month: '2026-04', amount: 150 }]
  assert.deepEqual([reached(['2026-01', '2026-02', '2026-03'], '2026-02'), reached(['2026-01', '2026-02'], '2026-12'), reached(['2026-03'], '2026-01'), reached([], '2026-01')], [1, 1, 0, 0])
  assert.equal(costTrace(rows, '2026-04', '2026-02').today, 1)
  assert.deepEqual(pocketTrace(rows, '2026-03', '2026-02'), { months: ['2026-01', '2026-02', '2026-03', '2026-04'], values: [100, 100, 100, 150], today: 1, marked: 2 })
  assert.deepEqual(pocketTrace(rows, '2026-01', '2026-05').values, [100, 100, 100, 150, 150])
  assert.deepEqual([pocketTrace(rows, '2026-08', '2026-02'), pocketTrace(rows, '2025-12', '2026-02')].map(({ months, marked }) => [months.at(-1), marked]), [['2026-04', 3], ['2026-04', 0]])
})

test('pockets join the history with the months that changed them', () => {
  const row = (asset_id, category_id, values, observation_status, person_id = '') => ({ asset_id, asset_name: asset_id, category_id, category_icon: 'savings', color: '#e3aa3d', person_id, values, observation_status })
  const { categories, items, points } = pocketEntries({
    months: ['2026-01', '2026-02', '2026-03'],
    asset_series: [
      row('account', 'cash', [1, 1, 1], ['observed', 'carried', 'carried']),
      row('pocket:trips', pocketGroup, [100, 100, 40], ['observed', 'carried', 'observed']),
      row('pocket:car', pocketGroup, [0, 0, 0], ['missing', 'missing', 'missing'], 'aster'),
    ],
  }, [{ id: 'aster', name: 'Aster' }])
  assert.deepEqual(categories.map(({ id, type }) => [id, type]), [[pocketGroup, 'asset']])
  assert.deepEqual(items.map(({ id, debt, counted }) => [id, debt, counted]), [['pocket:trips', false, true], ['pocket:car', false, true]])
  assert.deepEqual(items.map(({ person, asset }) => [person, asset.person_id]), [['', ''], ['Aster', 'aster']])
  assert.deepEqual(points.map(({ year_month, value }) => [year_month, value]), [['2026-01', 100], ['2026-03', 40]])
  assert.deepEqual(wealthHistory(items, points, { today: '2026-03' }).amounts, [100, 100, 40])
})

test('a pocket opens its own page, everything else its balances', () => {
  assert.equal(pocketOf('pocket:trips'), 'trips')
  assert.equal(pocketOf('account'), undefined)
  assert.deepEqual(balancePage('pocket:trips', 'overview', { month: '2026-03' }), { path: '/pocket', query: { month: '2026-03', item: 'trips', from: 'overview' } })
  assert.deepEqual(balancePage('account', 'overview'), { path: '/data-points', query: { asset: 'account', from: 'overview' } })
  const query = { years: '5', year: '2029', month: '2026-03', focus: '2026-01' }
  assert.deepEqual(balancePage('account', 'projections', { query }), { path: '/data-points', query: { years: '5', year: '2029', asset: 'account', from: 'projections' } })
  assert.deepEqual(origin({ ...query, asset: 'account', from: 'projections' }), { to: { path: '/projections', query: { years: '5', year: '2029' } }, label: 'Projections' })
  assert.equal(origin({ from: 'plan' }), undefined)
})

test('a monthly cost ends with its last month in a row, whatever is paid later', () => {
  const month = (...costs) => ({ costs: [{ id: 'food', amount_cents: 1 }, ...costs], pockets: [], wealth: [] })
  const line = { id: 'club', amount_cents: 1 }
  const once = { ...line, every: 0 }
  assert.equal(monthlyEnd({ '2026-01': month(line), '2026-02': month(line) }, 'club'), undefined)
  assert.equal(monthlyEnd({ '2026-01': month(line), '2026-02': month(), '2026-03': month(line) }, 'club'), undefined)
  assert.equal(monthlyEnd({ '2026-01': month(line), '2026-02': month(), '2026-05': month(once) }, 'club'), '2026-01')
  assert.equal(monthlyEnd({ '2026-01': month(line), '2026-02': month(once), '2026-05': month(once) }, 'club'), '2026-02')
  assert.equal(monthlyEnd({ '2026-01': month(line), '2026-02': { ...month(), skipped: [line] } }, 'club'), undefined)
  assert.equal(monthlyEnd({ '2026-01': month(once), '2026-02': month() }, 'club'), undefined)
})

test('payments of an item come from the plan and from moves, the newest first', () => {
  const wealth = (amount_cents, more) => ({ wealth: [{ asset_id: 'loan', amount_cents, ...more }, { asset_id: 'fund', amount_cents: 700 }] })
  const move = (id, date, from, to, amount_cents, note = '') => ({ id, date, from, to: { kind: 'wealth', id: to }, amount_cents, note })
  const payments = itemPayments({
    months: { '2026-01': wealth(65000), '2026-02': wealth(65000, { day: 31, note: 'By hand' }), '2026-03': wealth(0) },
    pockets: [{ id: 'reserve', name: 'Reserve' }],
    movements: [
      move('a', '2026-01-20', { kind: 'pocket', id: 'reserve' }, 'loan', 10000, 'Extra'), move('b', '2026-03-02', { kind: 'existing' }, 'loan', 5000), move('c', '2026-03-05', { kind: 'available' }, 'loan', 300),
      move('d', '2026-03-09', { kind: 'wealth', id: 'fund' }, 'loan', 200), move('e', '2026-03-09', { kind: 'pocket', id: 'reserve' }, 'fund', 900),
      { ...move('f', '2026-03-10', { kind: 'wealth', id: 'loan' }, '', 100), to: { kind: 'pocket', id: 'reserve' } },
    ],
  }, 'loan', [{ id: 'fund', name: 'Fund' }])
  assert.deepEqual(payments.map(({ item, month, date, source, note, cents }) => [item, date ?? month, source, note || undefined, cents]), [
    ['move:d', '2026-03-09', 'Fund', undefined, 200], ['move:c', '2026-03-05', 'Income', undefined, 300], ['move:b', '2026-03-02', 'Money you already had', undefined, 5000],
    ['wealth:loan', '2026-02-28', 'Income', 'By hand', 65000], ['move:a', '2026-01-20', 'Reserve', 'Extra', 10000], ['wealth:loan', '2026-01', 'Income', undefined, 65000],
  ])
})
