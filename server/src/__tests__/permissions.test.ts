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
const { WRITE_ROUTES, allows, requiredAccess } = await import('../auth/permissions.js')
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
    assert.equal(requiredAccess('GET', '/api/v1/import/database'), 'read')
    assert.equal(requiredAccess('HEAD', '/api/v1/summary'), 'read')
    assert.equal(requiredAccess('POST', '/api/v1/projection-plan/preview'), 'read')
    assert.equal(requiredAccess('PUT', '/api/v1/projection-plan'), 'planning')
    assert.equal(requiredAccess('POST', '/api/v1/data-points/batch'), 'balances')
    assert.equal(requiredAccess('PUT', '/api/v1/data-points/p-1'), 'balances')
    assert.equal(requiredAccess('DELETE', '/api/v1/data-points/legacy%2C%221'), 'balances')
    assert.equal(requiredAccess('PATCH', '/api/v1/assets/index-fund'), 'setup')
    assert.equal(requiredAccess('DELETE', '/api/v1/persons/alice'), 'setup')
    assert.equal(requiredAccess('PUT', '/api/v1/budget'), 'budget')
    assert.equal(requiredAccess('POST', '/api/v1/review/statements/apply'), 'review')
    assert.equal(requiredAccess('POST', '/api/v1/import/datapoints'), 'full')
    assert.equal(requiredAccess('POST', '/api/v1/import/database'), 'full')
    assert.equal(requiredAccess('PUT', '/api/v1/assets/'), 'full')
    assert.equal(requiredAccess('PUT', '/api/v1/assets/a/b'), 'full')
    assert.equal(requiredAccess('PATCH', '/api/v1/persons/alice'), 'full')
    assert.equal(requiredAccess('POST', '/api/v1/unknown'), 'full')
    assert.equal(requiredAccess('OPTIONS', '/api/v1/assets'), 'full')
  })

  test('full access needs every group', () => {
    const all = [...API_KEY_GROUPS]
    assert.equal(allows(all, 'full'), true)
    assert.equal(allows(all.filter(group => group !== 'planning'), 'full'), false)
    assert.equal(allows(['read', 'budget'], 'budget'), true)
    assert.equal(allows(['read', 'budget'], 'review'), false)
    assert.equal(allows(['read'], 'read'), true)
  })
})
