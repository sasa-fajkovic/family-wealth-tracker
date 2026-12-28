import { quickAdd } from './budget-household'
import { choose } from './choose'
import { expect, test } from './household-fixture'

test('admin creates and edits people, categories and assets without server-owned fields', async ({ page }) => {
  const suffix = String(Date.now())
  const captured: { method: string; path: string; body: Record<string, unknown> }[] = []
  await page.route(/\/api\/v1\/(persons|categories|assets)(\/[^?]+)?$/, async route => {
    const request = route.request()
    if (request.method() === 'POST' || request.method() === 'PATCH') captured.push({ method: request.method(), path: new URL(request.url()).pathname, body: request.postDataJSON() })
    await route.continue()
  })
  await page.goto('/admin')
  await page.getByRole('link', { name: 'People' }).click()
  await page.getByRole('button', { name: 'Add Person' }).click()
  await page.getByRole('dialog').getByRole('textbox').first().fill(`UI Person ${suffix}`)
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText(`UI Person ${suffix}`)).toBeVisible()
  await page.getByRole('link', { name: 'Categories' }).click()
  await page.getByRole('button', { name: 'Add category' }).click()
  await page.getByRole('dialog').getByRole('textbox').first().fill(`UI Category ${suffix}`)
  await page.getByRole('dialog').getByRole('radio', { name: 'Assets' }).check()
  await page.getByRole('dialog').getByRole('spinbutton').fill('5')
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText(`UI Category ${suffix}`)).toBeVisible()
  await page.getByRole('link', { name: 'Assets' }).click()
  await quickAdd(page, 'Asset')
  await page.getByRole('dialog').getByRole('textbox').first().fill(`UI Asset ${suffix}`)
  await choose(page.getByRole('combobox', { name: 'Category', exact: true }), 'UI Category ' + suffix)
  await choose(page.getByRole('combobox', { name: 'Person', exact: true }), 'UI Person ' + suffix)
  await page.getByLabel('Notes (optional)').fill('A note to clear')
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('article').filter({ hasText: `UI Asset ${suffix}` })).toContainText(`UI Person ${suffix}`)
  for (const kind of ['Person', 'Category', 'Asset']) {
    await page.getByRole('link', { name: kind === 'Person' ? 'People' : `${kind === 'Category' ? 'Categories' : 'Assets'}` }).click()
    await page.getByRole('button', { name: `Edit ${kind.toLowerCase()} UI ${kind} ${suffix}` }).click()
    if (kind === 'Person') {
      const name = page.getByRole('textbox', { name: 'Name', exact: true })
      await name.fill('UI Person edited ' + suffix)
      await name.press('Enter')
      await expect(page.getByText('UI Person edited ' + suffix)).toBeVisible()
      continue
    }
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('textbox').first().fill(`UI ${kind} edited ${suffix}`)
    if (kind === 'Asset') {
      await expect(page.getByLabel('Notes (optional)')).toHaveValue('A note to clear')
      await page.getByLabel('Notes (optional)').fill('')
    }
    await dialog.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByText(`UI ${kind} edited ${suffix}`)).toBeVisible()
  }
  expect(captured).toHaveLength(6)
  expect(captured.find(operation => operation.method === 'PATCH' && operation.path.includes('/assets/'))?.body.notes).toBe('')
  for (const operation of captured) {
    expect(operation.body).not.toHaveProperty('id')
    expect(operation.body).not.toHaveProperty('created_at')
  }
})
