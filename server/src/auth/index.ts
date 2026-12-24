import { Hono, type Context, type MiddlewareHandler } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { cors } from 'hono/cors'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import {
  API_KEY_GROUPS,
  createApiKey,
  createCredentials,
  findApiKey,
  isApiKeyGroup,
  isApiKeyScope,
  issueSession,
  loadCredentials,
  noteApiKeyUse,
  passwordProblem,
  revokeApiKey,
  sameText,
  saveCredentials,
  SESSION_MS,
  summarizeApiKey,
  validUsername,
  verifyPassword,
  verifySession,
  type ApiKey,
  type ApiKeyGroup,
  type ApiKeyScope,
  type Credentials,
} from './credentials.js'
import { loginPage } from './loginPage.js'
import { missing, refusal, requiredAccess } from './permissions.js'
import { withAuditActor } from '../audit/index.js'

declare module 'hono' {
  interface ContextVariableMap {
    apiKey: ApiKey
  }
}

export const SESSION_COOKIE = 'wealthtrack_session'
const PUBLIC_PATHS = new Set(['/api/v1/health', '/login', '/setup', '/logout', '/manifest.webmanifest', '/app-icon-192.png', '/app-icon-512.png'])
const ACCOUNT_API = '/api/v1/account'
export const MCP_PATH = '/mcp'
const DISCOVERY_PATHS = ['/.well-known/oauth-protected-resource', '/.well-known/oauth-authorization-server', '/.well-known/openid-configuration']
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

export function isDiscoveryPath(path: string): boolean {
  return DISCOVERY_PATHS.some(prefix => path === prefix || path.startsWith(`${prefix}/`))
}

function normalOrigin(value: string): string | undefined {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : undefined
  } catch {
    return undefined
  }
}

function mcpOriginAllowed(origin: string): boolean {
  const allowed = (process.env.MCP_ALLOWED_ORIGINS ?? '').split(',').map(entry => normalOrigin(entry.trim())).filter(Boolean)
  const normal = normalOrigin(origin)
  return normal !== undefined && origin === normal && allowed.includes(normal)
}

const mcpCors = cors({
  origin: origin => mcpOriginAllowed(origin) ? origin : null,
  allowMethods: ['POST'],
  exposeHeaders: ['Mcp-Session-Id', 'MCP-Protocol-Version', 'WWW-Authenticate'],
  maxAge: 600,
})

export const sameOrigin: MiddlewareHandler = async (c, next) => {
  if (c.req.path === MCP_PATH) {
    const origin = c.req.header('origin')
    if (origin === undefined) return next()
    return mcpOriginAllowed(origin) ? mcpCors(c, next) : c.json({ error: 'Origin not allowed' }, 403)
  }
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

function bearerToken(c: Context): string | undefined {
  const header = c.req.header('authorization')
  if (header === undefined) return undefined
  return /^Bearer +(\S+) *$/i.exec(header)?.[1] ?? ''
}

function isAccountPath(path: string): boolean {
  return path === ACCOUNT_API || path.startsWith(`${ACCOUNT_API}/`)
}

function mcpChallenge(c: Context, error: string, invalidToken: boolean): Response {
  c.header('WWW-Authenticate', invalidToken ? 'Bearer realm="WealthTrack", error="invalid_token"' : 'Bearer realm="WealthTrack"')
  return c.json({ error }, 401)
}

export const requireSession: MiddlewareHandler = async (c, next) => {
  if (PUBLIC_PATHS.has(c.req.path) || isDiscoveryPath(c.req.path)) return next()
  const mcp = c.req.path === MCP_PATH
  const token = mcp || c.req.path.startsWith('/api/') ? bearerToken(c) : undefined
  if (mcp && !token) return mcpChallenge(c, 'Send an API key as a Bearer token', token !== undefined)
  if (token !== undefined) {
    const credentials = await loadCredentials()
    const apiKey = credentials && token ? findApiKey(credentials, token) : undefined
    if (!apiKey) return mcp ? mcpChallenge(c, 'Invalid API key', true) : c.json({ error: 'Invalid API key' }, 401)
    if (isAccountPath(c.req.path)) return c.json({ error: 'API keys cannot manage the account' }, 403)
    if (!mcp) {
      const lacking = missing(apiKey, requiredAccess(c.req.method, c.req.path, new URL(c.req.url).searchParams))
      if (lacking.length) return c.json(refusal(apiKey, lacking), 403)
    }
    noteApiKeyUse(apiKey).catch(error => console.error(`Could not record API key use: ${(error as Error).message}`))
    c.set('apiKey', apiKey)
    return withAuditActor({ via: mcp ? 'mcp' : 'api', api_key_id: apiKey.id, api_key_name: apiKey.name }, next)
  }
  if (await hasSession(c)) return next()
  if (!c.req.path.startsWith('/api/') && (c.req.method === 'GET' || c.req.method === 'HEAD')) {
    const url = new URL(c.req.url)
    return c.redirect(`/login?next=${encodeURIComponent(url.pathname + url.search)}`, 302)
  }
  return c.json({ error: 'Authentication required' }, 401)
}

function noStore(c: Context): void {
  c.header('Cache-Control', 'no-store')
}

function startSession(c: Context, credentials: Credentials, now = Date.now()): void {
  setCookie(c, SESSION_COOKIE, issueSession(credentials, now), {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_MS / 1000,
    secure: isHttps(c),
  })
}

function lockMessage(now: number): string | undefined {
  if (throttle.lockedUntil <= now) return undefined
  const minutes = Math.ceil((throttle.lockedUntil - now) / 60_000)
  return `Too many failed attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`
}

const formLimit = bodyLimit({ maxSize: 16 * 1024, onError: c => c.text('Request too large', 413) })

function field(body: Record<string, unknown>, name: string): string {
  return typeof body[name] === 'string' ? body[name] as string : ''
}

export const authRoutes = new Hono()

authRoutes.get('/login', async c => {
  noStore(c)
  const next = safeNext(c.req.query('next'))
  if (await hasSession(c)) return c.redirect(next, 303)
  const credentials = await loadCredentials()
  return c.html(loginPage({ language: getCookie(c, 'willow-language'), mode: credentials ? 'sign-in' : 'setup', next, message: c.req.query('unsaved') ? 'unsaved' : undefined }))
})

authRoutes.post('/login', formLimit, async c => {
  noStore(c)
  const body = await c.req.parseBody()
  const username = field(body, 'username')
  const next = safeNext(body.next)
  const now = Date.now()
  const locked = lockMessage(now)
  if (locked) return c.html(loginPage({ language: getCookie(c, 'willow-language'), mode: 'sign-in', next, username, message: Math.ceil((throttle.lockedUntil - now) / 60_000) }), 429)
  const credentials = await loadCredentials()
  if (!credentials) return c.redirect(`/login?next=${encodeURIComponent(next)}`, 303)
  const passwordOk = await verifyPassword(field(body, 'password'), credentials.password_hash)
  if (!(sameText(username, credentials.username) && passwordOk)) {
    recordFailure(now)
    return c.html(loginPage({ language: getCookie(c, 'willow-language'), mode: 'sign-in', next, username, message: 'incorrect' }), 401)
  }
  resetLoginThrottle()
  startSession(c, credentials, now)
  return c.redirect(next, 303)
})

authRoutes.post('/setup', formLimit, async c => {
  noStore(c)
  const body = await c.req.parseBody()
  const username = field(body, 'username').trim()
  const password = field(body, 'password')
  const next = safeNext(body.next)
  if (await loadCredentials()) return c.redirect(`/login?next=${encodeURIComponent(next)}`, 303)
  const problem = !validUsername(username)
    ? 'invalidName'
    : passwordProblem(password) ? 'weak' : password === field(body, 'confirm') ? undefined : 'mismatch'
  if (problem) return c.html(loginPage({ language: getCookie(c, 'willow-language'), mode: 'setup', next, username, message: problem }), 400)
  const credentials = await createCredentials(username, password)
  if (!credentials) return c.redirect(`/login?next=${encodeURIComponent(next)}`, 303)
  startSession(c, credentials)
  return c.redirect(next, 303)
})

authRoutes.post('/logout', c => {
  noStore(c)
  deleteCookie(c, SESSION_COOKIE, { path: '/', secure: isHttps(c) })
  return c.redirect('/login', 303)
})

async function accountCredentials(c: Context): Promise<Credentials | null> {
  noStore(c)
  return await hasSession(c) ? loadCredentials() : null
}

function requestedAccess(body: Record<string, unknown>): { access: ApiKeyScope | ApiKeyGroup[] } | { error: string } {
  if (body.groups === undefined) {
    return isApiKeyScope(body.scope) ? { access: body.scope } : { error: 'Choose read or write access, or a list of permission groups.' }
  }
  if (body.scope !== undefined) return { error: 'Send either scope or groups, not both.' }
  if (!Array.isArray(body.groups) || !body.groups.every(isApiKeyGroup)) return { error: `Choose permission groups from: ${API_KEY_GROUPS.join(', ')}.` }
  return { access: body.groups }
}

const SIGN_IN_REQUIRED = { error: 'Sign in with the account password to manage the account' }

authRoutes.get(ACCOUNT_API, async c => {
  const credentials = await accountCredentials(c)
  if (!credentials) return c.json(SIGN_IN_REQUIRED, 403)
  return c.json({ username: credentials.username })
})

authRoutes.put(`${ACCOUNT_API}/password`, bodyLimit({ maxSize: 16 * 1024 }), async c => {
  const credentials = await accountCredentials(c)
  if (!credentials) return c.json(SIGN_IN_REQUIRED, 403)
  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>
  const now = Date.now()
  const locked = lockMessage(now)
  if (locked) return c.json({ error: locked }, 429)
  if (!await verifyPassword(field(body, 'current_password'), credentials.password_hash)) {
    recordFailure(now)
    return c.json({ error: 'The current password is incorrect.' }, 400)
  }
  resetLoginThrottle()
  const newPassword = field(body, 'new_password')
  const problem = passwordProblem(newPassword)
  if (problem) return c.json({ error: problem }, 400)
  startSession(c, await saveCredentials(credentials.username, newPassword), now)
  return c.body(null, 204)
})

authRoutes.get(`${ACCOUNT_API}/api-keys`, async c => {
  const credentials = await accountCredentials(c)
  if (!credentials) return c.json(SIGN_IN_REQUIRED, 403)
  return c.json(credentials.api_keys.map(summarizeApiKey))
})

authRoutes.post(`${ACCOUNT_API}/api-keys`, bodyLimit({ maxSize: 16 * 1024 }), async c => {
  if (!await accountCredentials(c)) return c.json(SIGN_IN_REQUIRED, 403)
  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>
  const name = field(body, 'name').trim()
  if (!name || [...name].length > 64) return c.json({ error: 'Give the key a name of 1-64 characters.' }, 400)
  const requested = requestedAccess(body)
  if ('error' in requested) return c.json({ error: requested.error }, 400)
  const created = await createApiKey(name, requested.access)
  if (!created) return c.json({ error: 'Revoke an unused key first: the limit is 50 keys.' }, 409)
  return c.json({ key: created.key, api_key: summarizeApiKey(created.apiKey) }, 201)
})

authRoutes.delete(`${ACCOUNT_API}/api-keys/:id`, async c => {
  if (!await accountCredentials(c)) return c.json(SIGN_IN_REQUIRED, 403)
  return await revokeApiKey(c.req.param('id')) ? c.body(null, 204) : c.json({ error: 'API key not found' }, 404)
})
