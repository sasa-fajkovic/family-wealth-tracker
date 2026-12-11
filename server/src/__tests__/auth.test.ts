import { test, before, after, beforeEach, describe } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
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
    const signIn = await form({ username: USER, password: PASSWORD, next: '/admin' })
    assert.equal(signIn.status, 303)
    assert.equal(signIn.headers.get('location'), '/login?next=%2Fadmin')
  })

  test('rejects an unusable account', async () => {
    const mismatch = await post('/setup', { username: USER, password: PASSWORD, confirm: `${PASSWORD}!` })
    assert.equal(mismatch.status, 400)
    assert.match(await mismatch.text(), /The passwords do not match/)
    assert.equal((await post('/setup', { username: USER, password: 'short', confirm: 'short' })).status, 400)
    assert.equal((await post('/setup', { username: 'has space', password: PASSWORD, confirm: PASSWORD })).status, 400)
    assert.equal(await credentials.loadCredentials(), null)
  })

  test('creates the account, signs in and refuses a second setup', async () => {
    const res = await post('/setup', { username: USER, password: PASSWORD, confirm: PASSWORD, next: '/admin' })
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
    const short = await json('/api/v1/account/password', 'PUT', { current_password: PASSWORD, new_password: 'short' }, { Cookie: session })
    assert.equal(short.status, 400)
    assert.equal((await form({ username: USER, password: PASSWORD })).status, 303)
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

  async function createKey(name: string, scope: string) {
    const res = await json('/api/v1/account/api-keys', 'POST', { name, scope }, { Cookie: session })
    assert.equal(res.status, 201)
    return await res.json() as { key: string; api_key: { id: string; prefix: string; hash?: string } }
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
    assert.equal((await json('/api/v1/account/api-keys', 'POST', { name: '', scope: 'read' }, { Cookie: session })).status, 400)
    assert.equal((await json('/api/v1/account/api-keys', 'POST', { name: 'x', scope: 'admin' }, { Cookie: session })).status, 400)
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
    for (let i = 0; i < 20 && !used; i += 1) {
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

