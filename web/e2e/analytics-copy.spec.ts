import { monthFromNow } from './budget-household'
import { choose } from './choose'
import type { APIRequestContext } from '@playwright/test'
import { expect, test } from './household-fixture'

async function create(request: APIRequestContext, path: string, data: unknown) {
  const response = await request.post(`/api/v1/${path}`, { data })
  expect(response.ok()).toBeTruthy()
  return response.json()
}
test('the Overview counts entered and carried balances, leaves income out, and Home says how many are missing', async ({ page, request }) => {
  const suffix = Date.now()
  const person = await create(request, 'persons', { name: `Label person ${suffix}` })
  const wealth = await create(request, 'categories', { name: `Label property ${suffix}`, type: 'asset', projected_yearly_growth: 0, color: '#6366f1' })
  const income = await create(request, 'categories', { name: `Label income ${suffix}`, type: 'cash-inflow', projected_yearly_growth: 0, color: '#14b8a6' })
  const changed = await create(request, 'assets', { name: `Updated balance ${suffix}`, category_id: wealth.id, person_id: person.id, projected_yearly_growth: null })
  const carried = await create(request, 'assets', { name: `Earlier balance ${suffix}`, category_id: wealth.id, person_id: person.id, projected_yearly_growth: null })
  const latest = await create(request, 'assets', { name: `New balance ${suffix}`, category_id: wealth.id, person_id: person.id, projected_yearly_growth: null })
  const salary = await create(request, 'assets', { name: `Recorded income ${suffix}`, category_id: income.id, person_id: person.id, projected_yearly_growth: null })
  await create(request, 'data-points/batch', { items: [
    { asset_id: changed.id, year_month: monthFromNow(-3), value: 180000 },
    { asset_id: changed.id, year_month: monthFromNow(0), value: 200000 },
    { asset_id: carried.id, year_month: monthFromNow(-3), value: 100 },
    { asset_id: latest.id, year_month: monthFromNow(0), value: 50 },
    { asset_id: salary.id, year_month: monthFromNow(-2), value: 100 },
    { asset_id: salary.id, year_month: monthFromNow(0), value: 200 },
  ] })
  await page.goto('/analytics')
  await page.getByRole('button', { name: '1Y', exact: true }).click()
  await choose(page.getByRole('combobox', { name: 'Filter by person' }), person.name)
  await expect(page.locator('.wealth-head')).toContainText('200.150,00 €')
  await expect(page.locator('.own-row')).toHaveText([/Label property.*\+20\.050\s€200\.150,00\s€/])
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  }
  const personal = (await (await request.get(`/api/v1/summary?range=1y&person=${person.id}`)).json()).monthly_coverage
  expect(personal).toEqual({ observed: 2, carried: 1, missing: 0, total: 3 })
  const household = (await (await request.get('/api/v1/summary?range=1y')).json()).monthly_coverage
  await page.goto('/')
  await expect(page.getByRole('button', { name: person.name, exact: true })).toHaveCount(0)
  const coverage = page.getByRole('link', { name: /Enter missing/ })
  await expect(coverage).toContainText(`${household.observed} of ${household.total} recorded`)
  await expect(coverage).toHaveAttribute('href', /missing=1/)
})
