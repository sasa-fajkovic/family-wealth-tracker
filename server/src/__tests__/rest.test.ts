import { after, beforeEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { stringify } from 'yaml'

const root = await mkdtemp(join(tmpdir(), 'wt-rest-'))
const yaml = join(root, 'database.yaml')
const csv = join(root, 'datapoints.csv')
Object.assign(process.env, { DATA_FILE: yaml, DATA_POINTS_FILE: csv, LOGS_DIR: join(root, 'logs') })
const { Hono } = await import('hono')
const { api, unknownRoute } = await import('../api.js')
const app = new Hono()
app.route('/', api)
app.all('/api/*', unknownRoute(app))
after(() => rm(root, { recursive: true, force: true }))

const time = '2024-01-01T00:00:00Z'
const household = {
  persons: [{ id: 'fern', name: 'Fern' }, { id: 'reed', name: 'Reed' }],
  categories: [
    { id: 'funds', name: 'Funds', type: 'asset', color: '#387adc', projected_yearly_growth: 0 },
    { id: 'salary', name: 'Salary', type: 'cash-inflow', color: '#387adc', projected_yearly_growth: 0 },
  ],
  assets: [{ id: 'index-fund', name: 'Index fund', category_id: 'funds', person_id: 'fern', projected_yearly_growth: null, notes: 'Keep', created_at: time }],
}
const points = `id,asset_id,year_month,value,notes,created_at,updated_at\np-1,index-fund,2024-01,900,Keep,${time},${time}\n`
beforeEach(async () => {
  await writeFile(yaml, stringify(household))
  await writeFile(csv, points)
})

const files = async () => [await readFile(yaml, 'utf8'), await readFile(csv, 'utf8')]
const send = (method: string, path: string, body?: unknown) => app.request('/api/v1' + path,
  { method, ...(body !== undefined && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) })
const read = async (path: string) => {
  const response = await send('GET', path)
  assert.equal(response.status, 200, path)
  return response.json()
}

describe('REST conventions', () => {
  test('a new record answers 201 with its address, which can be read and removed', async () => {
    const records: [string, object][] = [
      ['/persons', { name: 'Clover' }],
      ['/categories', { name: 'Bonds', type: 'asset', color: '#123456', projected_yearly_growth: 0 }],
      ['/assets', { name: 'Bond fund', category_id: 'funds', person_id: 'reed', projected_yearly_growth: null }],
      ['/data-points', { asset_id: 'index-fund', year_month: '2024-02', value: 950 }],
      ['/budget/pockets', { name: 'Holiday' }],
      ['/budget/movements', { date: '2024-02-03', from: { kind: 'existing' }, to: { kind: 'wealth' }, amount_cents: 500 }],
    ]
    for (const [path, body] of records) {
      const created = await send('POST', path, body)
      assert.equal(created.status, 201, path)
      const record = await created.json() as { id: string }
      const location = created.headers.get('location')
      assert.equal(location, `/api/v1${path}/${record.id}`)
      assert.deepEqual(await read(`${path}/${record.id}`), record)
      const removed = await app.request(location!, { method: 'DELETE' })
      assert.equal(removed.status, 204, path)
      assert.equal(await removed.text(), '')
      for (const method of ['GET', 'DELETE']) assert.equal((await app.request(location!, { method })).status, 404, path)
    }
  })

  test('two persons never get the same name', async () => {
    const refused = await send('PATCH', '/persons/fern', { name: household.persons[1].name.toUpperCase() })
    assert.deepEqual([refused.status, (await refused.json() as { error: string }).error], [409, 'A person with this name already exists.'])
    assert.equal((await send('PATCH', '/persons/fern', { name: household.persons[0].name })).status, 200)
  })

  test('PATCH changes the given fields only', async () => {
    assert.equal((await send('PATCH', '/persons/fern', { name: 'Fern Green' })).status, 200)
    assert.deepEqual(await read('/persons/fern'), { ...household.persons[0], name: 'Fern Green' })
    await send('PATCH', '/assets/index-fund', { name: 'World fund' })
    assert.deepEqual(await read('/assets/index-fund'), { ...household.assets[0], name: 'World fund' })
    await send('PATCH', '/data-points/p-1', { value: 910 })
    const { updated_at, ...point } = await read('/data-points/p-1') as Record<string, unknown>
    assert.deepEqual(point, { id: 'p-1', asset_id: 'index-fund', year_month: '2024-01', value: 910, notes: 'Keep', created_at: time })
    assert.notEqual(updated_at, time)
    const before = await files()
    for (const path of ['/persons/fern', '/assets/index-fund', '/data-points/p-1']) assert.equal((await send('PATCH', path, { id: 'other' })).status, 400, path)
    assert.deepEqual(await files(), before)
  })

  test('a misspelled flag or parameter is refused instead of ignored', async () => {
    const upload = (path: string) => {
      const body = new FormData()
      body.append('file', new File([points.replace('900', '1')], 'datapoints.csv'))
      return app.request('/api/v1/import' + path, { method: 'POST', body })
    }
    const before = await files()
    for (const query of ['preview=1', 'preview=TRUE', 'preview', 'force=yes', 'previw=true']) {
      const response = await upload('/datapoints?' + query)
      assert.equal(response.status, 400, query)
    }
    assert.equal((await send('POST', '/import/household?preview=1', {})).status, 400)
    assert.equal((await send('DELETE', '/assets/index-fund?force=1')).status, 400)
    for (const path of ['/assets?person_id=fern', '/persons?name=Fern', '/categories?type=asset', '/assets/index-fund?month=2024-01', '/budget?month=2024-01', '/budget/months/2024-01?person=fern', '/review?month=2024-01', '/summary?tracking=TRUE', '/summary?person=fern', '/data-points?person=fern', '/projections?year=5', '/budget/overview?month=2024-01&person=fern']) {
      assert.equal((await send('GET', path)).status, 400, path)
    }
    assert.deepEqual(await (await send('GET', '/summary?tracking=TRUE')).json(), { error: 'must be true or false', issues: [{ field: 'tracking', message: 'must be true or false' }] })
    assert.deepEqual(await files(), before)
    assert.equal((await upload('/datapoints?preview=true')).status, 200)
    assert.deepEqual(await files(), before)
  })

  test('every error has a sentence and names the wrong fields', async () => {
    const invalid = await (await send('POST', '/categories', { name: 'Bonds', type: 'asset', color: 'blue' })).json() as { error: string; issues: { field: string; message: string }[] }
    assert.deepEqual(invalid.issues.map(issue => issue.field).sort(), ['color', 'projected_yearly_growth'])
    assert.equal(invalid.error, invalid.issues[0].message)
    const merged = await send('PATCH', '/assets/index-fund', { show_from: '2024-05', show_until: '2024-01' })
    assert.deepEqual([merged.status, (await merged.json() as typeof invalid).issues[0].field], [400, 'show_until'])
    for (const path of ['/persons/fern', '/categories/funds', '/assets/index-fund']) {
      const conflict = await send('DELETE', path)
      assert.equal(conflict.status, 409, path)
      assert.match((await conflict.json() as { error: string }).error, /\w+ .*\.$/, path)
    }
  })

  test('an unknown record in the body is invalid input, an unknown address is not found', async () => {
    const asset = { name: 'Lost', category_id: 'funds', person_id: 'fern', projected_yearly_growth: null }
    for (const [method, path, body, issue] of [
      ['POST', '/assets', { ...asset, person_id: 'nobody' }, { field: 'person_id', message: 'Person not found' }],
      ['PATCH', '/assets/index-fund', { category_id: 'nothing' }, { field: 'category_id', message: 'Category not found' }],
      ['POST', '/data-points', { asset_id: 'nothing', year_month: '2024-02', value: 1 }, { field: 'asset_id', message: 'Asset not found' }],
      ['DELETE', '/persons/fern?reassign_to=nobody', undefined, { field: 'reassign_to', message: 'Invalid reassign_to person' }],
    ] as const) {
      const response = await send(method, path, body)
      assert.deepEqual([response.status, await response.json()], [400, { error: issue.message, issues: [issue] }], path)
    }
    for (const path of ['/persons/nobody', '/categories/nothing', '/assets/nothing', '/data-points/nothing', '/budget/pockets/nothing', '/budget/movements/nothing']) {
      assert.equal((await send('GET', path)).status, 404, path)
      assert.equal((await send('DELETE', path)).status, 404, path)
    }
  })

  test('a wrong method answers 405 with the methods that exist', async () => {
    for (const [method, path, allow] of [
      ['PUT', '/assets/index-fund', 'GET, HEAD, PATCH, DELETE'], ['DELETE', '/categories', 'GET, HEAD, POST'],
      ['GET', '/budget/movements', 'POST'], ['POST', '/summary', 'GET, HEAD'],
    ]) {
      const response = await send(method, path)
      assert.deepEqual([response.status, response.headers.get('allow')], [405, allow], `${method} ${path}`)
      assert.deepEqual(await response.json(), { error: 'Method not allowed' })
    }
    const unknown = await send('GET', '/nothing')
    assert.deepEqual([unknown.status, unknown.headers.get('allow')], [404, null])
  })

  test('answers are never cached', async () => {
    for (const [method, path] of [['GET', '/assets'], ['GET', '/export/datapoints'], ['GET', '/assets/nothing'], ['DELETE', '/assets'], ['GET', '/nothing'], ['DELETE', '/persons/fern'], ['POST', '/import/household']]) {
      assert.equal((await send(method, path)).headers.get('cache-control'), 'no-store', `${method} ${path}`)
    }
  })
})
