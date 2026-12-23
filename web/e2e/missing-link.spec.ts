import { choose } from './choose'
import { expect, test } from './household-fixture'

test('home links to missing entries for the current month', async ({ page, request }) => {
  const suffix = Date.now()
  const now = new Date()
  const current = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  const create = async (path: string, data: unknown) => {
    const response = await request.post(`/api/v1/${path}`, { data })
    expect(response.ok()).toBeTruthy()
    return response.json()
  }
  const person = await create('persons', { name: `Missing person ${suffix}` })
  const category = await create('categories', { name: `Missing category ${suffix}`, type: 'asset', projected_yearly_growth: 0, color: '#6366f1' })
  const saved = await create('assets', { name: `Saved ${suffix}`, person_id: person.id, category_id: category.id, projected_yearly_growth: null })
  const missing = await create('assets', { name: `Missing ${suffix}`, person_id: person.id, category_id: category.id, projected_yearly_growth: null })
  await create('data-points', { asset_id: saved.id, year_month: current, value: 0 })
  await page.route('**/api/v1/summary?*', async route => {
    const response = await route.fetch()
    const json = await response.json()
    json.monthly_coverage = { observed: 1, carried: 0, missing: 1, total: 2 }
    await route.fulfill({ response, json })
  })
  await page.goto('/')
  const link = page.getByRole('link', { name: /Enter missing/ })
  await expect(link).toContainText('1 of 2 recorded')
  await expect(link).toHaveAttribute('href', `/monthly-update?month=${current}&missing=1`)
  await link.click()
  await expect(page.getByLabel('Missing only')).toBeChecked()
  await expect(page.getByRole('button', { name: `Month: ${new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' }).format(now)}`, exact: true })).toBeVisible()
  await expect(page.getByRole('textbox', { name: missing.name + ' amount', exact: true })).toBeVisible()
  await expect(page.getByRole('textbox', { name: saved.name + ' amount', exact: true })).toHaveCount(0)
})

test('projection rate sensitivity labels explain assumptions and retain API scenarios', async ({ page }) => {
  const comparison = page.waitForResponse(result => result.url().includes('/projections?') && result.url().includes('scenario=all'))
  await page.goto('/projections')
  const data = await (await comparison).json()
  await page.getByText('How this works', { exact: true }).click()
  await expect(page.getByText(/Budget allocations don’t automatically increase balances/)).toBeVisible()
  await expect(page.getByText(/Annual growth rates compound monthly/)).toBeVisible()
  const rates = page.getByRole('combobox', { name: 'Growth rates' })
  for (const [label, scenario] of [['0.5 × rates', 'conservative'], ['1 × rates', 'base'], ['1.5 × rates', 'aggressive']] as const) {
    await choose(rates, new RegExp('^' + label.replace('.', '\\.')))
    await expect(rates).toHaveText(label)
    const result = scenario === 'base' ? data.projection : data.alternatives[scenario]
    expect(result.months).toEqual(data.projection.months)
    expect(result.series).toBeDefined()
  }
})

test('tablet navigation and page layouts fit in both themes', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 })
  for (const path of ['/', '/budget', '/pockets', '/ledger', '/calendar', '/income', '/analytics', '/projections', '/monthly-update', '/data-points', '/admin']) {
    await page.goto(path)
    for (let i = 0; i < 2; i++) {
      const nav = page.getByRole('navigation', { name: 'Primary' })
      await expect(nav).toHaveCount(1)
      await expect(nav.getByRole('link')).toHaveCount(4)
      await expect(nav.getByRole('link', { name: 'Household', exact: true })).toBeInViewport()
      await expect(nav.locator('[aria-current]')).toHaveCount(1)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(768)
      await page.getByRole('button', { name: /Switch to (light|dark) mode/ }).click()
    }
  }
})
