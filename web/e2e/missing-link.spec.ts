import { test, expect } from '@playwright/test'
import { formatMonth } from '../src/utils/format'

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
  const card = page.getByTestId('home-balances')
  await expect(card).toContainText('1 of 2 recorded')
  const link = card.getByRole('link', { name: 'Enter missing', exact: true })
  await expect(link).toHaveAttribute('href', `/monthly-update?month=${current}&missing=1`)
  await link.click()
  await expect(page.getByLabel('No entry only')).toBeChecked()
  await expect(page.getByRole('button', { name: `Month: ${new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' }).format(now)}`, exact: true })).toBeVisible()
  await expect(page.getByRole('spinbutton', { name: new RegExp(`Value for ${missing.name} in ${formatMonth(current, 'short')}`) }).last()).toBeVisible()
  await expect(page.getByRole('spinbutton', { name: new RegExp(`Value for ${saved.name}`) })).toHaveCount(0)
})

test('projection rate sensitivity labels explain assumptions and retain API scenarios', async ({ page }) => {
  await page.goto('/projections')
  await expect(page.getByText(/Income is not invested; expenses, taxes and inflation are not included/)).toBeVisible()
  await expect(page.getByText(/Values change evenly between known values and future entries, including entries beyond the displayed horizon/)).toBeVisible()
  await expect(page.getByText(/After the last future entry, or when there are none, assumed annual rates compound/)).toBeVisible()
  for (const [label, scenario] of [['0.5× rates', 'conservative'], ['1× rates', 'base'], ['1.5× rates', 'aggressive']] as const) {
    const response = page.waitForResponse(result => result.url().includes(`/projections?`) && result.url().includes(`scenario=${scenario}`))
    await page.getByRole('button', { name: label, exact: true }).click()
    await response
  }
  await expect(page.getByText(/From latest data month/)).toHaveCount(0)
})

test('tablet navigation and page layouts fit in both themes', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 })
  for (const path of ['/', '/budget', '/analytics', '/income', '/projections', '/monthly-update', '/data-points', '/admin']) {
    await page.goto(path)
    for (let i = 0; i < 2; i++) {
      const nav = page.getByRole('navigation', { name: 'Primary' })
      await expect(nav).toHaveCount(1)
      await expect(nav.getByRole('link')).toHaveCount(5)
      await expect(nav.getByRole('link', { name: 'Admin', exact: true })).toBeInViewport()
      expect(await page.evaluate(() => getComputedStyle(document.querySelector('.wt-bottom-nav')!).display)).toBe('none')
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(768)
      await page.getByRole('button', { name: /Switch to (light|dark) mode/ }).click()
    }
  }
})
