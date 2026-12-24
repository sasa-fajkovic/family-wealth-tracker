import { test, before, after, beforeEach, describe } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Hono } from 'hono'

const tempRoot = await mkdtemp(join(tmpdir(), 'wt-auth-'))
process.env.AUTH_FILE = join(tempRoot, 'auth.json')

const credentials = await import('../auth/credentials.js')
const auth = await import('../auth/index.js')

const app = new Hono()
app.use('*', auth.sameOrigin)
app.use('*', auth.requireSession)
app.get('/api/v1/health', c => c.json({ status: 'ok' }))
app.route('/', auth.authRoutes)
app.get('/api/v1/assets', c => c.json([]))
app.post('/api/v1/assets', c => c.json({ created: true }, 201))
app.delete('/api/v1/assets/:id', c => c.json({ id: c.req.param('id'), force: c.req.query('force') ?? null }))
app.patch('/api/v1/budget/months/:month', c => c.json({ saved: true }))
app.post('/api/v1/data-points/batch', c => c.json({ saved: [] }))
app.post('/api/v1/projection-plan/preview', c => c.json({ preview: true }))
app.post('/api/v1/import/database', c => c.json({ ok: true }))
app.get('*', c => c.html('<title>WealthTrack</title>'))

const BASE = 'http://wealth.test'
const USER = 'sasa'
const PASSWORD = 'correct horse battery'

function form(fields: Record<string, string>, headers: Record<string, string> = {}) {
  return app.request(`${BASE}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers },
    body: new URLSearchParams(fields).toString(),
  })
}

async function signIn(): Promise<string> {
  const res = await form({ username: USER, password: PASSWORD, next: '/budget' })
  assert.equal(res.status, 303)
  const cookie = res.headers.get('set-cookie') ?? ''
  return cookie.split(';')[0]
}

after(async () => {
  await new Promise(resolve => setTimeout(resolve, 50))
  await (await import('../storage/mutex.js')).dbMutex.waitForUnlock()
  await rm(tempRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
})

function post(path: string, fields: Record<string, string>) {
  return app.request(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields).toString(),
  })
}

function json(path: string, method: string, body: unknown, headers: Record<string, string>) {
  return app.request(`${BASE}${path}`, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) })
}

describe('first run', () => {
  test('protects the app and API but keeps health public', async () => {
    assert.equal((await app.request(`${BASE}/api/v1/assets`)).status, 401)
    const page = await app.request(`${BASE}/budget?month=2026-12`)
    assert.equal(page.status, 302)
    assert.equal(page.headers.get('location'), '/login?next=%2Fbudget%3Fmonth%3D2026-12')
    assert.equal((await app.request(`${BASE}/api/v1/health`)).status, 200)
  })

  test('asks to create the account', async () => {
    const page = await app.request(`${BASE}/login?next=/admin`)
    assert.equal(page.status, 200)
    const html = await page.text()
    assert.match(html, /<title>Create your account · WealthTrack<\/title>/)
    assert.match(html, /action="\/setup"/)
    assert.match(html, /name="confirm"/)
    assert.equal(html.match(/minlength="4"/g)?.length, 2)
    const signIn = await form({ username: USER, password: PASSWORD, next: '/admin' })
    assert.equal(signIn.status, 303)
    assert.equal(signIn.headers.get('location'), '/login?next=%2Fadmin')
  })

  test('rejects an unusable account', async () => {
    const mismatch = await post('/setup', { username: USER, password: PASSWORD, confirm: `${PASSWORD}!` })
    assert.equal(mismatch.status, 400)
    assert.match(await mismatch.text(), /The passwords do not match/)
    assert.equal((await post('/setup', { username: USER, password: 'abc', confirm: 'abc' })).status, 400)
    assert.equal((await post('/setup', { username: 'has space', password: PASSWORD, confirm: PASSWORD })).status, 400)
    assert.equal(await credentials.loadCredentials(), null)
  })

  test('accepts a four-character password, signs in and refuses a second setup', async () => {
    const res = await post('/setup', { username: USER, password: 'abcd', confirm: 'abcd', next: '/admin' })
    assert.equal(res.status, 303)
    assert.equal(res.headers.get('location'), '/admin')
    const session = (res.headers.get('set-cookie') ?? '').split(';')[0]
    assert.equal((await app.request(`${BASE}/api/v1/assets`, { headers: { Cookie: session } })).status, 200)

    const again = await post('/setup', { username: 'intruder', password: 'another password', confirm: 'another password' })
    assert.equal(again.status, 303)
    assert.equal(again.headers.get('set-cookie'), null)
    assert.equal((await credentials.loadCredentials())?.username, USER)
    assert.equal((await credentials.createCredentials('intruder', 'another password')), null)
    assert.match(await (await app.request(`${BASE}/login`)).text(), /<title>Sign in · WealthTrack<\/title>/)
  })
})

describe('with a configured sign-in', () => {
  before(async () => {
    await credentials.saveCredentials(USER, PASSWORD)
  })

  beforeEach(() => auth.resetLoginThrottle())

  test('stores only a password hash, readable by the owner alone', async () => {
    const raw = JSON.parse(await readFile(credentials.AUTH_PATH, 'utf8'))
    assert.equal(raw.username, USER)
    assert.match(raw.password_hash, /^scrypt\$/)
    assert.ok(!JSON.stringify(raw).includes(PASSWORD))
    assert.equal((await stat(credentials.AUTH_PATH)).mode & 0o777, 0o600)
  })

  test('rejects a wrong password or username', async () => {
    const wrongPassword = await form({ username: USER, password: 'not the password' })
    assert.equal(wrongPassword.status, 401)
    assert.equal(wrongPassword.headers.get('set-cookie'), null)
    assert.match(await wrongPassword.text(), /Incorrect username or password/)
    assert.equal((await form({ username: 'someone', password: PASSWORD })).status, 401)
  })

  test('signs in, opens the requested page and grants API access', async () => {
    const res = await form({ username: USER, password: PASSWORD, next: '/budget?month=2026-12' })
    assert.equal(res.status, 303)
    assert.equal(res.headers.get('location'), '/budget?month=2026-12')
    const cookie = res.headers.get('set-cookie') ?? ''
    assert.match(cookie, /HttpOnly/)
    assert.match(cookie, /SameSite=Lax/)
    assert.doesNotMatch(cookie, /Secure/)
    const session = cookie.split(';')[0]
    assert.equal((await app.request(`${BASE}/api/v1/assets`, { headers: { Cookie: session } })).status, 200)
    assert.equal((await app.request(`${BASE}/`, { headers: { Cookie: session } })).status, 200)
    const login = await app.request(`${BASE}/login?next=/admin`, { headers: { Cookie: session } })
    assert.equal(login.headers.get('location'), '/admin')
  })

  test('says that the last change was not saved when the session ended while saving', async () => {
    const page = async (query: string, language: string) => (await app.request(`${BASE}/login?next=%2Fbudget${query}`, { headers: { Cookie: `willow-language=${language}` } })).text()
    assert.match(await page('&unsaved=1', 'en'), /role="alert">Your last change was not saved\./)
    assert.match(await page('&unsaved=1', 'de'), /role="alert">Deine letzte Änderung wurde nicht gespeichert\./)
    assert.match(await page('&unsaved=1', 'hr'), /role="alert">Tvoja zadnja promjena nije spremljena\./)
    assert.doesNotMatch(await page('', 'en'), /role="alert"/)
  })

  test('marks the cookie Secure behind an HTTPS proxy', async () => {
    const res = await form({ username: USER, password: PASSWORD }, { 'X-Forwarded-Proto': 'https' })
    assert.match(res.headers.get('set-cookie') ?? '', /Secure/)
  })

  test('refuses tampered, expired and rotated sessions', async () => {
    const session = await signIn()
    const [name, token] = session.split('=')
    const tampered = `${name}=${token.slice(0, -2)}xx`
    assert.equal((await app.request(`${BASE}/api/v1/assets`, { headers: { Cookie: tampered } })).status, 401)

    const current = await credentials.loadCredentials()
    assert.ok(current)
    const expired = credentials.issueSession(current, Date.now() - credentials.SESSION_MS - 1000)
    assert.equal(credentials.verifySession(current, expired), false)

    await credentials.saveCredentials(USER, PASSWORD)
    assert.equal((await app.request(`${BASE}/api/v1/assets`, { headers: { Cookie: session } })).status, 401)
  })

  test('signs out', async () => {
    const res = await app.request(`${BASE}/logout`, { method: 'POST' })
    assert.equal(res.status, 303)
    assert.equal(res.headers.get('location'), '/login')
    assert.match(res.headers.get('set-cookie') ?? '', /Max-Age=0/)
  })

  test('refuses cross-origin writes, even when signed in', async () => {
    const session = await signIn()
    const cross = await app.request(`${BASE}/api/v1/assets`, { method: 'POST', headers: { Cookie: session, Origin: 'https://evil.example', Host: 'wealth.test' } })
    assert.equal(cross.status, 403)
    const same = await app.request(`${BASE}/api/v1/assets`, { method: 'POST', headers: { Cookie: session, Origin: BASE, Host: 'wealth.test' } })
    assert.equal(same.status, 201)
    const crossLogin = await form({ username: USER, password: PASSWORD }, { Origin: 'https://evil.example', Host: 'wealth.test' })
    assert.equal(crossLogin.status, 403)
  })

  test('locks sign-in after repeated failures', async () => {
    for (let i = 0; i < 5; i += 1) assert.equal((await form({ username: USER, password: `wrong-${i}` })).status, 401)
    const locked = await form({ username: USER, password: PASSWORD })
    assert.equal(locked.status, 429)
    assert.equal(locked.headers.get('set-cookie'), null)
  })

  test('locks sign-in and password change during parallel attempts', async () => {
    const session = await signIn()
    const statuses = async (attempt: (password: string) => Response | Promise<Response>) =>
      (await Promise.all(Array.from({ length: 20 }, (_, i) => attempt(`wrong-${i}`)))).map(res => res.status)
    const signIns = await statuses(password => form({ username: USER, password }))
    assert.deepEqual([401, 429].map(status => signIns.filter(item => item === status).length), [5, 15])
    auth.resetLoginThrottle()
    const changes = await statuses(current_password => json('/api/v1/account/password', 'PUT', { current_password, new_password: PASSWORD }, { Cookie: session }))
    assert.deepEqual([400, 429].map(status => changes.filter(item => item === status).length), [5, 15])
  })

  test('only redirects to local paths after sign-in', () => {
    assert.equal(auth.safeNext('/budget?month=2026-12'), '/budget?month=2026-12')
    for (const value of ['https://evil.example', '//evil.example', '/\\evil.example', '/login', 'budget', '/a\nb', undefined]) {
      assert.equal(auth.safeNext(value), '/')
    }
  })
})

describe('password change', () => {
  beforeEach(async () => {
    auth.resetLoginThrottle()
    await credentials.saveCredentials(USER, PASSWORD)
  })

  test('needs the current password and a valid new one', async () => {
    const session = await signIn()
    const wrong = await json('/api/v1/account/password', 'PUT', { current_password: 'nope', new_password: 'a brand new password' }, { Cookie: session })
    assert.equal(wrong.status, 400)
    assert.equal((await wrong.json() as { error: string }).error, 'The current password is incorrect.')
    const short = await json('/api/v1/account/password', 'PUT', { current_password: PASSWORD, new_password: 'abc' }, { Cookie: session })
    assert.equal(short.status, 400)
    assert.equal((await form({ username: USER, password: PASSWORD })).status, 303)
  })

  test('allows a four-character password on change', async () => {
    const session = await signIn()
    const res = await json('/api/v1/account/password', 'PUT', { current_password: PASSWORD, new_password: 'abcd' }, { Cookie: session })
    assert.equal(res.status, 204)
    assert.equal((await form({ username: USER, password: 'abcd' })).status, 303)
  })

  test('changes the password, keeps this session and signs out the others', async () => {
    const session = await signIn()
    const other = await signIn()
    const res = await json('/api/v1/account/password', 'PUT', { current_password: PASSWORD, new_password: 'a brand new password' }, { Cookie: session })
    assert.equal(res.status, 204)
    const renewed = (res.headers.get('set-cookie') ?? '').split(';')[0]
    assert.equal((await app.request(`${BASE}/api/v1/assets`, { headers: { Cookie: renewed } })).status, 200)
    assert.equal((await app.request(`${BASE}/api/v1/assets`, { headers: { Cookie: other } })).status, 401)
    assert.equal((await form({ username: USER, password: PASSWORD })).status, 401)
    assert.equal((await form({ username: USER, password: 'a brand new password' })).status, 303)
  })

  test('requires a signed-in session', async () => {
    assert.equal((await json('/api/v1/account/password', 'PUT', { current_password: PASSWORD, new_password: 'a brand new password' }, {})).status, 401)
  })
})

describe('API keys', () => {
  let session: string

  before(async () => {
    auth.resetLoginThrottle()
    await credentials.saveCredentials(USER, PASSWORD)
    session = await signIn()
  })

  type Created = { key: string; api_key: { id: string; prefix: string; access: string; groups: string[]; hash?: string; scope?: string } }

  async function createKey(name: string, access: string | string[]) {
    const res = await json('/api/v1/account/api-keys', 'POST', Array.isArray(access) ? { name, groups: access } : { name, scope: access }, { Cookie: session })
    assert.equal(res.status, 201)
    return await res.json() as Created
  }

  const bearer = (key: string) => ({ Authorization: `Bearer ${key}` })

  test('creates a key shown once and lists it without its secret', async () => {
    const { key, api_key } = await createKey('Home Assistant', 'read')
    assert.match(key, /^wt_[A-Za-z0-9_-]{43}$/)
    assert.ok(key.startsWith(api_key.prefix))
    assert.equal(api_key.hash, undefined)
    const list = await (await app.request(`${BASE}/api/v1/account/api-keys`, { headers: { Cookie: session } })).json() as { name: string; hash?: string }[]
    assert.ok(list.some(item => item.name === 'Home Assistant' && item.hash === undefined))
    assert.ok(!(await readFile(credentials.AUTH_PATH, 'utf8')).includes(key))
  })

  test('validates new keys', async () => {
    const create = (body: unknown) => json('/api/v1/account/api-keys', 'POST', body, { Cookie: session })
    assert.equal((await create({ name: '', scope: 'read' })).status, 400)
    assert.equal((await create({ name: 'x', scope: 'admin' })).status, 400)
    assert.equal((await create({ name: 'x' })).status, 400)
    assert.equal((await create({ name: 'x', groups: ['balances', 'admin'] })).status, 400)
    assert.equal((await create({ name: 'x', groups: 'balances' })).status, 400)
    assert.equal((await create({ name: 'x', groups: null })).status, 400)
    const both = await create({ name: 'x', scope: 'read', groups: ['balances'] })
    assert.equal(both.status, 400)
    assert.equal((await both.json() as { error: string }).error, 'Send either scope or groups, not both.')
  })

  test('creates read-only, full and custom keys from permission groups', async () => {
    const pick = ({ api_key }: Created) => ({ access: api_key.access, groups: api_key.groups, scope: api_key.scope })
    const all = ['read', 'balances', 'setup', 'budget', 'review', 'planning']
    assert.deepEqual(pick(await createKey('Legacy read', 'read')), { access: 'read', groups: ['read'], scope: 'read' })
    assert.deepEqual(pick(await createKey('Legacy write', 'write')), { access: 'full', groups: all, scope: 'write' })
    assert.deepEqual(pick(await createKey('No groups', [])), { access: 'read', groups: ['read'], scope: 'read' })
    assert.deepEqual(pick(await createKey('Custom', ['planning', 'balances', 'balances'])), { access: 'custom', groups: ['read', 'balances', 'planning'], scope: 'read' })
    const everything = await createKey('Everything', ['planning', 'review', 'budget', 'setup', 'balances'])
    assert.deepEqual(pick(everything), { access: 'custom', groups: all, scope: 'read' })
    const stored = JSON.parse(await readFile(credentials.AUTH_PATH, 'utf8')) as { api_keys: { name: string; scope: string; groups: string[] }[] }
    assert.equal(stored.api_keys.find(item => item.name === 'Custom')?.scope, 'read')
    assert.equal(stored.api_keys.find(item => item.name === 'Everything')?.scope, 'read')
    assert.equal((await app.request(`${BASE}/api/v1/assets`, { method: 'POST', headers: bearer(everything.key) })).status, 201)
    const replace = await app.request(`${BASE}/api/v1/import/database`, { method: 'POST', headers: bearer(everything.key) })
    assert.equal(replace.status, 403)
    assert.deepEqual(await replace.json(), { error: 'This request needs an API key with full access', required: ['full'] })
    const list = await (await app.request(`${BASE}/api/v1/account/api-keys`, { headers: { Cookie: session } })).json() as { name: string; access: string; groups: string[] }[]
    assert.deepEqual(list.find(item => item.name === 'Custom')?.groups, ['read', 'balances', 'planning'])
  })

  test('a custom key writes only within its groups', async () => {
    const { key } = await createKey('Balances only', ['balances'])
    assert.equal((await app.request(`${BASE}/api/v1/assets`, { headers: bearer(key) })).status, 200)
    assert.equal((await json('/api/v1/data-points/batch', 'POST', { items: [] }, bearer(key))).status, 200)
    const budget = await json('/api/v1/budget/months/2024-06', 'PATCH', {}, bearer(key))
    assert.equal(budget.status, 403)
    assert.deepEqual(await budget.json(), { error: 'This API key does not have the Budget permission', required: ['budget'] })
    assert.equal((await app.request(`${BASE}/api/v1/assets`, { method: 'POST', headers: bearer(key) })).status, 403)
    const replace = await app.request(`${BASE}/api/v1/import/database`, { method: 'POST', headers: bearer(key) })
    assert.equal(replace.status, 403)
    assert.deepEqual(await replace.json(), { error: 'This request needs an API key with full access', required: ['full'] })
    assert.equal((await app.request(`${BASE}/api/v1/unmapped`, { method: 'POST', headers: bearer(key) })).status, 403)

    const setup = (await createKey('Setup only', ['setup'])).key
    assert.equal((await app.request(`${BASE}/api/v1/assets`, { method: 'POST', headers: bearer(setup) })).status, 201)
    assert.equal((await json('/api/v1/data-points/batch', 'POST', { items: [] }, bearer(setup))).status, 403)
  })

  test('deleting an asset with its balances also needs the Balances permission', async () => {
    const setup = (await createKey('Setup asset delete', ['setup'])).key
    const both = (await createKey('Setup and balances', ['setup', 'balances'])).key
    const remove = (key: string, search = '') => app.request(`${BASE}/api/v1/assets/index-fund${search}`, { method: 'DELETE', headers: bearer(key) })
    assert.deepEqual(await (await remove(setup)).json(), { id: 'index-fund', force: null })
    const forced = await remove(setup, '?force=true')
    assert.equal(forced.status, 403)
    assert.deepEqual(await forced.json(), { error: 'This API key does not have the Balances permission', required: ['balances'] })
    for (const search of ['?force=false', '?x=1&force=true', '?force=false&force=true', '?%66orce=true', '?force']) assert.equal((await remove(setup, search)).status, 403, search)
    assert.deepEqual(await (await remove(both, '?force=true')).json(), { id: 'index-fund', force: 'true' })
    const balancesOnly = await remove((await createKey('Balances asset delete', ['balances'])).key, '?force=true')
    assert.equal(balancesOnly.status, 403)
    assert.equal((await balancesOnly.json() as { error: string }).error, 'This API key does not have the Setup permission')
  })

  test('checks the permission of the path the router sees', async () => {
    const budget = (await createKey('Budget path', ['budget'])).key
    const read = (await createKey('Read path', 'read')).key
    assert.equal((await json('/api/v1/budget/months/2024-06', 'PATCH', {}, bearer(budget))).status, 200)
    const trailing = await json('/api/v1/budget/months/2024-06/', 'PATCH', {}, bearer(budget))
    assert.equal(trailing.status, 403)
    assert.deepEqual((await trailing.json() as { required: string[] }).required, ['full'])
    const dotted = await app.request(`${BASE}/api/v1/data-points/%2e%2e/%2e%2e/import/database`, { method: 'POST', headers: bearer(budget) })
    assert.equal(dotted.status, 403)
    assert.deepEqual((await dotted.json() as { required: string[] }).required, ['full'])
    assert.equal((await app.request(`${BASE}/api/v1/assets`, { method: 'HEAD', headers: bearer(read) })).status, 200)
    const options = await app.request(`${BASE}/api/v1/budget`, { method: 'OPTIONS', headers: bearer(budget) })
    assert.equal(options.status, 403)
    assert.deepEqual((await options.json() as { required: string[] }).required, ['full'])
  })

  test('only a full-access key replaces the database; any key previews a scenario', async () => {
    const full = (await createKey('Full', 'write')).key
    const read = (await createKey('Reader', 'read')).key
    assert.equal((await app.request(`${BASE}/api/v1/import/database`, { method: 'POST', headers: bearer(full) })).status, 200)
    assert.equal((await app.request(`${BASE}/api/v1/import/database`, { method: 'POST', headers: bearer(read) })).status, 403)
    assert.equal((await json('/api/v1/projection-plan/preview', 'POST', {}, bearer(read))).status, 200)
  })

  test('a read key reads but cannot write', async () => {
    const { key } = await createKey('Dashboard', 'read')
    assert.equal((await app.request(`${BASE}/api/v1/assets`, { headers: bearer(key) })).status, 200)
    const write = await app.request(`${BASE}/api/v1/assets`, { method: 'POST', headers: bearer(key) })
    assert.equal(write.status, 403)
    assert.equal((await write.json() as { error: string }).error, 'This API key is read-only')
  })

  test('a write key reads and writes', async () => {
    const { key } = await createKey('Importer', 'write')
    assert.equal((await app.request(`${BASE}/api/v1/assets`, { headers: bearer(key) })).status, 200)
    assert.equal((await app.request(`${BASE}/api/v1/assets`, { method: 'POST', headers: bearer(key) })).status, 201)
  })

  test('keys cannot open pages or manage the account', async () => {
    const { key } = await createKey('Automation', 'write')
    assert.equal((await app.request(`${BASE}/admin`, { headers: bearer(key) })).status, 302)
    assert.equal((await app.request(`${BASE}/api/v1/account`, { headers: bearer(key) })).status, 403)
    assert.equal((await app.request(`${BASE}/api/v1/account/api-keys`, { headers: bearer(key) })).status, 403)
    assert.equal((await json('/api/v1/account/api-keys', 'POST', { name: 'escalate', scope: 'write' }, bearer(key))).status, 403)
    assert.equal((await json('/api/v1/account/password', 'PUT', { current_password: PASSWORD, new_password: 'a brand new password' }, bearer(key))).status, 403)
  })

  test('refuses unknown or malformed keys, even with a session', async () => {
    assert.equal((await app.request(`${BASE}/api/v1/assets`, { headers: bearer('wt_unknown') })).status, 401)
    assert.equal((await app.request(`${BASE}/api/v1/assets`, { headers: { Authorization: 'Basic abc' } })).status, 401)
    assert.equal((await app.request(`${BASE}/api/v1/assets`, { headers: { ...bearer('wt_unknown'), Cookie: session } })).status, 401)
  })

  test('records when a key was last used', async () => {
    const { key, api_key } = await createKey('Usage', 'read')
    await app.request(`${BASE}/api/v1/assets`, { headers: bearer(key) })
    let used: string | null | undefined
    for (let i = 0; i < 500 && !used; i += 1) {
      await new Promise(resolve => setTimeout(resolve, 10))
      used = (await credentials.loadCredentials())?.api_keys.find(item => item.id === api_key.id)?.last_used_at
    }
    assert.ok(used)
  })

  test('revokes a key', async () => {
    const { key, api_key } = await createKey('Old script', 'write')
    const res = await app.request(`${BASE}/api/v1/account/api-keys/${api_key.id}`, { method: 'DELETE', headers: { Cookie: session } })
    assert.equal(res.status, 204)
    assert.equal((await app.request(`${BASE}/api/v1/assets`, { headers: bearer(key) })).status, 401)
    assert.equal((await app.request(`${BASE}/api/v1/account/api-keys/${api_key.id}`, { method: 'DELETE', headers: { Cookie: session } })).status, 404)
  })

  test('keys survive a password change', async () => {
    const { key } = await createKey('Survivor', 'read')
    await credentials.saveCredentials(USER, 'a brand new password')
    assert.equal((await app.request(`${BASE}/api/v1/assets`, { headers: bearer(key) })).status, 200)
  })
})

describe('API key storage', () => {
  const secret = (name: string) => `wt_${name.padEnd(43, 'x')}`
  const legacy = (id: string, scope: string, extra: Record<string, unknown> = {}) => ({
    id, name: id, scope, prefix: secret(id).slice(0, 9), hash: createHash('sha256').update(secret(id)).digest('hex'),
    created_at: '2026-01-01T00:00:00.000Z', last_used_at: null, ...extra,
  })

  async function store(apiKeys: unknown[]) {
    const { dbMutex } = await import('../storage/mutex.js')
    await dbMutex.runExclusive(async () => {
      const current = JSON.parse(await readFile(credentials.AUTH_PATH, 'utf8')) as Record<string, unknown>
      await writeFile(credentials.AUTH_PATH, JSON.stringify({ ...current, api_keys: apiKeys }), { mode: 0o600 })
    })
  }

  test('keeps keys created before permission groups working', async () => {
    await store([
      legacy('legacy-read', 'read'),
      legacy('legacy-write', 'write'),
      legacy('custom', 'read', { groups: ['setup', 'future-group'] }),
      legacy('write-wins', 'write', { groups: ['read'] }),
    ])
    const groups = Object.fromEntries((await credentials.loadCredentials())!.api_keys.map(item => [item.id, item.groups]))
    const all = ['read', 'balances', 'setup', 'budget', 'review', 'planning']
    assert.deepEqual(groups, { 'legacy-read': ['read'], 'legacy-write': all, custom: ['read', 'setup'], 'write-wins': all })

    const bearer = (id: string) => ({ Authorization: `Bearer ${secret(id)}` })
    assert.equal((await app.request(`${BASE}/api/v1/assets`, { method: 'POST', headers: bearer('legacy-write') })).status, 201)
    assert.equal((await app.request(`${BASE}/api/v1/import/database`, { method: 'POST', headers: bearer('legacy-write') })).status, 200)
    const read = await app.request(`${BASE}/api/v1/assets`, { method: 'POST', headers: bearer('legacy-read') })
    assert.equal(read.status, 403)
    assert.equal((await read.json() as { error: string }).error, 'This API key is read-only')
    assert.equal((await app.request(`${BASE}/api/v1/assets`, { method: 'POST', headers: bearer('custom') })).status, 201)

    await credentials.createApiKey('new', ['budget'])
    const saved = JSON.parse(await readFile(credentials.AUTH_PATH, 'utf8')) as { api_keys: { id: string; name: string; scope: string; groups: string[] }[] }
    assert.deepEqual(saved.api_keys.map(item => [item.name, item.scope, item.groups]), [
      ['legacy-read', 'read', ['read']],
      ['legacy-write', 'write', all],
      ['custom', 'read', ['read', 'setup']],
      ['write-wins', 'write', all],
      ['new', 'read', ['read', 'budget']],
    ])
  })

  test('a custom key saved again by a version without groups becomes read-only', async () => {
    await store([legacy('rolled-back', 'read', { groups: ['budget'] }), legacy('full', 'write')])
    const loaded = (await credentials.loadCredentials())!.api_keys
    assert.deepEqual(loaded.map(item => credentials.summarizeApiKey(item).access), ['custom', 'full'])
    await store(loaded.map(({ groups: _groups, ...older }) => older))
    const reloaded = (await credentials.loadCredentials())!.api_keys
    assert.deepEqual(reloaded.map(item => [credentials.summarizeApiKey(item).access, item.groups]), [['read', ['read']], ['full', ['read', 'balances', 'setup', 'budget', 'review', 'planning']]])
  })

  test('refuses a malformed group list', async () => {
    for (const groups of ['setup', null]) {
      await store([legacy('broken', 'read', { groups })])
      await assert.rejects(credentials.loadCredentials(), /api_keys\.0\.groups is missing or invalid/)
    }
  })

  test('a damaged sign-in file neither offers a new account nor is overwritten', async t => {
    await writeFile(credentials.AUTH_PATH, '{"username":')
    const log = t.mock.method(console, 'error', () => {})
    const page = await app.request(`${BASE}/login`)
    assert.equal(page.status, 500)
    assert.match(String(log.mock.calls[0].arguments[0]), /auth\.json .* Repair or delete this file\./)
    await assert.rejects(credentials.saveCredentials(USER, PASSWORD), /Sign-in is unavailable/)
    assert.equal(await readFile(credentials.AUTH_PATH, 'utf8'), '{"username":')
  })
})
