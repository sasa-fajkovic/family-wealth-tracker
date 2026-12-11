import { test, expect, type Page } from '@playwright/test'
import { E2E_CREDENTIALS } from '../e2e-target.mjs'

async function openAccount(page: Page) {
  await page.goto('/admin')
  await page.getByRole('tab', { name: 'Account' }).click()
  await expect(page.getByRole('heading', { name: 'API keys' })).toBeVisible()
}

async function createKey(page: Page, name: string, access: 'Read only' | 'Read and write') {
  await page.getByRole('button', { name: 'Create API key' }).click()
  const dialog = page.getByRole('dialog', { name: 'Create API key' })
  await dialog.getByLabel('Name').fill(name)
  if (access !== 'Read only') {
    await dialog.getByRole('combobox').click()
    await page.getByRole('option', { name: access }).click()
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

test('API keys give scripts read or write access until revoked', async ({ page, playwright, baseURL }) => {
  await openAccount(page)
  const readKey = await createKey(page, 'E2E reader', 'Read only')
  const writeKey = await createKey(page, 'E2E writer', 'Read and write')
  const table = page.getByRole('table', { name: 'API keys table' })
  await expect(table.getByRole('row', { name: /E2E reader.*Read only.*Never/ })).toBeVisible()
  await expect(table.getByRole('row', { name: /E2E writer.*Read and write/ })).toBeVisible()

  const client = await playwright.request.newContext({ baseURL })
  const as = (key: string) => ({ headers: { Authorization: `Bearer ${key}` } })
  expect((await client.get('/api/v1/assets', as(readKey))).status()).toBe(200)
  expect((await client.post('/api/v1/persons', { ...as(readKey), data: { name: 'Read key person' } })).status()).toBe(403)
  expect((await client.post('/api/v1/persons', { ...as(writeKey), data: { name: 'Write key person' } })).status()).toBe(201)
  expect((await client.get('/api/v1/account/api-keys', as(writeKey))).status()).toBe(403)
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

  await page.reload()
  await page.getByRole('tab', { name: 'Account' }).click()
  await expect(table.getByRole('row', { name: /E2E reader/ })).not.toContainText('Never')

  await page.getByRole('button', { name: 'Revoke API key E2E reader' }).click()
  await page.getByRole('dialog', { name: 'Revoke "E2E reader"?' }).getByRole('button', { name: 'Revoke' }).click()
  await expect(table.getByRole('row', { name: /E2E reader/ })).toHaveCount(0)
  expect((await client.get('/api/v1/assets', as(readKey))).status()).toBe(401)
  expect((await client.post('/mcp', { ...as(readKey), data: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} } })).status()).toBe(401)
  await page.getByRole('button', { name: 'Revoke API key E2E writer' }).click()
  await page.getByRole('dialog', { name: 'Revoke "E2E writer"?' }).getByRole('button', { name: 'Revoke' }).click()
  await client.dispose()
})

test('changes the password from Admin', async ({ page, browser, baseURL }) => {
  const changed = `${E2E_CREDENTIALS.password}-changed`
  const other = await browser.newContext({ baseURL, storageState: await page.context().storageState() })
  await openAccount(page)

  const change = async (current: string, next: string, repeat = next) => {
    await page.getByLabel('Current password').fill(current)
    await page.getByLabel('New password', { exact: true }).fill(next)
    await page.getByLabel('Repeat new password').fill(repeat)
    await page.getByRole('button', { name: 'Change password' }).click()
  }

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
