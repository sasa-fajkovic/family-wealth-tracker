import { Hono, type Context } from 'hono'
import { compress } from 'hono/compress'
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { bootstrapDatabase } from './bootstrap.js'
import { pruneAuditLogs } from './audit/index.js'
import { authRoutes, requireAccess, sameOrigin } from './auth/index.js'
import { api, handleError, unknownRoute } from './api.js'
import { mcpRoutes } from './mcp/index.js'
import { oauthRoutes } from './oauth/routes.js'

// import.meta.url gives reliable absolute path regardless of CWD (RESEARCH.md Section 5)
// In src/: resolves to server/src/ → ../../web/dist = web/dist
// In dist/: resolves to server/dist/ → ../../web/dist = web/dist
const __dirname = dirname(fileURLToPath(import.meta.url))
const WEB_DIST = process.env.WEB_DIST ?? resolve(__dirname, '../../web/dist')

const app = new Hono()

// STEP 1: Global error handler — MUST be registered before any routes (RESEARCH.md Section 4)
// Catches HTTPException thrown from all mounted sub-routers (Pitfall F: parent onError handles sub-routers)
app.onError(handleError)

app.use('*', compress())
app.use('*', sameOrigin)
app.use('*', requireAccess)

// STEP 2: API routes — must be registered before serveStatic so /api/v1/* never hits the filesystem
app.get('/api/v1/health', (c) => c.json({ status: 'ok' }))
app.route('/', authRoutes)
app.route('/', api)
app.route('/', oauthRoutes())
app.route('/', mcpRoutes())
for (const path of ['/api/*', '/oauth/*']) app.all(path, unknownRoute(app))

// STEP 3: Static file serving — after API routes, before SPA catch-all
// serveStatic calls next() when file not found — falls through to SPA catch-all, except under /assets
// Import is @hono/node-server/serve-static (NOT hono/middleware — that is edge-runtime only)
app.use('/assets/*', serveStatic({
  root: WEB_DIST,
  onFound: (_path, c) => c.header('Cache-Control', 'public, max-age=31536000, immutable'),
}))
app.all('/assets/*', c => c.text('404 Not Found', 404, { 'Cache-Control': 'no-cache' }))
const alwaysCheck = (c: Context) => c.header('Cache-Control', 'no-cache')
app.use('*', serveStatic({ root: WEB_DIST, onFound: (path, c) => { if (path.endsWith('.html')) alwaysCheck(c) } }))

// STEP 4: SPA catch-all — MUST be last, MUST be app.get (not app.use)
// app.use would serve index.html for POST/PUT/DELETE to unknown paths — incorrect behavior
app.get('*', async (c) => {
  try {
    const html = await readFile(resolve(WEB_DIST, 'index.html'), 'utf-8')
    alwaysCheck(c)
    return c.html(html)
  } catch {
    return c.json({ error: 'Not found' }, 404)
  }
})

// Bootstrap runs before accepting requests (STOR-01: create an empty database.yaml if missing)
await bootstrapDatabase()
// Best-effort log retention; never blocks startup if it fails.
await pruneAuditLogs()

const PORT = Number(process.env.PORT ?? 8080)

const server = serve({ fetch: app.fetch, port: PORT, hostname: process.env.HOST }, () => {
  console.log(`WealthTrack listening on port ${PORT}`)
})
process.once('SIGTERM', () => server.close())
