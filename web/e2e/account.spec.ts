import { test, expect, type Page } from '@playwright/test'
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

test('API keys give scripts read, custom or full access until revoked', async ({ page, playwright, baseURL }) => {
  await openAccount(page)
  await page.getByRole('button', { name: 'Manage keys' }).click()
  const readKey = await createKey(page, 'E2E reader', 'Read only')
  const writeKey = await createKey(page, 'E2E writer', 'Full access')
  const balancesKey = await createKey(page, 'E2E balances', ['Balances'])
  const everyBoxKey = await createKey(page, 'E2E every box', ['Balances', 'Setup', 'Budget', 'Review', 'Planning'])
  const table = page.getByRole('table', { name: 'API keys table' })
  await expect(table.getByRole('row', { name: /E2E reader.*Read only.*Never/ })).toBeVisible()
  await expect(table.getByRole('row', { name: /E2E writer.*Full access/ })).toBeVisible()
  await expect(table.getByRole('row', { name: /E2E balances.*Read, Balances.*Never/ })).toBeVisible()
  await expect(table.getByRole('row', { name: /E2E every box.*Read, Balances, Setup, Budget, Review, Planning.*Never/ })).toBeVisible()

  const client = await playwright.request.newContext({ baseURL })
  const as = (key: string) => ({ headers: { Authorization: `Bearer ${key}` } })
  expect((await client.get('/api/v1/assets', as(readKey))).status()).toBe(200)
  expect((await client.post('/api/v1/persons', { ...as(readKey), data: { name: 'Read key person' } })).status()).toBe(403)
  expect((await client.post('/api/v1/persons', { ...as(writeKey), data: { name: 'Write key person' } })).status()).toBe(201)
  expect((await client.post('/api/v1/persons', { ...as(balancesKey), data: { name: 'Balances key person' } })).status()).toBe(403)
  expect((await client.put('/api/v1/data-points/e2e-missing', { ...as(balancesKey), data: { year_month: '2026-01', value: 1 } })).status()).toBe(404)
  expect((await client.get('/api/v1/account/api-keys', as(writeKey))).status()).toBe(403)
  const everyBoxImport = await client.post('/api/v1/import/database', { ...as(everyBoxKey), data: {} })
  expect(everyBoxImport.status()).toBe(403)
  expect(await everyBoxImport.json()).toEqual({ error: 'This request needs an API key with full access', required: ['full'] })
  const listTools = async (key: string) => {
    const res = await client.post('/mcp', {
      headers: { ...as(key).headers, Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': '2025-06-18' },
      data: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
    })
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

test('allows four characters and rejects three when changing a password in Settings', async ({ page, browser, baseURL }) => {
  const changed = E2E_CREDENTIALS.password === 'abcd' ? 'efgh' : 'abcd'
  const other = await browser.newContext({ baseURL, storageState: await page.context().storageState() })
  await openAccount(page)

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

  expect((await page.request.get('/api/v1/assets')).status()).toBe(200)
  expect((await other.request.get('/api/v1/assets')).status()).toBe(401)
  await other.close()

  await change(changed, E2E_CREDENTIALS.password)
  await expect(page.getByText('Password changed. Your other devices are signed out.')).toBeVisible()
})
