import { test, after, describe } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const tempRoot = await mkdtemp(join(tmpdir(), 'wt-permissions-'))
process.env.DATA_FILE = join(tempRoot, 'database.yaml')
process.env.DATA_POINTS_FILE = join(tempRoot, 'datapoints.csv')
process.env.LOGS_DIR = join(tempRoot, 'logs')
process.env.AUTH_FILE = join(tempRoot, 'auth.json')

const { api } = await import('../api.js')
const { WRITE_ROUTES, missing, requiredAccess } = await import('../auth/permissions.js')
const { API_KEY_GROUPS } = await import('../auth/credentials.js')

after(async () => {
  await rm(tempRoot, { recursive: true, force: true })
})

describe('API key permissions', () => {
  test('every route that is not a read has exactly one permission entry', () => {
    const middleware = api.routes.filter(route => route.method === 'ALL')
    assert.ok(middleware.every(route => route.path.endsWith('/*')), JSON.stringify(middleware))
    const writes = new Set(api.routes.filter(route => !['GET', 'HEAD', 'ALL'].includes(route.method)).map(route => `${route.method} ${route.path}`))
    assert.deepEqual([...writes].sort(), Object.keys(WRITE_ROUTES).sort())
  })

  test('maps request paths to the group that may make them', () => {
    assert.deepEqual(requiredAccess('GET', '/api/v1/import/database'), ['read'])
    assert.deepEqual(requiredAccess('HEAD', '/api/v1/summary'), ['read'])
    for (const method of ['GET', 'HEAD']) {
      for (const route of ['persons/member', 'export/database', 'export/household']) {
        assert.deepEqual(requiredAccess(method, '/api/v1/' + route), ['full'])
      }
      assert.deepEqual(requiredAccess(method, '/api/v1/persons'), ['read'])
    }
    assert.deepEqual(requiredAccess('POST', '/api/v1/projection-plan/preview'), ['read'])
    assert.deepEqual(requiredAccess('PUT', '/api/v1/projection-plan'), ['planning'])
    assert.deepEqual(requiredAccess('POST', '/api/v1/data-points/batch'), ['balances'])
    assert.deepEqual(requiredAccess('PATCH', '/api/v1/data-points/p-1'), ['balances'])
    assert.deepEqual(requiredAccess('DELETE', '/api/v1/data-points/legacy%2C%221'), ['balances'])
    assert.deepEqual(requiredAccess('PATCH', '/api/v1/assets/index-fund'), ['setup'])
    assert.deepEqual(requiredAccess('DELETE', '/api/v1/persons/alice'), ['setup'])
    for (const route of ['PATCH months/2024-06', 'POST months/2024-06/copy', 'POST months/2024-06/clear', 'POST movements', 'PUT movements/m-1',
      'DELETE movements/m-1', 'POST pockets', 'PATCH pockets/holidays', 'DELETE pockets/holidays']) {
      const [method, path] = route.split(' ')
      assert.deepEqual(requiredAccess(method, '/api/v1/budget/' + path), ['budget'], route)
    }
    for (const path of ['', '/overview', '/months/2024-06', '/pockets', '/pockets/holidays/history']) assert.deepEqual(requiredAccess('GET', '/api/v1/budget' + path), ['read'])
    assert.deepEqual(requiredAccess('PUT', '/api/v1/budget'), ['full'])
    assert.deepEqual(requiredAccess('POST', '/api/v1/review/statements/apply'), ['review'])
    assert.deepEqual(requiredAccess('POST', '/api/v1/import/datapoints'), ['full'])
    assert.deepEqual(requiredAccess('POST', '/api/v1/import/database'), ['full'])
    assert.deepEqual(requiredAccess('POST', '/api/v1/import/household'), ['full'])
    assert.deepEqual(requiredAccess('PATCH', '/api/v1/review'), ['review'])
    assert.deepEqual(requiredAccess('PUT', '/api/v1/assets/index-fund'), ['full'])
    assert.deepEqual(requiredAccess('PATCH', '/api/v1/assets/'), ['full'])
    assert.deepEqual(requiredAccess('PATCH', '/api/v1/assets/a/b'), ['full'])
    assert.deepEqual(requiredAccess('PATCH', '/api/v1/persons/alice'), ['setup'])
    assert.deepEqual(requiredAccess('POST', '/api/v1/unknown'), ['full'])
    assert.deepEqual(requiredAccess('OPTIONS', '/api/v1/assets'), ['full'])
    assert.deepEqual(requiredAccess('DELETE', '/api/v1/assets/index-fund', new URLSearchParams('force=true')), ['setup', 'balances'])
    assert.deepEqual(requiredAccess('DELETE', '/api/v1/assets/index-fund', new URLSearchParams('force=no')), ['setup', 'balances'])
    assert.deepEqual(requiredAccess('DELETE', '/api/v1/persons/alice', new URLSearchParams('force=true')), ['setup'])
    assert.deepEqual(requiredAccess('GET', '/api/v1/assets/index-fund', new URLSearchParams('force=true')), ['read'])
  })

  test('only a full-access key has full access, even with every group', () => {
    const all = [...API_KEY_GROUPS]
    assert.deepEqual(missing({ scope: 'write', groups: all }, ['full']), [])
    assert.deepEqual(missing({ scope: 'read', groups: all }, ['full']), ['full'])
    assert.deepEqual(missing({ scope: 'read', groups: ['read', 'budget'] }, ['budget']), [])
    assert.deepEqual(missing({ scope: 'read', groups: ['read', 'budget'] }, ['review']), ['review'])
    assert.deepEqual(missing({ scope: 'read', groups: ['read', 'setup'] }, ['setup', 'balances']), ['balances'])
    assert.deepEqual(missing({ scope: 'read', groups: ['read'] }, ['read']), [])
  })
})
