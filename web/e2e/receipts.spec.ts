import { expect, test } from '@playwright/test'
import type { ReceiptState } from '../src/types/receipts'

test('privately store an original, explicitly link a manual payment, preserve corrections on duplicate upload', async ({ page, request, baseURL }) => {
  const name = 'Fictional Orchard ' + Date.now()
  const day = '2029-03-16'
  const state = await (await request.get('/api/v1/review')).json()
  const add = await request.post('/api/v1/review/edit', { data: { revision: state.revision, change: {
    kind: 'item', id: 'fruits-' + Date.now(), label: name, category: 'Fruit', bucket: 'flexible', date: day, amount_cents: 2400,
  } } })
  expect(add.ok()).toBe(true)
  const external: string[] = []
  const origin = new URL(baseURL!).origin
  await page.context().route(url => /^https?:$/.test(url.protocol) && url.origin !== origin, route => {
    external.push(new URL(route.request().url()).origin)
    return route.abort()
  })
  await page.goto('about:blank')
  await page.setContent('<main style="font:30px sans-serif"><p>Merchant: ' + name + '</p><p>' + day + '</p><p>Total EUR 24.00</p></main>')
  const buffer = await page.pdf()
  const file = { name: 'fictional-orchard.pdf', mimeType: 'application/pdf', buffer }
  await page.goto('/receipts')
  await page.getByLabel('Receipt original').setInputFiles(file)
  await page.getByRole('button', { name: 'Add original' }).click()
  await expect(page.getByRole('heading', { name: 'Review receipt' })).toBeVisible()
  await page.getByLabel('Merchant', { exact: true }).fill(name)
  await page.getByLabel('Receipt date').fill(day)
  await page.getByLabel('Receipt amount').fill('24')
  await page.getByLabel('Currency code').fill('EUR')
  await page.getByLabel('Receipt kind').selectOption('purchase')
  await page.getByLabel('Receipt category').fill('Fruit')
  await page.getByLabel('Reusable merchant rule').selectOption('remember')
  await expect(page.getByText('Unmatched receipt', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: new RegExp('^Select payment ' + name) }).click()
  await page.getByRole('button', { name: 'Save receipt review' }).click()
  const row = page.getByRole('article').filter({ hasText: name })
  await expect(row).toContainText('Linked purchase')
  await page.getByLabel('Receipt original').setInputFiles(file)
  await page.getByRole('button', { name: 'Add original' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'already in your receipt queue' })).toBeVisible()
  await expect(page.getByLabel('Receipt category')).toHaveValue('Fruit')
  const book: ReceiptState = await (await request.get('/api/v1/receipts')).json()
  const r = book.receipts.find(r => r.fields.merchant === name)!
  const bytes = await (await request.get('/api/v1/receipts/' + r.id + '/original')).body()
  expect(bytes.equals(buffer)).toBe(true)
  expect(external).toEqual([])
  expect(book.receipts.filter(other => other.fields.merchant === name)).toHaveLength(1)
  expect((await (await request.get('/api/v1/review')).json()).revision).toBe((await add.json()).revision)
})
