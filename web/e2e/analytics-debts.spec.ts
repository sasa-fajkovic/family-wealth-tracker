import type { APIRequestContext } from '@playwright/test'
import { formatEur, formatMonth } from '../src/utils/format'
import { expect, test } from './household-fixture'
import { wideValues } from './wide-chart'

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

  await expect(page.locator('.own-row')).toHaveText([/Savings.*100,00\s€/, /Private loans.*owed.*\+200\s€800,00\s€/])
  expect(await wideValues(page)).toEqual([-500, -200, 100, 100, 100, 100, -800, -800, -700].map((amount, i) =>
    `${formatMonth(month(i - 8))} ${formatEur(amount)}`))

  await page.locator('.own-row').filter({ hasText: 'Private loans' }).click()
  await expect(page.locator('.wealth-head')).toContainText('Private loans · ')
  await expect(page.locator('.wealth-head')).toContainText('800,00 €')
  expect(await wideValues(page)).toEqual([600, 300, 0, 0, 0, 0, 900, 900, 800].map((amount, i) =>
    `${formatMonth(month(i - 8))} ${formatEur(amount)}`))
})

test('a loan paid off in the period stays in the list with what was paid back', async ({ page, request }) => {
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
  await expect(page.locator('.wealth-head')).toContainText('+600 € since ' + formatMonth(month(-11)))
  await expect(page.locator('.own-row')).toHaveText([/Private loans.*−600\s€0,00\s€/])
})
