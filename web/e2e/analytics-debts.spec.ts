import type { APIRequestContext } from '@playwright/test'
import { chartSeries } from './drawn-charts'
import { formatMonth } from '../src/utils/format'
import { expect, test } from './household-fixture'

async function create(request: APIRequestContext, path: string, data: unknown) {
  const response = await request.post(`/api/v1/${path}`, { data })
  await expect(response).toBeOK()
  return response.json()
}
function month(offset: number) {
  const now = new Date()
  const date = new Date(now.getFullYear(), now.getMonth() + offset, 1)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

test('debts show what is still owed, and a paid off loan leaves no gap before the next one', async ({ page, request }) => {
  const person = await create(request, 'persons', { name: 'Sam Willow' })
  const loans = await create(request, 'categories', { name: 'Private loans', type: 'liability', projected_yearly_growth: 0, color: '#c2557a' })
  const savings = await create(request, 'categories', { name: 'Savings', type: 'asset', projected_yearly_growth: 0, color: '#14b8a6' })
  const item = (name: string, category: { id: string }) => create(request, 'assets', { name, category_id: category.id, person_id: person.id, projected_yearly_growth: null })
  const boat = await item('Boat loan', loans)
  const garden = await item('Garden house loan', loans)
  const account = await item('Rainy day account', savings)
  await create(request, 'data-points/batch', { items: [
    { asset_id: boat.id, year_month: month(-8), value: -600 },
    { asset_id: boat.id, year_month: month(-7), value: -300 },
    { asset_id: boat.id, year_month: month(-6), value: 0 },
    { asset_id: garden.id, year_month: month(-2), value: -900 },
    { asset_id: garden.id, year_month: month(0), value: -800 },
    { asset_id: account.id, year_month: month(-8), value: 100 },
  ] })
  const { id, created_at: _created, updated_at: _updated, ...fields } = boat
  await expect(await request.put('/api/v1/assets/' + id, { data: { ...fields, closed_at: month(-6) } })).toBeOK()
  await page.goto('/analytics')
  await page.getByRole('button', { name: '1Y', exact: true }).click()

  const debts = page.getByTestId('trend-debts')
  await expect(debts.getByRole('button', { name: /^Debts/ })).toBeVisible()
  await expect(debts).toContainText('What you still owe')
  await expect(debts.locator('p.tabular-nums')).toHaveText('800,00 €')
  const recent = async (label: string) => {
    const chart = await chartSeries(page, label)
    return chart && chart.series[0].data.slice(chart.months.indexOf(month(-8)), chart.months.indexOf(month(0)) + 1)
  }
  const owed = [600, 300, 0, 0, 0, 0, 900, 900, 800]
  await expect.poll(() => recent('Debts chart')).toEqual(owed)
  expect(await recent('Net worth trend chart')).toEqual(owed.map(amount => 100 - amount))
  await expect(page.locator('.asset-totals')).toContainText('Debt800,00 €')

  const explorer = page.getByRole('region', { name: 'Explore balances' })
  await expect(explorer.getByRole('button', { name: /^Private loans/ })).toContainText('owed 800,00 €')
  await expect(explorer.locator('.explorer-total')).toContainText('owed 800,00 €')
  expect(await recent('Private loans balance history')).toEqual(owed)
  await expect(explorer.getByRole('link', { name: /Garden house loan/ })).toContainText('800,00 €−100,00 €')
  await explorer.getByRole('button', { name: 'People' }).click()
  await expect(explorer.locator('.explorer-total')).toContainText('−700,00 €')
  await expect(explorer.getByRole('link', { name: /Garden house loan/ })).toContainText('owed 800,00 €')
  await explorer.getByRole('button', { name: 'Items' }).click()
  await expect(explorer.getByRole('button', { name: /Boat loan/ })).toHaveCount(0)

  await page.getByRole('button', { name: '6M', exact: true }).click()
  await page.getByRole('button', { name: /^Explain since/ }).click()
  await page.getByRole('group', { name: 'Changes by category' }).locator('summary').filter({ hasText: 'Private loans' }).click()
  await expect(page.getByRole('link', { name: /Garden house loan/ }).first()).toHaveText('Garden house loan— → 800,00 € · New in this period+800,00 €')
})

test('a loan paid off in the period falls to zero in what changed', async ({ page, request }) => {
  const person = await create(request, 'persons', { name: 'Sam Willow' })
  const loans = await create(request, 'categories', { name: 'Private loans', type: 'liability', projected_yearly_growth: 0, color: '#c2557a' })
  const boat = await create(request, 'assets', { name: 'Boat loan', category_id: loans.id, person_id: person.id, projected_yearly_growth: null })
  await create(request, 'data-points/batch', { items: [
    { asset_id: boat.id, year_month: month(-11), value: -600 },
    { asset_id: boat.id, year_month: month(-3), value: 0 },
  ] })
  const { id, created_at: _created, updated_at: _updated, ...fields } = boat
  await expect(await request.put('/api/v1/assets/' + id, { data: { ...fields, closed_at: month(-3) } })).toBeOK()
  await page.goto('/analytics')
  await page.getByRole('button', { name: '1Y', exact: true }).click()
  await expect(page.getByTestId('trend-debts').locator('p.tabular-nums')).toHaveText('0,00 €')
  await page.getByRole('button', { name: /^Explain since/ }).click()
  const changes = page.getByRole('region', { name: 'What changed' })
  await changes.locator('summary').filter({ hasText: 'Private loans' }).click()
  await expect(changes.getByRole('link')).toHaveText(`Boat loan600,00 € → 0,00 € · Closed ${formatMonth(month(-3), 'short')}−600,00 €`)
  await expect(changes.getByText(/only at one of the two dates/)).toHaveCount(0)
})
