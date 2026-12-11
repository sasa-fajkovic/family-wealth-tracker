import { createRequire } from 'node:module'
import { Hono } from 'hono'
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server'
import { isApiKeyGroup, normalizeGroups } from '../auth/credentials.js'
import { isDiscoveryPath, MCP_PATH } from '../auth/index.js'
import { instructions, registerTools, type RateLimiter } from './tools.js'

const { version } = createRequire(import.meta.url)('../../package.json') as { version: string }
const DEFAULT_CALLS_PER_MINUTE = 120

export function createRateLimiter(limit: number, windowMs = 60_000, now: () => number = Date.now): RateLimiter {
  const windows = new Map<string, { start: number; count: number }>()
  return key => {
    const time = now()
    const window = windows.get(key)
    if (!window || time - window.start >= windowMs) {
      windows.set(key, { start: time, count: 1 })
      return 0
    }
    if (window.count >= limit) return window.start + windowMs - time
    window.count += 1
    return 0
  }
}

function callsPerMinute(): number {
  const configured = Number(process.env.MCP_TOOL_CALLS_PER_MINUTE)
  return Number.isInteger(configured) && configured > 0 ? configured : DEFAULT_CALLS_PER_MINUTE
}

export function mcpRoutes(limit: RateLimiter = createRateLimiter(callsPerMinute())) {
  const handler = createMcpHandler(({ authInfo }) => {
    const groups = normalizeGroups((authInfo?.scopes ?? []).filter(isApiKeyGroup))
    const server = new McpServer({ name: 'wealthtrack', title: 'WealthTrack', version }, { instructions: instructions(groups) })
    registerTools(server, { groups, keyId: authInfo?.clientId ?? '', limit })
    return server
  }, { onerror: error => console.error(`MCP request failed: ${error.message}`) })

  const routes = new Hono()
  routes.all(MCP_PATH, c => {
    const apiKey = c.get('apiKey')
    return handler.fetch(c.req.raw, { authInfo: { token: apiKey.id, clientId: apiKey.id, scopes: apiKey.groups } })
  })
  routes.all('/.well-known/*', (c, next) => isDiscoveryPath(c.req.path) ? c.json({ error: 'Not found' }, 404) : next())
  return routes
}
