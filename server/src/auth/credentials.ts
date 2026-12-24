import { createHash, createHmac, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { link, readFile, stat, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import writeFileAtomic from 'write-file-atomic'
import { z } from 'zod'
import type { ApiKeyAccess, ApiKeyGroup, ApiKeySummary } from '../../../contracts/account.js'
import { dbMutex } from '../storage/mutex.js'

export type { ApiKeyGroup } from '../../../contracts/account.js'
export { MIN_PASSWORD_LENGTH, passwordProblem } from '../shared/password.js'

export const AUTH_PATH = process.env.AUTH_FILE ?? join(dirname(process.env.DATA_FILE ?? '/data/database.yaml'), 'auth.json')
export const SESSION_MS = 30 * 24 * 60 * 60 * 1000

const KEY_LENGTH = 32
const SCRYPT = { N: 32768, r: 8, p: 1 }

export interface Credentials {
  username: string
  password_hash: string
  session_secret: string
  api_keys: ApiKey[]
  connections: Connection[]
}

function deriveKey(password: string, salt: Buffer, N: number, r: number, p: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password.normalize('NFKC'), salt, KEY_LENGTH, { N, r, p, maxmem: 256 * N * r }, (error, key) => {
      if (error) reject(error)
      else resolve(key)
    })
  })
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const key = await deriveKey(password, salt, SCRYPT.N, SCRYPT.r, SCRYPT.p)
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64url'), key.toString('base64url')].join('$')
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, n, r, p, salt, key] = stored.split('$')
  if (scheme !== 'scrypt' || !salt || !key) return false
  const expected = Buffer.from(key, 'base64url')
  const actual = await deriveKey(password, Buffer.from(salt, 'base64url'), Number(n), Number(r), Number(p))
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}

export function sameText(a: string, b: string): boolean {
  const digest = (value: string) => createHash('sha256').update(value).digest()
  return timingSafeEqual(digest(a), digest(b))
}

export function validUsername(username: string): boolean {
  return /^[\p{L}\p{N}._@-]{1,64}$/u.test(username)
}

const API_KEY_PREFIX = 'wt_'
const MAX_API_KEYS = 50
export const LAST_USED_RESOLUTION_MS = 60 * 60 * 1000
const API_KEY_SCOPES = ['read', 'write'] as const
export const API_KEY_GROUPS = ['read', 'balances', 'setup', 'budget', 'review', 'planning'] as const satisfies readonly ApiKeyGroup[]

export type ApiKeyScope = typeof API_KEY_SCOPES[number]

export interface ApiKey {
  id: string
  name: string
  scope: ApiKeyScope
  groups: ApiKeyGroup[]
  prefix: string
  hash: string
  created_at: string
  last_used_at: string | null
}

export function isApiKeyGroup(value: unknown): value is ApiKeyGroup {
  return API_KEY_GROUPS.includes(value as ApiKeyGroup)
}

export function normalizeGroups(groups: Iterable<ApiKeyGroup>): ApiKeyGroup[] {
  const chosen = new Set<ApiKeyGroup>(['read', ...groups])
  return API_KEY_GROUPS.filter(group => chosen.has(group))
}

export function apiKeyAccess({ scope, groups }: Pick<ApiKey, 'scope' | 'groups'>): ApiKeyAccess {
  if (scope === 'write') return 'full'
  return groups.every(group => group === 'read') ? 'read' : 'custom'
}

function storedGroups(scope: ApiKeyScope, groups: unknown): ApiKeyGroup[] | undefined {
  if (scope === 'write') return [...API_KEY_GROUPS]
  if (groups === undefined) return ['read']
  if (!Array.isArray(groups)) return undefined
  return normalizeGroups(groups.filter(isApiKeyGroup))
}

function parseApiKey(value: Partial<ApiKey>, index: number): ApiKey {
  const fail = (field: string) => new Error(`api_keys.${index}.${field} is missing or invalid`)
  if (typeof value.id !== 'string' || !value.id) throw fail('id')
  if (typeof value.name !== 'string' || !value.name) throw fail('name')
  if (!API_KEY_SCOPES.includes(value.scope as ApiKeyScope)) throw fail('scope')
  const groups = storedGroups(value.scope as ApiKeyScope, value.groups)
  if (!groups) throw fail('groups')
  if (typeof value.prefix !== 'string') throw fail('prefix')
  if (typeof value.hash !== 'string' || !/^[0-9a-f]{64}$/.test(value.hash)) throw fail('hash')
  if (typeof value.created_at !== 'string') throw fail('created_at')
  if (value.last_used_at !== null && value.last_used_at !== undefined && typeof value.last_used_at !== 'string') throw fail('last_used_at')
  return {
    id: value.id,
    name: value.name,
    scope: value.scope as ApiKeyScope,
    groups,
    prefix: value.prefix,
    hash: value.hash,
    created_at: value.created_at,
    last_used_at: value.last_used_at ?? null,
  }
}

const digest = z.string().regex(/^[0-9a-f]{64}$/)
const tokenPair = z.object({ refresh_hash: digest, access_hash: digest, access_expires: z.number() })
const connectionSchema = z.object({
  id: z.string().min(1),
  client_id: z.string().min(1),
  name: z.string().min(1),
  host: z.string().nullable(),
  access: z.enum(API_KEY_SCOPES),
  created_at: z.string(),
  last_used_at: z.string().nullable(),
  seed: z.string().min(43),
  current: tokenPair,
  previous: tokenPair.optional(),
})

export type Connection = z.infer<typeof connectionSchema>

function parseConnections(value: unknown): Connection[] {
  const { data, error } = z.array(connectionSchema).default([]).safeParse(value)
  if (error) throw new Error(`${['connections', ...error.issues[0].path].join('.')} is missing or invalid`)
  return data
}

function parseCredentials(raw: string): Credentials {
  const value = JSON.parse(raw) as Partial<Credentials>
  if (typeof value.username !== 'string' || !validUsername(value.username)) throw new Error('username is missing or invalid')
  if (typeof value.password_hash !== 'string' || !value.password_hash.startsWith('scrypt$')) throw new Error('password_hash is missing or invalid')
  if (typeof value.session_secret !== 'string' || Buffer.from(value.session_secret, 'base64url').length < 32) throw new Error('session_secret is missing or too short')
  if (value.api_keys !== undefined && !Array.isArray(value.api_keys)) throw new Error('api_keys must be a list')
  return {
    username: value.username,
    password_hash: value.password_hash,
    session_secret: value.session_secret,
    api_keys: (value.api_keys ?? []).map(parseApiKey),
    connections: parseConnections(value.connections),
  }
}

let cache: { key: string; value: Credentials } | undefined

export async function loadCredentials(): Promise<Credentials | null> {
  try {
    const info = await stat(AUTH_PATH)
    const key = `${info.ino}:${info.mtimeMs}:${info.size}`
    if (cache?.key !== key) cache = { key, value: parseCredentials(await readFile(AUTH_PATH, 'utf8')) }
    return cache.value
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw new Error(`Sign-in is unavailable: cannot use ${AUTH_PATH} (${(error as Error).message}). Repair or delete this file.`, { cause: error })
  }
}

function serialize(credentials: Credentials): string {
  return JSON.stringify(credentials, null, 2) + '\n'
}

function newSessionSecret(): string {
  return randomBytes(32).toString('base64url')
}

export async function saveCredentials(username: string, password: string): Promise<Credentials> {
  const password_hash = await hashPassword(password)
  return dbMutex.runExclusive(async () => {
    const { api_keys = [], connections = [] } = await loadCredentials() ?? {}
    const credentials: Credentials = { username, password_hash, session_secret: newSessionSecret(), api_keys, connections }
    await writeFileAtomic(AUTH_PATH, serialize(credentials), { mode: 0o600 })
    return credentials
  })
}

export async function createCredentials(username: string, password: string): Promise<Credentials | null> {
  const credentials: Credentials = { username, password_hash: await hashPassword(password), session_secret: newSessionSecret(), api_keys: [], connections: [] }
  const pending = `${AUTH_PATH}.${randomBytes(6).toString('hex')}.pending`
  await writeFileAtomic(pending, serialize(credentials), { mode: 0o600 })
  try {
    await link(pending, AUTH_PATH)
    return credentials
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return null
    throw error
  } finally {
    await unlink(pending)
  }
}

export async function updateCredentials<T>(change: (current: Credentials) => { next: Credentials; result: T }): Promise<T> {
  return dbMutex.runExclusive(async () => {
    const current = await loadCredentials()
    if (!current) throw new Error('No account is configured')
    const { next, result } = change(current)
    if (next !== current) await writeFileAtomic(AUTH_PATH, serialize(next), { mode: 0o600 })
    return result
  })
}

function hashApiKey(key: string): string {
  return createHash('sha256').update(key).digest('hex')
}

export function summarizeApiKey(apiKey: ApiKey): ApiKeySummary {
  return {
    id: apiKey.id,
    name: apiKey.name,
    scope: apiKey.scope,
    access: apiKeyAccess(apiKey),
    groups: apiKey.groups,
    prefix: apiKey.prefix,
    created_at: apiKey.created_at,
    last_used_at: apiKey.last_used_at,
  }
}

export function isApiKeyScope(value: unknown): value is ApiKeyScope {
  return API_KEY_SCOPES.includes(value as ApiKeyScope)
}

function groupsFor(access: ApiKeyScope | readonly ApiKeyGroup[]): ApiKeyGroup[] {
  if (access === 'write') return [...API_KEY_GROUPS]
  if (access === 'read') return ['read']
  return normalizeGroups(access)
}

export async function createApiKey(name: string, access: ApiKeyScope | readonly ApiKeyGroup[], now = new Date()): Promise<{ key: string; apiKey: ApiKey } | null> {
  const secret = randomBytes(32).toString('base64url')
  const key = `${API_KEY_PREFIX}${secret}`
  const groups = groupsFor(access)
  const apiKey: ApiKey = {
    id: randomUUID(),
    name,
    scope: access === 'write' ? 'write' : 'read',
    groups,
    prefix: `${API_KEY_PREFIX}${secret.slice(0, 6)}`,
    hash: hashApiKey(key),
    created_at: now.toISOString(),
    last_used_at: null,
  }
  return updateCredentials(current => current.api_keys.length >= MAX_API_KEYS
    ? { next: current, result: null }
    : { next: { ...current, api_keys: [...current.api_keys, apiKey] }, result: { key, apiKey } })
}

export async function revokeApiKey(id: string): Promise<boolean> {
  return updateCredentials(current => {
    const api_keys = current.api_keys.filter(apiKey => apiKey.id !== id)
    return api_keys.length === current.api_keys.length
      ? { next: current, result: false }
      : { next: { ...current, api_keys }, result: true }
  })
}

export function findApiKey(credentials: Credentials, key: string): ApiKey | undefined {
  if (!key.startsWith(API_KEY_PREFIX)) return undefined
  const presented = Buffer.from(hashApiKey(key))
  return credentials.api_keys.find(apiKey => timingSafeEqual(Buffer.from(apiKey.hash), presented))
}

export async function noteApiKeyUse(apiKey: ApiKey, now = new Date()): Promise<void> {
  if (apiKey.last_used_at && now.getTime() - Date.parse(apiKey.last_used_at) < LAST_USED_RESOLUTION_MS) return
  await updateCredentials(current => ({
    next: { ...current, api_keys: current.api_keys.map(item => item.id === apiKey.id ? { ...item, last_used_at: now.toISOString() } : item) },
    result: undefined,
  }))
}

function sign(secret: string, payload: string): string {
  return createHmac('sha256', Buffer.from(secret, 'base64url')).update(payload).digest('base64url')
}

export function issueSession(credentials: Credentials, now = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({ u: credentials.username, exp: now + SESSION_MS })).toString('base64url')
  return `${payload}.${sign(credentials.session_secret, payload)}`
}

export function verifySession(credentials: Credentials, token: string, now = Date.now()): boolean {
  const [payload, mac, extra] = token.split('.')
  if (!payload || !mac || extra !== undefined) return false
  const expected = Buffer.from(sign(credentials.session_secret, payload))
  const given = Buffer.from(mac)
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return false
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { u?: unknown; exp?: unknown }
    return claims.u === credentials.username && typeof claims.exp === 'number' && claims.exp > now
  } catch {
    return false
  }
}
