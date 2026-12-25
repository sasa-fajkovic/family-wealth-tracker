import { create, monthFromNow } from './budget-household'
import { expect, test } from './household-fixture'

test('projections list inherited and overridden asset rates including future-only assets', async ({ page, request }) => {
  const suffix = Date.now()
  const person = await create(request, 'persons', { name: `Assumptions person ${suffix}` })
  const category = await create(request, 'categories', { name: `Assumptions wealth ${suffix}`, type: 'asset', projected_yearly_growth: 0.05, color: '#6366f1' })
  const incomeCategory = await create(request, 'categories', { name: `Assumptions income ${suffix}`, type: 'cash-inflow', projected_yearly_growth: 0, color: '#10b981' })
  const inherited = await create(request, 'assets', { name: `Inherited current ${suffix}`, person_id: person.id, category_id: category.id, projected_yearly_growth: null })
  const future = await create(request, 'assets', { name: `Inherited future ${suffix} with a long asset name for wrapping`, person_id: person.id, category_id: category.id, projected_yearly_growth: null })
  const override = await create(request, 'assets', { name: `Zero override ${suffix}`, person_id: person.id, category_id: category.id, projected_yearly_growth: 0 })
  const custom = await create(request, 'assets', { name: `Positive override ${suffix}`, person_id: person.id, category_id: category.id, projected_yearly_growth: 0.02 })
  const income = await create(request, 'assets', { name: `Income excluded ${suffix}`, person_id: person.id, category_id: incomeCategory.id, projected_yearly_growth: null })
  await create(request, 'data-points/batch', { items: [
    { asset_id: inherited.id, year_month: monthFromNow(0), value: 1000 },
    { asset_id: future.id, year_month: monthFromNow(1), value: 700 },
    { asset_id: override.id, year_month: monthFromNow(0), value: 50 },
  ] })
  await page.goto('/projections')
  const summary = page.locator('.own-row').filter({ hasText: category.name })
  await expect(summary).toContainText(/0\s% to 5\s% per year/)
  await summary.click()
  const item = (name: string) => page.locator('.own-item').filter({ hasText: name })
  for (const name of [inherited.name, future.name]) await expect(item(name)).toContainText(/5\s% per year/)
  await expect(item(override.name)).toContainText(/0\s% per year/)
  await expect(item(custom.name)).toHaveCount(0)
  await expect(page.locator('.own-foot span')).toHaveText('Not counted: ' + custom.name)
  await expect(page.getByText(income.name)).toHaveCount(0)
  const response = await request.get('/api/v1/projections?years=10&scenario=base')
  expect(response.ok()).toBeTruthy()
  const projection = (await response.json()).projection
  const next = projection.months.indexOf(monthFromNow(1))
  const categorySeries = projection.series.find((item: { category_id: string }) => item.category_id === category.id)
  expect(next).toBeGreaterThanOrEqual(0)
  expect(categorySeries.values[next]).toBeCloseTo(1000 * (1.05 ** (1 / 12)) + 700 + 50, 5)
  await page.getByRole('group', { name: 'Growth rates' }).getByRole('button', { name: '1.5×', exact: true }).click()
  await expect(summary).toContainText(/0\s% to 7,5\s% per year/)
  for (const name of [inherited.name, future.name]) await expect(item(name)).toContainText(/7,5\s% per year/)
  await expect(item(override.name)).toContainText(/0\s% per year/)
})
