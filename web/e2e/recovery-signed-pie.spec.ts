import { choose } from './choose'
import type { APIRequestContext, Page } from '@playwright/test'
import { chartValue } from './drawn-charts'
import { expect, test } from './household-fixture'

async function create(request: APIRequestContext, path: string, data: unknown) {
  const response = await request.post(`/api/v1/${path}`, { data })
  expect(response.ok()).toBeTruthy()
  return response.json()
}
function startsWith(text: string) { return new RegExp('^' + text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }
function month() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` }
async function fixture(request: APIRequestContext, type = 'asset') {
  const suffix = `${Date.now()}-${Math.random()}`
  const person = await create(request, 'persons', { name: `Recovery person ${suffix}` })
  const category = await create(request, 'categories', { name: `Recovery category ${suffix}`, type, projected_yearly_growth: 0, color: '#14b8a6' })
  const asset = await create(request, 'assets', { name: `Recovery item ${suffix}`, person_id: person.id, category_id: category.id, projected_yearly_growth: null })
  return { person, category, asset }
}
async function block(page: Page, endpoint: string, status = 0) {
  let blocked = true
  await page.route(`**/api/v1/${endpoint}`, route => blocked ? (status ? route.fulfill({ status, body: 'Temporary failure' }) : route.abort()) : route.continue())
  return () => { blocked = false }
}

test('setup failures persist through chart reloads and recover independently', async ({ page, request }) => {
  const { person, category, asset } = await fixture(request)
  await create(request, 'data-points/batch', { items: [{ asset_id: asset.id, year_month: month(), value: 55 }] })
  for (const [path, button, error] of [
    ['/', 'Try again', 'Could not load wealth history.'],
    ['/income', 'Retry people and items', 'Person filter and income drilldown unavailable'],
    ['/analytics', 'Retry person filter', 'Person filter unavailable'],
    ['/data-points', 'Retry', 'Could not load data'],
  ]) {
    const unblock = await block(page, path === '/' ? 'summary?*' : path === '/data-points' ? 'data-points' : 'persons', path === '/income' ? 500 : 0)
    await page.goto(path)
    await expect(page.getByText(error, { exact: false })).toBeVisible()
    if (path === '/') {
      await expect(page.getByTestId('home-net-worth')).toHaveText('—')
    }
    if (['/income', '/analytics'].includes(path)) {
      await page.getByRole('button', { name: '6M', exact: true }).click()
      await expect(page.getByText(error, { exact: false })).toBeVisible()
    }
    unblock()
    await page.getByRole('button', { name: button }).click()
    await expect(page.getByText(error, { exact: false })).toHaveCount(0)
    if (path === '/') await expect(page.getByTestId('home-net-worth')).not.toHaveText('—')
    else if (path !== '/data-points') {
      await choose(page.getByRole('combobox', { name: 'Filter by person' }), person.name)
      await expect(page.getByRole('combobox', { name: 'Filter by person' })).toContainText(person.name)
    } else {
      await page.getByRole('combobox', { name: 'Filter by item' }).click()
      await page.getByRole('option', { name: asset.name, exact: true }).click()
      const item = page.locator('main').filter({ has: page.getByRole('heading', { name: asset.name }) })
      await expect(item).toContainText(category.name)
      await expect(item).toContainText(person.name)
    }
    await page.unrouteAll({ behavior: 'wait' })
  }
})

test('monthly retry preserves deep link and unsaved changes', async ({ page, request }) => {
  const { person, category, asset } = await fixture(request)
  const targetMonth = month()
  const unblock = await block(page, `data-points/months/${targetMonth}`)
  await page.goto(`/monthly-update?month=${targetMonth}&person=${person.id}&category=${category.id}`)
  await expect(page.getByText('Unexpected error loading month data', { exact: false })).toBeVisible()
  unblock()
  await page.getByRole('button', { name: 'Retry', exact: true }).click()
  const input = page.getByRole('textbox', { name: `${asset.name} amount` })
  await expect(input).toBeVisible()
  const filters = page.getByRole('button', { name: /^Filters/ })
  if (await filters.isVisible()) await filters.click()
  await expect(page.getByRole('combobox', { name: 'Filter by person' })).toContainText(person.name)
  await expect(page.getByRole('combobox', { name: 'Filter by category' })).toContainText(category.name)
  await input.fill('123')
  await page.getByRole('button', { name: 'Next month' }).click()
  await expect(page.getByRole('dialog', { name: 'Unsaved changes' })).toBeVisible()
  await page.getByRole('button', { name: 'Stay', exact: true }).click()
  await expect(input).toHaveValue('123')
})

test('projection assumptions retry and closing-month hint', async ({ page, request }) => {
  const { asset, category, person } = await fixture(request)
  await create(request, 'data-points/batch', { items: [{ asset_id: asset.id, year_month: month(), value: 0 }] })
  expect((await request.put(`/api/v1/assets/${asset.id}`, { data: { name: asset.name, category_id: category.id, person_id: person.id, projected_yearly_growth: null, closed_at: month() } })).ok()).toBeTruthy()
  const unblock = await block(page, 'projections?*', 500)
  await page.goto('/projections')
  await expect(page.getByRole('alert')).toBeVisible()
  unblock()
  await page.getByRole('button', { name: 'Try again' }).click()
  await page.getByText('How this works', { exact: true }).click()
  await page.locator('summary').filter({ hasText: category.name }).click()
  const row = page.getByText(asset.name, { exact: true }).locator('..')
  await expect(row).toContainText('Forecast · Closed')
})

test('income totals, source shares and the timeline include signed amounts', async ({ page, request }) => {
  const { person, category, asset } = await fixture(request, 'cash-inflow')
  const negative = await create(request, 'assets', { name: `Negative ${Date.now()}`, person_id: person.id, category_id: category.id, projected_yearly_growth: null })
  await create(request, 'data-points/batch', { items: [ { asset_id: asset.id, year_month: month(), value: 1000 }, { asset_id: negative.id, year_month: month(), value: -200 } ] })
  await page.goto('/income')
  await choose(page.getByRole('combobox', { name: 'Filter by person' }), person.name)
  const total = page.getByText('Period total', { exact: true }).locator('..')
  const deduction = page.getByRole('button', { name: startsWith(negative.name) })
  const pay = page.getByRole('button', { name: startsWith(asset.name) })
  await expect(total).toContainText('800,00')
  await expect(deduction).toContainText('−200,00')
  await expect(pay).toContainText('1.000,00')
  const latest = () => chartValue(page, 'Line chart of income by month', month())
  await expect.poll(latest).toBe(800)
  await pay.click()
  await expect(total).toContainText('−200,00')
  await expect.poll(latest).toBe(-200)
  await expect(deduction).toHaveAttribute('aria-pressed', 'true')
  await deduction.click()
  await expect(page.getByText('No sources selected')).toBeVisible()
  await page.locator('.income-disabled').getByRole('button', { name: 'Show all' }).click()
  await expect(total).toContainText('800,00')
  await expect(pay).toHaveAttribute('aria-pressed', 'true')
  await expect(deduction).toHaveAttribute('aria-pressed', 'true')
})
