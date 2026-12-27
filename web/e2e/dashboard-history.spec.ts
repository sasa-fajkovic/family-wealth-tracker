import { create, monthFromNow } from './budget-household'
import { choose } from './choose'
import { formatEur, formatMonth } from '../src/utils/format'
import { expect, test } from './household-fixture'
import { wideValues } from './wide-chart'

test('the Overview keeps recorded zero history independently of the current value', async ({ page, request }) => {
  const suffix = Date.now()
  const person = await create(request, 'persons', { name: `Trend history ${suffix}` })
  const category = await create(request, 'categories', {
    name: `History ${suffix}`, type: 'liability',
    projected_yearly_growth: 0, color: '#6366f1',
  })
  const asset = await create(request, 'assets', {
    name: `History item ${suffix}`, category_id: category.id, person_id: person.id, projected_yearly_growth: null,
  })
  await create(request, 'data-points/batch', { items: [
    { asset_id: asset.id, year_month: monthFromNow(-2), value: -500 },
    { asset_id: asset.id, year_month: monthFromNow(-1), value: 0 },
    { asset_id: asset.id, year_month: monthFromNow(0), value: 0 },
  ] })
  await page.goto('/analytics')
  await choose(page.getByRole('combobox', { name: 'Filter by person' }), person.name)
  await page.getByRole('button', { name: '1Y', exact: true }).click()
  await expect(page.locator('.wealth-head')).toContainText('+500 € since ' + formatMonth(monthFromNow(-2)))
  await expect(page.locator('.wealth-amount')).toHaveText('0,00 €')
  expect(await wideValues(page)).toEqual([-500, 0, 0].map((amount, i) => `${formatMonth(monthFromNow(i - 2))} ${formatEur(amount)}`))
})

test('a range picked on the Overview leaves Home at its last twelve months', async ({ page, request }) => {
  const person = await create(request, 'persons', { name: 'Aster Willow' })
  const category = await create(request, 'categories', { name: 'Savings', type: 'asset', projected_yearly_growth: 0, color: '#6366f1' })
  const asset = await create(request, 'assets', { name: 'Index fund', category_id: category.id, person_id: person.id, projected_yearly_growth: null })
  await create(request, 'data-points', { asset_id: asset.id, year_month: monthFromNow(-20), value: 500 })
  await page.goto('/analytics')
  await page.getByRole('button', { name: '3Y', exact: true }).click()
  await page.goto('/')
  await expect(page.getByRole('slider', { name: 'Monthly net worth' })).toHaveAttribute('aria-valuemax', '12')
})
