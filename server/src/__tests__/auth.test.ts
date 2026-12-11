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
  await rm(tempRoot, { recursive: true, force: true })
})

describe('without a configured sign-in', () => {
  test('protects the app and API but keeps health public', async () => {
    assert.equal((await app.request(`${BASE}/api/v1/assets`)).status, 401)
    const page = await app.request(`${BASE}/budget?month=2026-12`)
    assert.equal(page.status, 302)
    assert.equal(page.headers.get('location'), '/login?next=%2Fbudget%3Fmonth%3D2026-12')
    assert.equal((await app.request(`${BASE}/api/v1/health`)).status, 200)
  })

  test('explains how to set up the sign-in', async () => {
    const page = await app.request(`${BASE}/login`)
    assert.equal(page.status, 200)
    assert.match(await page.text(), /wealthtrack-set-password/)
    assert.equal((await form({ username: USER, password: PASSWORD })).status, 503)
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
