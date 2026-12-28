import { createHash, randomBytes } from 'node:crypto'
import { test, expect, type APIRequestContext, type Page } from '@playwright/test'
import { E2E_CREDENTIALS } from '../e2e-target.mjs'

async function openAccount(page: Page) {
  await page.goto('/admin')
  await page.getByRole('link', { name: 'Settings' }).click()
  await expect(page.getByRole('heading', { name: 'API keys' })).toBeVisible()
}

async function createKey(page: Page, name: string, access: 'Read only' | 'Full access' | string[]) {
  await page.getByRole('button', { name: 'Create API key' }).click()
  const dialog = page.getByRole('dialog', { name: 'Create API key' })
  await dialog.getByLabel('Name').fill(name)
  if (access !== 'Read only') {
    await dialog.getByRole('combobox').click()
    await page.getByRole('option', { name: Array.isArray(access) ? 'Custom' : access }).click()
  }
  if (Array.isArray(access)) {
    await dialog.getByRole('button', { name: 'Create key' }).click()
    await expect(dialog.getByRole('alert')).toHaveText('Choose at least one permission, or pick Read only.')
    for (const group of access) await dialog.getByLabel(group, { exact: true }).check()
  }
  await dialog.getByRole('button', { name: 'Create key' }).click()
  const created = page.getByRole('dialog', { name: 'Copy your API key' })
  const key = await created.getByLabel('API key').inputValue()
  expect(key).toMatch(/^wt_[A-Za-z0-9_-]{43}$/)
  await expect(created.getByTestId('mcp-commands')).toContainText(`${new URL(page.url()).origin}/mcp`)
  await expect(created.getByTestId('mcp-commands')).not.toContainText(key)
  await created.getByRole('button', { name: 'Done' }).click()
  return key
}

function askForTools(client: APIRequestContext, token: string) {
  return client.post('/mcp', {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': '2025-06-18' },
    data: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
  })
}

test('API keys give scripts read, custom or full access until revoked', async ({ page, playwright, baseURL }) => {
  await openAccount(page)
  await page.getByRole('button', { name: 'Manage keys' }).click()
  const readKey = await createKey(page, 'E2E reader', 'Read only')
  const writeKey = await createKey(page, 'E2E writer', 'Full access')
  const balancesKey = await createKey(page, 'E2E balances', ['Balances'])
  const everyBoxKey = await createKey(page, 'E2E every box', ['Balances', 'Setup', 'Budget', 'Review'])
  const table = page.getByRole('table', { name: 'API keys table' })
  await expect(table.getByRole('row', { name: /E2E reader.*Read only.*Never/ })).toBeVisible()
  await expect(table.getByRole('row', { name: /E2E writer.*Full access/ })).toBeVisible()
  await expect(table.getByRole('row', { name: /E2E balances.*Read, Balances.*Never/ })).toBeVisible()
  await expect(table.getByRole('row', { name: /E2E every box.*Read, Balances, Setup, Budget, Review.*Never/ })).toBeVisible()

  const client = await playwright.request.newContext({ baseURL })
  const as = (key: string) => ({ headers: { Authorization: `Bearer ${key}` } })
  expect((await client.get('/api/v1/assets', as(readKey))).status()).toBe(200)
  expect((await client.post('/api/v1/persons', { ...as(readKey), data: { name: 'Read key person' } })).status()).toBe(403)
  expect((await client.post('/api/v1/persons', { ...as(writeKey), data: { name: 'Write key person' } })).status()).toBe(201)
  expect((await client.post('/api/v1/persons', { ...as(balancesKey), data: { name: 'Balances key person' } })).status()).toBe(403)
  expect((await client.patch('/api/v1/data-points/e2e-missing', { ...as(balancesKey), data: { value: 1 } })).status()).toBe(404)
  expect((await client.get('/api/v1/account/api-keys', as(writeKey))).status()).toBe(403)
  const everyBoxImport = await client.post('/api/v1/import/database', { ...as(everyBoxKey), data: {} })
  expect(everyBoxImport.status()).toBe(403)
  expect(await everyBoxImport.json()).toEqual({ error: 'This request needs an API key with full access', required: ['full'] })
  const listTools = async (key: string) => {
    const res = await askForTools(client, key)
    expect(res.status()).toBe(200)
    return res.text()
  }
  expect(await listTools(readKey)).toContain('"get_overview"')
  expect(await listTools(readKey)).not.toContain('"record_balances"')
  expect(await listTools(writeKey)).toContain('"record_balances"')
  const balancesTools = await listTools(balancesKey)
  expect(balancesTools).toContain('"record_balances"')
  expect(balancesTools).not.toContain('"create_person"')
  expect(balancesTools).not.toContain('"edit_budget"')

  await page.reload()
  await page.getByRole('button', { name: 'Manage keys' }).click()
  await expect(table.getByRole('row', { name: /E2E reader/ })).not.toContainText('Never')

  await page.getByRole('button', { name: 'Revoke API key E2E reader' }).click()
  await page.getByRole('dialog', { name: 'Revoke "E2E reader"?' }).getByRole('button', { name: 'Revoke' }).click()
  await page.getByRole('button', { name: 'Revoke key', exact: true }).click()
  await expect(table.getByRole('row', { name: /E2E reader/ })).toHaveCount(0)
  expect((await client.get('/api/v1/assets', as(readKey))).status()).toBe(401)
  expect((await client.post('/mcp', { ...as(readKey), data: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} } })).status()).toBe(401)
  for (const name of ['E2E writer', 'E2E balances', 'E2E every box']) {
    await page.getByRole('button', { name: `Revoke API key ${name}` }).click()
    await page.getByRole('dialog', { name: `Revoke "${name}"?` }).getByRole('button', { name: 'Revoke' }).click()
    await page.getByRole('button', { name: 'Revoke key', exact: true }).click()
    await expect(table.getByRole('row', { name: new RegExp(name) })).toHaveCount(0)
  }
  await client.dispose()
})

test('an AI app gets the access the owner allows until it is disconnected', async ({ page, playwright, baseURL }) => {
  const client = await playwright.request.newContext({ baseURL })
  const redirect_uri = `${baseURL}/back`
  const { client_id } = await (await client.post('/oauth/register', { data: { client_name: 'E2E helper', redirect_uris: [redirect_uri] } })).json()
  const ask = async (choose: () => Promise<void>, answer: 'Allow' | 'Cancel') => {
    const verifier = randomBytes(32).toString('base64url')
    await page.goto('/oauth/authorize?' + new URLSearchParams({
      response_type: 'code', client_id, redirect_uri, scope: 'read write',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
    }))
    await expect(page.getByText('It calls itself “E2E helper”')).toBeVisible()
    await expect(page.getByRole('radio', { name: /^Read only/ })).toBeChecked()
    await choose()
    const [back] = await Promise.all([page.waitForRequest(request => request.url().startsWith(redirect_uri)), page.getByRole('button', { name: answer }).click()])
    const params = new URL(back.url()).searchParams
    if (!params.has('code')) return params.get('error')!
    const tokens = await client.post('/oauth/token', { form: { grant_type: 'authorization_code', code: params.get('code')!, client_id, redirect_uri, code_verifier: verifier } })
    return (await tokens.json()).access_token as string
  }

  expect(await ask(async () => {}, 'Cancel')).toBe('access_denied')
  const reader = await ask(async () => {}, 'Allow')
  const writer = await ask(() => page.getByRole('radio', { name: /^Read and change/ }).check(), 'Allow')
  expect(await (await askForTools(client, reader)).text()).not.toContain('"record_balances"')
  expect(await (await askForTools(client, writer)).text()).toContain('"record_balances"')

  await openAccount(page)
  await page.getByRole('button', { name: 'Connect an app' }).click()
  await expect(page.getByLabel('Address for the app')).toHaveValue(`${new URL(page.url()).origin}/mcp`)
  const table = page.getByRole('table', { name: 'Connected apps' })
  await expect(table.getByRole('row', { name: /E2E helper App on a computer Read and change/ })).toBeVisible()
  const row = table.getByRole('row', { name: /E2E helper App on a computer Read only/ })
  await row.getByRole('button', { name: 'Disconnect E2E helper' }).click()
  await page.getByRole('dialog', { name: 'Disconnect “E2E helper”?' }).getByRole('button', { name: 'Disconnect' }).click()
  await expect(row).toHaveCount(0)
  expect((await askForTools(client, reader)).status()).toBe(401)
  expect((await askForTools(client, writer)).status()).toBe(200)

  await client.post('/oauth/revoke', { form: { token: writer } })
  await page.reload()
  await expect(page.getByRole('heading', { name: 'AI apps' })).toBeVisible()
  await expect(table).toHaveCount(0)
  await client.dispose()
})

test('allows four characters and rejects three when changing a password in Settings', async ({ page, browser, baseURL }) => {
  const changed = E2E_CREDENTIALS.password === 'abcd' ? 'efgh' : 'abcd'
  const other = await browser.newContext({ baseURL, storageState: await page.context().storageState() })
  const prepared = page.waitForResponse('**/api/v1/data-points')
  await openAccount(page)
  await prepared
  const asked: string[] = []
  page.on('request', request => { if (request.url().includes('/api/') && request.method() === 'GET') asked.push(request.url()) })
  await page.route('**/api/v1/account/password', async route => {
    await new Promise(done => setTimeout(done, 500))
    await route.continue()
  })

  await page.getByRole('button', { name: 'Change password' }).click()
  const change = async (current: string, next: string, repeat = next) => {
    await page.getByLabel('Current password').fill(current)
    await page.getByLabel('New password', { exact: true }).fill(next)
    await page.getByLabel('Repeat new password').fill(repeat)
    await page.getByRole('button', { name: 'Save password' }).click()
  }

  await change(E2E_CREDENTIALS.password, 'abc')
  await expect(page.getByRole('alert')).toHaveText('Use a password of at least 4 characters.')
  await change(E2E_CREDENTIALS.password, changed, `${changed}!`)
  await expect(page.getByRole('alert')).toHaveText('The new passwords do not match.')
  await change('not-the-password', changed)
  await expect(page.getByRole('alert')).toHaveText('The current password is incorrect.')
  await change(E2E_CREDENTIALS.password, changed)
  await expect(page.getByText('Password changed. Your other devices are signed out.')).toBeVisible()
  await expect(page.getByLabel('Current password')).toHaveValue('')
  expect(asked).toEqual([])

  expect((await page.request.get('/api/v1/assets')).status()).toBe(200)
  expect((await other.request.get('/api/v1/assets')).status()).toBe(401)
  await other.close()

  await change(changed, E2E_CREDENTIALS.password)
  await expect(page.getByText('Password changed. Your other devices are signed out.')).toBeVisible()
})
