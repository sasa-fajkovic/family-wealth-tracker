import { test, after, describe } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { stringify } from 'yaml'
import { Client, StreamableHTTPClientTransport, type VersionNegotiationMode } from '@modelcontextprotocol/client'

const tempRoot = await mkdtemp(join(tmpdir(), 'wt-mcp-'))
const DATA_FILE = join(tempRoot, 'database.yaml')
const DATA_POINTS_FILE = join(tempRoot, 'datapoints.csv')
const LOGS_DIR = join(tempRoot, 'logs')
process.env.DATA_FILE = DATA_FILE
process.env.DATA_POINTS_FILE = DATA_POINTS_FILE
process.env.LOGS_DIR = LOGS_DIR
process.env.AUTH_FILE = join(tempRoot, 'auth.json')
process.env.SNAPSHOTS_ENABLED = 'false'

const { currentMonth } = await import('../calc/utils.js')
const NOW = currentMonth()
const rentMonth = { costs: [{ id: 'rent', name: 'Rent', category_id: 'housing', amount_cents: 120000, day: 1 }], pockets: [], wealth: [] }

await writeFile(DATA_FILE, stringify({
  categories: [
    { id: 'stocks', name: 'Stocks', projected_yearly_growth: 0.08, color: '#6366f1', type: 'asset' },
    { id: 'cash', name: 'Cash', projected_yearly_growth: 0.02, color: '#22c55e', type: 'asset' },
    { id: 'mortgage', name: 'Mortgage', projected_yearly_growth: 0, color: '#ef4444', type: 'liability' },
    { id: 'salary', name: 'Salary', projected_yearly_growth: 0.03, color: '#eab308', type: 'cash-inflow' },
    { id: 'housing', name: 'Housing', projected_yearly_growth: 0, color: '#64748b', type: 'expense' },
  ],
  persons: [{ id: 'alice', name: 'Alice' }, { id: 'bob', name: 'Bob' }],
  assets: [
    { id: 'index-fund', name: 'Index Fund', category_id: 'stocks', person_id: 'alice', projected_yearly_growth: null, created_at: '2026-01-01T00:00:00Z', notes: 'broker', show_from: '2026-01', icon_color: '#f43f5e' },
    { id: 'savings', name: 'Savings', category_id: 'cash', person_id: 'bob', projected_yearly_growth: null, created_at: '2026-01-01T00:00:00Z' },
    { id: 'home-loan', name: 'Home Loan', category_id: 'mortgage', person_id: 'bob', projected_yearly_growth: null, created_at: '2026-01-01T00:00:00Z' },
    { id: 'alice-salary', name: 'Alice Salary', category_id: 'salary', person_id: 'alice', projected_yearly_growth: null, created_at: '2026-01-01T00:00:00Z' },
  ],
  budget: {
    version: 2, months: Object.fromEntries(['2026-11', '2026-12', NOW].map(month => [month, structuredClone(rentMonth)])),
    pockets: [{ id: 'holiday', name: 'Holiday', kept_in: 'Envelope' }], movements: [],
  },
}, { lineWidth: 0 }), 'utf8')
await writeFile(DATA_POINTS_FILE, [
  'id,asset_id,year_month,value,notes,created_at,updated_at',
  'p-1,index-fund,2026-10,1000,,2026-10-01T00:00:00Z,2026-10-01T00:00:00Z',
  'p-2,index-fund,2026-11,1100,,2026-11-01T00:00:00Z,2026-11-01T00:00:00Z',
  'p-3,savings,2026-10,300,,2026-10-01T00:00:00Z,2026-10-01T00:00:00Z',
  'p-4,home-loan,2026-11,-5000,,2026-11-01T00:00:00Z,2026-11-01T00:00:00Z',
  'p-5,alice-salary,2026-11,4000,,2026-11-01T00:00:00Z,2026-11-01T00:00:00Z',
  '',
].join('\n'), 'utf8')

const { Hono } = await import('hono')
const credentials = await import('../auth/credentials.js')
const auth = await import('../auth/index.js')
const { api, handleError } = await import('../api.js')
const { mcpRoutes, createRateLimiter } = await import('../mcp/index.js')
const { oauthRoutes } = await import('../oauth/routes.js')
const storage = await import('../storage/index.js')
const shiftMonth = (month: string, by: number) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 1 + by, 1)).toISOString().slice(0, 7)

function buildApp(limit = createRateLimiter(10_000)) {
  const app = new Hono()
  app.onError(handleError)
  app.use('*', auth.sameOrigin)
  app.use('*', auth.requireAccess)
  app.route('/', auth.authRoutes)
  app.route('/', api)
  app.route('/', oauthRoutes())
  app.route('/', mcpRoutes(limit))
  app.get('*', c => c.html('<title>WealthTrack</title>'))
  return app
}

const app = buildApp()
const BASE = 'http://wealth.test'
const PASSWORD = 'correct horse battery'
await credentials.saveCredentials('owner', PASSWORD)
const writeKey = (await credentials.createApiKey('agent-write', 'write'))!
const readKey = (await credentials.createApiKey('agent-read', 'read'))!
const balancesKey = (await credentials.createApiKey('agent-balances', ['read', 'balances']))!

type ToolResult = { isError?: boolean; structuredContent?: Record<string, unknown>; content: { type: string; text?: string }[] }
type AnyApp = ReturnType<typeof buildApp>

const clients: Client[] = []

async function connect(key: string, mode: VersionNegotiationMode = 'auto', target: AnyApp = app): Promise<Client> {
  const client = new Client({ name: 'wealthtrack-test', version: '1.0.0' }, { versionNegotiation: { mode } })
  const transport = new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), {
    fetch: async (url, init) => target.request(String(url), init),
    requestInit: { headers: { Authorization: `Bearer ${key}` } },
  })
  await client.connect(transport)
  clients.push(client)
  return client
}

async function call(client: Client, name: string, args: Record<string, unknown> = {}): Promise<ToolResult> {
  return await client.callTool({ name, arguments: args }) as ToolResult
}

function data<T = Record<string, unknown>>(result: ToolResult): T {
  assert.ok(!result.isError, result.content.map(item => item.text).join('\n'))
  return result.structuredContent as T
}

function errorText(result: ToolResult): string {
  assert.equal(result.isError, true, JSON.stringify(result.structuredContent))
  return result.content.map(item => item.text).join('\n')
}

async function refused(pending: Promise<ToolResult>): Promise<boolean> {
  try {
    return (await pending).isError === true
  } catch {
    return true
  }
}

function rpc(headers: Record<string, string> = {}, method = 'POST', body: unknown = { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }) {
  return app.request(`${BASE}/mcp`, {
    method,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': '2025-06-18', ...headers },
    body: method === 'GET' || method === 'HEAD' ? undefined : JSON.stringify(body),
  })
}

async function signIn(): Promise<string> {
  const res = await app.request(`${BASE}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username: 'owner', password: PASSWORD, next: '/' }).toString(),
  })
  assert.equal(res.status, 303)
  return (res.headers.get('set-cookie') ?? '').split(';')[0]
}

async function auditEntries(): Promise<Record<string, unknown>[]> {
  const files = await readdir(LOGS_DIR).catch(() => [] as string[])
  const lines = (await Promise.all(files.map(file => readFile(join(LOGS_DIR, file), 'utf8')))).join('').split('\n').filter(Boolean)
  return lines.map(line => JSON.parse(line) as Record<string, unknown>)
}

const READ_TOOLS = ['find_review_sources', 'get_balance_checklist', 'get_budget_month', 'get_budget_plan', 'get_financial_history', 'get_month_review',
  'get_overview', 'get_planning_scenario', 'get_projection', 'list_assets', 'list_balances', 'preview_planning_scenario']
const WRITE_TOOLS = ['add_money_move', 'clear_budget_month', 'copy_budget_month', 'create_asset', 'create_category', 'create_person', 'delete_asset',
  'delete_balance', 'delete_category', 'delete_money_move', 'delete_person', 'delete_pocket', 'edit_review', 'record_balances', 'rename_person',
  'save_planning_scenario', 'save_pocket', 'update_asset', 'update_balance', 'update_budget_month', 'update_category', 'update_money_move']

const GROUP_TOOLS: Record<string, string[]> = {
  balances: ['delete_balance', 'record_balances', 'update_balance'],
  setup: ['create_asset', 'create_category', 'create_person', 'delete_asset', 'delete_category', 'delete_person', 'rename_person', 'update_asset', 'update_category'],
  budget: ['add_money_move', 'clear_budget_month', 'copy_budget_month', 'delete_money_move', 'delete_pocket', 'save_pocket', 'update_budget_month', 'update_money_move'],
  review: ['edit_review'],
  planning: ['save_planning_scenario'],
}

after(async () => {
  await Promise.all(clients.map(client => client.close().catch(() => undefined)))
  await new Promise(resolve => setTimeout(resolve, 50))
  await (await import('../storage/mutex.js')).dbMutex.waitForUnlock()
  await rm(tempRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
})

describe('MCP endpoint access', () => {
  test('requires a bearer API key and challenges without one', async () => {
    const missing = await rpc()
    assert.equal(missing.status, 401)
    assert.equal(missing.headers.get('www-authenticate'), 'Bearer realm="WealthTrack"')
    const invalid = await rpc({ Authorization: 'Bearer wt_not-a-key' })
    assert.equal(invalid.status, 401)
    assert.match(invalid.headers.get('www-authenticate') ?? '', /error="invalid_token"/)
    const cookie = await signIn()
    assert.equal((await rpc({ Cookie: cookie })).status, 401)
    assert.equal((await rpc({ Cookie: cookie, Authorization: 'Bearer wt_not-a-key' })).status, 401)
  })

  test('refuses browser origins unless configured, before method handling', async () => {
    const key = { Authorization: `Bearer ${writeKey.key}` }
    assert.equal((await rpc({ ...key, Origin: 'http://wealth.test' })).status, 403)
    assert.equal((await rpc({ ...key, Origin: 'https://evil.example' }, 'GET')).status, 403)
    assert.equal((await rpc({ Origin: 'https://evil.example' })).status, 403)
    process.env.MCP_ALLOWED_ORIGINS = 'https://inspector.example, http://localhost:6274'
    try {
      const allowed = await rpc({ ...key, Origin: 'https://inspector.example' })
      assert.equal(allowed.status, 200)
      assert.match(await allowed.text(), /"record_balances"/)
      assert.equal(allowed.headers.get('access-control-allow-origin'), 'https://inspector.example')
      assert.match(allowed.headers.get('access-control-expose-headers') ?? '', /Mcp-Session-Id/)
      assert.equal((await rpc({ ...key, Origin: 'http://localhost:6274' })).status, 200)
      assert.equal((await rpc({ ...key, Origin: 'https://inspector.example.evil' })).status, 403)
      const preflight = await app.request(`${BASE}/mcp`, { method: 'OPTIONS', headers: {
        Origin: 'http://localhost:6274', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization, content-type, mcp-protocol-version',
      } })
      assert.equal(preflight.status, 204)
      assert.equal(preflight.headers.get('access-control-allow-origin'), 'http://localhost:6274')
      assert.match(preflight.headers.get('access-control-allow-methods') ?? '', /POST/)
      assert.match(preflight.headers.get('access-control-allow-headers') ?? '', /authorization/)
      assert.equal((await app.request(`${BASE}/mcp`, { method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' } })).status, 403)
      const unauthenticated = await rpc({ Origin: 'http://localhost:6274' })
      assert.equal(unauthenticated.status, 401)
      assert.equal(unauthenticated.headers.get('access-control-allow-origin'), 'http://localhost:6274')
    } finally {
      delete process.env.MCP_ALLOWED_ORIGINS
    }
  })

  test('answers GET and DELETE with 405 and serves discovery misses as JSON', async () => {
    const key = { Authorization: `Bearer ${writeKey.key}` }
    assert.equal((await rpc(key, 'GET')).status, 405)
    assert.equal((await rpc(key, 'DELETE')).status, 405)
    for (const path of ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp', '/.well-known/oauth-authorization-server', '/.well-known/openid-configuration']) {
      const res = await app.request(`${BASE}${path}`)
      assert.equal(res.status, 404, path)
      assert.deepEqual(await res.json(), { error: 'Not found' })
    }
    assert.equal((await app.request(`${BASE}/.well-known/security.txt`)).status, 302)
  })

  test('rejects malformed JSON and oversized streamed bodies', async () => {
    const key = { Authorization: `Bearer ${writeKey.key}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }
    const malformed = await app.request(`${BASE}/mcp`, { method: 'POST', headers: key, body: '{"jsonrpc":' })
    assert.ok(malformed.status >= 400 && malformed.status < 500, String(malformed.status))
    const chunk = new Uint8Array(1024 * 1024).fill(32)
    let sent = 0
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent++ < 5) controller.enqueue(chunk)
        else controller.close()
      },
    })
    const oversized = await app.request(`${BASE}/mcp`, { method: 'POST', headers: key, body, duplex: 'half' } as RequestInit)
    assert.equal(oversized.status, 413)
  })

  test('lists tools by key scope across protocol versions', async () => {
    for (const mode of ['legacy', 'auto', { pin: '2026-07-28' }] as VersionNegotiationMode[]) {
      const write = await connect(writeKey.key, mode)
      assert.deepEqual((await write.listTools()).tools.map(tool => tool.name).sort(), [...READ_TOOLS, ...WRITE_TOOLS].sort(), JSON.stringify(mode))
      const read = await connect(readKey.key, mode)
      assert.deepEqual((await read.listTools()).tools.map(tool => tool.name).sort(), READ_TOOLS, JSON.stringify(mode))
    }
    const write = await connect(writeKey.key)
    const tools = (await write.listTools()).tools
    for (const tool of tools) {
      assert.equal(tool.annotations?.openWorldHint, false, tool.name)
      assert.equal(tool.annotations?.readOnlyHint, READ_TOOLS.includes(tool.name), tool.name)
    }
    assert.match(write.getInstructions() ?? '', /integer euro cents/)
    assert.match(write.getInstructions() ?? '', /record_balances/)
    const read = await connect(readKey.key)
    assert.match(read.getInstructions() ?? '', /read-only/)
    assert.doesNotMatch(read.getInstructions() ?? '', /record_balances/)
  })

  test('each permission group adds only its own tools', async () => {
    assert.deepEqual(Object.values(GROUP_TOOLS).flat().sort(), WRITE_TOOLS)
    for (const [group, tools] of Object.entries(GROUP_TOOLS)) {
      const key = (await credentials.createApiKey(`agent-${group}`, [group as 'balances']))!
      const client = await connect(key.key)
      assert.deepEqual((await client.listTools()).tools.map(tool => tool.name).sort(), [...READ_TOOLS, ...tools].sort(), group)
      const text = client.getInstructions() ?? ''
      assert.match(text, /^This connection can change .+ only\. Ask the owner for more access to change /m, group)
      const listed = (await client.listTools()).tools
      for (const other of WRITE_TOOLS.filter(name => !tools.includes(name))) {
        assert.doesNotMatch(text, new RegExp(`\\b${other}\\b`), `${group}: ${other}`)
        for (const tool of listed) assert.doesNotMatch(`${tool.description} ${JSON.stringify(tool.inputSchema)}`, new RegExp(`\\b${other}\\b`), `${group}: ${tool.name} names ${other}`)
      }
    }
    for (const tool of (await (await connect(readKey.key)).listTools()).tools) {
      for (const other of WRITE_TOOLS) assert.doesNotMatch(`${tool.description} ${JSON.stringify(tool.inputSchema)}`, new RegExp(`\\b${other}\\b`), `read: ${tool.name} names ${other}`)
    }
    const setup = await connect((await credentials.createApiKey('agent-setup-only', ['setup']))!.key)
    const createAsset = (await setup.listTools()).tools.find(tool => tool.name === 'create_asset')
    assert.doesNotMatch(createAsset?.description ?? '', /record_balances/)
    const full = await connect((await credentials.createApiKey('agent-all-groups', ['balances', 'setup', 'budget', 'review', 'planning']))!.key)
    assert.deepEqual(credentials.summarizeApiKey((await credentials.loadCredentials())!.api_keys.find(item => item.name === 'agent-all-groups')!).access, 'custom')
    assert.deepEqual((await full.listTools()).tools.map(tool => tool.name).sort(), [...READ_TOOLS, ...WRITE_TOOLS].sort())
    assert.equal(full.getInstructions(), (await connect(writeKey.key)).getInstructions())
    assert.match(full.getInstructions() ?? '', /copy_budget_month, clear_budget_month, edit_review and save_planning_scenario need the revision/)
    assert.doesNotMatch(full.getInstructions() ?? '', / only\. Ask the owner/)
  })

  test('a read and balances key records balances but cannot change the budget', async () => {
    const client = await connect(balancesKey.key)
    assert.deepEqual((await client.listTools()).tools.map(tool => tool.name).sort(), [...READ_TOOLS, ...GROUP_TOOLS.balances].sort())
    assert.match(client.getInstructions() ?? '', /This connection can change balances only\./)
    assert.match(client.getInstructions() ?? '', /then record_balances/)
    const before = await readFile(DATA_FILE, 'utf8')
    assert.ok(await refused(call(client, 'update_budget_month', { month: '2026-11', costs: [{ id: 'rent', amount_cents: 1 }] })))

    const headers = { Authorization: `Bearer ${balancesKey.key}`, 'Content-Type': 'application/json' }
    const budget = await app.request(`${BASE}/api/v1/budget/months/2026-11`, { method: 'PATCH', headers, body: JSON.stringify({ costs: [{ id: 'rent', amount_cents: 1 }] }) })
    assert.equal(budget.status, 403)
    assert.deepEqual(await budget.json(), { error: 'This API key does not have the Budget permission', required: ['budget'] })
    assert.equal(await readFile(DATA_FILE, 'utf8'), before)
    const balance = await app.request(`${BASE}/api/v1/data-points/p-1`, { method: 'PATCH', headers, body: JSON.stringify({ year_month: '2026-10', value: 1000 }) })
    assert.equal(balance.status, 200)
    assert.equal((await balance.json() as { value: number }).value, 1000)
    const person = await app.request(`${BASE}/api/v1/persons`, { method: 'POST', headers, body: JSON.stringify({ name: 'Carol' }) })
    assert.equal(person.status, 403)
    assert.deepEqual((await person.json() as { required: string[] }).required, ['setup'])
  })

  test('a setup key without Balances cannot delete an asset\'s balances', async () => {
    const key = (await credentials.createApiKey('agent-setup-delete', ['setup']))!
    const client = await connect(key.key)
    const tool = (await client.listTools()).tools.find(item => item.name === 'delete_asset')!
    assert.deepEqual(Object.keys(tool.inputSchema.properties ?? {}), ['id'])
    assert.match(tool.description ?? '', /needs the Balances permission/)
    const before = [await readFile(DATA_FILE, 'utf8'), await readFile(DATA_POINTS_FILE, 'utf8')]
    assert.ok(await refused(call(client, 'delete_asset', { id: 'index-fund', delete_balances: true })))
    assert.match(errorText(await call(client, 'delete_asset', { id: 'index-fund' })), /needs the Balances permission/)
    const forced = await app.request(`${BASE}/api/v1/assets/index-fund?force=true`, { method: 'DELETE', headers: { Authorization: `Bearer ${key.key}` } })
    assert.equal(forced.status, 403)
    assert.deepEqual(await forced.json(), { error: 'This API key does not have the Balances permission', required: ['balances'] })
    for (const search of ['?x=1&force=true', '?%66orce=true', '?force=%74rue', '?force=false&force=true', '?force=true&force=false', '?a#&force=true']) {
      const res = await app.request(`${BASE}/api/v1/assets/index-fund${search}`, { method: 'DELETE', headers: { Authorization: `Bearer ${key.key}` } })
      assert.ok([400, 403, 409].includes(res.status), `${search}: ${res.status}`)
    }
    assert.deepEqual([await readFile(DATA_FILE, 'utf8'), await readFile(DATA_POINTS_FILE, 'utf8')], before)
    const both = await connect((await credentials.createApiKey('agent-setup-balances-delete', ['setup', 'balances']))!.key)
    const full = (await both.listTools()).tools.find(item => item.name === 'delete_asset')!
    assert.deepEqual(Object.keys(full.inputSchema.properties ?? {}).sort(), ['delete_balances', 'id'])
  })

  test('a read key cannot call write tools', async () => {
    const read = await connect(readKey.key)
    const before = await readFile(DATA_POINTS_FILE, 'utf8')
    assert.ok(await refused(call(read, 'record_balances', { items: [{ asset_id: 'savings', month: '2026-11', value: 1 }] })))
    assert.equal(await readFile(DATA_POINTS_FILE, 'utf8'), before)
    const forbidden = await app.request(`${BASE}/api/v1/data-points/batch`, {
      method: 'POST', headers: { Authorization: `Bearer ${readKey.key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: [{ asset_id: 'savings', year_month: '2026-11', value: 1 }] }),
    })
    assert.equal(forbidden.status, 403)
  })

  test('a revoked key stops working immediately', async () => {
    const temporary = (await credentials.createApiKey('temporary', 'read'))!
    const client = await connect(temporary.key, 'legacy')
    data(await call(client, 'get_overview'))
    assert.equal(await credentials.revokeApiKey(temporary.apiKey.id), true)
    assert.ok(await refused(call(client, 'get_overview')))
  })
})

describe('MCP read tools', () => {
  test('overview, assets, checklist and balances describe the household', async () => {
    const client = await connect(readKey.key)
    const overview = data<{ persons: unknown[]; categories: { id: string; type: string }[]; assets: { total: number }; balance_records: number; net_worth: { currency: string; total: number; liabilities: number; period_start_month: string }; this_month_balances: Record<string, number>; this_month_budget_cents: { costs_cents: number } }>(await call(client, 'get_overview'))
    assert.equal(overview.persons.length, 2)
    assert.equal(overview.assets.total, 4)
    assert.equal(overview.balance_records, 5)
    assert.equal(overview.net_worth.total, 1100 + 300 - 5000)
    assert.equal(overview.net_worth.liabilities, -5000)
    assert.equal(overview.net_worth.currency, 'EUR')
    assert.equal(overview.net_worth.period_start_month, [shiftMonth(NOW, -11), '2026-10'].sort().at(-1))
    const { recorded, carried, missing, total } = overview.this_month_balances
    assert.deepEqual(Object.keys(overview.this_month_balances), ['recorded', 'carried', 'missing', 'total'])
    assert.equal(recorded + carried + missing, total)
    assert.equal(overview.this_month_budget_cents.costs_cents, 120000)

    const assets = data<{ assets: { id: string; latest_balance: { value: number } | null }[] }>(await call(client, 'list_assets', { person_id: 'alice' }))
    assert.deepEqual(assets.assets.map(asset => asset.id).sort(), ['alice-salary', 'index-fund'])
    assert.equal(assets.assets.find(asset => asset.id === 'index-fund')?.latest_balance?.value, 1100)

    const checklist = data<{ rows: { asset_id: string; status: string }[] }>(await call(client, 'get_balance_checklist', { month: '2026-11' }))
    const status = Object.fromEntries(checklist.rows.map(item => [item.asset_id, item.status]))
    assert.deepEqual(status, { 'index-fund': 'recorded', savings: 'carried', 'home-loan': 'recorded' })

    const december = data<{ rows: { asset_id: string; status: string }[] }>(await call(client, 'get_balance_checklist', { month: '2026-12' }))
    assert.deepEqual(december.rows.map(item => item.status), ['carried', 'carried', 'carried'])

    const balances = data<{ total: number; items: { id: string; month: string }[] }>(await call(client, 'list_balances', { asset_id: 'index-fund', limit: 1 }))
    assert.equal(balances.total, 2)
    assert.deepEqual(balances.items.map(item => [item.id, item.month]), [['p-2', '2026-11']])
  })

  test('history, projection, budget and planning reads match REST', async () => {
    const client = await connect(readKey.key, { pin: '2026-07-28' })
    const headers = { Authorization: `Bearer ${readKey.key}` }
    const rest = await (await app.request(`${BASE}/api/v1/summary?range=1y`, { headers })).json() as { totals: number[]; months: string[] }
    const history = data<{ totals: number[]; months: string[]; categories?: unknown }>(await call(client, 'get_financial_history'))
    assert.deepEqual(history.totals, rest.totals)
    assert.deepEqual(history.months, rest.months)
    assert.equal(history.categories, undefined)
    const detailed = data<{ categories: { color?: string }[]; assets: unknown[] }>(await call(client, 'get_financial_history', { detail: 'assets' }))
    assert.ok(detailed.categories.length > 0 && detailed.categories.every(row => row.color === undefined))
    assert.equal(detailed.assets.length, 3)
    for (const [tool, args] of [['get_financial_history', { detail: 'assets' }], ['list_assets', {}], ['get_balance_checklist', { month: '2026-11' }], ['list_balances', {}], ['get_projection', {}]] as const) {
      assert.ok(!JSON.stringify(data(await call(client, tool, args))).includes('icon_color'), tool)
    }
    const income = data<Record<string, unknown> & { totals: number[] }>(await call(client, 'get_financial_history', { view: 'income', range: 'max' }))
    assert.ok(income.totals.includes(4000))
    assert.equal(income.period_total, income.totals.reduce((sum, value) => sum + value, 0))
    for (const field of ['current_total', 'gross_assets', 'total_liabilities', 'change_vs_previous_month', 'change_over_period']) assert.equal(income[field], undefined)

    const projection = data<{ months: string[]; totals: number[]; baseline: { month: string; total: number; last_recorded_month: string } }>(await call(client, 'get_projection', { years: 3 }))
    assert.equal(projection.months.length, 3)
    assert.equal(projection.totals.length, 3)
    assert.deepEqual(projection.baseline, { month: NOW, total: 1100 + 300 - 5000, last_recorded_month: '2026-11' })
    assert.deepEqual(Object.keys(projection), ['scenario', 'as_of', 'method', 'baseline', 'months', 'totals', 'categories'])

    const budget = data<{ income: { asset_id: string }[]; costs: { id: string }[]; totals: { left_cents: number } }>(await call(client, 'get_budget_month', { month: '2026-11' }))
    assert.deepEqual([budget.income[0].asset_id, budget.costs[0].id, budget.totals.left_cents], ['alice-salary', 'rent', 280000])
    const restBudget = await (await app.request(`${BASE}/api/v1/budget/months/2026-11`, { headers })).json()
    assert.deepEqual(budget, restBudget)
    const plan = data<{ budget: { months: Record<string, unknown>; pockets: { id: string }[]; movements: unknown[] } }>(await call(client, 'get_budget_plan', { from: '2026-12', to: '2026-12' }))
    assert.deepEqual([Object.keys(plan.budget.months), plan.budget.pockets.map(pocket => pocket.id), plan.budget.movements], [['2026-12'], ['holiday'], []])

    const review = data<{ revision: string; unresolved_occurrences: number; sources?: unknown }>(await call(client, 'get_month_review', { month: '2026-11' }))
    assert.equal(review.unresolved_occurrences, 2)
    assert.equal(review.sources, undefined)
    assert.deepEqual(data(await call(client, 'find_review_sources', { text: 'anything' })), { total: 0, items: [] })

    const scenario = data<{ plan: Record<string, unknown>; revision: string }>(await call(client, 'get_planning_scenario'))
    assert.ok(scenario.plan && scenario.revision)
    const preview = data<{ years: { month: string; expected_flow_cents: number }[] }>(await call(client, 'preview_planning_scenario'))
    assert.ok(preview.years.length > 0)
    assert.ok(preview.years.every(row => row.month.endsWith('-12') || row === preview.years[preview.years.length - 1]))
    const first = data<{ months: { month: string }[]; next_from: string | null }>(await call(client, 'preview_planning_scenario', { plan: { ...scenario.plan, years: 3 }, granularity: 'month' }))
    assert.equal(first.months.length, 24)
    assert.ok(first.next_from)
    const second = data<{ months: { month: string }[]; next_from: string | null }>(await call(client, 'preview_planning_scenario', { plan: { ...scenario.plan, years: 3 }, granularity: 'month', from: first.next_from }))
    assert.equal(second.months[0].month, first.next_from)
    assert.ok(second.months.every(row => row.month > first.months.at(-1)!.month))
    assert.equal(second.next_from, null)
  })

  test('validation errors come back as tool errors', async () => {
    const client = await connect(readKey.key)
    assert.match(errorText(await call(client, 'get_budget_month', { month: '2026-13' })), /validation/i)
    assert.match(errorText(await call(client, 'list_balances', { limit: 201 })), /validation/i)
  })
})

describe('MCP write tools', () => {
  test('records balances with partial failures and attributes the audit entry', async () => {
    const client = await connect(writeKey.key, 'legacy')
    const outcome = data<{ status: string; created: number; updated: number; saved: { asset_id: string; month: string; id: string }[]; failures: { asset_id: string; month: string }[] }>(await call(client, 'record_balances', { items: [
      { asset_id: 'savings', month: '2026-11', value: 350 },
      { asset_id: 'index-fund', month: '2026-11', value: 1150, notes: 'statement' },
      { asset_id: 'home-loan', month: '2026-12', value: 10 },
    ] }))
    assert.deepEqual([outcome.status, outcome.created, outcome.updated], ['partial', 1, 1])
    assert.deepEqual(outcome.failures.map(row => [row.asset_id, row.month]), [['home-loan', '2026-12']])
    const points = await storage.readDataPoints()
    assert.deepEqual(outcome.saved, ['savings', 'index-fund'].map(assetId => ({
      asset_id: assetId, month: '2026-11', id: points.find(point => point.asset_id === assetId && point.year_month === '2026-11')!.id,
    })))
    const csv = await readFile(DATA_POINTS_FILE, 'utf8')
    assert.match(csv, /savings,2026-11,350/)
    assert.match(csv, /index-fund,2026-11,1150,statement/)
    assert.doesNotMatch(csv, /home-loan,2026-12/)
    const entry = (await auditEntries()).filter(row => row.action === 'datapoint.batch').at(-1)
    assert.deepEqual(entry?.actor, { via: 'mcp', api_key_id: writeKey.apiKey.id, api_key_name: 'agent-write' })
    const failed = await call(client, 'record_balances', { items: [{ asset_id: 'missing-asset', month: '2026-11', value: 1 }] })
    assert.equal(failed.isError, true)
    assert.match(errorText(await call(client, 'record_balances', { items: [
      { asset_id: 'savings', month: '2026-11', value: 1 }, { asset_id: 'savings', month: '2026-11', value: 2 },
    ] })), /Duplicate/)
    const stored = (await credentials.loadCredentials())!.api_keys.find(key => key.id === writeKey.apiKey.id)
    assert.ok(stored?.last_used_at)
  })

  test('updates and deletes single balances', async () => {
    const client = await connect(writeKey.key)
    const updated = data<{ balance: { value: number; year_month: string; notes?: string } }>(await call(client, 'update_balance', { id: 'p-3', month: '2026-10', value: 320 }))
    assert.deepEqual([updated.balance.value, updated.balance.year_month], [320, '2026-10'])
    assert.match(errorText(await call(client, 'update_balance', { id: 'p-3', month: '2026-11', value: 1 })), /already exists/)
    assert.match(errorText(await call(client, 'update_balance', { id: 'p-4', month: '2026-11', value: 5 })), /zero or negative/)
    assert.equal(errorText(await call(client, 'delete_balance', { id: 'nope' })), 'Balance not found. Find its id with list_balances.')
    const legacyId = 'legacy,"1'
    await storage.mutateDataPoints(points => [...points, { id: legacyId, asset_id: 'savings', year_month: '2026-08', value: 7, created_at: '2026-08-01T00:00:00Z', updated_at: '2026-08-01T00:00:00Z' }])
    const legacy = data<{ items: { id: string }[] }>(await call(client, 'list_balances', { asset_id: 'savings', from: '2026-08', to: '2026-08' }))
    assert.deepEqual(legacy.items.map(item => item.id), [legacyId])
    assert.equal(data<{ balance: { value: number } }>(await call(client, 'update_balance', { id: legacyId, month: '2026-08', value: 8 })).balance.value, 8)
    assert.deepEqual(data(await call(client, 'delete_balance', { id: legacyId })), { deleted: legacyId })
    assert.equal(errorText(await call(client, 'update_balance', { id: 'nope', month: '2026-11', value: 1 })), 'Balance not found. Find its id with list_balances.')
    for (const dots of ['.', '..']) assert.equal(errorText(await call(client, 'delete_balance', { id: dots })), 'Balance not found. Find its id with list_balances.')
  })

  test('partial asset and category updates keep other fields and survive interleaved REST edits', async () => {
    const client = await connect(writeKey.key)
    const headers = { Authorization: `Bearer ${writeKey.key}`, 'Content-Type': 'application/json' }
    const [mcp, rest] = await Promise.all([
      call(client, 'update_asset', { id: 'index-fund', name: 'World Index Fund', show_from: null }),
      app.request(`${BASE}/api/v1/assets/index-fund`, { method: 'PATCH', headers, body: JSON.stringify({ projected_yearly_growth: 0.06 }) }),
    ])
    data(mcp)
    assert.equal(rest.status, 200)
    const asset = (await storage.readDb()).assets.find(row => row.id === 'index-fund')!
    assert.equal(asset.name, 'World Index Fund')
    assert.equal(asset.projected_yearly_growth, 0.06)
    assert.equal(asset.notes, 'broker')
    assert.equal(asset.show_from, undefined)
    assert.equal(asset.created_at, '2026-01-01T00:00:00Z')
    assert.equal(data<{ asset: { notes: string | null } }>(await call(client, 'update_asset', { id: 'index-fund', notes: null })).asset.notes, null)
    const cleared = (await storage.readDb()).assets.find(row => row.id === 'index-fund')!
    assert.equal(cleared.notes, undefined)
    assert.equal(cleared.name, 'World Index Fund')
    assert.match(errorText(await call(client, 'update_asset', { id: 'index-fund', person_id: 'nobody' })), /Person not found/)
    assert.match(errorText(await call(client, 'update_asset', { id: 'index-fund', expected_end: '2040-01' })), /Only a debt/)
    for (const expected_end of ['2040-01', null]) {
      data(await call(client, 'update_asset', { id: 'home-loan', expected_end }))
      const { assets } = data<{ assets: { id: string; expected_end: string | null }[] }>(await call(client, 'list_assets'))
      assert.equal(assets.find(row => row.id === 'home-loan')?.expected_end, expected_end)
    }
    assert.match(errorText(await call(client, 'update_asset', { id: 'index-fund', show_from: '2026-11', show_until: '2026-10' })), /show_from/)

    const category = data<{ category: { name: string; color: string; projected_yearly_growth: number } }>(await call(client, 'update_category', { id: 'cash', projected_yearly_growth: 0.03 }))
    assert.deepEqual([category.category.name, category.category.color, category.category.projected_yearly_growth], ['Cash', '#22c55e', 0.03])
    assert.match(errorText(await call(client, 'update_category', { id: 'mortgage', projected_yearly_growth: 0.1 })), /Liability growth/)
  })

  test('creates and deletes people, categories and assets with guarded deletes', async () => {
    const client = await connect(writeKey.key)
    data(await call(client, 'create_person', { name: 'Carol' }))
    data(await call(client, 'rename_person', { id: 'carol', name: 'Caroline' }))
    data(await call(client, 'create_category', { name: 'Crypto', type: 'asset', projected_yearly_growth: 0.1 }))
    const created = data<{ asset: { id: string; projected_yearly_growth: null } }>(await call(client, 'create_asset', { name: 'Cold Wallet', category_id: 'crypto', person_id: 'carol' }))
    assert.deepEqual(created.asset.id, 'cold-wallet')
    data(await call(client, 'record_balances', { items: [{ asset_id: 'cold-wallet', month: '2026-11', value: 50 }] }))

    assert.match(errorText(await call(client, 'delete_person', { id: 'carol' })), /owns 1 asset.*reassign_to/)
    assert.match(errorText(await call(client, 'delete_category', { id: 'crypto' })), /1 item.*reassign_to/)
    assert.match(errorText(await call(client, 'delete_asset', { id: 'cold-wallet' })), /1 recorded balance.*delete_balances/)
    data(await call(client, 'delete_asset', { id: 'cold-wallet', delete_balances: true }))
    data(await call(client, 'delete_category', { id: 'crypto' }))
    data(await call(client, 'delete_person', { id: 'carol' }))
    const db = await storage.readDb()
    assert.ok(!db.persons.some(row => row.id === 'carol'))
    assert.ok(!(await readFile(DATA_POINTS_FILE, 'utf8')).includes('cold-wallet'))
  })

  test('fills, copies and clears budget months with revision checks', async () => {
    type Month = { revision: string; filled: boolean; copied_from?: string; totals: Record<string, number>; costs: { id: string; name: string; category: string; amount_cents: number }[]; income: { asset_id: string; amount_cents: number }[]; ledger: { note: string }[] }
    const client = await connect(writeKey.key)
    const march = data<Month>(await call(client, 'update_budget_month', { month: '2026-03',
      income: [{ asset_id: 'alice-salary', amount_cents: 390000, day: 25 }],
      costs: [{ id: 'rent', name: 'Rent', category: 'housing', amount_cents: 110000, day: 1 }, { name: 'Tram pass', category: 'Housing', amount_cents: 4900 }],
      pockets: [{ pocket_id: 'holiday', amount_cents: 20000 }],
      wealth: [{ asset_id: 'home-loan', amount_cents: 60000, day: 5 }],
    }))
    assert.deepEqual(march.costs.map(row => [row.name, row.category]), [['Rent', 'Housing'], ['Tram pass', 'Housing']])
    assert.equal(march.totals.left_cents, 390000 - 110000 - 4900 - 20000 - 60000)
    assert.ok((await storage.readDataPoints()).some(point => point.asset_id === 'alice-salary' && point.year_month === '2026-03' && point.value === 3900))

    const changed = data<Month>(await call(client, 'update_budget_month', { month: '2026-03', revision: march.revision, costs: [{ id: 'rent', amount_cents: 115000 }] }))
    assert.deepEqual(changed.costs.map(row => row.amount_cents), [115000, 4900])
    const noted = data<Month>(await call(client, 'update_budget_month', { month: '2026-03',
      costs: [{ id: 'rent', note: ' With parking ' }], pockets: [{ pocket_id: 'holiday', day: 12, note: 'For June' }], wealth: [{ asset_id: 'home-loan', note: 'Extra' }],
      income: [{ asset_id: 'alice-salary', amount_cents: 390000, note: 'With bonus' }] }))
    assert.deepEqual(noted.ledger.map(row => row.note).filter(Boolean).sort(), ['Extra', 'For June', 'With bonus', 'With parking'])
    assert.match(errorText(await call(client, 'update_budget_month', { month: '2026-03', revision: march.revision, costs: [{ id: 'rent', amount_cents: 1 }] })), /changed since you read it/)
    assert.match(errorText(await call(client, 'copy_budget_month', { month: '2026-04', from: '2026-03', revision: march.revision })), /changed since you read it/)
    assert.match(errorText(await call(client, 'update_budget_month', { month: '2026-03', costs: [{ amount_cents: 100 }] })), /Enter a name, a category and an amount/)
    assert.match(errorText(await call(client, 'update_budget_month', { month: '2026-03', costs: [{ name: 'Bus', category: 'Transport', amount_cents: 100 }] })), /There is no cost category "Transport"/)

    const april = data<Month>(await call(client, 'copy_budget_month', { month: '2026-04', from: '2026-03', revision: noted.revision }))
    assert.ok(april.ledger.every(row => row.note === ''))
    assert.equal(april.copied_from, '2026-03')
    assert.deepEqual(april.income.map(row => [row.asset_id, row.amount_cents]), [['alice-salary', 390000]])
    assert.deepEqual(april.totals, changed.totals)
    const cleared = data<Month>(await call(client, 'clear_budget_month', { month: '2026-04', revision: april.revision }))
    assert.deepEqual([cleared.filled, cleared.totals.costs_cents, cleared.totals.income_cents], [false, 0, 390000])
    const actions = (await auditEntries()).filter(row => String(row.action).startsWith('budget.'))
    assert.deepEqual(actions.slice(-2).map(row => [row.action, (row.actor as { via: string }).via]), [['budget.copy', 'mcp'], ['budget.clear', 'mcp']])
  })

  test('a key with the budget permission plans, copies and stops a repeating bill', async () => {
    type Month = { revision: string; costs: { id: string; every?: number; pocket?: string }[]; later: { costs: { id: string; next: string }[] }; expected?: { costs: { id: string; every?: number; amount_cents: number }[] }; skipped?: { id: string }[]; pockets: { id: string; amount_cents: number; needed_cents?: number }[] }
    const repeat = { every: 3, first: '2026-07' }
    const refusedKey = await app.request(`${BASE}/api/v1/budget/months/2026-05`, { method: 'PATCH',
      headers: { Authorization: `Bearer ${balancesKey.key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ costs: [{ id: 'rent', repeat }] }) })
    assert.equal(refusedKey.status, 403)

    const client = await connect((await credentials.createApiKey('agent-budget', ['budget']))!.key)
    const plan = { month: '2026-05', costs: [
      { id: 'garage', name: 'Garage', category: 'housing', amount_cents: 6000 }, { id: 'fee', name: 'Broadcast fee', category: 'housing', amount_cents: 5508, pocket: 'Bills', repeat, share_cents: 1836 },
    ] }
    assert.match(errorText(await call(client, 'update_budget_month', plan)), /There is no pocket "Bills"/)
    data(await call(client, 'save_pocket', { name: 'Bills' }))
    const may = data<Month>(await call(client, 'update_budget_month', plan))
    assert.deepEqual([may.costs.map(row => row.id), may.later.costs.map(row => [row.id, row.next]), may.pockets.filter(row => row.id === 'bills').map(row => [row.amount_cents, row.needed_cents])], [['garage'], [['fee', '2026-07']], [[1836, 1836]]])
    const next = shiftMonth([NOW, '2026-12'].sort().at(-1)!, 1)
    const july = data<Month>(await call(client, 'copy_budget_month', { month: '2026-07', from: '2026-05', revision: may.revision }))
    assert.deepEqual(july.costs.map(row => [row.id, row.every, row.pocket]), [['garage', undefined, undefined], ['fee', 3, 'Bills']])
    const expected = data<Month>(await call(client, 'get_budget_month', { month: next })).expected!
    assert.deepEqual(expected.costs.filter(row => row.every).map(row => row.id), (Number(next.slice(5)) - 7) % 3 ? [] : ['fee'])
    const without = data<Month>(await call(client, 'update_budget_month', { month: '2026-07', costs: [{ id: 'garage', skip: true }] }))
    assert.deepEqual([without.costs.map(row => row.id), without.skipped?.map(row => row.id)], [['fee'], ['garage']])
    assert.deepEqual(data<Month>(await call(client, 'update_budget_month', { month: '2026-07', costs: [{ id: 'garage', skip: false }] })).costs.map(row => row.id), ['fee', 'garage'])
    const dearer = data<Month>(await call(client, 'update_budget_month', { month: next, costs: [{ id: 'rent', amount_cents: 7000, later: true }] }))
    assert.deepEqual(dearer.expected?.costs.filter(row => row.id === 'rent').map(row => row.amount_cents), [7000])
    const { budget } = data<{ budget: { changes?: { id: string }[]; repeats?: { costs: { id: string; first: string }[] } } }>(await call(client, 'get_budget_plan', { from: '2026-05', to: '2026-05' }))
    assert.deepEqual([budget.repeats?.costs.map(row => [row.id, row.first]), budget.changes], [[['fee', '2026-07']], [{ id: 'rent', from: next, amount_cents: 7000 }]])
    assert.match(errorText(await call(client, 'update_budget_month', { month: '2026-05', costs: [{ id: 'garage', repeat: { every: 3, first: '2026-08' } }] })), /Choose the next due month from 2026-05 to 2026-07/)

    const stopped = data<Month>(await call(client, 'update_budget_month', { month: '2026-05', costs: [{ id: 'fee', amount_cents: null, later: true }] }))
    assert.deepEqual(stopped.later.costs, [])
    assert.deepEqual((await storage.readDb()).budget!.months['2026-07'].costs.map(row => row.id), ['garage'])
    for (const month of ['2026-05', '2026-07']) data(await call(client, 'clear_budget_month', { month, revision: data<Month>(await call(client, 'get_budget_month', { month })).revision }))
    data(await call(client, 'delete_pocket', { id: 'bills' }))
  })

  test('saves pockets and money moves', async () => {
    const client = await connect(writeKey.key)
    const pocket = data<{ pocket: { id: string; kept_in?: string } }>(await call(client, 'save_pocket', { name: 'Rainy day', kept_in: 'Savings account', starting: { date: '2026-03-01', amount_cents: 50000 } })).pocket
    assert.deepEqual(pocket, { id: 'rainy-day', name: 'Rainy day', kept_in: 'Savings account' })
    const move = data<{ move: { id: string; note: string } }>(await call(client, 'add_money_move', {
      date: '2026-03-10', from: { kind: 'pocket', id: 'rainy-day' }, to: { kind: 'spent', category_id: 'housing' }, amount_cents: 20000, note: 'New boiler valve',
    })).move
    const balance = async () => data<{ pockets: { id: string; balance_cents: number }[] }>(await call(client, 'get_budget_month', { month: '2026-03' })).pockets.find(row => row.id === 'rainy-day')?.balance_cents
    assert.equal(await balance(), 30000)
    data(await call(client, 'update_money_move', { id: move.id, date: '2026-03-10', from: { kind: 'pocket', id: 'rainy-day' }, to: { kind: 'available' }, amount_cents: 50000 }))
    assert.equal(await balance(), 0)
    assert.match(errorText(await call(client, 'add_money_move', { date: '2026-03-10', from: { kind: 'available' }, to: { kind: 'available' }, amount_cents: 1 })), /two different places/)
    assert.ok(await refused(call(client, 'add_money_move', { date: '2026-03-10', from: { kind: 'wealth' }, to: { kind: 'available' }, amount_cents: 1 })))
    const invested = data<{ move: { id: string; to: unknown } }>(await call(client, 'add_money_move', { date: '2026-03-10', from: { kind: 'existing' }, to: { kind: 'wealth' }, amount_cents: 1 })).move
    assert.deepEqual(invested.to, { kind: 'wealth' })
    data(await call(client, 'delete_money_move', { id: invested.id }))
    assert.match(errorText(await call(client, 'update_money_move', { id: 'nope', date: '2026-03-10', from: { kind: 'existing' }, to: { kind: 'available' }, amount_cents: 1 })), /Move not found/)
    assert.match(errorText(await call(client, 'delete_pocket', { id: 'rainy-day' })), /Archive this pocket instead/)
    assert.match(errorText(await call(client, 'save_pocket', { id: 'rainy-day', starting: { date: '2026-03-01', amount_cents: 1 } })), /only for a new pocket/)
    assert.equal(data<{ pocket: { archived?: boolean } }>(await call(client, 'save_pocket', { id: 'rainy-day', archived: true })).pocket.archived, true)
    assert.match(errorText(await call(client, 'delete_money_move', { id: move.id })), /Restore the pocket "Rainy day"/)
    data(await call(client, 'save_pocket', { id: 'rainy-day', archived: false, kept_in: null }))
    assert.deepEqual(data(await call(client, 'delete_money_move', { id: move.id })), { deleted: move.id })
    data(await call(client, 'save_pocket', { name: 'Unused' }))
    assert.deepEqual(data(await call(client, 'delete_pocket', { id: 'unused' })), { deleted: 'unused' })
    assert.deepEqual((await storage.readDb()).budget!.pockets.map(row => row.id), ['holiday', 'rainy-day'])
  })

  test('confirms a planned payment through edit_review', async () => {
    const client = await connect(writeKey.key)
    const review = data<{ revision: string; unresolved_occurrences: number }>(await call(client, 'get_month_review', { month: '2026-12' }))
    const confirmed = data<{ revision: string; applied: { kind: string } }>(await call(client, 'edit_review', { revision: review.revision, change: {
      kind: 'occurrence', occurrence_id: 'cost:rent:2026-12', plan_month: '2026-12', date: '2026-12-01', amount_cents: 120000,
    } }))
    assert.equal(confirmed.applied.kind, 'occurrence')
    const after = data<{ unresolved_occurrences: number }>(await call(client, 'get_month_review', { month: '2026-12' }))
    assert.equal(after.unresolved_occurrences, review.unresolved_occurrences - 1)
    assert.match(errorText(await call(client, 'edit_review', { revision: review.revision, change: {
      kind: 'item', id: 'late-fee', date: '2026-12-05', label: 'Late fee', category: 'Housing', bucket: 'fixed', amount_cents: 500,
    } })), /changed since you read it/)
  })

  test('saves the planning scenario with a revision', async () => {
    const client = await connect(writeKey.key)
    const scenario = data<{ revision: string; plan: Record<string, unknown> }>(await call(client, 'get_planning_scenario'))
    const saved = data<{ revision: string }>(await call(client, 'save_planning_scenario', { revision: scenario.revision, plan: scenario.plan }))
    assert.match(saved.revision, /^[0-9a-f]{64}$/)
    assert.match(errorText(await call(client, 'save_planning_scenario', { revision: scenario.revision, plan: { ...scenario.plan, years: 6 } })), /changed since you read it/)
  })

  test('rejects a batch that breaks a closing and shows unavailable projections as null', async () => {
    const client = await connect(writeKey.key)
    data(await call(client, 'create_asset', { name: 'Old Account', category_id: 'cash', person_id: 'bob' }))
    const unclosed = errorText(await call(client, 'update_asset', { id: 'old-account', closed_at: '2026-09' }))
    assert.equal(unclosed.split('Record an explicit zero balance').length, 2, unclosed)
    data(await call(client, 'record_balances', { items: [{ asset_id: 'old-account', month: '2026-09', value: 0 }] }))
    data(await call(client, 'update_asset', { id: 'old-account', closed_at: '2026-09' }))
    const before = await readFile(DATA_POINTS_FILE, 'utf8')
    const rejected = await call(client, 'record_balances', { items: [
      { asset_id: 'savings', month: '2026-07', value: 5 },
      { asset_id: 'old-account', month: '2026-09', value: 3 },
      { asset_id: 'old-account', month: '2026-10', value: 4 },
    ] })
    assert.equal(rejected.isError, true)
    const outcome = rejected.structuredContent as { status: string; saved: unknown[]; failures: { asset_id: string; month: string }[] }
    assert.equal(outcome.status, 'rejected')
    assert.deepEqual(outcome.saved, [])
    assert.deepEqual(outcome.failures.map(row => [row.asset_id, row.month]), [['old-account', '2026-09'], ['old-account', '2026-10']])
    assert.equal(await readFile(DATA_POINTS_FILE, 'utf8'), before)
    data(await call(client, 'delete_asset', { id: 'old-account', delete_balances: true }))

    data(await call(client, 'create_category', { name: 'Pension', type: 'asset', projected_yearly_growth: 0.05 }))
    data(await call(client, 'create_asset', { name: 'Future Pension', category_id: 'pension', person_id: 'alice' }))
    data(await call(client, 'record_balances', { items: [{ asset_id: 'future-pension', month: shiftMonth(NOW, 36), value: 9000 }] }))
    const projection = data<{ totals: (number | null)[]; categories: { category_id: string; values: (number | null)[] }[] }>(await call(client, 'get_projection', { years: 1 }))
    assert.ok(projection.totals.every(value => typeof value === 'number'))
    assert.deepEqual(projection.categories.find(row => row.category_id === 'pension')?.values, [null])
    data(await call(client, 'delete_asset', { id: 'future-pension', delete_balances: true }))
    data(await call(client, 'delete_category', { id: 'pension' }))
  })
})

describe('MCP rate limit', () => {
  test('limits tool calls per key without running the tool', async () => {
    const limited = buildApp(createRateLimiter(2))
    const client = await connect(writeKey.key, 'auto', limited)
    const other = await connect(readKey.key, 'auto', limited)
    data(await call(client, 'get_overview'))
    data(await call(client, 'get_overview'))
    const before = await readFile(DATA_POINTS_FILE, 'utf8')
    assert.match(errorText(await call(client, 'record_balances', { items: [{ asset_id: 'savings', month: '2026-09', value: 1 }] })), /Rate limit exceeded/)
    assert.equal(await readFile(DATA_POINTS_FILE, 'utf8'), before)
    data(await call(other, 'get_overview'))
  })

  test('fixed window resets after a minute', () => {
    let now = 0
    const limit = createRateLimiter(1, 60_000, () => now)
    assert.equal(limit('a'), 0)
    assert.equal(limit('a'), 60_000)
    now = 59_000
    assert.equal(limit('a'), 1_000)
    now = 60_000
    assert.equal(limit('a'), 0)
  })
})
