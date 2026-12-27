import { create, monthFromNow } from './budget-household'
import { choose } from './choose'
import type { APIRequestContext, Page } from '@playwright/test'
import { wideValues } from './wide-chart'
import { expect, test } from './household-fixture'
import { formatEur, formatMonth } from '../src/utils/format'

function startsWith(text: string) { return new RegExp('^' + text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }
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
  await create(request, 'data-points/batch', { items: [{ asset_id: asset.id, year_month: monthFromNow(0), value: 55 }] })
  const worth = page.getByTestId('home-net-worth').locator('.wealth-amount')
  for (const [path, button, error] of [
    ['/', 'Try again', 'Could not load wealth history.'],
    ['/insights', 'Retry', 'Could not load data'],
    ['/analytics', 'Retry person filter', 'Person filter unavailable'],
    ['/data-points', 'Retry', 'Could not load data'],
  ]) {
    const unblock = await block(page, path === '/' || path === '/insights' ? 'summary?*' : path === '/data-points' ? 'data-points' : 'persons', path === '/insights' ? 500 : 0)
    await page.goto(path)
    await expect(page.getByText(error, { exact: false })).toBeVisible()
    if (path === '/') {
      await expect(worth).toHaveText('—')
    }
    if (path === '/analytics') {
      await page.getByRole('button', { name: '1Y', exact: true }).click()
      await expect(page.getByText(error, { exact: false })).toBeVisible()
    }
    unblock()
    await page.getByRole('button', { name: button }).click()
    await expect(page.getByText(error, { exact: false })).toHaveCount(0)
    if (path === '/') await expect(worth).not.toHaveText('—')
    else if (path === '/insights') await expect(page.getByText('No income data yet')).toBeVisible()
    else if (path === '/analytics') {
      await choose(page.getByRole('combobox', { name: 'Filter by person' }), person.name)
      await expect(page.getByRole('combobox', { name: 'Filter by person' })).toContainText(person.name)
    } else {
      await choose(page.getByRole('combobox', { name: 'Filter by category' }), category.name)
      await expect(page.locator('.wealth-head')).toContainText('55,00 €')
    }
    await page.unrouteAll({ behavior: 'wait' })
  }
})

test('monthly retry preserves deep link and unsaved changes', async ({ page, request }) => {
  const { person, category, asset } = await fixture(request)
  const targetMonth = monthFromNow(0)
  const unblock = await block(page, `data-points/months/${targetMonth}`)
  await page.goto(`/monthly-update?month=${targetMonth}&person=${person.id}&category=${category.id}`)
  await expect(page.getByText('No connection to WealthTrack. Check your internet.', { exact: false })).toBeVisible()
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

test('projections retry and leave out what closes this month', async ({ page, request }) => {
  const { asset, category, person } = await fixture(request)
  await create(request, 'data-points/batch', { items: [{ asset_id: asset.id, year_month: monthFromNow(0), value: 0 }] })
  expect((await request.patch(`/api/v1/assets/${asset.id}`, { data: { name: asset.name, category_id: category.id, person_id: person.id, projected_yearly_growth: null, closed_at: monthFromNow(0) } })).ok()).toBeTruthy()
  const unblock = await block(page, 'projections?*', 500)
  await page.goto('/projections')
  await expect(page.getByRole('alert')).toBeVisible()
  unblock()
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.locator('.wealth-amount')).toBeVisible()
  await expect(page.getByText(asset.name)).toHaveCount(0)
  await expect(page.getByText(category.name)).toHaveCount(0)
})

test('income totals, source shares and the timeline include signed amounts', async ({ page, request }) => {
  const { person, category, asset } = await fixture(request, 'cash-inflow')
  const negative = await create(request, 'assets', { name: `Negative ${Date.now()}`, person_id: person.id, category_id: category.id, projected_yearly_growth: null })
  await create(request, 'data-points/batch', { items: [ { asset_id: asset.id, year_month: monthFromNow(0), value: 1000 }, { asset_id: negative.id, year_month: monthFromNow(0), value: -200 } ] })
  await page.goto('/insights')
  await page.getByRole('group', { name: 'Income: Group by' }).getByRole('button', { name: 'Source' }).click()
  const total = page.locator('.money-total').first()
  const deduction = page.getByRole('button', { name: startsWith(negative.name) })
  const pay = page.getByRole('button', { name: startsWith(asset.name) })
  await expect(total).toContainText('800,00')
  await expect(deduction).toContainText('−200,00')
  await expect(pay).toContainText('1.000,00')
  const latest = page.locator('.wealth-amount')
  await expect(latest).toHaveText('800,00 €')
  expect(await wideValues(page)).toEqual([`${formatMonth(monthFromNow(0))} ${formatEur(800)}`])
  await pay.click()
  await expect(total).toContainText('−200,00')
  await expect(latest).toHaveText('−200,00 €')
  await expect(deduction).toHaveAttribute('aria-pressed', 'true')
  await deduction.click()
  await expect(page.getByText('Nothing selected')).toBeVisible()
  await page.getByRole('heading', { name: 'Income', exact: true }).getByRole('button').click()
  await expect(total).toContainText('800,00')
  await expect(pay).toHaveAttribute('aria-pressed', 'true')
  await expect(deduction).toHaveAttribute('aria-pressed', 'true')
})
