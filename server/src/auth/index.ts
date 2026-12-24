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
import type { Account } from '../../../contracts/account.js'
import { isHttps, signInOrigin } from '../oauth/address.js'
import { connectionGroups, disconnect, findConnection, noteConnectionUse, summarizeConnection } from '../oauth/connections.js'

declare module 'hono' {
  interface ContextVariableMap {
    holder: Pick<ApiKey, 'id' | 'groups'>
  }
}

export const SESSION_COOKIE = 'wealthtrack_session'
const CLIENT_PATHS = ['/oauth/register', '/oauth/token', '/oauth/revoke']
const PUBLIC_PATHS = new Set([...CLIENT_PATHS, '/api/v1/health', '/login', '/setup', '/logout', '/manifest.webmanifest', '/app-icon-192.png', '/app-icon-512.png'])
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

function countAttempt(now: number): void {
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
  allowMethods: ['GET', 'POST'],
  exposeHeaders: ['Mcp-Session-Id', 'MCP-Protocol-Version', 'WWW-Authenticate'],
  maxAge: 600,
})

export const sameOrigin: MiddlewareHandler = async (c, next) => {
  const { path, method } = c.req
  const origin = c.req.header('origin')
  if (origin === undefined) return next()
  const discovery = isDiscoveryPath(path)
  if (discovery || path === MCP_PATH || CLIENT_PATHS.includes(path)) {
    if (mcpOriginAllowed(origin)) return mcpCors(c, next)
    return discovery ? next() : c.json({ error: 'Origin not allowed' }, 403)
  }
  if (SAFE_METHODS.has(method)) return next()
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

function challenge(c: Context, error: string, invalidToken = false): Response {
  const origin = c.req.path === MCP_PATH ? signInOrigin(c) : undefined
  c.header('WWW-Authenticate', [
    'Bearer realm="WealthTrack"',
    ...invalidToken ? ['error="invalid_token"'] : [],
    ...origin ? [`resource_metadata="${origin}/.well-known/oauth-protected-resource${MCP_PATH}"`, 'scope="read write"'] : [],
  ].join(', '))
  return c.json({ error }, 401)
}

export const requireAccess: MiddlewareHandler = async (c, next) => {
  if (PUBLIC_PATHS.has(c.req.path) || isDiscoveryPath(c.req.path)) return next()
  const mcp = c.req.path === MCP_PATH
  const token = mcp || c.req.path.startsWith('/api/') ? bearerToken(c) : undefined
  if (mcp && !token) return challenge(c, 'Sign in, or send an API key as a Bearer token', token !== undefined)
  if (token !== undefined) {
    const credentials = await loadCredentials()
    const connection = mcp && credentials ? findConnection(credentials, token) : undefined
    if (connection) {
      noteConnectionUse(connection).catch(error => console.error(`Could not record the use of a connection: ${(error as Error).message}`))
      c.set('holder', { id: connection.id, groups: connectionGroups(connection) })
      return withAuditActor({ via: 'mcp', connection_id: connection.id, connection_name: connection.name }, next)
    }
    const apiKey = credentials && token ? findApiKey(credentials, token) : undefined
    if (!apiKey) return challenge(c, mcp ? 'Invalid or expired token' : 'Invalid API key', true)
    if (isAccountPath(c.req.path)) return c.json({ error: 'API keys cannot manage the account' }, 403)
    if (!mcp) {
      const lacking = missing(apiKey, requiredAccess(c.req.method, c.req.path, new URL(c.req.url).searchParams))
      if (lacking.length) return c.json(refusal(apiKey, lacking), 403)
    }
    noteApiKeyUse(apiKey).catch(error => console.error(`Could not record API key use: ${(error as Error).message}`))
    c.set('holder', apiKey)
    return withAuditActor({ via: mcp ? 'mcp' : 'api', api_key_id: apiKey.id, api_key_name: apiKey.name }, next)
  }
  if (await hasSession(c)) return next()
  if (!c.req.path.startsWith('/api/') && (c.req.method === 'GET' || c.req.method === 'HEAD')) {
    const url = new URL(c.req.url)
    return c.redirect(`/login?next=${encodeURIComponent(url.pathname + url.search)}`, 302)
  }
  return challenge(c, 'Authentication required')
}

export function noStore(c: Context): void {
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

function lockedMinutes(now: number): number {
  return Math.max(0, Math.ceil((throttle.lockedUntil - now) / 60_000))
}

export const formLimit = bodyLimit({ maxSize: 16 * 1024, onError: c => c.text('Request too large', 413) })

export function field(body: Record<string, unknown>, name: string): string {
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
  const credentials = await loadCredentials()
  if (!credentials) return c.redirect(`/login?next=${encodeURIComponent(next)}`, 303)
  const now = Date.now()
  const minutes = lockedMinutes(now)
  if (minutes) return c.html(loginPage({ language: getCookie(c, 'willow-language'), mode: 'sign-in', next, username, message: minutes }), 429)
  countAttempt(now)
  const passwordOk = await verifyPassword(field(body, 'password'), credentials.password_hash)
  if (!(sameText(username, credentials.username) && passwordOk)) {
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
  const origin = signInOrigin(c)
  return c.json({ username: credentials.username, mcp_address: origin ? origin + MCP_PATH : null } satisfies Account)
})

authRoutes.put(`${ACCOUNT_API}/password`, bodyLimit({ maxSize: 16 * 1024 }), async c => {
  const credentials = await accountCredentials(c)
  if (!credentials) return c.json(SIGN_IN_REQUIRED, 403)
  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>
  const now = Date.now()
  const minutes = lockedMinutes(now)
  if (minutes) return c.json({ error: `Too many failed attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.` }, 429)
  countAttempt(now)
  if (!await verifyPassword(field(body, 'current_password'), credentials.password_hash)) {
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

authRoutes.get(`${ACCOUNT_API}/connections`, async c => {
  const credentials = await accountCredentials(c)
  if (!credentials) return c.json(SIGN_IN_REQUIRED, 403)
  return c.json(credentials.connections.map(summarizeConnection))
})

authRoutes.delete(`${ACCOUNT_API}/connections/:id`, async c => {
  if (!await accountCredentials(c)) return c.json(SIGN_IN_REQUIRED, 403)
  const id = c.req.param('id')
  return await disconnect(connection => connection.id === id) ? c.body(null, 204) : c.json({ error: 'Connection not found' }, 404)
})
