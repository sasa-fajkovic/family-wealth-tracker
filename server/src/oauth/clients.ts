import { lookup as resolve, type LookupAddress } from 'node:dns'
import { request } from 'node:https'
import { BlockList, isIP, type LookupFunction } from 'node:net'
import { z } from 'zod'
import { displayName } from '../models/fields.js'
import { isLoopbackHost } from './address.js'

export interface Client {
  id: string
  name: string
  redirect_uris: string[]
}

export class ClientError extends Error {
  constructor(readonly code: 'invalid_client' | 'invalid_client_metadata' | 'invalid_redirect_uri', message: string) {
    super(message)
  }
}

const REGISTERED = 'wtc_'
const DOCUMENT_BYTES = 5 * 1024
const DOCUMENT_MS = 5000
const KNOWN_HOSTS = ['claude.ai', 'claude.com', 'chatgpt.com']
const KNOWN_REDIRECTS = new Map([
  ['https://claude.ai/api/mcp/auth_callback', 'Claude'],
  ['https://claude.com/api/mcp/auth_callback', 'Claude'],
  ['https://chatgpt.com/connector_platform_oauth_redirect', 'ChatGPT'],
])

function url(value: string): URL | undefined {
  try {
    return new URL(value)
  } catch {
    return undefined
  }
}

export function isLoopback(uri: string): boolean {
  return isLoopbackHost(url(uri)?.hostname ?? '')
}

function acceptableRedirect(value: string): boolean {
  const uri = url(value)
  if (!uri || uri.username || uri.password || value.includes('#')) return false
  return uri.protocol === 'https:' || (uri.protocol === 'http:' && isLoopbackHost(uri.hostname))
}

function withoutPort(value: string): string {
  const uri = new URL(value)
  uri.port = ''
  return uri.href
}

export function redirectAllowed({ redirect_uris }: Client, wanted: string): boolean {
  if (!acceptableRedirect(wanted)) return false
  return redirect_uris.some(known => known === wanted || (isLoopback(known) && isLoopback(wanted) && withoutPort(known) === withoutPort(wanted)))
}

const metadata = z.object({
  client_name: displayName.max(100).optional().catch(undefined),
  redirect_uris: z.array(z.string()).min(1).max(10),
})

function checked(id: string, value: unknown): Client {
  const parsed = metadata.safeParse(value)
  if (!parsed.success) throw new ClientError('invalid_client_metadata', 'Send redirect_uris with 1 to 10 addresses.')
  const { client_name, redirect_uris } = parsed.data
  if (!redirect_uris.every(acceptableRedirect)) throw new ClientError('invalid_redirect_uri', 'Redirect addresses must use https, or http on this computer.')
  return { id, name: client_name || new URL(redirect_uris[0]).host, redirect_uris }
}

export interface App {
  name: string
  known: boolean
  host: string | null
}

export function describeApp({ id, name }: Client, redirect: string): App {
  const host = isLoopback(redirect) ? null : new URL(redirect).host
  const known = KNOWN_REDIRECTS.get(redirect)
  return { name: known ?? name, known: known !== undefined || KNOWN_HOSTS.includes(url(id)?.host ?? ''), host }
}

export function registerClient(value: unknown): Client {
  const { name, redirect_uris } = checked('', value)
  return { id: REGISTERED + Buffer.from(JSON.stringify([name, ...redirect_uris])).toString('base64url'), name, redirect_uris }
}

function registeredClient(id: string): Client {
  try {
    const [client_name, ...redirect_uris] = JSON.parse(Buffer.from(id.slice(REGISTERED.length), 'base64url').toString('utf8'))
    return checked(id, { client_name, redirect_uris })
  } catch {
    throw new ClientError('invalid_client', 'Unknown client')
  }
}

const special = new BlockList()
for (const [network, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
] as const) special.addSubnet(network, bits, 'ipv4')
for (const [network, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]] as const) special.addSubnet(network, bits, 'ipv6')
const globalIpv6 = new BlockList()
globalIpv6.addSubnet('2000::', 3, 'ipv6')

export function isPublicAddress({ address, family }: LookupAddress): boolean {
  if (family === 6) return globalIpv6.check(address, 'ipv6') && !special.check(address, 'ipv6')
  return !special.check(address, 'ipv4')
}

const publicLookup: LookupFunction = (hostname, options, callback) => {
  resolve(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, '')
    if (!addresses.length || !addresses.every(isPublicAddress)) return callback(new Error(`${hostname} is not a public address`), '')
    if (options.all) callback(null, addresses)
    else callback(null, addresses[0].address, addresses[0].family)
  })
}

export type FetchDocument = (address: string) => Promise<string>

export const fetchDocument: FetchDocument = address => new Promise((done, fail) => {
  const call = request(address, { lookup: publicLookup, headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(DOCUMENT_MS) }, response => {
    if (response.statusCode !== 200) {
      response.destroy()
      return fail(new Error(`status ${response.statusCode}`))
    }
    const parts: Buffer[] = []
    let size = 0
    response.on('data', (part: Buffer) => {
      size += part.length
      if (size > DOCUMENT_BYTES) response.destroy(new Error('document is too large'))
      else parts.push(part)
    })
    response.on('error', fail)
    response.on('end', () => done(Buffer.concat(parts).toString('utf8')))
  })
  call.on('error', fail)
  call.end()
})

function isDocumentAddress(id: string): boolean {
  const uri = url(id)
  return uri?.protocol === 'https:' && uri.href === id && uri.pathname !== '/' && !uri.username && !uri.password && !uri.hash && !isIP(uri.hostname.replace(/^\[|\]$/g, ''))
}

function publicClientAllowed(document: Record<string, unknown>): boolean {
  const { token_endpoint_auth_methods_supported: methods, token_endpoint_auth_method: method = 'none' } = document
  return Array.isArray(methods) ? methods.includes('none') : method === 'none'
}

async function documentedClient(id: string, load: FetchDocument): Promise<Client> {
  let document: Record<string, unknown>
  try {
    document = JSON.parse(await load(id))
  } catch (error) {
    throw new ClientError('invalid_client', `Could not read ${id}: ${(error as Error).message}`)
  }
  if (document?.client_id !== id || typeof document.client_name !== 'string' || !publicClientAllowed(document)) {
    throw new ClientError('invalid_client', `${id} does not describe a client that can connect here`)
  }
  return checked(id, document)
}

export async function findClient(id: string, load: FetchDocument = fetchDocument): Promise<Client> {
  if (id.startsWith(REGISTERED)) return registeredClient(id)
  if (isDocumentAddress(id)) return documentedClient(id, load)
  throw new ClientError('invalid_client', 'Unknown client')
}
