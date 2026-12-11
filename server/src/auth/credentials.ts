import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import writeFileAtomic from 'write-file-atomic'

export const AUTH_PATH = process.env.AUTH_FILE ?? join(dirname(process.env.DATA_FILE ?? '/data/database.yaml'), 'auth.json')
export const SESSION_MS = 30 * 24 * 60 * 60 * 1000
export const MIN_PASSWORD_LENGTH = 12

const KEY_LENGTH = 32
const SCRYPT = { N: 32768, r: 8, p: 1 }

export interface Credentials {
  username: string
  password_hash: string
  session_secret: string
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

function parseCredentials(raw: string): Credentials {
  const value = JSON.parse(raw) as Partial<Credentials>
  if (typeof value.username !== 'string' || !validUsername(value.username)) throw new Error('username is missing or invalid')
  if (typeof value.password_hash !== 'string' || !value.password_hash.startsWith('scrypt$')) throw new Error('password_hash is missing or invalid')
  if (typeof value.session_secret !== 'string' || Buffer.from(value.session_secret, 'base64url').length < 32) throw new Error('session_secret is missing or too short')
  return { username: value.username, password_hash: value.password_hash, session_secret: value.session_secret }
}

let cache: { key: string; value: Credentials | null } | undefined

export async function loadCredentials(): Promise<Credentials | null> {
  let key: string
  try {
    const info = await stat(AUTH_PATH)
    key = `${info.ino}:${info.mtimeMs}:${info.size}`
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    console.error(`Sign-in is unavailable: cannot read ${AUTH_PATH} (${(error as Error).message})`)
    return null
  }
  if (cache?.key === key) return cache.value
  let value: Credentials | null = null
  try {
    value = parseCredentials(await readFile(AUTH_PATH, 'utf8'))
  } catch (error) {
    console.error(`Sign-in is unavailable: ${AUTH_PATH} is invalid (${(error as Error).message})`)
  }
  cache = { key, value }
  return value
}

export async function saveCredentials(username: string, password: string): Promise<void> {
  const credentials: Credentials = {
    username,
    password_hash: await hashPassword(password),
    session_secret: randomBytes(32).toString('base64url'),
  }
  await writeFileAtomic(AUTH_PATH, JSON.stringify(credentials, null, 2) + '\n', { mode: 0o600 })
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
