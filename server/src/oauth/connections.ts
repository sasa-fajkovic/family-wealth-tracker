import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto'
import type { AppConnection } from '../../../contracts/account.js'
import { API_KEY_GROUPS, LAST_USED_RESOLUTION_MS, updateCredentials, type ApiKeyGroup, type Connection, type Credentials } from '../auth/credentials.js'

export type Access = Connection['access']
export interface Tokens {
  access_token: string
  refresh_token: string
  expires_in: number
  access: Access
}

const REFRESH_PREFIX = 'wtr_'
const ACCESS_PREFIX = 'wta_'
export const ACCESS_TOKEN_SECONDS = 8 * 60 * 60

function hash(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

function following(seed: string, presented: string, now: number) {
  const derive = (kind: string) => createHmac('sha256', Buffer.from(seed, 'base64url')).update(kind + presented).digest('base64url')
  const refresh_token = REFRESH_PREFIX + derive('r')
  const access_token = ACCESS_PREFIX + derive('a')
  return {
    pair: { refresh_hash: hash(refresh_token), access_hash: hash(access_token), access_expires: now + ACCESS_TOKEN_SECONDS * 1000 },
    tokens: { access_token, refresh_token, expires_in: ACCESS_TOKEN_SECONDS },
  }
}

export async function connect(app: Pick<Connection, 'client_id' | 'name' | 'host' | 'access'>, now = Date.now()): Promise<Tokens> {
  const seed = randomBytes(32).toString('base64url')
  const { pair, tokens } = following(seed, randomBytes(32).toString('base64url'), now)
  const connection: Connection = { id: randomUUID(), ...app, created_at: new Date(now).toISOString(), last_used_at: null, seed, current: pair }
  return updateCredentials(credentials => ({
    next: { ...credentials, connections: [...credentials.connections, connection] },
    result: { ...tokens, access: app.access },
  }))
}

export async function refresh(token: string, clientId: string | undefined, now = Date.now()): Promise<Tokens | undefined> {
  const presented = hash(token)
  return updateCredentials<Tokens | undefined>(credentials => {
    const known = credentials.connections.find(({ current, previous }) => current.refresh_hash === presented || previous?.refresh_hash === presented)
    if (!known || (clientId !== undefined && clientId !== known.client_id)) return { next: credentials, result: undefined }
    const { pair, tokens } = following(known.seed, token, now)
    const previous = known.current.refresh_hash === presented ? known.current : known.previous
    const renewed = { ...known, current: pair, previous }
    return {
      next: { ...credentials, connections: credentials.connections.map(connection => connection === known ? renewed : connection) },
      result: { ...tokens, access: known.access },
    }
  })
}

export function findConnection({ connections }: Credentials, token: string, now = Date.now()): Connection | undefined {
  const presented = hash(token)
  return connections.find(({ current, previous }) => [current, previous].some(pair => pair?.access_hash === presented && pair.access_expires > now))
}

export async function disconnect(matches: (connection: Connection) => boolean): Promise<boolean> {
  return updateCredentials(credentials => {
    const connections = credentials.connections.filter(connection => !matches(connection))
    return connections.length === credentials.connections.length
      ? { next: credentials, result: false }
      : { next: { ...credentials, connections }, result: true }
  })
}

export async function revokeToken(token: string): Promise<void> {
  const presented = hash(token)
  await disconnect(({ current, previous }) => [current, previous].some(pair => pair?.refresh_hash === presented || pair?.access_hash === presented))
}

export async function noteConnectionUse({ id, last_used_at }: Connection, now = new Date()): Promise<void> {
  if (last_used_at && now.getTime() - Date.parse(last_used_at) < LAST_USED_RESOLUTION_MS) return
  await updateCredentials(credentials => ({
    next: { ...credentials, connections: credentials.connections.map(item => item.id === id ? { ...item, last_used_at: now.toISOString() } : item) },
    result: undefined,
  }))
}

export function connectionGroups({ access }: Connection): ApiKeyGroup[] {
  return access === 'write' ? [...API_KEY_GROUPS] : ['read']
}

export function summarizeConnection({ id, name, host, access, created_at, last_used_at }: Connection): AppConnection {
  return { id, name, host, access, created_at, last_used_at }
}
