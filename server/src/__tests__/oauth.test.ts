import { after, describe, mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { stringify } from 'yaml'
import { Client, StreamableHTTPClientTransport, UnauthorizedError, type OAuthClientProvider, type VersionNegotiationMode } from '@modelcontextprotocol/client'

const root = await mkdtemp(join(tmpdir(), 'wt-oauth-'))
const AUTH_FILE = join(root, 'auth.json')
const LOGS_DIR = join(root, 'logs')
Object.assign(process.env, { DATA_FILE: join(root, 'database.yaml'), DATA_POINTS_FILE: join(root, 'datapoints.csv'), LOGS_DIR, AUTH_FILE, SNAPSHOTS_ENABLED: 'false' })
await writeFile(join(root, 'database.yaml'), stringify({ persons: [{ id: 'fern', name: 'Fern' }], categories: [], assets: [] }))
await writeFile(join(root, 'datapoints.csv'), 'id,asset_id,year_month,value,notes,created_at,updated_at\n')

const { Hono } = await import('hono')
const credentials = await import('../auth/credentials.js')
const auth = await import('../auth/index.js')
const { api, unknownRoute } = await import('../api.js')
const { mcpRoutes, createRateLimiter } = await import('../mcp/index.js')
const { oauthRoutes } = await import('../oauth/routes.js')
const { fetchDocument, isPublicAddress } = await import('../oauth/clients.js')
const { dbMutex } = await import('../storage/mutex.js')

const DOCUMENTS: Record<string, unknown> = {
  'https://claude.ai/oauth/claude-code': { client_name: 'Claude Code', redirect_uris: ['http://localhost/callback', 'http://127.0.0.1/callback'], token_endpoint_auth_method: 'none' },
  'https://chatgpt.com/oauth/client.json': { client_name: 'ChatGPT', redirect_uris: ['https://chatgpt.com/connector'], token_endpoint_auth_method: 'private_key_jwt', token_endpoint_auth_methods_supported: ['none', 'private_key_jwt'] },
  'https://garden.example/app.json': { client_name: '<b>Claude</b>', redirect_uris: ['https://garden.example/back'] },
  'https://garden.example/secret.json': { client_name: 'Shed', redirect_uris: ['https://garden.example/back'], token_endpoint_auth_method: 'private_key_jwt' },
  'https://garden.example/copied.json': { client_id: 'https://claude.ai/oauth/claude-code', client_name: 'Claude Code', redirect_uris: ['https://garden.example/back'] },
}
const load = async (address: string) => {
  if (!DOCUMENTS[address]) throw new Error('status 404')
  return JSON.stringify({ client_id: address, ...DOCUMENTS[address] as object })
}
const app = new Hono()
app.use('*', auth.sameOrigin)
app.use('*', auth.requireAccess)
app.route('/', auth.authRoutes)
app.route('/', api)
app.route('/', oauthRoutes(load))
app.route('/', mcpRoutes(createRateLimiter(10_000)))
app.all('/oauth/*', unknownRoute(app))
app.get('*', c => c.html('<title>WealthTrack</title>'))

const BASE = 'https://wealth.test'
const PASSWORD = 'correct horse battery'
await credentials.saveCredentials('owner', PASSWORD)
const cookie = `${auth.SESSION_COOKIE}=${credentials.issueSession((await credentials.loadCredentials())!)}`
const CODE = 'https://claude.ai/oauth/claude-code'
const LOCAL = 'http://127.0.0.1:43117/callback'
const verifier = randomBytes(32).toString('base64url')
const challenge = createHash('sha256').update(verifier).digest('base64url')

type Tokens = { access_token: string; refresh_token: string; expires_in: number; scope: string; token_type: string }
type Refusal = { error: string; error_description: string }

after(async () => {
  await new Promise(resolve => setTimeout(resolve, 50))
  await dbMutex.waitForUnlock()
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
})

const form = (path: string, body: Record<string, string>, headers: Record<string, string> = {}) =>
  app.request(BASE + path, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers }, body: new URLSearchParams(body).toString() })
const authorizeUrl = (params: Record<string, string | undefined> = {}) => {
  const all = { response_type: 'code', client_id: CODE, redirect_uri: LOCAL, code_challenge: challenge, code_challenge_method: 'S256', state: 'st 1&', scope: 'read write', resource: `${BASE}/mcp`, ...params }
  return '/oauth/authorize?' + new URLSearchParams(Object.entries(all).filter((entry): entry is [string, string] => entry[1] !== undefined))
}
const ask = (params?: Record<string, string | undefined>, headers: Record<string, string> = {}) => app.request(BASE + authorizeUrl(params), { headers: { Cookie: cookie, ...headers } })
const requestId = (html: string) => /name="request" value="([^"]+)"/.exec(html)![1]
const respond = (request: string, answer = 'allow', access = 'read') => form('/oauth/authorize', { request, answer, access }, { Cookie: cookie })

async function approve(access: 'read' | 'write' = 'read', params?: Record<string, string>): Promise<string> {
  const page = await ask(params)
  assert.equal(page.status, 200)
  const answer = await respond(requestId(await page.text()), 'allow', access)
  assert.equal(answer.status, 303)
  return new URL(answer.headers.get('location')!).searchParams.get('code')!
}
const exchange = (code: string, changes: Record<string, string> = {}) =>
  form('/oauth/token', { grant_type: 'authorization_code', code, client_id: CODE, redirect_uri: LOCAL, code_verifier: verifier, resource: `${BASE}/mcp`, ...changes })
async function connected(access: 'read' | 'write' = 'read'): Promise<Tokens> {
  const response = await exchange(await approve(access))
  assert.equal(response.status, 200)
  return await response.json() as Tokens
}
const renew = (refresh_token: string, changes: Record<string, string> = {}) => form('/oauth/token', { grant_type: 'refresh_token', refresh_token, client_id: CODE, ...changes })
const rpc = (token?: string, headers: Record<string, string> = {}, base = BASE) => app.request(`${base}/mcp`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': '2025-06-18', ...(token && { Authorization: `Bearer ${token}` }), ...headers },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
})
const connections = async () => await (await app.request(`${BASE}/api/v1/account/connections`, { headers: { Cookie: cookie } })).json() as { id: string; name: string; host: string | null; access: string; last_used_at: string | null }[]
const refusal = async (response: Response) => [response.status, (await response.json() as Refusal).error]

describe('finding the sign-in', () => {
  test('a request without a token points to the discovery documents', async () => {
    const missing = await rpc()
    assert.equal(missing.status, 401)
    assert.equal(missing.headers.get('www-authenticate'), `Bearer realm="WealthTrack", resource_metadata="${BASE}/.well-known/oauth-protected-resource/mcp", scope="read write"`)
    assert.match((await rpc('wta_unknown')).headers.get('www-authenticate')!, /error="invalid_token", resource_metadata=/)
    for (const path of ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp']) {
      const response = await app.request(BASE + path)
      assert.equal(response.headers.get('cache-control'), 'no-store')
      const { resource, authorization_servers } = await response.json() as Record<string, unknown>
      assert.deepEqual([resource, authorization_servers], [`${BASE}/mcp`, [BASE]])
    }
    const server = await (await app.request(`${BASE}/.well-known/oauth-authorization-server`)).json() as Record<string, unknown>
    assert.equal(server.issuer, BASE)
    assert.equal(server.token_endpoint, `${BASE}/oauth/token`)
    assert.deepEqual(server.code_challenge_methods_supported, ['S256'])
    assert.equal(server.client_id_metadata_document_supported, true)
    for (const path of ['/.well-known/openid-configuration', '/.well-known/oauth-authorization-server/mcp']) assert.equal((await app.request(BASE + path)).status, 404, path)
  })

  test('the address comes from the request: https behind a proxy, http only on this computer', async () => {
    const issuer = async (url: string, headers = {}) => {
      const response = await app.request(url + '/.well-known/oauth-authorization-server', { headers })
      return response.status === 200 ? (await response.json() as { issuer: string }).issuer : response.status
    }
    assert.equal(await issuer('http://wealth.test', { 'X-Forwarded-Proto': 'https' }), 'https://wealth.test')
    assert.equal(await issuer('http://wealth.test:8443', { 'X-Forwarded-Proto': 'https,http' }), 'https://wealth.test:8443')
    assert.equal(await issuer('http://localhost:8080'), 'http://localhost:8080')
    assert.equal(await issuer('http://127.0.0.1:8080'), 'http://127.0.0.1:8080')
    assert.equal(await issuer('http://192.0.2.10:8080'), 404)
    assert.equal((await rpc(undefined, {}, 'http://192.0.2.10:8080')).headers.get('www-authenticate'), 'Bearer realm="WealthTrack"')
    for (const path of ['register', 'token', 'revoke']) assert.equal((await app.request(`http://192.0.2.10:8080/oauth/${path}`, { method: 'POST' })).status, 404, path)
    const account = async (url: string, headers = {}) => (await (await app.request(url + '/api/v1/account', { headers: { Cookie: cookie, ...headers } })).json() as { mcp_address: string | null }).mcp_address
    assert.equal(await account(BASE), `${BASE}/mcp`)
    assert.equal(await account('http://192.0.2.10:8080'), null)
  })

  test('unknown sign-in addresses and methods answer in JSON', async () => {
    const wrong = await app.request(`${BASE}/oauth/token`)
    assert.deepEqual([wrong.status, wrong.headers.get('allow')], [405, 'POST'])
    assert.equal((await app.request(`${BASE}/oauth/nothing`, { headers: { Cookie: cookie } })).status, 404)
  })
})

describe('the question to the owner', () => {
  test('needs a signed-in owner and comes back after the sign-in', async () => {
    const response = await app.request(BASE + authorizeUrl())
    assert.equal(response.status, 302)
    const next = new URL(response.headers.get('location')!, BASE).searchParams.get('next')!
    assert.equal(next, authorizeUrl())
    assert.equal(auth.safeNext(next), next)
    assert.equal((await form('/oauth/authorize', { request: 'x', answer: 'allow' })).status, 401)
  })

  test('names a known app and warns about others', async () => {
    const known = await ask()
    const html = await known.text()
    assert.match(html, /<b>Claude Code<\/b> wants to connect\./)
    assert.match(html, /an app on this device/)
    assert.match(html, /value="read" checked/)
    assert.match(html, /value="write">/)
    assert.equal(known.headers.get('x-frame-options'), 'DENY')
    assert.equal(known.headers.get('content-security-policy'), "frame-ancestors 'none'")
    assert.equal(known.headers.get('cache-control'), 'no-store')
    const web = await (await ask({ client_id: 'https://chatgpt.com/oauth/client.json', redirect_uri: 'https://chatgpt.com/connector' })).text()
    assert.match(web, /<b>ChatGPT<\/b> wants to connect\..*\n.*<b>chatgpt\.com<\/b>/)
    const other = await (await ask({ client_id: 'https://garden.example/app.json', redirect_uri: undefined })).text()
    assert.match(other, /It calls itself “<b>&lt;b&gt;Claude&lt;\/b&gt;<\/b>”\. WealthTrack does not know this app\./)
    assert.match(other, /<b class="unknown">garden\.example<\/b>/)
    assert.match(await (await ask({}, { Cookie: `${cookie}; willow-language=de` })).text(), /<html lang="de">[^]*<b>Claude Code<\/b> möchte sich verbinden\./)
  })

  test('offers only what the app asks for', async () => {
    const offersWrite = async (scope?: string) => (await (await ask({ scope })).text()).includes('value="write"')
    assert.deepEqual(await Promise.all(['read', 'read write', 'write', undefined, 'offline_access', 'read offline_access'].map(offersWrite)), [false, true, true, true, true, false])
    const id = requestId(await (await ask({ scope: 'read' })).text())
    const code = new URL((await respond(id, 'allow', 'write')).headers.get('location')!).searchParams.get('code')!
    assert.equal((await (await exchange(code)).json() as Tokens).scope, 'read')
  })

  test('never sends anything to an address the app does not own', async () => {
    for (const [params, text] of [
      [{ redirect_uri: 'http://127.0.0.1:1/other' }, /does not belong to it/],
      [{ redirect_uri: 'https://garden.example/back' }, /does not belong to it/],
      [{ redirect_uri: undefined }, /does not belong to it/],
      [{ redirect_uri: 'http://[::1]:1/callback' }, /does not belong to it/],
      [{ client_id: 'https://claude.ai/oauth/unknown' }, /could not check which app/],
      [{ client_id: 'https://garden.example/secret.json', redirect_uri: 'https://garden.example/back' }, /could not check which app/],
      [{ client_id: 'https://garden.example/copied.json', redirect_uri: 'https://garden.example/back' }, /could not check which app/],
      [{ client_id: 'http://claude.ai/oauth/claude-code' }, /could not check which app/],
      [{ client_id: 'https://192.0.2.1/app.json' }, /could not check which app/],
      [{ client_id: undefined }, /could not check which app/],
      [{ client_id: 'wtc_broken' }, /could not check which app/],
    ] as [Record<string, string | undefined>, RegExp][]) {
      const response = await ask(params)
      assert.deepEqual([response.status, response.headers.get('location')], [400, null], JSON.stringify(params))
      assert.match(await response.text(), text)
    }
    const scolding = await (await ask({ redirect_uri: 'Your account is locked' })).text()
    assert.doesNotMatch(scolding, /locked/)
    assert.match(await (await ask({ redirect_uri: 'https://garden.example/locked' })).text(), /<small>garden\.example<\/small>/)
  })

  test('tells the app what is wrong with its request', async () => {
    for (const [params, error] of [
      [{ response_type: 'token' }, 'unsupported_response_type'], [{ code_challenge: undefined }, 'invalid_request'], [{ code_challenge_method: 'plain' }, 'invalid_request'],
      [{ resource: 'https://other.example/mcp' }, 'invalid_target'], [{ resource: 'nonsense' }, 'invalid_target'],
    ] as [Record<string, string | undefined>, string][]) {
      const response = await ask(params)
      assert.equal(response.status, 303, error)
      const target = new URL(response.headers.get('location')!)
      assert.equal(target.origin + target.pathname, LOCAL)
      assert.deepEqual([target.searchParams.get('error'), target.searchParams.get('state'), target.searchParams.get('iss')], [error, 'st 1&', BASE])
    }
    const unknown = await ask({ client_id: 'https://garden.example/app.json', redirect_uri: 'https://garden.example/back', code_challenge: undefined })
    assert.deepEqual([unknown.status, unknown.headers.get('location')], [400, null])
    assert.match(await unknown.text(), /Send a code_challenge/)
  })

  test('is answered once, also after a double click, and Cancel gives nothing', async () => {
    const id = requestId(await (await ask()).text())
    const [first, second] = [await respond(id), await respond(id, 'allow', 'write')]
    assert.equal(first.headers.get('location'), second.headers.get('location'))
    const target = new URL(first.headers.get('location')!)
    assert.deepEqual([...target.searchParams.keys()], ['code', 'state', 'iss'])
    const cancelled = await respond(requestId(await (await ask({ state: undefined })).text()), 'cancel')
    assert.deepEqual(Object.fromEntries(new URL(cancelled.headers.get('location')!).searchParams), { error: 'access_denied', error_description: 'The owner did not allow access', iss: BASE })
    assert.deepEqual([(await respond(id, 'cancel')).status, (await respond('unknown')).status], [400, 400])
    assert.equal((await form('/oauth/authorize', { request: id, answer: 'allow' }, { Cookie: cookie, Origin: 'https://garden.example', Host: 'wealth.test' })).status, 403)
  })

  test('expires after ten minutes, its code after one', async () => {
    mock.timers.enable({ apis: ['Date'], now: Date.now() })
    try {
      const id = requestId(await (await ask()).text())
      const code = await approve()
      mock.timers.tick(61_000)
      assert.deepEqual(await refusal(await exchange(code)), [400, 'invalid_grant'])
      mock.timers.tick(9 * 60_000)
      const late = await respond(id)
      assert.equal(late.status, 400)
      assert.match(await late.text(), /already answered or is too old/)
    } finally {
      mock.timers.reset()
    }
  })
})

describe('tokens', () => {
  test('a code works once, with the right secret, app and address', async () => {
    for (const changes of [{ code_verifier: 'wrong' }, { client_id: 'https://chatgpt.com/oauth/client.json' }, { redirect_uri: 'http://127.0.0.1:1/callback' }] as Record<string, string>[]) {
      const code = await approve()
      assert.deepEqual(await refusal(await exchange(code, changes)), [400, 'invalid_grant'])
      assert.deepEqual(await refusal(await exchange(code)), [400, 'invalid_grant'])
    }
    assert.equal((await exchange(await approve(), { redirect_uri: '' })).status, 200)
    const code = await approve()
    const response = await exchange(code)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    const { access_token, refresh_token, ...rest } = await response.json() as Tokens
    assert.deepEqual(rest, { expires_in: 28800, token_type: 'Bearer', scope: 'read' })
    assert.match(access_token + refresh_token, /^wta_[\w-]{43}wtr_[\w-]{43}$/)
    assert.deepEqual(await refusal(await exchange(code)), [400, 'invalid_grant'])
    assert.deepEqual(await refusal(await exchange('x', { resource: 'https://other.example' })), [400, 'invalid_target'])
    assert.deepEqual(await refusal(await exchange('x', { grant_type: 'password' })), [400, 'unsupported_grant_type'])
    const stored = await readFile(AUTH_FILE, 'utf8')
    for (const secret of [access_token, refresh_token]) assert.ok(!stored.includes(secret.slice(4)))
  })

  test('open only the MCP address', async () => {
    const { access_token, refresh_token } = await connected('write')
    assert.equal((await rpc(access_token)).status, 200)
    assert.equal((await rpc(refresh_token)).status, 401)
    for (const path of ['/api/v1/assets', '/api/v1/account', '/api/v1/account/connections']) {
      const response = await app.request(BASE + path, { headers: { Authorization: `Bearer ${access_token}` } })
      assert.equal(response.status, 401, path)
      assert.equal(response.headers.get('www-authenticate'), 'Bearer realm="WealthTrack", error="invalid_token"')
    }
  })

  test('renewing survives a lost answer and two processes at once', async () => {
    const first = await connected()
    const [one, two] = await Promise.all([renew(first.refresh_token), renew(first.refresh_token)])
    const second = await one.json() as Tokens
    assert.deepEqual(await two.json(), second)
    assert.notEqual(second.refresh_token, first.refresh_token)
    for (const { access_token } of [first, second]) assert.equal((await rpc(access_token)).status, 200)
    const third = await (await renew(second.refresh_token)).json() as Tokens
    assert.deepEqual(await refusal(await renew(first.refresh_token)), [400, 'invalid_grant'])
    assert.equal((await rpc(first.access_token)).status, 401)
    assert.equal((await rpc(third.access_token)).status, 200)
    assert.deepEqual(await (await renew(second.refresh_token)).json(), third)
    assert.deepEqual(await refusal(await renew(third.refresh_token, { client_id: 'https://garden.example/app.json' })), [400, 'invalid_grant'])
    assert.equal((await renew(third.refresh_token)).status, 200)
  })

  test('an old token stops after eight hours and can be renewed', async () => {
    const { access_token, refresh_token } = await connected()
    mock.timers.enable({ apis: ['Date'], now: Date.now() })
    try {
      mock.timers.tick(8 * 60 * 60_000 - 5000)
      assert.equal((await rpc(access_token)).status, 200)
      mock.timers.tick(10_000)
      assert.equal((await rpc(access_token)).status, 401)
      const renewed = await (await renew(refresh_token)).json() as Tokens
      assert.equal((await rpc(renewed.access_token)).status, 200)
      assert.equal((await rpc(access_token)).status, 401)
    } finally {
      mock.timers.reset()
    }
  })

  test('the app can end its connection, unknown tokens change nothing', async () => {
    const [kept, ended] = [await connected(), await connected()]
    const before = (await connections()).length
    assert.equal((await form('/oauth/revoke', { token: 'wtr_unknown' })).status, 200)
    assert.equal((await connections()).length, before)
    assert.equal((await form('/oauth/revoke', { token: ended.refresh_token })).status, 200)
    assert.equal((await connections()).length, before - 1)
    assert.equal((await rpc(ended.access_token)).status, 401)
    assert.deepEqual(await refusal(await renew(ended.refresh_token)), [400, 'invalid_grant'])
    assert.equal((await rpc(kept.access_token)).status, 200)
  })
})

describe('connected apps in the settings', () => {
  test('are listed without secrets, note their use and can be disconnected', async () => {
    for (const { id } of await connections()) await app.request(`${BASE}/api/v1/account/connections/${id}`, { method: 'DELETE', headers: { Cookie: cookie } })
    const [reader, writer] = [await connected(), await connected('write')]
    const [first, second] = await connections()
    assert.deepEqual(Object.keys(first), ['id', 'name', 'host', 'access', 'created_at', 'last_used_at'])
    assert.deepEqual([first.name, first.host, first.access, first.last_used_at, second.access], ['Claude Code', null, 'read', null, 'write'])
    await rpc(writer.access_token)
    await new Promise(resolve => setTimeout(resolve, 50))
    assert.ok((await connections())[1].last_used_at)
    const remove = () => app.request(`${BASE}/api/v1/account/connections/${first.id}`, { method: 'DELETE', headers: { Cookie: cookie } })
    assert.equal((await remove()).status, 204)
    assert.equal((await remove()).status, 404)
    assert.equal((await rpc(reader.access_token)).status, 401)
    assert.deepEqual((await connections()).map(({ id }) => id), [second.id])
    const { key } = (await credentials.createApiKey('script', 'write'))!
    assert.equal((await app.request(`${BASE}/api/v1/account/connections`, { headers: { Authorization: `Bearer ${key}` } })).status, 403)
  })

  test('survive a password change, a broken entry is reported', async () => {
    const { access_token } = await connected()
    const { session_secret } = (await credentials.loadCredentials())!
    await credentials.saveCredentials('owner', 'another long password')
    assert.equal((await rpc(access_token)).status, 200)
    await new Promise(resolve => setTimeout(resolve, 50))
    await dbMutex.waitForUnlock()
    const stored = JSON.parse(await readFile(AUTH_FILE, 'utf8'))
    await writeFile(AUTH_FILE, JSON.stringify({ ...stored, connections: [{ ...stored.connections[0], access: 'all' }] }))
    await assert.rejects(credentials.loadCredentials(), /connections\.0\.access is missing or invalid/)
    await writeFile(AUTH_FILE, JSON.stringify({ ...stored, session_secret }))
  })
})

describe('apps that register themselves', () => {
  const register = (body: unknown, headers = {}) => app.request(`${BASE}/oauth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) })

  test('get an id that carries their name and addresses', async () => {
    const response = await register({ client_name: 'Rake', redirect_uris: ['http://localhost:4000/callback'], token_endpoint_auth_method: 'client_secret_post' })
    assert.equal(response.status, 201)
    const client = await response.json() as { client_id: string; client_secret?: string; token_endpoint_auth_method: string }
    assert.deepEqual([client.token_endpoint_auth_method, client.client_secret], ['none', undefined])
    const params = { client_id: client.client_id, redirect_uri: 'http://localhost:5000/callback' }
    assert.match(await (await ask(params)).text(), /It calls itself “<b>Rake<\/b>”/)
    assert.equal((await exchange(await approve('write', params), params)).status, 200)
    assert.equal((await connections()).at(-1)!.name, 'Rake')
    const shown = async (redirect: string) => {
      const claimed = await (await register({ client_name: 'My bank', redirect_uris: [redirect] })).json() as { client_id: string }
      return (await ask({ client_id: claimed.client_id, redirect_uri: undefined })).text()
    }
    assert.match(await shown('https://claude.ai/api/mcp/auth_callback'), /<b>Claude<\/b> wants to connect/)
    assert.match(await shown('https://claude.ai/share/other'), /It calls itself “<b>My bank<\/b>”/)
  })

  test('must send usable addresses', async () => {
    for (const [body, error] of [
      [null, 'invalid_client_metadata'], [{ client_name: 'Rake' }, 'invalid_client_metadata'], [{ redirect_uris: [] }, 'invalid_client_metadata'],
      [{ redirect_uris: ['http://garden.example/back'] }, 'invalid_redirect_uri'], [{ redirect_uris: ['javascript:alert(1)'] }, 'invalid_redirect_uri'],
      [{ redirect_uris: ['https://garden.example/back#x'] }, 'invalid_redirect_uri'], [{ redirect_uris: ['https://a:b@garden.example/'] }, 'invalid_redirect_uri'],
    ] as [unknown, string][]) assert.deepEqual(await refusal(await register(body)), [400, error], JSON.stringify(body))
    const hidden = await (await register({ client_name: 'Rake\u202e', redirect_uris: ['https://garden.example/back'] })).json() as { client_name: string }
    assert.equal(hidden.client_name, 'garden.example')
  })

  test('from a web page only when its address is allowed', async () => {
    const body = { redirect_uris: ['http://localhost:6274/callback'] }
    const Origin = 'http://localhost:6274'
    assert.equal((await register(body, { Origin })).status, 403)
    assert.equal((await app.request(`${BASE}/.well-known/oauth-authorization-server`, { headers: { Origin } })).headers.get('access-control-allow-origin'), null)
    process.env.MCP_ALLOWED_ORIGINS = Origin
    try {
      assert.equal((await register(body, { Origin })).headers.get('access-control-allow-origin'), Origin)
      assert.equal((await app.request(`${BASE}/.well-known/oauth-authorization-server`, { headers: { Origin } })).headers.get('access-control-allow-origin'), Origin)
    } finally {
      delete process.env.MCP_ALLOWED_ORIGINS
    }
  })

  test('documents are only read from public addresses', async () => {
    await assert.rejects(fetchDocument('https://localhost/app.json'), /localhost is not a public address/)
    const open = (address: string, family = address.includes(':') ? 6 : 4) => isPublicAddress({ address, family })
    for (const address of ['1.1.1.1', '104.18.32.47', '2606:4700::1111']) assert.ok(open(address), address)
    for (const address of ['10.0.0.1', '127.0.0.1', '192.168.1.1', '172.16.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1', '64:ff9b::a00:1', '2002:a00:1::']) assert.ok(!open(address), address)
  })
})

describe('the MCP client library', () => {
  function provider(settings: { document?: string; scope?: string; access: 'read' | 'write' }) {
    const saved: { client?: unknown; tokens?: Tokens; verifier?: string; callback?: URLSearchParams } = {}
    const value = {
      redirectUrl: LOCAL,
      clientMetadataUrl: settings.document,
      clientMetadata: { client_name: 'Library', redirect_uris: [LOCAL], ...(settings.scope && { scope: settings.scope }) },
      state: () => 'library-state',
      clientInformation: () => saved.client,
      saveClientInformation: (client: unknown) => { saved.client = client },
      tokens: () => saved.tokens,
      saveTokens: (tokens: Tokens) => { saved.tokens = tokens },
      saveCodeVerifier: (text: string) => { saved.verifier = text },
      codeVerifier: () => saved.verifier!,
      redirectToAuthorization: async (url: URL) => {
        assert.equal(url.searchParams.get('resource'), `${BASE}/mcp`)
        const page = await app.request(url.href, { headers: { Cookie: cookie } })
        const answer = await respond(requestId(await page.text()), 'allow', settings.access)
        saved.callback = new URL(answer.headers.get('location')!).searchParams
      },
    }
    return { saved, value: value as unknown as OAuthClientProvider }
  }

  async function signedIn(settings: Parameters<typeof provider>[0], mode: VersionNegotiationMode) {
    const { saved, value } = provider(settings)
    const transport = () => new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), { authProvider: value, fetch: async (url, init) => app.request(String(url), init) })
    const start = () => new Client({ name: 'library', version: '1.0.0' }, { versionNegotiation: { mode } })
    const first = transport()
    await assert.rejects(start().connect(first), UnauthorizedError)
    assert.equal(saved.callback?.get('state'), 'library-state')
    await first.finishAuth(saved.callback!)
    const client = start()
    await client.connect(transport())
    return { client, saved }
  }

  for (const document of [CODE, undefined]) {
    for (const mode of ['legacy', 'auto', { pin: '2026-07-28' }] as VersionNegotiationMode[]) {
      test(`signs in with ${document ? 'its document' : 'a registration'}, protocol ${JSON.stringify(mode)}`, async () => {
        const reader = await signedIn({ document, access: 'read' }, mode)
        assert.match(reader.client.getInstructions() ?? '', /This connection is read-only/)
        const names = (await reader.client.listTools()).tools.map(tool => tool.name)
        assert.ok(names.includes('get_overview') && !names.includes('create_person'))
        await reader.client.close()

        const writer = await signedIn({ document, access: 'write' }, mode)
        assert.equal(writer.saved.tokens?.scope, 'read write')
        const name = `Person ${randomBytes(3).toString('hex')}`
        assert.ok(!(await writer.client.callTool({ name: 'create_person', arguments: { name } })).isError)
        writer.saved.tokens = { ...writer.saved.tokens!, access_token: 'wta_expired' }
        assert.ok((await writer.client.listTools()).tools.length)
        assert.notEqual(writer.saved.tokens.access_token, 'wta_expired')
        await writer.client.close()
        const log = (await Promise.all((await readdir(LOGS_DIR)).map(file => readFile(join(LOGS_DIR, file), 'utf8')))).join('')
        const entry = log.split('\n').filter(Boolean).map(line => JSON.parse(line)).find(item => item.name === name)
        assert.equal(entry.actor.via, 'mcp')
        assert.equal(entry.actor.connection_name, document ? 'Claude Code' : 'Library')
      })
    }
  }
})
