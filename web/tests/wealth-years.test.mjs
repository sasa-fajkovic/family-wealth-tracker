import assert from 'node:assert/strict'
import test from 'node:test'
import { firstMonth, forecastTimeline, lineOf, notCounted, recordedTimeline, rowsAt } from '../src/design/wealth/timeline.ts'
import { monthLabels, wideChart, yearLabels, yearSpans } from '../src/design/wealth/wide.ts'
import { signedWhole } from '../src/utils/formatters.ts'

const months = ['2029-11', '2029-12', '2030-01']
const series = (asset_id, person_id, category_id, values, more = {}) => ({
  asset_id, person_id, category_id, asset_name: asset_id, person_name: person_id, category_name: category_id, category_type: 'asset', color: '#11845b',
  values, observation_months: values.map((value, i) => value === null ? null : months[i]), observation_status: values.map(value => value === null ? 'missing' : 'actual'), ...more,
})
const summary = {
  months, current_month: '2030-01', totals: [100, 700, 950], series: [], year_marker_indices: [],
  asset_series: [
    series('jar', 'alex', 'cash', [100, 200, 250]),
    series('fund', 'sam', 'funds', [null, 800, 900]),
    series('van-loan', 'sam', 'loans', [null, -300, -200], { category_type: 'liability' }),
    series('wages', 'alex', 'income', [50, 50, 50], { category_type: 'cash-inflow' }),
  ],
}

test('the recorded line adds assets, takes away debts and leaves income out', () => {
  const timeline = recordedTimeline(summary)
  assert.equal(timeline.today, 2)
  assert.deepEqual(lineOf(timeline), { joined: true, values: [100, 700, 950] })
  assert.deepEqual(rowsAt(timeline, 2, 1).map(({ id, value, change, debt }) => ({ id, value, change, debt })), [
    { id: 'funds', value: 900, change: 100, debt: false },
    { id: 'cash', value: 250, change: 50, debt: false },
    { id: 'loans', value: -200, change: 100, debt: true },
  ])
  assert.deepEqual(rowsAt(timeline, 2).map(({ share }) => share && Math.round(share * 100)), [78, 22, null])
  assert.equal(rowsAt(timeline, 2, 0)[0].change, 900)
})

test('debts alone pull the line below zero and start with their first balance', () => {
  const loans = lineOf(recordedTimeline({ ...summary, asset_series: summary.asset_series.slice(2, 3) }))
  assert.deepEqual(loans.values, [null, -300, -200])
  assert.equal(firstMonth(loans.values), 1)
})

test('a month without balances stays a gap and a closed debt counts as nothing owed until the next one starts', () => {
  const loan = (id, values, more) => series(id, 'sam', 'loans', values, { category_type: 'liability', ...more })
  const line = asset_series => lineOf(recordedTimeline({ ...summary, asset_series })).values
  assert.deepEqual(line([series('jar', 'alex', 'cash', [null, 0, 100])]), [null, 0, 100])
  assert.deepEqual(line([loan('old', [0, 0, 0], { closed_at: '2029-11', observation_status: ['actual', 'missing', 'missing'] }), loan('new', [null, null, -90])]), [0, 0, -90])
})

test('the forecast continues the recorded line for every item', () => {
  const projection = {
    asOf: '2030-01', months: ['2030-02', '2030-03'], totals: [1000, 1100], series: [],
    asset_series: [{ asset_id: 'jar', values: [260, 270] }, { asset_id: 'fund', values: [910, 920] }, { asset_id: 'van-loan', values: [-100, 0] }],
    asset_metadata: ['jar', 'fund', 'van-loan'].map(asset_id => ({ asset_id, annual_growth: .05, effective_include_in_current_wealth: true, effective_include_in_projections: asset_id !== 'jar' })),
  }
  const facts = { closed_at: null, expected_end: null, projected_yearly_growth: null, include_in_current_wealth: null, include_in_projections: null }
  const timeline = forecastTimeline({ historical: summary, projection }, {
    assets: [['jar', 'cash', 'alex'], ['fund', 'funds', 'sam', '2029-12'], ['van-loan', 'loans', 'sam', '2033-02'], ['idle', 'cash', 'sam']].map(([id, category_id, person_id, expected_end = null]) => ({ id, name: id, category_id, person_id, ...facts, expected_end })),
    categories: [['cash', 'asset'], ['funds', 'asset'], ['loans', 'liability']].map(([id, type]) => ({ id, name: id, type, color: '#11845b' })),
  })
  assert.deepEqual(timeline.months, [...months, '2030-02', '2030-03'])
  assert.deepEqual(timeline.holdings.map(({ id }) => id), ['jar', 'fund', 'van-loan'])
  assert.deepEqual(lineOf(timeline).values, [100, 700, 950, 1070, 1190])
  assert.equal(lineOf(timeline).joined, false)
  assert.equal(lineOf({ ...timeline, holdings: timeline.holdings.slice(1) }).joined, true)
  const rows = rowsAt(timeline, 4, timeline.today)
  assert.equal(rows.find(({ id }) => id === 'loans').change, 200)
  assert.deepEqual(rows.map(({ note }) => note.replaceAll('\u00a0', ' ')), ['5 % per year', '5 % per year', 'until Feb 2033'])
})

test('a category names the range of its rates or the end its items share, and what is closed today has no row', () => {
  const holding = (id, category, rate, values, more) => ({ id, name: id, category, group: category, color: '#11845b', debt: false, joined: true, rate, note: rate === undefined ? undefined : id + ' rate', values, ...more })
  const rows = rowsAt({ months, today: 0, holdings: [
    holding('small', 'funds', .02, [100, 100, 100]), holding('large', 'funds', .07, [200, 210, 220]),
    holding('jar', 'cash', 0, [50, 50, 50]), holding('old', 'loans', undefined, [0, null, null], { debt: true }),
    holding('hut', 'mortgages', undefined, [-40, -30, -20], { debt: true, note: 'until Feb 2033' }), holding('barn', 'mortgages', undefined, [-9, -8, -7], { debt: true, note: 'until Feb 2033' }),
    holding('boat', 'credits', undefined, [-6, -5, -4], { debt: true, note: 'until May 2030' }), holding('bike', 'credits', 0, [-3, -3, -3], { debt: true }),
  ] }, 2, 0)
  assert.deepEqual(rows.map(({ id, note }) => [id, note?.replaceAll('\u00a0', ' ')]), [
    ['funds', '2 % to 7 % per year'], ['cash', '0 % per year'], ['mortgages', 'until Feb 2033'], ['credits', undefined],
  ])
  assert.deepEqual(rows[0].items.map(({ id, note }) => [id, note]), [['large', 'large rate'], ['small', 'small rate']])
})

test('closed items are listed in their category when they changed in the period, so the items add up to it', () => {
  const loan = (id, values, more) => series(id, 'sam', 'loans', values, { category_type: 'liability', ...more })
  const timeline = recordedTimeline({ ...summary, asset_series: [loan('old', [-50, -20, 0], { closed_at: '2030-01' }), loan('new', [null, -90, -80])] })
  assert.deepEqual(lineOf(timeline).values, [-50, -110, -80])
  const list = (timeline, from) => rowsAt(timeline, 2, from).map(({ value, change, items }) => [value, change, items.map(({ id, value, change, closed }) => [id, value, change, closed])])
  assert.deepEqual(list(timeline, 0), [[-80, -30, [['new', -80, -80, false], ['old', 0, 50, true]]]])
  assert.deepEqual(list(timeline, 1), [[-80, 30, [['new', -80, 10, false], ['old', 0, 20, true]]]])
  assert.deepEqual(list(timeline, 2), [[-80, 0, [['new', -80, 0, false]]]])
  const sold = recordedTimeline({ ...summary, asset_series: [series('boat', 'sam', 'vehicles', [70, 0, 0], { closed_at: '2029-12' }), series('car', 'sam', 'vehicles', [40, 30, 20])] })
  assert.deepEqual(list(sold, 0), [[20, -90, [['car', 20, -20, false], ['boat', 0, -70, true]]]])
  assert.deepEqual(list(sold, 1), [[20, -10, [['car', 20, -10, false]]]])
  const gone = recordedTimeline({ ...summary, asset_series: [series('boat', 'sam', 'vehicles', [70, 0, 0], { closed_at: '2029-12' })] })
  assert.deepEqual(list(gone, 0), [[0, -70, [['boat', 0, -70, true]]]])
  assert.deepEqual(list(gone, 1), [])
  const open = recordedTimeline({ ...summary, asset_series: [loan('old', [-50, -20, -20], { closed_at: '2030-01' })] })
  assert.deepEqual(list(open, 0), [[-20, 30, [['old', -20, 30, false]]]])
})

test('what is owned comes first and then what is owed, each from the largest to the smallest', () => {
  const loan = (id, value) => series(id, 'sam', id, [value, value, value], { category_type: 'liability' })
  const timeline = recordedTimeline({ ...summary, asset_series: [loan('small', -10), loan('large', -500), series('bike', 'sam', 'bikes', [20, 20, 20]), series('flat', 'sam', 'flats', [90, 90, 90])] })
  assert.deepEqual(rowsAt(timeline, 2, 0).map(({ id, value }) => [id, value]), [['flats', 90], ['bikes', 20], ['large', -500], ['small', -10]])
})

test('an open asset is in the list from its first balance on, also with 0, a debt with 0 and the projections leave it out', () => {
  const asset = (id, values, more) => series(id, 'sam', id + 's', values, more)
  const asset_series = [
    asset('bond', [null, null, 0]), asset('share', [0, 0, 0]), asset('later', [null, null, null]), asset('sold', [0, 0, 0], { closed_at: '2030-01' }),
    asset('loan', [0, 0, 0], { category_type: 'liability' }), asset('van', [0, 0, 0], { closed_at: '2030-02' }),
  ]
  const timeline = recordedTimeline({ ...summary, asset_series })
  const list = (...range) => rowsAt(timeline, ...range).map(({ id, value, change, share, items }) => [id, value, change, share, items.map(({ id }) => id)])
  assert.deepEqual(list(2, 0), [['bonds', 0, 0, null, ['bond']], ['shares', 0, 0, null, ['share']], ['vans', 0, 0, null, ['van']]])
  assert.deepEqual(list(1).map(([id]) => id), ['shares', 'vans'])
  const plain = { closed_at: null, expected_end: null, projected_yearly_growth: null, include_in_current_wealth: null, include_in_projections: null }
  const forecast = forecastTimeline({ historical: { ...summary, asset_series }, projection: { asOf: '2030-01', months: ['2030-02'], totals: [0], series: [], asset_series: [{ asset_id: 'bond', values: [0] }], asset_metadata: [] } }, {
    assets: [{ id: 'bond', name: 'bond', category_id: 'bonds', person_id: 'sam', ...plain }], categories: [{ id: 'bonds', name: 'bonds', type: 'asset', color: '#11845b' }],
  })
  assert.deepEqual(rowsAt(forecast, 3, 2), [])
})

test('a pocket is in the list when it is open in the shown period, also with 0, and its change counts', () => {
  const pocket = (id, values, more) => series(id, 'sam', 'budget:pockets', values, { asset_name: id, ...more })
  const missing = { observation_status: ['missing', 'missing', 'missing'] }
  const timeline = recordedTimeline({ ...summary, asset_series: [
    pocket('trips', [100, 0, 0]), pocket('spare', [0, 0, 0]), pocket('last', [50, 20, 0], { closed_at: months[2] }), pocket('gone', [30, 0, 0], { closed_at: months[1] }), pocket('later', [0, 0, 0], missing),
  ] })
  const list = from => rowsAt(timeline, 2, from).map(({ value, change, items }) => [value, change, items.map(({ id, value, change }) => [id, value, change])])
  assert.deepEqual(list(0), [[0, -180, [['gone', 0, -30], ['last', 0, -50], ['spare', 0, 0], ['trips', 0, -100]]]])
  assert.deepEqual(list(1), [[0, -20, [['gone', 0, 0], ['last', 0, -20], ['spare', 0, 0], ['trips', 0, 0]]]])
  assert.deepEqual(list(), [[0, null, [['last', 0, null], ['spare', 0, null], ['trips', 0, null]]]])
})

test('what has no value in the chosen month is named, a whole category by its own name', () => {
  const holding = (id, values) => ({ id, values })
  const asset = (id, category_id, closed_at = null) => ({ id, name: id, category_id, closed_at })
  const timeline = { months, today: 0, holdings: [holding('jar', [1, 1, 1]), holding('later', [null, null, 5]), holding('plan', [7, null, null]), holding('sold', [3, 0, null])] }
  const reference = {
    categories: [['cash', 'asset'], ['plans', 'asset'], ['empty', 'liability'], ['income', 'cash-inflow']].map(([id, type]) => ({ id, name: id, type })),
    assets: [asset('jar', 'cash'), asset('later', 'cash'), asset('sold', 'cash', '2029-12'), asset('plan', 'plans'), asset('idle', 'plans'), asset('wages', 'income')],
  }
  assert.deepEqual(notCounted(timeline, 1, reference), ['later', 'plans'])
  assert.deepEqual(notCounted(timeline, 2, reference), ['plans'])
})

test('a change of a few cents is not rounded away', () => {
  assert.deepEqual([-.25, .25, 0, null, .5, -1.4, 12.6].map(value => signedWhole(value).replaceAll('\u00a0', ' ')), ['−0,25 €', '+0,25 €', '0 €', '—', '+1 €', '−1 €', '+13 €'])
})

const long = Array.from({ length: 48 }, (_, i) => `${2027 + Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`)
const from = line => Number(line.match(/^M([\d.]+)/)[1]).toFixed(2)
const end = line => line.split(',').at(-2)
const draw = (values, more) => wideChart({ months: long, values, today: 23, width: 1000, height: 300, edge: 50, ...more })

test('the line turns dashed at today also when the months around today have no value', () => {
  const values = long.map((_, i) => i < 21 ? 1000 + i * 10 : i === 30 ? 1500 : null)
  const { parts, points } = draw(values, { bridged: true })
  assert.deepEqual(parts.map(({ next }) => next), [false, true])
  assert.deepEqual([end(parts[0].line), from(parts[1].line)].map(Number), [points[23].x, points[23].x].map(x => +x.toFixed(2)))
  assert.equal(points[23].value, null)
  assert.deepEqual(draw(values.map((value, i) => i > 25 ? null : value), { bridged: true }).parts.map(({ next }) => next), [false])
  assert.deepEqual(draw(values.map((value, i) => i < 25 ? null : value), { bridged: true }).parts.map(({ line }) => line), [''])
})

test('larger text gets more room for the scale and fewer labels', () => {
  const values = long.map((_, i) => 100000 + i * 1000)
  const [plain, large] = [1, 2].map(text => draw(values, { edge: 10, width: 500, text }))
  assert.equal(large.left - 20, 2 * (plain.left - 20))
  assert.ok(monthLabels(large, 23).length < monthLabels(plain, 23).length)
  assert.ok(yearLabels({ ...large, spacing: 5 }, long).length < yearLabels({ ...plain, spacing: 5 }, long).length)
})

test('the wide line is solid until today, dashed after it and runs from the first to the last month, the field to both edges', () => {
  const chart = draw(long.map((_, i) => 1000 + i * 10))
  assert.deepEqual(chart.parts.map(({ next }) => next), [false, true])
  assert.equal(from(chart.parts[0].line), chart.points[0].x.toFixed(2))
  assert.equal(end(chart.parts[1].line), end(',' + Math.round(chart.points[47].x * 100) / 100 + ',0'))
  assert.match(chart.parts[0].land, /^M0,/)
  assert.match(chart.parts[1].land, /,1000,[\d.]+ V300 /)
  assert.equal(from(chart.parts[1].line), chart.points[23].x.toFixed(2))
  const apart = draw(long.map(() => 1000), { joined: false })
  assert.equal(from(apart.parts[1].line), apart.points[24].x.toFixed(2))
  assert.ok(chart.points.every((point, i) => !i || point.y < chart.points[i - 1].y))
})

test('the line runs through today without a corner', () => {
  const { parts, points } = draw(long.map((_, i) => 1000 + (i > 23 ? (i - 23) * 90 : 0)), { width: 393, edge: 20 })
  const [solid, dashed] = parts.map(({ line }) => line.match(/-?[\d.]+/g).map(Number))
  const slope = ([x1, y1, x2, y2]) => (y2 - y1) / (x2 - x1)
  assert.deepEqual(solid.slice(-2), dashed.slice(0, 2))
  assert.equal(solid.at(-2), Math.round(points[23].x * 100) / 100)
  assert.ok(Math.abs(slope(solid.slice(-4)) - slope(dashed)) < .02)
})

test('a month without neighbours is a dot, not a line', () => {
  const chart = draw(long.map((_, i) => i === 5 || i === 47 ? 500 : null))
  assert.deepEqual(chart.single, [5, 47])
  assert.deepEqual(chart.parts.map(({ line }) => line), [''])
})

test('missing months split the line and nothing recorded draws nothing', () => {
  assert.equal(draw(long.map(() => null)), null)
  assert.equal(draw(long.map((_, i) => i > 9 && i < 13 ? null : 500), { today: 47 }).parts.length, 2)
})

test('a bridged line runs through the recorded months only', () => {
  const chart = draw(long.map((_, i) => i % 12 ? null : i * 10), { bridged: true, today: 47 })
  assert.equal(chart.parts.length, 1)
  assert.equal(from(chart.parts[0].line), chart.points[0].x.toFixed(2))
  assert.ok(chart.points[36].y < chart.points[24].y && chart.points[24].y < chart.points[12].y)
  assert.equal(Number(end(chart.parts[0].line)), Math.round(chart.points[36].x * 100) / 100)
  assert.match(chart.parts[0].land, /,1000,[\d.]+ V300 /)
})

test('a bridged line is dashed from today to the planned months', () => {
  const chart = draw(long.map((_, i) => i % 9 ? null : 500), { bridged: true })
  assert.deepEqual(chart.parts.map(({ next }) => next), [false, true])
  assert.equal(chart.parts[0].line.split(',').at(-2), String(Math.round(chart.points[23].x * 100) / 100))
  assert.equal(from(chart.parts[1].line), chart.points[23].x.toFixed(2))
  assert.equal(Number(end(chart.parts[1].line)), Math.round(chart.points[45].x * 100) / 100)
  const once = draw(long.map((_, i) => i && i !== 40 ? null : 500), { bridged: true })
  assert.equal(from(once.parts[0].line), once.points[0].x.toFixed(2))
  assert.equal(from(once.parts[1].line), once.points[23].x.toFixed(2))
})

test('a line from zero keeps small changes small', () => {
  const values = long.map((_, i) => i < 24 ? 1000 : 1050)
  const rise = chart => chart.points[0].y - chart.points[47].y
  assert.ok(rise(draw(values)) > 100)
  assert.ok(rise(draw(values, { fromZero: true })) < 20)
})

test('amounts that change once a year climb without an edge and the dots stay on the line', () => {
  const chart = draw(long.map((_, i) => 1000 + Math.floor(i / 12) * 500), { today: 47 })
  const rises = chart.points.slice(1).map(({ y }, i) => chart.points[i].y - y)
  assert.ok(rises.every(rise => rise >= -1e-9))
  assert.ok(rises.filter(rise => rise > .01).length > 6)
  assert.ok(Math.max(...rises) < 45, 'largest step ' + Math.max(...rises))
})

test('the first and last amounts are met exactly', () => {
  const values = long.map((_, i) => 1000 + i * 10)
  const { points, parts, ticks } = draw(values, { today: 47 })
  const height = value => (value - 1000) / 470 * (points[47].y - points[0].y) + points[0].y
  assert.ok(points.slice(8, 40).every(({ y, index }) => Math.abs(y - height(values[index])) < 1e-6))
  assert.ok(points.every(({ y }, i) => !i || y < points[i - 1].y))
  assert.ok(ticks.length > 2)
  assert.deepEqual([from(parts[0].line), Number(end(parts[0].line))], [points[0].x.toFixed(2), points[47].x])
  const ahead = draw(values, { today: 0 })
  assert.deepEqual(ahead.parts.map(({ line }) => line && from(line)), ['', ahead.left.toFixed(2)])
})

test('the scale moves to the right side when figures lie over the chart', () => {
  const values = long.map((_, i) => 1000 + i * 10)
  const covers = [{ from: 0, to: 400, bottom: 90 }]
  const [plain, laid] = [draw(values, { today: 47, covers: [] }), draw(values, { today: 47, covers })]
  assert.ok(!plain.onRight && plain.axis < plain.points[0].x)
  assert.ok(laid.onRight && laid.axis > laid.points[47].x)
  assert.ok(laid.ticks.length > 1 && laid.ticks.every(({ y }) => Math.abs(y - laid.points[47].y) > 18))
  assert.ok(laid.points.filter(({ x }) => x < 416).every(({ y }) => y > 90))
})

test('years keep their months, always name the chosen one and thin out on small screens', () => {
  assert.deepEqual(yearSpans(long.slice(6, 20)), [{ year: '2027', from: 0, to: 5 }, { year: '2028', from: 6, to: 13 }])
  const chart = draw(long.map(() => 1000))
  assert.deepEqual(yearLabels(chart, long).map(({ label }) => label), ['2027', '2028', '2029', '2030'])
  const small = draw(long.map(() => 1000), { width: 130, edge: 10 })
  const names = yearLabels(small, long, '2029').map(({ label }) => label)
  assert.ok(names.includes("'29") && names.length < 4)
})

test('a year with one month still gets its own button without covering the next', () => {
  const some = long.slice(11, 37)
  const chart = wideChart({ months: some, values: some.map(() => 5), today: 25, width: 120, height: 200, edge: 20 })
  const labels = yearLabels(chart, some, '2030')
  assert.deepEqual(labels.map(({ year }) => year), ['2027', '2028', '2029', '2030'])
  assert.ok(labels.every(({ x }, i) => !i || x - labels[i - 1].x >= 24.9))
  assert.deepEqual(yearLabels(wideChart({ months: some, values: some.map(() => 5), today: 25, width: 900, height: 200, edge: 20 }), some).map(({ year }) => year), ['2028', '2029'])
})

test('years to pick are all named inside the chart, however few months they have', () => {
  const some = long.slice(11, 37)
  for (const width of [120, 360, 900]) {
    const labels = yearLabels(wideChart({ months: some, values: some.map(() => 5), today: 25, width, height: 200, edge: 20 }), some, undefined, ['2027', '2028', '2029', '2030'])
    const half = width < 200 ? 12.5 : 23
    assert.deepEqual(labels.map(({ year }) => year), ['2027', '2028', '2029', '2030'])
    assert.ok(labels.every(({ x, wide }, i) => x >= half && x <= width - half && wide >= half * 2 && (!i || x - labels[i - 1].x >= half * 2 - .1)))
  }
})

test('month names count back from today', () => {
  const chart = wideChart({ months: long.slice(0, 25), values: long.slice(0, 25).map(() => 5), today: 24, width: 1000, height: 300, edge: 50 })
  assert.deepEqual(monthLabels(chart, 24).map(({ month }) => month), ['2027-01', '2027-07', '2028-01', '2028-07', '2029-01'])
})

test('further lines share the scale of the first one', () => {
  const { points, against } = draw(long.map(() => 3000), { fromZero: true, against: [long.map(() => 2000), long.map(() => 500)] })
  const alone = draw(long.map(() => 3000), { fromZero: true })
  assert.deepEqual(alone.against, [])
  assert.equal(points[0].y, alone.points[0].y)
  assert.deepEqual(against.map(({ points }) => points[0].value), [2000, 500])
  assert.ok(points[0].y < against[0].points[0].y && against[0].points[0].y < against[1].points[0].y)
})
