import { Hono, type Context, type MiddlewareHandler } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { issueSession, loadCredentials, sameText, SESSION_MS, verifyPassword, verifySession } from './credentials.js'
import { loginPage } from './loginPage.js'

export const SESSION_COOKIE = 'wealthtrack_session'
export const SETUP_MESSAGE = 'No sign-in is set up yet. Run wealthtrack-set-password inside the container.'

const PUBLIC_PATHS = new Set(['/api/v1/health', '/login', '/logout'])
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])
const FREE_ATTEMPTS = 5
const LOCK_MS = 60_000
const MAX_LOCK_STEPS = 4

const throttle = { failures: 0, lockedUntil: 0 }

export function resetLoginThrottle(): void {
  throttle.failures = 0
  throttle.lockedUntil = 0
}

function recordFailure(now: number): void {
  throttle.failures += 1
  if (throttle.failures >= FREE_ATTEMPTS) {
    throttle.lockedUntil = now + LOCK_MS * 2 ** Math.min(throttle.failures - FREE_ATTEMPTS, MAX_LOCK_STEPS)
  }
}

export function safeNext(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/login')) return '/'
  if (value.includes('\\') || [...value].some(ch => ch.charCodeAt(0) < 0x20 || ch.charCodeAt(0) === 0x7f)) return '/'
  return value
}

function isHttps(c: Context): boolean {
  return new URL(c.req.url).protocol === 'https:' || c.req.header('x-forwarded-proto') === 'https'
}

async function hasSession(c: Context): Promise<boolean> {
  const token = getCookie(c, SESSION_COOKIE)
  if (!token) return false
  const credentials = await loadCredentials()
  return credentials !== null && verifySession(credentials, token)
}

export const sameOrigin: MiddlewareHandler = async (c, next) => {
  if (SAFE_METHODS.has(c.req.method)) return next()
  const origin = c.req.header('origin')
  if (origin === undefined) return next()
  let originHost: string | undefined
  try {
    originHost = new URL(origin).host
  } catch {
    originHost = undefined
  }
  if (!originHost || originHost !== c.req.header('host')) return c.json({ error: 'Cross-origin request refused' }, 403)
  return next()
}

export const requireSession: MiddlewareHandler = async (c, next) => {
  if (PUBLIC_PATHS.has(c.req.path) || await hasSession(c)) return next()
  if (!c.req.path.startsWith('/api/') && (c.req.method === 'GET' || c.req.method === 'HEAD')) {
    const url = new URL(c.req.url)
    return c.redirect(`/login?next=${encodeURIComponent(url.pathname + url.search)}`, 302)
  }
  return c.json({ error: 'Authentication required' }, 401)
}

function noStore(c: Context): void {
  c.header('Cache-Control', 'no-store')
}

export const authRoutes = new Hono()

authRoutes.get('/login', async c => {
  noStore(c)
  const next = safeNext(c.req.query('next'))
  if (await hasSession(c)) return c.redirect(next, 303)
  const credentials = await loadCredentials()
  return c.html(loginPage({ next, message: credentials ? undefined : SETUP_MESSAGE }))
})

authRoutes.post('/login', bodyLimit({ maxSize: 16 * 1024, onError: c => c.text('Request too large', 413) }), async c => {
  noStore(c)
  const body = await c.req.parseBody()
  const username = typeof body.username === 'string' ? body.username : ''
  const password = typeof body.password === 'string' ? body.password : ''
  const next = safeNext(body.next)
  const now = Date.now()
  if (throttle.lockedUntil > now) {
    const minutes = Math.ceil((throttle.lockedUntil - now) / 60_000)
    return c.html(loginPage({ next, username, message: `Too many failed attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.` }), 429)
  }
  const credentials = await loadCredentials()
  if (!credentials) return c.html(loginPage({ next, username, message: SETUP_MESSAGE }), 503)
  const passwordOk = await verifyPassword(password, credentials.password_hash)
  if (!(sameText(username, credentials.username) && passwordOk)) {
    recordFailure(now)
    return c.html(loginPage({ next, username, message: 'Incorrect username or password.' }), 401)
  }
  resetLoginThrottle()
  setCookie(c, SESSION_COOKIE, issueSession(credentials, now), {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_MS / 1000,
    secure: isHttps(c),
  })
  return c.redirect(next, 303)
})

authRoutes.post('/logout', c => {
  noStore(c)
  deleteCookie(c, SESSION_COOKIE, { path: '/', secure: isHttps(c) })
  return c.redirect('/login', 303)
})
