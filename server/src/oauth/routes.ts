import { createHash } from 'node:crypto'
import { Hono, type Context, type MiddlewareHandler } from 'hono'
import { getCookie } from 'hono/cookie'
import { sameText } from '../auth/credentials.js'
import { field, formLimit, isDiscoveryPath, MCP_PATH, noStore } from '../auth/index.js'
import { signInOrigin } from './address.js'
import { ClientError, describeApp, findClient, redirectAllowed, registerClient, type App, type Client, type FetchDocument } from './clients.js'
import { connect, refresh, revokeToken, type Access, type Tokens } from './connections.js'
import { consentPage, consentProblemPage, type ConsentProblem } from './consentPage.js'
import { shortLived } from './shortLived.js'

interface Request {
  app: App
  client_id: string
  redirect_uri: string
  challenge: string
  state: string | undefined
  mayWrite: boolean
}

type Grant = Request & { access: Access }

const REQUEST_MS = 10 * 60_000
const CODE_MS = 60_000

export function oauthRoutes(load?: FetchDocument) {
  const requests = shortLived<Request>(REQUEST_MS)
  const answers = shortLived<string>(CODE_MS)
  const codes = shortLived<Grant>(CODE_MS)
  const routes = new Hono()

  const offered: MiddlewareHandler = async (c, next) => {
    noStore(c)
    return signInOrigin(c) ? next() : c.json({ error: 'Not found' }, 404)
  }
  const refused = (c: Context, error: string, error_description: string) => c.json({ error, error_description }, 400)
  const ours = (c: Context, resource: string | undefined) => !resource || (URL.canParse(resource) && new URL(resource).origin === signInOrigin(c))

  routes.use('/oauth/*', offered)
  routes.use('/.well-known/*', (c, next) => isDiscoveryPath(c.req.path) ? offered(c, next) : next())

  for (const path of ['/.well-known/oauth-protected-resource', `/.well-known/oauth-protected-resource${MCP_PATH}`]) {
    routes.get(path, c => {
      const origin = signInOrigin(c)!
      return c.json({
        resource: origin + MCP_PATH,
        resource_name: 'WealthTrack',
        authorization_servers: [origin],
        scopes_supported: ['read', 'write'],
        bearer_methods_supported: ['header'],
      })
    })
  }

  routes.get('/.well-known/oauth-authorization-server', c => {
    const issuer = signInOrigin(c)!
    return c.json({
      issuer,
      authorization_endpoint: `${issuer}/oauth/authorize`,
      token_endpoint: `${issuer}/oauth/token`,
      registration_endpoint: `${issuer}/oauth/register`,
      revocation_endpoint: `${issuer}/oauth/revoke`,
      scopes_supported: ['read', 'write'],
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      revocation_endpoint_auth_methods_supported: ['none'],
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
    })
  })

  routes.all('/.well-known/*', (c, next) => isDiscoveryPath(c.req.path) ? c.json({ error: 'Not found' }, 404) : next())

  routes.post('/oauth/register', formLimit, async c => {
    try {
      const { id, name, redirect_uris } = registerClient(await c.req.json().catch(() => null))
      return c.json({
        client_id: id,
        client_name: name,
        redirect_uris,
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
      }, 201)
    } catch (error) {
      if (error instanceof ClientError) return refused(c, error.code, error.message)
      throw error
    }
  })

  const page = (c: Context, html: string, status: 200 | 400 = 200) =>
    c.html(html, status, { 'X-Frame-Options': 'DENY', 'Content-Security-Policy': "frame-ancestors 'none'" })
  const problem = (c: Context, kind: ConsentProblem, detail?: string) => page(c, consentProblemPage(kind, getCookie(c, 'willow-language'), detail), 400)

  const answer = (c: Context, { redirect_uri, state }: Pick<Request, 'redirect_uri' | 'state'>, params: Record<string, string>) => {
    const target = new URL(redirect_uri)
    for (const [name, value] of Object.entries({ ...params, ...(state !== undefined && { state }), iss: signInOrigin(c)! })) target.searchParams.append(name, value)
    return target.href
  }

  routes.get('/oauth/authorize', async c => {
    let client: Client
    try {
      client = await findClient(c.req.query('client_id') ?? '', load)
    } catch (error) {
      if (error instanceof ClientError) return problem(c, 'unidentified', error.message)
      throw error
    }
    const redirect_uri = c.req.query('redirect_uri') ?? (client.redirect_uris.length === 1 ? client.redirect_uris[0] : '')
    if (!redirectAllowed(client, redirect_uri)) return problem(c, 'address', URL.canParse(redirect_uri) ? new URL(redirect_uri).host : undefined)
    const state = c.req.query('state')
    const app = describeApp(client, redirect_uri)
    const fail = (error: string, error_description: string) => app.known || app.host === null
      ? c.redirect(answer(c, { redirect_uri, state }, { error, error_description }), 303)
      : problem(c, 'unidentified', error_description)

    if (c.req.query('response_type') !== 'code') return fail('unsupported_response_type', 'Use response_type=code')
    const challenge = c.req.query('code_challenge') ?? ''
    if (c.req.query('code_challenge_method') !== 'S256' || !/^[\w-]{43}$/.test(challenge)) return fail('invalid_request', 'Send a code_challenge with code_challenge_method=S256')
    if (!(c.req.queries('resource') ?? []).every(resource => ours(c, resource))) return fail('invalid_target', 'This server only gives access to its own address')
    const scopes = (c.req.query('scope') ?? '').split(' ')
    const mayWrite = scopes.includes('write') || !scopes.includes('read')
    const request = requests.put({ app, client_id: client.id, redirect_uri, challenge, state, mayWrite })
    return page(c, consentPage({ request, app, mayWrite, language: getCookie(c, 'willow-language') }))
  })

  routes.post('/oauth/authorize', formLimit, async c => {
    const body = await c.req.parseBody()
    const id = field(body, 'request')
    const allowed = field(body, 'answer') === 'allow'
    const answered = answers.get(id + allowed)
    if (answered) return c.redirect(answered, 303)
    const request = requests.take(id)
    if (!request) return problem(c, 'expired')
    const access = request.mayWrite && field(body, 'access') === 'write' ? 'write' : 'read'
    const params: Record<string, string> = allowed
      ? { code: codes.put({ ...request, access }) }
      : { error: 'access_denied', error_description: 'The owner did not allow access' }
    const location = answer(c, request, params)
    answers.put(location, id + allowed)
    return c.redirect(location, 303)
  })

  const granted = (c: Context, { access, ...tokens }: Tokens) =>
    c.json({ ...tokens, token_type: 'Bearer', scope: access === 'write' ? 'read write' : 'read' })

  routes.post('/oauth/token', formLimit, async c => {
    const body = await c.req.parseBody()
    const [kind, client_id, resource] = ['grant_type', 'client_id', 'resource'].map(name => field(body, name))
    if (!ours(c, resource)) return refused(c, 'invalid_target', 'This server only gives access to its own address')
    if (kind === 'authorization_code') {
      const grant = codes.take(field(body, 'code'))
      const challenge = createHash('sha256').update(field(body, 'code_verifier')).digest('base64url')
      if (!grant || grant.client_id !== client_id || (field(body, 'redirect_uri') || grant.redirect_uri) !== grant.redirect_uri || !sameText(challenge, grant.challenge)) {
        return refused(c, 'invalid_grant', 'The code is wrong, used or too old. Connect again.')
      }
      return granted(c, await connect({ client_id, name: grant.app.name, host: grant.app.host, access: grant.access }))
    }
    if (kind === 'refresh_token') {
      const tokens = await refresh(field(body, 'refresh_token'), client_id || undefined)
      return tokens ? granted(c, tokens) : refused(c, 'invalid_grant', 'This connection has ended. Connect again.')
    }
    return refused(c, 'unsupported_grant_type', 'Use authorization_code or refresh_token')
  })

  routes.post('/oauth/revoke', formLimit, async c => {
    await revokeToken(field(await c.req.parseBody(), 'token'))
    return c.body(null, 200)
  })

  return routes
}
