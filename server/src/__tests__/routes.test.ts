// Route-level integration tests using Hono's app.fetch(new Request(...)) pattern.
//
// IMPORTANT: env vars must be set before any module that reads them. Storage
// captures DATA_FILE / DATA_POINTS_FILE / LOGS_DIR at module init, so we set
// them at the top of the file and use dynamic imports() inside the suite.

import { test, before, after, describe } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parse, stringify } from 'yaml'

const tempRoot = await mkdtemp(join(tmpdir(), 'wt-routes-'))
const DATA_FILE = join(tempRoot, 'database.yaml')
const DATA_POINTS_FILE = join(tempRoot, 'datapoints.csv')
const LOGS_DIR = join(tempRoot, 'logs')

process.env.DATA_FILE = DATA_FILE
process.env.DATA_POINTS_FILE = DATA_POINTS_FILE
process.env.LOGS_DIR = LOGS_DIR

// Seed the temp YAML before any module reads it.
const seedDb = {
  categories: [
    { id: 'stocks', name: 'Stocks', projected_yearly_growth: 0.08, color: '#6366f1', type: 'asset' as const },
    { id: 'cash', name: 'Cash', projected_yearly_growth: 0.02, color: '#22c55e', type: 'asset' as const },
    { id: 'mortgage', name: 'Mortgage', projected_yearly_growth: 0, color: '#ef4444', type: 'liability' as const },
    { id: 'salary', name: 'Salary', projected_yearly_growth: 0.03, color: '#eab308', type: 'cash-inflow' as const },
  ],
  persons: [
    { id: 'alice', name: 'Alice' },
    { id: 'bob', name: 'Bob' },
  ],
  assets: [
    {
      id: 'vanguard-vti',
      name: 'Vanguard VTI',
      category_id: 'stocks',
      person_id: 'alice',
      projected_yearly_growth: null,
      created_at: '2024-01-01T00:00:00Z',
    },
    {
      id: 'home-loan',
      name: 'Home Loan',
      category_id: 'mortgage',
      person_id: 'bob',
      projected_yearly_growth: null,
      created_at: '2024-01-01T00:00:00Z',
    },
  ],
}

await mkdir(tempRoot, { recursive: true })
await writeFile(DATA_FILE, stringify(seedDb, { lineWidth: 0 }), 'utf8')
await writeFile(
  DATA_POINTS_FILE,
  // header + one row for vanguard-vti so summary/projections have data
  'id,asset_id,year_month,value,notes,created_at,updated_at\n' +
    'dp-1,vanguard-vti,2024-06,1000,,2024-06-01T00:00:00Z,2024-06-01T00:00:00Z\n',
  'utf8',
)

// Now import the modules under test. Dynamic imports keep env-var ordering correct.
const { api: app } = await import('../api.js')

const get = (path: string) => app.fetch(new Request(`http://test${path}`))
const json = (path: string, method: string, body: unknown) =>
  app.fetch(
    new Request(`http://test${path}`, {
      method,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  )

after(async () => {
  await rm(tempRoot, { recursive: true, force: true })
})

// ── Categories ──────────────────────────────────────────────────────────────
describe('GET /api/v1/categories', () => {
  test('returns all seed categories', async () => {
    const res = await get('/api/v1/categories')
    assert.equal(res.status, 200)
    const body = await res.json() as Array<{ id: string }>
    assert.ok(Array.isArray(body))
    assert.ok(body.find((c) => c.id === 'stocks'))
  })
})

describe('POST /api/v1/categories', () => {
  test('rejects invalid color', async () => {
    const res = await json('/api/v1/categories', 'POST', {
      name: 'Bad', projected_yearly_growth: 0.05, color: 'not-a-color', type: 'asset',
    })
    assert.equal(res.status, 400)
    const body = await res.json() as { error: string }
    assert.match(body.error, /color/)
  })

  test('rejects positive growth on liability', async () => {
    const res = await json('/api/v1/categories', 'POST', {
      name: 'Bad Liability', projected_yearly_growth: 0.1, color: '#000000', type: 'liability',
    })
    assert.equal(res.status, 400)
  })
})

describe('DELETE /api/v1/categories/:id', () => {
  test('returns 409 needs_reassign when category has assets', async () => {
    const res = await app.fetch(new Request('http://test/api/v1/categories/stocks', { method: 'DELETE' }))
    assert.equal(res.status, 409)
    const body = await res.json() as { needs_reassign: boolean }
    assert.equal(body.needs_reassign, true)
  })

  test('returns 404 for unknown category', async () => {
    const res = await app.fetch(new Request('http://test/api/v1/categories/does-not-exist', { method: 'DELETE' }))
    assert.equal(res.status, 404)
  })
})

// ── Assets ──────────────────────────────────────────────────────────────────
describe('GET /api/v1/assets', () => {
  test('returns seed assets', async () => {
    const res = await get('/api/v1/assets')
    assert.equal(res.status, 200)
    const body = await res.json() as Array<{ id: string }>
    assert.ok(body.find((a) => a.id === 'vanguard-vti'))
  })
})

describe('POST /api/v1/assets', () => {
  test('returns 400 for unknown category_id', async () => {
    const res = await json('/api/v1/assets', 'POST', {
      name: 'Orphan', category_id: 'no-such-cat', person_id: 'alice', projected_yearly_growth: null,
    })
    assert.equal(res.status, 400)
  })

  test('rejects empty name', async () => {
    const res = await json('/api/v1/assets', 'POST', {
      name: '', category_id: 'stocks', person_id: 'alice', projected_yearly_growth: null,
    })
    assert.equal(res.status, 400)
  })
})

// ── Persons ─────────────────────────────────────────────────────────────────
describe('GET /api/v1/persons', () => {
  test('returns persons sorted by name', async () => {
    const res = await get('/api/v1/persons')
    assert.equal(res.status, 200)
    const body = await res.json() as Array<{ name: string }>
    assert.deepEqual(body.map((p) => p.name), ['Alice', 'Bob'])
  })
})

describe('POST /api/v1/persons', () => {
  test('derives a plain id from accented and emoji names', async () => {
    for (const [name, id] of [['Ana', 'ana'], ['Žana', 'zana'], ['Đuro', 'duro'], ['Straße', 'strasse'], ['🏠 House', 'house']]) {
      const res = await json('/api/v1/persons', 'POST', { name })
      assert.equal(res.status, 201, name)
      assert.deepEqual(await res.json(), { id, name })
    }
    for (const id of ['ana', 'zana', 'duro', 'strasse', 'house']) {
      assert.equal((await app.request(`/api/v1/persons/${id}`, { method: 'DELETE' })).status, 204)
    }
  })

  test('refuses a name that was saved under an older id', async () => {
    const original = await readFile(DATA_FILE, 'utf8')
    const db = parse(original)
    await writeFile(DATA_FILE, stringify({ ...db, persons: [...db.persons, { id: 'oneil', name: "O'Neil" }] }))
    const res = await json('/api/v1/persons', 'POST', { name: "O'Neil" })
    assert.equal(res.status, 409)
    assert.deepEqual(await res.json(), { error: 'A person with this name already exists.' })
    await writeFile(DATA_FILE, original)
  })

  test('accepts the old name of a renamed person', async () => {
    const original = await readFile(DATA_FILE, 'utf8')
    await json('/api/v1/persons', 'POST', { name: 'Ivan' })
    await json('/api/v1/persons/ivan', 'PATCH', { name: 'Petra' })
    const again = await json('/api/v1/persons', 'POST', { name: 'petra' })
    assert.deepEqual([again.status, await again.json()], [409, { error: 'A person with this name already exists.' }])
    const next = await json('/api/v1/persons', 'POST', { name: 'Ivan' })
    assert.deepEqual([next.status, next.headers.get('location'), await next.json()], [201, '/api/v1/persons/ivan-2', { id: 'ivan-2', name: 'Ivan' }])
    await writeFile(DATA_FILE, original)
  })
})

describe('PATCH /api/v1/persons/:id', () => {
  test('returns 404 for unknown person', async () => {
    const res = await json('/api/v1/persons/ghost', 'PATCH', { name: 'Ghost' })
    assert.equal(res.status, 404)
  })

  test('rejects id change', async () => {
    const res = await json('/api/v1/persons/alice', 'PATCH', { id: 'changed', name: 'Alice' })
    assert.equal(res.status, 400)
  })
})

// ── Data points ─────────────────────────────────────────────────────────────
describe('GET /api/v1/data-points', () => {
  test('returns seed data point', async () => {
    const res = await get('/api/v1/data-points')
    assert.equal(res.status, 200)
    const body = await res.json() as Array<{ asset_id: string }>
    assert.ok(body.find((dp) => dp.asset_id === 'vanguard-vti'))
  })

  test('rejects malformed year_month filter', async () => {
    const res = await get('/api/v1/data-points?year_month=2024-6')
    assert.equal(res.status, 400)
  })
})

describe('GET /api/v1/data-points/months/:month', () => {
  test('keeps zeroes, signed balances and visibility boundaries without sending private notes', async () => {
    const { balanceMonth } = await import('../calc/balanceMonth.js')
    const loan = { ...seedDb.assets[1], show_from: '2024-02', closed_at: '2024-06', notes: 'private' }
    const db = { ...seedDb, assets: [loan] }
    const list = (month: string) => balanceMonth(db, [
      { id: 'later', asset_id: loan.id, year_month: '2024-02', value: -7, notes: 'private', created_at: '2024-02-01Z', updated_at: '2024-02-19Z' },
      { id: 'older', asset_id: loan.id, year_month: '2024-02', value: -8, created_at: '2024-02-01Z', updated_at: '2024-02-11Z' },
      { id: 'paid', asset_id: loan.id, year_month: '2024-06', value: 0, created_at: '2024-06-01Z', updated_at: '2024-06-01Z' },
    ], month).entries[0]
    assert.equal(list('2024-01').active, false)
    assert.equal(list('2024-02').active, true)
    assert.equal(list('2024-02').value, -7)
    assert.equal(list('2024-06').active, true)
    assert.equal(list('2024-06').value, 0)
    assert.equal(list('2024-07').active, false)
    assert.deepEqual(list('2024-07').previous, { year_month: '2024-06', value: 0 })
    assert.deepEqual(list('2024-07').span?.values, [-7,null,null,null,0])
    assert.equal(JSON.stringify(list('2024-06')).includes('private'), false)
  })

  test('household cards share a month with their owners and categories', async () => {
    const load = async (month: string) => {
      const res = await get('/api/v1/data-points/months/' + month + '?include=household')
      assert.equal(res.status, 200)
      const result = await res.json() as import('../../../contracts/household.js').HouseholdMonth
      const item = result.balances.find(balance => balance.asset_id === 'vanguard-vti')
      assert.ok(item)
      assert.equal(result.month, month)
      assert.deepEqual(result.assets.map(asset => asset.id), result.balances.map(balance => balance.asset_id))
      assert.deepEqual(result.categories, seedDb.categories)
      assert.deepEqual(result.persons, seedDb.persons)
      return item
    }
    assert.equal((await load('2024-05')).value, null)
    assert.equal((await load('2024-06')).value, 1000)
    const earlier = await load('2025-05')
    assert.deepEqual(earlier.span?.values, [1000, ...Array(11).fill(null)])
    const later = await load('2025-06')
    assert.deepEqual(later.previous, { year_month: '2024-06', value: 1000 })
    assert.equal((await get('/api/v1/data-points/months/2024-06?include=all')).status, 400)
  })

  test('every item with an entry carries its values from the first entry on, a closed or archived one up to its last entry', async () => {
    const { balanceMonth, householdMonth } = await import('../calc/balanceMonth.js')
    const job = { ...seedDb.assets[0], id: 'first-job', category_id: 'salary' }
    const db = { ...seedDb, assets: [
      { ...job, closed_at: '2016-02' },
      { ...job, id: 'archived-job', archived: true },
      { ...job, id: 'one-month-job', closed_at: '2015-06' },
      { ...job, id: 'unpaid-job', closed_at: '2015-06' },
      { ...job, id: 'current-job' },
    ] }
    const entry = (asset_id: string, year_month: string, value: number) =>
      ({ id: asset_id + year_month, asset_id, year_month, value, created_at: '2024-01-01Z', updated_at: '2024-01-01Z' })
    const points = [
      entry('first-job', '2016-02', 0), entry('first-job', '2015-11', 1200), entry('first-job', '2015-12', 1250),
      entry('archived-job', '2015-11', 900), entry('archived-job', '2016-01', 950),
      entry('one-month-job', '2015-06', 400), entry('current-job', '2015-11', 2000), entry('current-job', '2016-04', 2100), entry('unpaid-job', '2025-01', 0),
    ]
    const spans = (month: string) => {
      const wealth = { ...db, categories: db.categories.map(category => ({ ...category, type: 'asset' as const })) }
      const [cards, rows] = [householdMonth(db, points, month).balances, balanceMonth(wealth, points, month).entries].map(balances =>
        Object.fromEntries(balances.filter(balance => 'span' in balance).map(balance => [balance.asset_id, balance.span])))
      assert.deepEqual(cards, rows)
      return cards
    }
    const archived = { months: ['2015-11', '2015-12', '2016-01'], values: [900, null, 950] }
    const single = { months: ['2015-06'], values: [400] }
    assert.deepEqual(spans('2016-06'), {
      'first-job': { months: ['2015-11', '2015-12', '2016-01', '2016-02'], values: [1200, 1250, null, 0] },
      'archived-job': archived,
      'one-month-job': single,
      'current-job': { months: ['2015-11', '2015-12', '2016-01', '2016-02', '2016-03', '2016-04', '2016-05', '2016-06'], values: [2000, null, null, null, null, 2100, null, null] },
    })
    assert.deepEqual(spans('2016-02'), {
      'first-job': { months: ['2015-11', '2015-12', '2016-01', '2016-02'], values: [1200, 1250, null, 0] }, 'archived-job': archived, 'one-month-job': single,
      'current-job': { months: ['2015-11', '2015-12', '2016-01', '2016-02'], values: [2000, null, null, null] },
    })
    assert.deepEqual(spans('2015-12'), {
      'first-job': { months: ['2015-11', '2015-12'], values: [1200, 1250] }, 'archived-job': { months: ['2015-11'], values: [900] }, 'one-month-job': single,
      'current-job': { months: ['2015-11', '2015-12'], values: [2000, null] },
    })
    assert.deepEqual(spans('2015-05'), {})
  })

  test('only a debt with an expected end brings its planned amounts along', async () => {
    const { householdMonth } = await import('../calc/balanceMonth.js')
    const loan = { ...seedDb.assets[0], id: 'loan' }
    const db = { ...seedDb, assets: [{ ...loan, expected_end: '2025-01' }, { ...loan, id: 'open-loan' }] }
    const points = ['loan', 'open-loan'].flatMap(asset_id => [['2024-06', -900], ['2024-09', -400]].map(([year_month, value]) =>
      ({ id: `${asset_id}-${year_month}`, asset_id, year_month: String(year_month), value: Number(value), created_at: '2024-01-01Z', updated_at: '2024-01-01Z' })))
    const planned = (month: string) => householdMonth(db, points, month).balances.map(balance => balance.planned)
    assert.deepEqual(planned('2024-07'), [[{ year_month: '2024-09', value: -400 }], undefined])
    assert.deepEqual(planned('2024-09'), [undefined, undefined])
  })

  test('returns only the selected balance and its earlier context', async () => {
    const load = async (month: string) => {
      const res = await get('/api/v1/data-points/months/' + month)
      assert.equal(res.status, 200)
      const result = await res.json() as import('../../../contracts/household.js').BalanceMonth
      assert.equal(result.month, month)
      const item = result.entries.find(entry => entry.asset_id === 'vanguard-vti')
      assert.ok(item)
      return { result, item }
    }
    const before = await load('2024-05')
    assert.equal(before.item.value, null)
    assert.equal(before.item.previous, null)
    assert.equal(before.item.span, undefined)
    const current = await load('2024-06')
    assert.equal(current.item.value, 1000)
    assert.equal(current.item.previous, null)
    const after = await load('2024-08')
    assert.equal(after.item.value, null)
    assert.deepEqual(after.item.span, { months: ['2024-06','2024-07','2024-08'], values: [1000,null,null] })
    assert.deepEqual(after.item.previous, { year_month: '2024-06', value: 1000 })
    assert.deepEqual((await load('2025-03')).item.previous, after.item.previous)
    assert.equal((await get('/api/v1/data-points/months/2024-13')).status, 400)
  })
})

describe('POST /api/v1/data-points', () => {
  test('returns 400 for unknown asset', async () => {
    const res = await json('/api/v1/data-points', 'POST', {
      asset_id: 'no-asset', year_month: '2024-06', value: 100,
    })
    assert.equal(res.status, 400)
  })

  test('rejects positive value on liability asset', async () => {
    const res = await json('/api/v1/data-points', 'POST', {
      asset_id: 'home-loan', year_month: '2024-06', value: 100,
    })
    assert.equal(res.status, 400)
  })
})

// ── Summary ─────────────────────────────────────────────────────────────────
describe('GET /api/v1/summary', () => {
  test('returns aggregated series for default range', async () => {
    const res = await get('/api/v1/summary')
    assert.equal(res.status, 200)
    const body = await res.json() as { series: unknown[] }
    assert.ok(Array.isArray(body.series))
  })

  test('rejects invalid range', async () => {
    const res = await get('/api/v1/summary?range=forever')
    assert.equal(res.status, 400)
  })

  test('a past month anchors the range, balances and missing entries to the selected date', async () => {
    type Body = { months: string[]; current_month: string; current_total: number; gross_assets: number; monthly_coverage: { observed: number; carried: number } }
    const asOf = async (date: string, range = 'ytd') => {
      const response = await get(`/api/v1/summary?range=${range}&as_of=${date}`)
      assert.equal(response.status, 200)
      return await response.json() as Body
    }
    const before = await asOf('2024-05')
    assert.deepEqual(before.months, ['2024-01', '2024-02', '2024-03', '2024-04', '2024-05'])
    assert.equal(before.current_total, 0)
    assert.equal(before.monthly_coverage.observed, 0)
    const june = await asOf('2024-06')
    assert.equal(june.current_total, 1000)
    assert.equal(june.gross_assets, 1000)
    assert.equal(june.monthly_coverage.observed, 1)
    const july = await asOf('2024-07', '6m')
    assert.equal(july.current_month, '2024-07')
    assert.equal(july.months[0], '2024-02')
    assert.equal(july.monthly_coverage.carried, 1)
    assert.equal(july.current_total, 1000)
    assert.deepEqual((await asOf('0000-02', '10y')).months, ['0000-01', '0000-02'])
    assert.equal((await get('/api/v1/summary?as_of=2024-13')).status, 400)
  })

  test('planned=true extends timelines to the last planned month; headline stays at today', async () => {
    const created = await json('/api/v1/data-points', 'POST', { asset_id: 'vanguard-vti', year_month: '2099-03', value: 5000 })
    assert.equal(created.status, 201)
    const { id } = await created.json() as { id: string }
    try {
      type Body = { months: string[]; totals: number[]; current_month: string; current_total: number; asset_series: { values: number[] }[] }
      const today = await (await get('/api/v1/summary?range=1y')).json() as Body
      const planned = await (await get('/api/v1/summary?range=1y&planned=true')).json() as Body
      assert.equal(today.months.at(-1), today.current_month)
      assert.equal(planned.current_month, today.current_month)
      assert.equal(planned.months[0], today.months[0])
      assert.equal(planned.months.at(-1), '2099-03')
      assert.equal(planned.totals.length, planned.months.length)
      assert.equal(planned.asset_series[0].values.length, planned.months.length)
      assert.equal(planned.totals.at(-1), 5000)
      assert.equal(planned.totals[planned.months.indexOf(today.current_month)], today.totals.at(-1))
      assert.equal(planned.current_total, today.current_total)
      const future = await (await get('/api/v1/summary?range=1y&as_of=2099-03&planned=true')).json() as Body
      assert.deepEqual(future, today)
      const past = await (await get('/api/v1/summary?range=1y&as_of=2024-06&planned=true')).json() as Body
      assert.equal(past.months.at(-1), '2024-06')
      assert.equal(past.current_total, 1000)
    } finally {
      assert.equal((await json(`/api/v1/data-points/${id}`, 'DELETE', {})).status, 204)
    }
  })
})

// ── Projections ─────────────────────────────────────────────────────────────
describe('household income sources', () => {
  const sources = '/api/v1/assets'
  const points = '/api/v1/data-points'
  const categories = '/api/v1/categories'
  const source = { name: 'Former job', category_id: 'salary', person_id: 'alice', projected_yearly_growth: null }
  const monthly = async () => {
    const { categories, assets, balances } = await (await get(points + '/months/2024-06?include=household')).json() as import('../../../contracts/household.js').HouseholdMonth
    return { categories, entries: balances.filter(row => row.active).map(row => ({ ...assets.find(item => item.id === row.asset_id)!, ...row })) }
  }
  const earnings = async () => (await (await get('/api/v1/summary?tracking=true&range=ytd&as_of=2024-06')).json()) as import('../../../contracts/insights.js').SummaryResponse

  test('rejects a stale item count before reassigning a person or category', async () => {
    for (const path of ['persons/alice?reassign_to=bob', 'categories/stocks?reassign_to=cash']) {
      const result = await json('/api/v1/' + path + '&expected_count=2', 'DELETE', {})
      assert.equal(result.status, 409)
      const details = await result.json() as { assets: { id: string }[] }
      assert.deepEqual(details.assets.map(item => item.id), ['vanguard-vti'])
    }
  })

  test('validates icons, accepts resets and restricts archiving to income sources', async () => {
    assert.equal((await json(sources + '/home-loan', 'PATCH', { archived: true })).status, 400)
    assert.equal((await json(sources, 'POST', { ...source, icon: 'invalid' })).status, 400)
    assert.equal((await json(categories + '/salary', 'PATCH', { icon: 'invalid' })).status, 400)
    assert.equal((await json(categories + '/salary', 'PATCH', { icon: 'banknote' })).status, 200)
    assert.equal((await monthly()).categories.find(c => c.id === 'salary')?.icon, 'banknote')
    assert.equal((await json(categories + '/salary', 'PATCH', { icon: null })).status, 200)
    assert.ok(!(await monthly()).categories.find(c => c.id === 'salary')?.icon)
  })

  test('an item keeps its own icon color through edits and backups until it is cleared', async () => {
    const stored = async () => parse(await readFile(DATA_FILE, 'utf8')) as import('../models/index.js').Database
    for (const icon_color of ['red', '#abc', '#12345g', '']) {
      assert.equal((await json(sources, 'POST', { ...source, icon_color })).status, 400)
    }
    const plain = await (await json(sources, 'POST', { ...source, name: 'Plain job' })).json() as { id: string }
    assert.equal((await json(sources + '/' + plain.id, 'PATCH', { notes: 'Part time' })).status, 200)
    assert.ok(!(await readFile(DATA_FILE, 'utf8')).includes('icon_color'))

    const created = await json(sources, 'POST', { ...source, name: 'Tinted job', icon_color: '#F43F5E' })
    assert.equal(created.status, 201)
    const { id } = await created.json() as { id: string }
    const asset = sources + '/' + id
    const color = async () => (await stored()).assets.find(item => item.id === id)?.icon_color
    assert.equal((await json(points, 'POST', { asset_id: id, year_month: '2024-06', value: 10 })).status, 201)
    assert.equal((await monthly()).entries.find(item => item.asset_id === id)?.icon_color, '#F43F5E')
    assert.ok(!('icon_color' in (await monthly()).entries.find(item => item.asset_id === plain.id)!))
    const summary = await earnings()
    const category = summary.series.find(row => row.category_id === 'salary')?.color
    for (const rows of [summary.asset_series, summary.asset_breakdown]) {
      const row = rows.find(item => item.asset_id === id)
      assert.deepEqual([row?.asset_icon_color, row?.color], ['#F43F5E', category])
      assert.ok(!('asset_icon_color' in rows.find(item => item.asset_id === plain.id)!))
    }

    assert.equal((await json(asset, 'PATCH', { icon: 'laptop' })).status, 200)
    assert.equal(await color(), '#F43F5E')
    assert.equal((await json(asset, 'PATCH', { ...source, name: 'Tinted job' })).status, 200)
    assert.equal(await color(), '#F43F5E')
    assert.equal((await json(asset, 'PATCH', { icon_color: 'red' })).status, 400)

    const backup = await (await get('/api/v1/export/household')).text()
    assert.equal((await json(asset, 'PATCH', { icon_color: null })).status, 200)
    assert.equal(await color(), null)
    assert.ok(!(await monthly()).entries.find(item => item.asset_id === id)?.icon_color)
    const upload = (query = '', headers = {}) => app.request('/api/v1/import/household' + query, {
      method: 'POST', body: backup, headers: { 'content-type': 'application/json', ...headers },
    })
    const preview = await (await upload('?preview=true')).json() as { revision: string; changes: { accounts: { updated: number } } }
    assert.equal(preview.changes.accounts.updated, 1)
    assert.equal((await upload('', { 'If-Match': `"${preview.revision}"` })).status, 200)
    assert.equal(await color(), '#F43F5E')
    assert.equal((await json(asset, 'PATCH', { ...source, name: 'Tinted job', icon_color: null })).status, 200)
    assert.equal(await color(), null)
    for (const item of [id, plain.id]) assert.equal((await json(sources + '/' + item + '?force=true', 'DELETE', {})).status, 204)
  })

  test('the monthly balance update lists assets and debts, never income', async () => {
    const { id } = await (await json(sources, 'POST', { ...source, name: 'Weekend job' })).json() as { id: string }
    const update = await (await get(points + '/months/2024-06')).json() as import('../../../contracts/household.js').BalanceMonth
    assert.deepEqual(update.entries.map(item => item.asset_id), ['vanguard-vti', 'home-loan'])
    assert.deepEqual([...new Set(update.categories.map(item => item.type))], ['asset', 'liability'])
    assert.ok((await monthly()).entries.some(item => item.asset_id === id))
    assert.equal((await json(sources + '/' + id, 'DELETE', {})).status, 204)
  })

  test('archive keeps earned income and history, blocks new entries and allows restoring and deleting the source', async () => {
    const created = await json(sources, 'POST', { ...source, icon: 'laptop' })
    assert.equal(created.status, 201)
    const { id } = await created.json() as { id: string }
    const asset = sources + '/' + id
    const june = { asset_id: id, year_month: '2024-06', value: 2810 }
    const july = { ...june, year_month: '2024-07' }
    const juneEntry = await json(points, 'POST', june)
    assert.equal(juneEntry.status, 201)
    const entry = points + '/' + (await juneEntry.json() as { id: string }).id
    assert.equal((await monthly()).entries.find(item => item.asset_id === id)?.icon, 'laptop')
    const before = await earnings()
    assert.equal(before.current_total, june.value)
    assert.equal(before.asset_series.find(item => item.asset_id === id)?.asset_icon, 'laptop')
    assert.equal((await json(asset, 'PATCH', { archived: true })).status, 200)
    const after = await earnings()
    assert.deepEqual(after.totals, before.totals)
    assert.equal(after.coverage.total, before.coverage.total - 1)
    assert.equal(after.asset_breakdown.find(item => item.asset_id === id)?.value, june.value)
    assert.ok(!(await monthly()).entries.some(item => item.asset_id === id))
    const household = await (await get(points + '/months/2024-06?include=household')).json() as import('../../../contracts/household.js').HouseholdMonth
    assert.equal(household.assets.find(item => item.id === id)?.archived, true)
    assert.equal(household.balances.find(item => item.asset_id === id)?.value, june.value)
    assert.equal((await json(points, 'POST', july)).status, 409)
    assert.equal((await json(entry, 'PATCH', { year_month: july.year_month })).status, 409)
    assert.equal((await json(entry, 'PATCH', { value: 2800 })).status, 200)
    const batch = await json(points + '/batch', 'POST', { items: [june, july] })
    const { created: added, updated, failed } = await batch.json() as Record<string, number>
    assert.deepEqual([added, updated, failed], [0, 1, 1])
    assert.equal((await json(asset, 'PATCH', { archived: false, icon: null })).status, 200)
    const restored = (await monthly()).entries.find(item => item.asset_id === id)
    assert.equal(restored?.value, june.value)
    assert.ok(!restored.icon)
    assert.equal((await json(points, 'POST', july)).status, 201)
    assert.equal((await json(asset, 'DELETE', {})).status, 409)
    const stale = await json(asset + '?force=true&expected_count=1', 'DELETE', {})
    assert.equal(stale.status, 409)
    assert.deepEqual(await stale.json(), { needs_confirm: true, data_point_count: 2, error: 'This item has recorded or repeating amounts. Delete them with it with force=true.' })
    assert.equal((await json(asset + '?force=true&expected_count=2', 'DELETE', {})).status, 204)
    assert.deepEqual(await (await get(points + '?asset_id=' + id)).json(), [])
    assert.ok(!(await monthly()).entries.some(item => item.asset_id === id))
    assert.equal((await earnings()).current_total, 0)
    const remaining = await (await get(points + '?asset_id=vanguard-vti')).json() as { id: string }[]
    assert.deepEqual(remaining.map(point => point.id), ['dp-1'])
  })
})

describe('GET /api/v1/projections', () => {
  test('returns historical and projection blocks', async () => {
    const res = await get('/api/v1/projections?years=5')
    assert.equal(res.status, 200)
    const body = await res.json() as { historical: unknown; projection: unknown }
    assert.ok(body.historical)
    assert.ok(body.projection)
  })

  test('calculates the three forecasts against one shared history', async () => {
    const response = await get('/api/v1/projections?years=5&scenario=all')
    assert.equal(response.status, 200)
    const result = await response.json() as import('../../../contracts/insights.js').ProjectionComparison
    assert.ok(result.categories.every(category => category.type !== 'cash-inflow'))
    assert.ok(result.assets.every(asset => !('notes' in asset) && !('person_id' in asset)))
    assert.ok(result.assets.every(asset => result.categories.some(category => category.id === asset.category_id)))
    for (const scenario of ['base', 'conservative', 'aggressive'] as const) {
      const expected = await get('/api/v1/projections?years=5&scenario=' + scenario)
      assert.deepEqual(await expected.json(), {
        historical: result.historical,
        projection: scenario === 'base' ? result.projection : result.alternatives[scenario],
      })
    }
  })

  test('rejects out-of-range years', async () => {
    for (const years of ['0', '31', '1.5', '999']) {
      const res = await get('/api/v1/projections?years=' + years)
      assert.equal(res.status, 400, years)
    }
  })

  test('rejects unknown scenario', async () => {
    const res = await get('/api/v1/projections?scenario=wild')
    assert.equal(res.status, 400)
  })
})

// Silences the "no tests in file" complaint if a runner imports this file standalone.
before(() => undefined)

// ── Import ──────────────────────────────────────────────────────────────────
describe('POST /api/v1/import', () => {
  async function postMultipart(path: string, filename: string, content: string, contentType: string): Promise<Response> {
    const fd = new FormData()
    fd.append('file', new Blob([content], { type: contentType }), filename)
    return app.fetch(new Request(`http://test${path}`, { method: 'POST', body: fd }))
  }

  test('rejects YAML upload with wrong extension', async () => {
    const res = await postMultipart('/api/v1/import/database', 'pwned.txt', 'categories: []\nassets: []\npersons: []\n', 'text/yaml')
    assert.equal(res.status, 400)
    const body = await res.json() as { error: string }
    assert.match(body.error, /extension/i)
  })

  test('rejects YAML missing required arrays', async () => {
    const res = await postMultipart('/api/v1/import/database', 'db.yaml', 'categories: []\n', 'text/yaml')
    assert.equal(res.status, 400)
    const body = await res.json() as { error: string }
    assert.match(body.error, /assets|persons/)
  })

  test('rejects YAML where asset references missing category', async () => {
    const yaml = `
categories: []
persons: []
assets:
  - id: x
    name: X
    category_id: ghost
    person_id: y
    projected_yearly_growth: null
    created_at: '2024-01-01T00:00:00Z'
`
    const res = await postMultipart('/api/v1/import/database', 'db.yaml', yaml, 'text/yaml')
    assert.equal(res.status, 400)
    const body = await res.json() as { error: string }
    assert.match(body.error, /missing category/)
  })

  test('returns 409 with orphan report when assets that hold data points are missing', async () => {
    // Seed db has data points for vanguard-vti. Remove that asset from upload.
    const yaml = stringify({
      categories: [{ id: 'cash', name: 'Cash', projected_yearly_growth: 0, color: '#22c55e', type: 'asset' }],
      persons: [{ id: 'alice', name: 'Alice' }],
      assets: [],
    }, { lineWidth: 0 })
    const res = await postMultipart('/api/v1/import/database', 'db.yaml', yaml, 'text/yaml')
    assert.equal(res.status, 409)
    const body = await res.json() as { needs_force: boolean; orphans: { kind: string; ids: string[] }[] }
    assert.equal(body.needs_force, true)
    assert.ok(body.orphans[0].ids.includes('vanguard-vti'))
  })

  test('accepts a file of exactly the size limit and stops reading a larger upload', async () => {
    const limit = 5 * 1024 * 1024
    const path = '/api/v1/import/database?preview=true'
    const raw = (body: string | ReadableStream) => app.fetch(new Request(`http://test${path}`, { method: 'POST', body, duplex: 'half' }))
    const file = 'categories: []\nassets: []\npersons: []\n#'.padEnd(limit, 'x')
    assert.equal((await raw(file)).status, 200)
    assert.equal((await postMultipart(path, 'db.yaml', file, 'text/yaml')).status, 200)
    let sent = 0
    const large = new ReadableStream({ pull(controller) {
      if (sent > 4 * limit) return controller.close()
      sent += limit
      controller.enqueue(new Uint8Array(limit))
    } })
    for (const response of [await raw(file + 'x'), await postMultipart(path, 'db.yaml', file + 'x', 'text/yaml'), await raw(large)]) {
      assert.equal(response.status, 413)
      assert.deepEqual(await response.json(), { error: `File exceeds ${limit} bytes` })
    }
    assert.ok(sent < 4 * limit)
  })

  test('rejects CSV with malformed header', async () => {
    const res = await postMultipart('/api/v1/import/datapoints', 'dp.csv', 'foo,bar\n1,2\n', 'text/csv')
    assert.equal(res.status, 400)
    const body = await res.json() as { error: string }
    assert.match(body.error, /CSV/)
  })

  test('returns 409 when CSV references unknown asset_ids', async () => {
    const csv = 'id,asset_id,year_month,value,notes,created_at,updated_at\n' +
      'dp-x,ghost-asset,2024-06,1000,,2024-06-01T00:00:00Z,2024-06-01T00:00:00Z\n'
    const res = await postMultipart('/api/v1/import/datapoints', 'dp.csv', csv, 'text/csv')
    assert.equal(res.status, 409)
    const body = await res.json() as { needs_force: boolean; orphans: { ids: string[] }[] }
    assert.equal(body.needs_force, true)
    assert.ok(body.orphans[0].ids.includes('ghost-asset'))
  })

  test('successfully imports valid CSV that matches existing assets', async () => {
    const csv = 'id,asset_id,year_month,value,notes,created_at,updated_at\n' +
      'dp-import-1,vanguard-vti,2024-07,2000,,2024-07-01T00:00:00Z,2024-07-01T00:00:00Z\n'
    const res = await postMultipart('/api/v1/import/datapoints', 'dp.csv', csv, 'text/csv')
    assert.equal(res.status, 200)
    const body = await res.json() as { ok: boolean; backup: string; counts: { data_points: number } }
    assert.equal(body.ok, true)
    assert.match(body.backup, /^backup_\d{4}-\d{2}-\d{2}_\d{2}_\d{2}_\d{2}_[a-f0-9]{8}_datapoints\.csv$/)
    assert.equal(body.counts.data_points, 1)
  })

  test('successfully imports valid YAML with force=true even when orphans present', async () => {
    const yaml = stringify({
      categories: [{ id: 'cash', name: 'Cash', projected_yearly_growth: 0, color: '#22c55e', type: 'asset' }],
      persons: [{ id: 'alice', name: 'Alice' }],
      assets: [],
    }, { lineWidth: 0 })
    const fd = new FormData()
    fd.append('file', new Blob([yaml], { type: 'text/yaml' }), 'db.yaml')
    const res = await app.fetch(new Request('http://test/api/v1/import/database?force=true', { method: 'POST', body: fd }))
    assert.equal(res.status, 200)
    const body = await res.json() as { ok: boolean; counts: { categories: number; assets: number; persons: number } }
    assert.equal(body.ok, true)
    assert.equal(body.counts.assets, 0)
  })
})
