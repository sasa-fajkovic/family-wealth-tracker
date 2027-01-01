import type { Asset } from '../src/types'
import { formatEur, formatMonth } from '../src/utils/format'
import { create, monthFromNow } from './budget-household'
import { choose } from './choose'
import { expect, test } from './household-fixture'
import { wideValues } from './wide-chart'

test('debts lower the net worth, and a paid off loan leaves no gap before the next one', async ({ page, request }) => {
  const person = await create(request, 'persons', { name: 'Sam Willow' })
  const loans = await create(request, 'categories', { name: 'Private loans', type: 'liability', projected_yearly_growth: 0, color: '#c2557a' })
  const savings = await create(request, 'categories', { name: 'Savings', type: 'asset', projected_yearly_growth: 0, color: '#14b8a6' })
  const item = (name: string, category: { id: string }) => create<Asset>(request, 'assets', { name, category_id: category.id, person_id: person.id, projected_yearly_growth: null })
  const boat = await item('Boat loan', loans)
  const garden = await item('Garden house loan', loans)
  const account = await item('Rainy day account', savings)
  await create(request, 'data-points/batch', { items: [
    { asset_id: boat.id, year_month: monthFromNow(-8), value: -600 },
    { asset_id: boat.id, year_month: monthFromNow(-7), value: -300 },
    { asset_id: boat.id, year_month: monthFromNow(-6), value: 0 },
    { asset_id: garden.id, year_month: monthFromNow(-2), value: -900 },
    { asset_id: garden.id, year_month: monthFromNow(0), value: -800 },
    { asset_id: account.id, year_month: monthFromNow(-8), value: 100 },
  ] })
  const { id, created_at: _created, ...fields } = boat
  await expect(await request.patch('/api/v1/assets/' + id, { data: { ...fields, closed_at: monthFromNow(-6) } })).toBeOK()
  await page.goto('/analytics')
  await page.getByRole('button', { name: '1Y', exact: true }).click()

  await expect(page.locator('.rows .line')).toHaveText([/Savings.*100,00\s€/, /Private loans.*−200\s€−800,00\s€/])
  await page.locator('.rows .line').last().click()
  await expect(page.locator('.rows details').last().locator('.item')).toHaveText([/^Garden house loan\s*−800\s€−800,00\s€$/, /^Boat loan\s*paid off\s*\+600\s€0,00\s€$/])
  expect(await wideValues(page)).toEqual([-500, -200, 100, 100, 100, 100, -800, -800, -700].map((amount, i) =>
    `${formatMonth(monthFromNow(i - 8))} ${formatEur(amount)}`))

  await choose(page.getByRole('combobox', { name: 'Filter by category' }), 'Private loans')
  await expect(page.locator('.wealth-head')).toContainText('Private loans')
  await expect(page.locator('.wealth-head')).toContainText('−800,00 €−200 € since ' + formatMonth(monthFromNow(-8)))
  expect(await wideValues(page)).toEqual([600, 300, 0, 0, 0, 0, 900, 900, 800].map((amount, i) =>
    `${formatMonth(monthFromNow(i - 8))} ${formatEur(amount)}`))
})

test('a loan paid off in the period is listed with what was paid back, and leaves the list afterwards', async ({ page, request }) => {
  const person = await create(request, 'persons', { name: 'Sam Willow' })
  const loans = await create(request, 'categories', { name: 'Private loans', type: 'liability', projected_yearly_growth: 0, color: '#c2557a' })
  const boat = await create<Asset>(request, 'assets', { name: 'Boat loan', category_id: loans.id, person_id: person.id, projected_yearly_growth: null })
  await create(request, 'data-points/batch', { items: [
    { asset_id: boat.id, year_month: monthFromNow(-11), value: -600 },
    { asset_id: boat.id, year_month: monthFromNow(-3), value: 0 },
  ] })
  const { id, created_at: _created, ...fields } = boat
  await expect(await request.patch('/api/v1/assets/' + id, { data: { ...fields, closed_at: monthFromNow(-3) } })).toBeOK()
  await page.goto('/analytics')
  await page.getByRole('button', { name: '1Y', exact: true }).click()
  await expect(page.locator('.wealth-head')).toContainText('+600 € since ' + formatMonth(monthFromNow(-11)))
  await expect(page.locator('.rows .line')).toHaveText([/Private loans.*\+600\s€—/])
  await page.locator('.rows .line').click()
  await expect(page.locator('.rows .item')).toHaveText([/^Boat loan\s*paid off\s*\+600\s€0,00\s€$/])
})
