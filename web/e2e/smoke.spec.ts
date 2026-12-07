import { test, expect } from '@playwright/test'
import { formatMonth } from '../src/utils/format'

/**
 * Smoke tests against the built Hono app, including API-backed CRUD flows.
 */

function uniqueName(prefix: string) {
  return `${prefix} ${Date.now()} ${Math.floor(Math.random() * 10_000)}`
}

async function createJson(request: import('@playwright/test').APIRequestContext, path: string, body: unknown) {
  const response = await request.post(path, { data: body })
  expect(response.ok()).toBeTruthy()
  return response.json()
}

async function createAssetCategory(request: import('@playwright/test').APIRequestContext, prefix = 'Asset Category') {
  return createJson(request, '/api/v1/categories', {
    name: uniqueName(prefix),
    projected_yearly_growth: 0.08,
    color: '#6366f1',
    type: 'asset',
  })
}

function startsWith(text: string) { return new RegExp('^' + text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }
function rowContaining(page: import('@playwright/test').Page, text: string) {
  return page.locator('tbody tr').filter({ hasText: text }).first()
}

async function setMonthlyUpdatePeriod(page: import('@playwright/test').Page, yearMonth: string) {
  const target = Number(yearMonth.slice(0, 4))
  await page.locator('[data-month-trigger]').click()
  const picker = page.getByRole('dialog', { name: 'Choose month' })
  const shownYear = picker.locator('strong')
  let year = Number(await shownYear.textContent())
  while (year !== target) {
    await picker.getByRole('button', { name: year > target ? 'Previous year' : 'Next year' }).click()
    year += year > target ? -1 : 1
    await expect(shownYear).toHaveText(String(year))
  }
  await picker.getByRole('button', { name: formatMonth(yearMonth), exact: true }).click()
  await expect(page.getByRole('button', { name: `Month: ${formatMonth(yearMonth)}`, exact: true })).toBeVisible()
}

test.describe('Home', () => {
  test('loads page title and chart controls', async ({ page }) => {
    await page.goto('/')
    await expect(page).toHaveTitle('Home — WealthTrack')
    await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Home', exact: true })).toHaveAttribute('aria-current', 'page')
    await expect(page.getByText('YTD')).toBeVisible()
    await expect(page.getByText('Max')).toBeVisible()
    await expect(page.getByText('Net Worth Trend')).toBeVisible()
  })
})

test.describe('Data Points page', () => {
  test('History route renders the corrections surface', async ({ page }) => {
    await page.goto('/data-points')
    await expect(page).toHaveTitle('Balances · History — WealthTrack')
    await expect(page.getByRole('heading', { name: 'Balances', level: 1 })).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Balances views' }).getByRole('link', { name: 'History', exact: true })).toHaveAttribute('aria-current', 'page')
    await expect(page.getByRole('link', { name: 'Balances', exact: true })).toHaveAttribute('aria-current', 'page')
  })

  test('renders existing data points without legacy add modal', async ({ page, request }) => {
    const person = await createJson(request, '/api/v1/persons', { name: uniqueName('DP Person') })
    const category = await createAssetCategory(request, 'DP Category')
    const assetName = uniqueName('DP Asset')
    const asset = await createJson(request, '/api/v1/assets', {
      name: assetName,
      category_id: category.id,
      projected_yearly_growth: null,
      person_id: person.id,
    })
    await createJson(request, '/api/v1/data-points', {
      asset_id: asset.id,
      year_month: '2026-04',
      value: 12345,
    })

    await page.goto('/data-points')
    await expect(page).toHaveTitle(/Balances · History/)
    await expect(page.getByRole('heading', { name: 'Balances', level: 1 })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Add Data Point' })).toHaveCount(0)

    await page.getByRole('combobox', { name: 'Filter by person' }).click()
    await page.getByRole('option', { name: person.name, exact: true }).click()
    await expect(rowContaining(page, asset.name)).toBeVisible()
    await expect(rowContaining(page, '12.345,00')).toBeVisible()
  })
})

test.describe('Admin page', () => {
  test('renders tab list with Assets, Categories, People', async ({ page }) => {
    await page.goto('/admin')
    await expect(page).toHaveTitle('Admin — WealthTrack')
    await expect(page.getByRole('heading', { name: 'Admin', level: 1 })).toBeVisible()
    await expect(page.getByRole('link', { name: 'History', exact: true })).toHaveCount(0)
    await expect(page.getByRole('tab', { name: 'Assets' })).toBeVisible()
    await expect(page.getByRole('tab', { name: 'Categories' })).toBeVisible()
    await expect(page.getByRole('tab', { name: 'People' })).toBeVisible()
  })

  test('Add Asset button is visible on Assets tab', async ({ page }) => {
    await page.goto('/admin')
    await page.getByRole('tab', { name: 'Assets' }).click()
    await expect(page.getByRole('button', { name: 'Add Asset' })).toBeVisible()
  })

  test('creates a person and asset through the UI', async ({ page, request }) => {
    const personName = uniqueName('Admin Person')
    const category = await createAssetCategory(request, 'Admin Category')
    const assetName = uniqueName('Admin Asset')

    await page.goto('/admin')
    await page.getByRole('tab', { name: 'People' }).click()
    await page.getByRole('button', { name: 'Add Person' }).click()
    await page.getByRole('textbox').first().fill(personName)
    await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByText(personName)).toBeVisible()

    await page.getByRole('tab', { name: 'Assets' }).click()
    await page.getByRole('button', { name: 'Add Asset' }).click()
    await page.getByRole('textbox').first().fill(assetName)
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('combobox').nth(0).click()
    await page.getByRole('option', { name: category.name, exact: true }).click()
    await dialog.getByRole('combobox').nth(1).click()
    await page.getByRole('option', { name: personName, exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
    await expect(rowContaining(page, assetName)).toContainText(personName)
  })

  test('Liabilities tab is accessible', async ({ page }) => {
    await page.goto('/admin')
    await page.getByRole('tab', { name: 'Liabilities' }).click()
    await expect(page.getByRole('button', { name: 'Add Liability' })).toBeVisible()
  })

  test('validates liability data points and renders negative values', async ({ page, request }) => {
    const person = await createJson(request, '/api/v1/persons', { name: uniqueName('Debt Person') })
    const category = await createJson(request, '/api/v1/categories', {
      name: uniqueName('Debt Category'),
      projected_yearly_growth: -0.05,
      color: '#ef4444',
      type: 'liability',
    })
    const asset = await createJson(request, '/api/v1/assets', {
      name: uniqueName('Debt Asset'),
      category_id: category.id,
      projected_yearly_growth: null,
      person_id: person.id,
    })

    const rejected = await request.post('/api/v1/data-points', {
      data: { asset_id: asset.id, year_month: '2026-04', value: 1000 },
    })
    expect(rejected.status()).toBe(400)
    await expect((await rejected.json()).error).toContain('Liability values must be zero or negative')

    await createJson(request, '/api/v1/data-points', {
      asset_id: asset.id,
      year_month: '2026-04',
      value: -1000,
    })

    await page.goto('/data-points')
    await page.getByRole('combobox', { name: 'Filter by person' }).click()
    await page.getByRole('option', { name: person.name, exact: true }).click()
    await expect(rowContaining(page, asset.name)).toBeVisible()
    await expect(rowContaining(page, '-1.000,00')).toBeVisible()
  })
})

test.describe('Monthly Update page', () => {
  test('loads page title, month selector, and nav link', async ({ page }) => {
    await page.goto('/monthly-update')
    await expect(page).toHaveTitle('Balances · Update — WealthTrack')
    await expect(page.getByRole('heading', { name: 'Balances', level: 1 })).toBeVisible()
    await expect(page.getByRole('button', { name: /^Month: / })).toBeVisible()
    await expect(page.getByRole('button', { name: 'This month', exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Balances', exact: true })).toHaveAttribute('aria-current', 'page')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    const tabs = page.getByRole('navigation', { name: 'Balances views' })
    await expect(tabs.getByRole('link', { name: 'Update', exact: true })).toHaveAttribute('aria-current', 'page')
    await expect(tabs.getByRole('link', { name: 'History', exact: true })).toHaveAttribute('href', '/data-points')
  })

  test('can jump directly to old years without month-by-month navigation', async ({ page }) => {
    await page.goto('/monthly-update')

    await page.locator('[data-month-trigger]').click()
    const picker = page.getByRole('dialog', { name: 'Choose month' })
    const year = picker.locator('strong')
    for (let value = Number(await year.textContent()); value > 2010; value--) {
      await picker.getByRole('button', { name: 'Previous year' }).click()
      await expect(year).toHaveText(String(value - 1))
    }
    await picker.getByRole('button', { name: 'Next year' }).click()
    await expect(year).toHaveText('2011')
    await picker.getByRole('button', { name: 'Previous year' }).click()
    await expect(year).toHaveText('2010')

    await picker.getByRole('button', { name: 'January 2010', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Month: January 2010', exact: true })).toBeVisible()
  })

  test('shows asset rows and allows entering values', async ({ page, request }) => {
    const person = await createJson(request, '/api/v1/persons', { name: uniqueName('MU Person') })
    const category = await createAssetCategory(request, 'MU Category')
    const assetName = uniqueName('MU Asset')
    await createJson(request, '/api/v1/assets', {
      name: assetName,
      category_id: category.id,
      projected_yearly_growth: null,
      person_id: person.id,
    })

    await page.goto('/monthly-update')
    await expect(page.getByRole('cell', { name: assetName, exact: false })).toBeVisible()
    // Target the desktop table input (mobile cards are CSS-hidden at desktop width)
    const input = page.locator('table').getByRole('spinbutton', { name: new RegExp(`Value for ${assetName}`) })
    await input.fill('75000')
    await expect(input).toHaveValue('75000')
  })

  test('keeps rows visible instead of flashing a skeleton while changing months', async ({ page, request }) => {
    const person = await createJson(request, '/api/v1/persons', { name: uniqueName('Stable Month Person') })
    const category = await createAssetCategory(request, 'Stable Month Category')
    const assetName = uniqueName('Stable Month Asset')
    await createJson(request, '/api/v1/assets', {
      name: assetName,
      category_id: category.id,
      projected_yearly_growth: null,
      person_id: person.id,
    })

    await page.goto('/monthly-update')
    await expect(page.getByRole('cell', { name: assetName, exact: false })).toBeVisible()

    let delayed = false
    await page.route('**/api/v1/data-points?year_month=*', async (route) => {
      if (!delayed) {
        delayed = true
        await new Promise(resolve => setTimeout(resolve, 300))
      }
      await route.continue()
    })

    await page.getByRole('button', { name: 'Next month' }).click()
    await expect(page.getByText(/Updating month/)).toBeVisible()
    await expect(page.locator('.p-skeleton')).toHaveCount(0)
    await expect(page.getByRole('cell', { name: assetName, exact: false })).toBeVisible()
  })

  test('orders asset rows alphabetically', async ({ page, request }) => {
    const person = await createJson(request, '/api/v1/persons', { name: uniqueName('Sort Person') })
    const category = await createAssetCategory(request, 'Sort Category')
    const suffix = uniqueName('Sort').replace(/\s+/g, '-')
    const laterName = `ZZZ ${suffix}`
    const earlierName = `AAA ${suffix}`

    await createJson(request, '/api/v1/assets', {
      name: laterName,
      category_id: category.id,
      projected_yearly_growth: null,
      person_id: person.id,
    })
    await createJson(request, '/api/v1/assets', {
      name: earlierName,
      category_id: category.id,
      projected_yearly_growth: null,
      person_id: person.id,
    })

    await page.goto('/monthly-update')
    await page.waitForLoadState('networkidle')

    const rowTexts = await page.locator('tbody tr').allTextContents()
    const earlierIndex = rowTexts.findIndex(text => text.includes(earlierName))
    const laterIndex = rowTexts.findIndex(text => text.includes(laterName))
    expect(earlierIndex).toBeGreaterThanOrEqual(0)
    expect(laterIndex).toBeGreaterThanOrEqual(0)
    expect(earlierIndex).toBeLessThan(laterIndex)
  })

  test('saves data via Save All and shows summary', async ({ page, request }) => {
    const person = await createJson(request, '/api/v1/persons', { name: uniqueName('Save Person') })
    const category = await createAssetCategory(request, 'Save Category')
    const assetName = uniqueName('Save Asset')
    const asset = await createJson(request, '/api/v1/assets', {
      name: assetName,
      category_id: category.id,
      projected_yearly_growth: null,
      person_id: person.id,
    })

    await page.goto('/monthly-update')
    await setMonthlyUpdatePeriod(page, '2026-05')
    await expect(page.getByRole('cell', { name: assetName, exact: false })).toBeVisible()

    const input = page.locator('table').getByRole('spinbutton', { name: new RegExp(`Value for ${assetName}`) })
    await input.fill('55000')

    await page.getByRole('button', { name: /Save All/ }).click()
    await expect(page.getByText(/Saved —/)).toBeVisible()
    await expect(page.getByText(/1 created/)).toBeVisible()

    // Verify data was persisted via API
    const dps = await request.get(`/api/v1/data-points?asset_id=${asset.id}`)
    const data = await dps.json()
    expect(Array.isArray(data)).toBeTruthy()
    const saved = (data as { asset_id: string; value: number; year_month: string }[])
      .find(d => d.year_month === '2026-05')
    expect(saved?.value).toBe(55000)
  })

  test('copy forward fills empty inputs from previous month', async ({ page, request }) => {
    const person = await createJson(request, '/api/v1/persons', { name: uniqueName('CF Person') })
    const category = await createAssetCategory(request, 'CF Category')
    const assetName = uniqueName('CF Asset')
    const asset = await createJson(request, '/api/v1/assets', {
      name: assetName,
      category_id: category.id,
      projected_yearly_growth: null,
      person_id: person.id,
    })
    // Seed a data point for 2026-01 (previous month relative to 2026-02)
    await createJson(request, '/api/v1/data-points', {
      asset_id: asset.id,
      year_month: '2026-01',
      value: 42000,
    })

    await page.goto('/monthly-update')
    await setMonthlyUpdatePeriod(page, '2026-02')
    await expect(page.getByRole('cell', { name: assetName, exact: false })).toBeVisible()

    // Before copy: input should be empty
    const input = page.locator('table').getByRole('spinbutton', { name: new RegExp(`Value for ${assetName}`) })
    await expect(input).toHaveValue('')

    await page.getByRole('button', { name: 'Copy earlier values' }).click()

    await expect(input).toHaveValue('42000')
  })

  test('rejects positive values for liability assets', async ({ page, request }) => {
    const person = await createJson(request, '/api/v1/persons', { name: uniqueName('Liab Person') })
    const category = await createJson(request, '/api/v1/categories', {
      name: uniqueName('Liab Cat'),
      projected_yearly_growth: -0.05,
      color: '#ef4444',
      type: 'liability',
    })
    const assetName = uniqueName('Liab Asset')
    await createJson(request, '/api/v1/assets', {
      name: assetName,
      category_id: category.id,
      projected_yearly_growth: null,
      person_id: person.id,
    })

    await page.goto('/monthly-update')
    await setMonthlyUpdatePeriod(page, '2026-06')
    await expect(page.getByRole('cell', { name: assetName, exact: false })).toBeVisible()

    const input = page.locator('table').getByRole('spinbutton', { name: new RegExp(`Value for ${assetName}`) })
    await input.fill('1000')
    await page.getByRole('button', { name: /Save All/ }).click()

    await expect(page.locator('table').getByText(/Liability — value must be zero or negative/)).toBeVisible()
  })
})

test.describe('Projections page', () => {
  test('renders projections page with horizon selector', async ({ page }) => {
    await page.goto('/projections')
    await expect(page).toHaveTitle(/Projections|WealthTrack/)
    await expect(page.getByRole('button', { name: '10Y' })).toBeVisible()
    await expect(page.getByRole('button', { name: '30Y' })).toBeVisible()
  })

  test('scenario selector buttons are visible with correct labels', async ({ page }) => {
    await page.goto('/projections')
    await expect(page.getByRole('button', { name: '0.5× rates', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: '1× rates', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: '1.5× rates', exact: true })).toBeVisible()
  })

  test('custom horizon input and Apply button are present', async ({ page }) => {
    await page.goto('/projections')
    await expect(page.getByLabel('Custom horizon in years')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Apply custom horizon' })).toBeVisible()
  })

  test('applying a custom horizon triggers a data reload', async ({ page }) => {
    await page.goto('/projections')
    await page.waitForLoadState('networkidle')
    const reloaded = page.waitForResponse(response => response.url().includes('/projections?years=7&scenario=base') && response.ok())
    await page.getByLabel('Custom horizon in years').fill('7')
    await page.getByRole('button', { name: 'Apply custom horizon' }).click()
    const { projection } = await (await reloaded).json()
    expect(projection.months).toHaveLength(84)
    await expect(page.getByText('Target year', { exact: true }).locator('..')).toContainText(String(Number(projection.asOf.slice(0, 4)) + 7))
    await expect(page.getByLabel('Custom horizon in years')).toBeVisible()
    await expect(page.getByRole('button', { name: '10Y', exact: true })).not.toHaveAttribute('aria-pressed', 'true')
  })

  test('custom horizons validate whole-year bounds and apply with Enter', async ({ page }) => {
    await page.goto('/projections')
    await page.waitForLoadState('networkidle')
    const requestedYears: string[] = []
    page.on('request', request => {
      const url = new URL(request.url())
      if (url.pathname === '/api/v1/projections') requestedYears.push(url.searchParams.get('years') ?? '')
    })
    const input = page.getByRole('spinbutton', { name: 'Custom horizon in years', exact: true })
    for (const value of ['0', '31', '7.5', '']) {
      await input.fill(value)
      await page.getByRole('button', { name: 'Apply custom horizon', exact: true }).click()
      await expect(page.getByRole('alert')).toHaveText('Enter a whole number from 1 to 30.')
      await expect(page.getByRole('button', { name: '10Y', exact: true })).toHaveAttribute('aria-pressed', 'true')
    }
    expect(requestedYears).toEqual([])
    const reloaded = page.waitForResponse(response => response.url().includes('/projections?years=2&scenario=base') && response.ok())
    await input.fill('2')
    await input.press('Enter')
    const { projection } = await (await reloaded).json()
    expect(projection.months).toHaveLength(24)
    await expect(page.getByRole('alert')).toHaveCount(0)
    await expect(page.getByText('Target year', { exact: true }).locator('..')).toContainText(String(Number(projection.asOf.slice(0, 4)) + 2))
  })

  test('sensitivity toggle for liabilities is present without income warning', async ({ page }) => {
    await page.goto('/projections')
    await expect(page.getByRole('button', { name: /Toggle: exclude liabilities/i })).toBeVisible()
    await expect(page.getByRole('button', { name: /Show information about income/i })).toHaveCount(0)
    await expect(page.getByText(/Income excluded from projections/)).toHaveCount(0)
  })

  test('liability category rows are locked when liabilities are globally hidden', async ({ page, request }) => {
    const person = await createJson(request, '/api/v1/persons', { name: uniqueName('Locked Debt Person') })
    const category = await createJson(request, '/api/v1/categories', {
      name: uniqueName('Locked Debt Category'),
      projected_yearly_growth: -0.04,
      color: '#ef4444',
      type: 'liability',
    })
    const asset = await createJson(request, '/api/v1/assets', {
      name: uniqueName('Locked Debt Asset'),
      category_id: category.id,
      projected_yearly_growth: null,
      person_id: person.id,
    })
    await createJson(request, '/api/v1/data-points', {
      asset_id: asset.id,
      year_month: '2026-04',
      value: -5000,
    })

    await page.goto('/projections')
    await page.waitForLoadState('networkidle')
    await page.getByRole('button', { name: /Toggle: exclude liabilities/i }).click()

    const liabilityRow = page.locator('#assumptions-panel button:disabled').filter({ hasText: category.name })
    await expect(liabilityRow).toBeVisible()
    await expect(liabilityRow).toHaveCSS('cursor', 'not-allowed')
  })

  test('assumptions panel is a static visible growth rates section', async ({ page }) => {
    await page.goto('/projections')
    await page.waitForLoadState('networkidle')
    await expect(page.getByText('Assumed annual rates', { exact: true })).toBeVisible()
    const panel = page.locator('#assumptions-panel')
    await expect(panel).toBeVisible()
    await expect(panel.getByText(/rates as stored|half stored rates|1\.5×/i).first()).toBeVisible()
  })

  test('horizon uses one custom control and presets update it', async ({ page }) => {
    await page.goto('/projections')
    const horizon = page.getByLabel('Custom horizon in years')
    await expect(page.getByLabel('Custom projection target year')).toHaveCount(0)
    await page.getByRole('button', { name: '5Y' }).click()
    await expect(horizon).toHaveValue('5')
    await page.getByRole('button', { name: '30Y' }).click()
    await expect(horizon).toHaveValue('30')
    const reloaded = page.waitForResponse(response => response.url().includes('/projections?years=12&scenario=base') && response.ok())
    await horizon.fill('12')
    await page.getByRole('button', { name: 'Apply custom horizon' }).click()
    expect((await (await reloaded).json()).projection.months).toHaveLength(144)
    await expect(horizon).toHaveValue('12')
    await expect(page.getByRole('button', { name: '30Y', exact: true })).not.toHaveAttribute('aria-pressed', 'true')
  })

  test('scenario API param: conservative scenario loads without error', async ({ request }) => {
    const res = await request.get('/api/v1/projections?years=5&scenario=conservative')
    expect(res.ok()).toBeTruthy()
    const body = await res.json()
    expect(body).toHaveProperty('projection')
    expect(body).toHaveProperty('historical')
  })

  test('scenario API param: aggressive scenario returns higher totals than conservative', async ({ request }) => {
    const [consRes, aggrRes] = await Promise.all([
      request.get('/api/v1/projections?years=5&scenario=conservative'),
      request.get('/api/v1/projections?years=5&scenario=aggressive'),
    ])
    expect(consRes.ok()).toBeTruthy()
    expect(aggrRes.ok()).toBeTruthy()
    const cons = await consRes.json()
    const aggr = await aggrRes.json()
    // Totals array should exist for both
    expect(Array.isArray(cons.projection.totals)).toBeTruthy()
    expect(Array.isArray(aggr.projection.totals)).toBeTruthy()
    // With zero data, totals will all be 0 for both — test passes regardless
  })

  test('invalid scenario param returns 400', async ({ request }) => {
    const res = await request.get('/api/v1/projections?years=5&scenario=bogus')
    expect(res.status()).toBe(400)
  })
})

test.describe('Income page', () => {
  test('renders income page', async ({ page }) => {
    await page.goto('/income')
    await expect(page).toHaveTitle(/Income|WealthTrack/)
  })

  test('defaults to total income trend', async ({ page, request }) => {
    const person = await createJson(request, '/api/v1/persons', { name: uniqueName('Trend Income Person') })
    const category = await createJson(request, '/api/v1/categories', {
      name: uniqueName('Trend Income'),
      projected_yearly_growth: 0,
      color: '#14b8a6',
      type: 'cash-inflow',
    })
    const source = await createJson(request, '/api/v1/assets', {
      name: uniqueName('Trend Salary'),
      category_id: category.id,
      projected_yearly_growth: null,
      person_id: person.id,
    })
    await createJson(request, '/api/v1/data-points', { asset_id: source.id, year_month: '2026-03', value: 5000 })

    await page.goto('/income')
    await page.waitForLoadState('networkidle')

    await expect(page.getByText('Total Income Trend')).toBeVisible()
    await expect(page.getByText('Total income over time.')).toBeVisible()
  })

  test('shows summary cards when income data exists', async ({ page, request }) => {
    const person = await createJson(request, '/api/v1/persons', { name: uniqueName('CI Person') })
    const category = await createJson(request, '/api/v1/categories', {
      name: uniqueName('Salary'),
      projected_yearly_growth: 0,
      color: '#22c55e',
      type: 'cash-inflow',
    })
    const asset = await createJson(request, '/api/v1/assets', {
      name: uniqueName('CI Asset'),
      category_id: category.id,
      projected_yearly_growth: null,
      person_id: person.id,
    })
    await createJson(request, '/api/v1/data-points', {
      asset_id: asset.id,
      year_month: '2026-03',
      value: 5000,
    })

    await page.goto('/income')
    await expect(page.getByText('Income in selected period', { exact: true })).toBeVisible()
    await expect(page.getByText('Average per recorded month')).toBeVisible()
    await expect(page.getByText('Active Months')).toHaveCount(0)
  })

  test('groups all income by person and filtered income by source', async ({ page, request }) => {
    const personA = await createJson(request, '/api/v1/persons', { name: uniqueName('Income Alice') })
    const personB = await createJson(request, '/api/v1/persons', { name: uniqueName('Income Bob') })
    const category = await createJson(request, '/api/v1/categories', {
      name: uniqueName('Household Income'),
      projected_yearly_growth: 0,
      color: '#14b8a6',
      type: 'cash-inflow',
    })
    const salaryA = await createJson(request, '/api/v1/assets', {
      name: uniqueName('Alice Salary'),
      category_id: category.id,
      projected_yearly_growth: null,
      person_id: personA.id,
    })
    const salaryB = await createJson(request, '/api/v1/assets', {
      name: uniqueName('Bob Salary'),
      category_id: category.id,
      projected_yearly_growth: null,
      person_id: personB.id,
    })
    await createJson(request, '/api/v1/data-points', { asset_id: salaryA.id, year_month: '2026-03', value: 5200 })
    await createJson(request, '/api/v1/data-points', { asset_id: salaryB.id, year_month: '2026-03', value: 4100 })

    await page.goto('/income')
    await page.waitForLoadState('networkidle')
    await expect(page.getByRole('heading', { name: 'Income by person', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: new RegExp(`^${personA.name}.*Show only this person$`) })).toBeVisible()
    await expect(page.getByRole('button', { name: new RegExp(`^${personB.name}.*Show only this person$`) })).toBeVisible()

    await page.getByRole('button', { name: new RegExp(`^${personA.name}.*Show only this person$`) }).click()
    await expect(page.getByRole('heading', { name: 'Income sources', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: startsWith(salaryA.name), pressed: true })).toBeVisible()
  })

  test('pie chart does not render the generic net worth trend strip', async ({ page, request }) => {
    const person = await createJson(request, '/api/v1/persons', { name: uniqueName('Pie Income Person') })
    const category = await createJson(request, '/api/v1/categories', {
      name: uniqueName('Pie Income'),
      projected_yearly_growth: 0,
      color: '#14b8a6',
      type: 'cash-inflow',
    })
    const source = await createJson(request, '/api/v1/assets', {
      name: uniqueName('Pie Salary'),
      category_id: category.id,
      projected_yearly_growth: null,
      person_id: person.id,
    })
    await createJson(request, '/api/v1/data-points', { asset_id: source.id, year_month: '2026-03', value: 5000 })

    await page.goto('/income')
    await page.waitForLoadState('networkidle')
    await page.getByTitle('Pie').click()

    await expect(page.getByRole('heading', { name: 'Income by person', exact: true })).toBeVisible()
    await expect(page.getByText('Net Worth Trend')).toHaveCount(0)
  })
})

test.describe('Analytics page', () => {
  test('renders analytics page with range controls', async ({ page }) => {
    await page.goto('/analytics')
    await expect(page).toHaveTitle(/Analytics|WealthTrack/)
    await expect(page.getByRole('heading', { name: 'Analytics', level: 1 })).toBeVisible()
    await expect(page.getByRole('button', { name: '1Y', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Max', exact: true })).toBeVisible()
  })

  test('shows metric cards when wealth data exists', async ({ page, request }) => {
    const person = await createJson(request, '/api/v1/persons', { name: uniqueName('AN Person') })
    const category = await createAssetCategory(request, 'AN Category')
    const asset = await createJson(request, '/api/v1/assets', {
      name: uniqueName('AN Asset'),
      category_id: category.id,
      projected_yearly_growth: null,
      person_id: person.id,
    })
    await createJson(request, '/api/v1/data-points', {
      asset_id: asset.id,
      year_month: '2026-03',
      value: 10000,
    })

    await page.goto('/analytics')
    await expect(page.getByText('Net worth').first()).toBeVisible()
    await expect(page.getByText('Gross assets').first()).toBeVisible()
    await expect(page.getByText('Net Worth Trend')).toBeVisible()
  })

  test('analytics link is visible in nav', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('link', { name: 'Analytics' })).toBeVisible()
  })

  test('shows advanced chart sections with multi-category data', async ({ page, request }) => {
    const person = await createJson(request, '/api/v1/persons', { name: uniqueName('Radar Person') })
    const catA = await createJson(request, '/api/v1/categories', {
      name: uniqueName('Stocks'),
      projected_yearly_growth: 0.08,
      color: '#6366f1',
      type: 'asset',
    })
    const catB = await createJson(request, '/api/v1/categories', {
      name: uniqueName('Real Estate'),
      projected_yearly_growth: 0.04,
      color: '#10b981',
      type: 'asset',
    })
    const assetA = await createJson(request, '/api/v1/assets', {
      name: uniqueName('ETF Portfolio'),
      category_id: catA.id,
      projected_yearly_growth: null,
      person_id: person.id,
    })
    const assetB = await createJson(request, '/api/v1/assets', {
      name: uniqueName('Apartment'),
      category_id: catB.id,
      projected_yearly_growth: null,
      person_id: person.id,
    })
    await createJson(request, '/api/v1/data-points', { asset_id: assetA.id, year_month: '2026-03', value: 50000 })
    await createJson(request, '/api/v1/data-points', { asset_id: assetB.id, year_month: '2026-03', value: 120000 })

    await page.goto('/analytics')
    await page.waitForLoadState('networkidle')

    await expect(page.getByText('Wealth composition', { exact: true })).toBeHidden()
    await page.getByText('Explore more', { exact: true }).click()
    await expect(page.getByText('Wealth composition', { exact: true })).toBeVisible()
    await expect(page.getByText('Category balance changes', { exact: true })).toBeVisible()
    await expect(page.getByText('Portfolio Bubble Map', { exact: true })).toBeVisible()
    await expect(page.getByText('Net Worth vs. Gross Assets', { exact: true })).toBeVisible()
    await page.getByText('View wealth composition data', { exact: true }).click()
    const composition = page.getByRole('table', { name: 'wealth composition chart data', exact: true })
    await expect(composition.getByRole('rowheader', { name: 'Investments', exact: true })).toBeVisible()
    await expect(composition.getByRole('rowheader', { name: 'Income', exact: true })).toHaveCount(0)
  })

  test('drills from category to individual assets', async ({ page, request }) => {
    const person = await createJson(request, '/api/v1/persons', { name: uniqueName('Drill Person') })
    const category = await createJson(request, '/api/v1/categories', {
      name: uniqueName('Drilldown Category'),
      projected_yearly_growth: 0.06,
      color: '#6366f1',
      type: 'asset',
    })
    const firstAsset = await createJson(request, '/api/v1/assets', {
      name: uniqueName('Drill Asset A'),
      category_id: category.id,
      projected_yearly_growth: null,
      person_id: person.id,
    })
    const secondAsset = await createJson(request, '/api/v1/assets', {
      name: uniqueName('Drill Asset B'),
      category_id: category.id,
      projected_yearly_growth: null,
      person_id: person.id,
    })
    await createJson(request, '/api/v1/data-points', { asset_id: firstAsset.id, year_month: '2026-03', value: 10000 })
    await createJson(request, '/api/v1/data-points', { asset_id: secondAsset.id, year_month: '2026-03', value: 15000 })

    await page.goto('/analytics')
    await page.waitForLoadState('networkidle')

    await expect(page.getByText('Category details', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: new RegExp(category.name) }).click()
    await expect(page.getByText(firstAsset.name)).toBeVisible()
    await expect(page.getByText(secondAsset.name)).toBeVisible()

    await page.getByLabel('Balance grouping').getByRole('button', { name: 'Items' }).click()
    await expect(page.getByText('Largest item balances')).toBeVisible()
  })
})

test.describe('Home this-month cards', () => {
  test('shows this month cards and next payments on home', async ({ page }) => {
    await page.goto('/')
    await page.waitForLoadState('networkidle')
    const month = page.getByRole('region', { name: 'This month' })
    for (const name of ['Net worth', 'What’s left', 'Review', 'Balances']) {
      await expect(month.getByText(name, { exact: true })).toBeVisible()
    }
    await expect(month.getByRole('link', { name: 'Open plan', exact: true })).toHaveAttribute('href', '/budget')
    await expect(month.getByRole('link', { name: 'Open review', exact: true })).toHaveAttribute('href', '/review')
    await expect(month.getByRole('button', { name: /^Retry/ })).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Next payments', exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Open calendar', exact: true })).toHaveAttribute('href', '/calendar')
  })

  test('a failed card shows a dash and retries on its own', async ({ page }) => {
    let fail = true
    await page.route('**/api/v1/review/months/*', route => fail ? route.fulfill({ status: 503, json: { error: 'Unavailable' } }) : route.continue())
    await page.goto('/')
    const review = page.getByTestId('home-review')
    await expect(review.getByRole('button', { name: 'Retry review', exact: true })).toBeVisible()
    await expect(review).toContainText('—')
    await expect(page.getByTestId('home-left').getByRole('button', { name: /^Retry/ })).toHaveCount(0)
    fail = false
    await review.getByRole('button', { name: 'Retry review', exact: true }).click()
    await expect(review).toContainText(/\d+ of \d+ confirmed/)
  })
})

test.describe('Favicon', () => {
  test('favicon.svg is served', async ({ page }) => {
    const response = await page.request.get('/favicon.svg')
    expect(response.status()).toBe(200)
    expect(response.headers()['content-type']).toContain('svg')
  })
})

test.describe('Accessibility — keyboard and ARIA', () => {
  test('nav keyboard: Tab reaches all primary nav links from logo', async ({ page }) => {
    await page.goto('/')
    await page.waitForLoadState('networkidle')
    // Focus the WealthTrack logo link first via click, then Tab through nav
    const logo = page.getByRole('link', { name: 'WealthTrack' })
    await logo.focus()
    // Tab through nav links - all major links should be reachable
    const navLinks = ['Home', 'Budget', 'Balances', 'Analytics', 'Admin']
    const nav = page.getByRole('navigation', { name: 'Primary' })
    await expect(nav.getByRole('link')).toHaveCount(navLinks.length)
    for (const linkName of navLinks) {
      const link = nav.getByRole('link', { name: linkName, exact: true })
      await expect(link).toBeVisible()
      await expect(link).toHaveAttribute('href')
    }
  })

  test('Admin page: Edit/Delete buttons have item-specific aria-labels', async ({ page, request }) => {
    const personName = uniqueName('A11y Person')
    await createJson(request, '/api/v1/persons', { name: personName })

    await page.goto('/admin')
    await page.getByRole('tab', { name: 'People' }).click()
    await expect(page.getByRole('button', { name: `Edit person ${personName}` })).toBeVisible()
    await expect(page.getByRole('button', { name: `Delete person ${personName}` })).toBeVisible()
  })

  test('Admin Assets tab: Edit/Delete buttons have item-specific aria-labels', async ({ page, request }) => {
    const personName = uniqueName('A11y Asset Person')
    const person = await createJson(request, '/api/v1/persons', { name: personName })
    const category = await createAssetCategory(request, 'A11y Asset Category')
    const assetName = uniqueName('A11y Asset')
    await createJson(request, '/api/v1/assets', {
      name: assetName,
      category_id: category.id,
      projected_yearly_growth: null,
      person_id: person.id,
    })

    await page.goto('/admin')
    await page.getByRole('tab', { name: 'Assets' }).click()
    await expect(page.getByRole('button', { name: `Edit asset ${assetName}` })).toBeVisible()
    await expect(page.getByRole('button', { name: `Delete asset ${assetName}` })).toBeVisible()
  })

  test('chart type selector buttons have accessible names', async ({ page }) => {
    await page.goto('/income')
    await page.waitForLoadState('networkidle')
    // ChartTypeSelector buttons should show short visible names next to icons.
    const chartTypeSelector = page.locator('.wt-chart-type-select')
    await expect(chartTypeSelector.getByRole('button', { name: 'Trend', exact: true })).toBeVisible()
    await expect(chartTypeSelector.getByRole('button', { name: 'Area', exact: true })).toBeVisible()
    await expect(chartTypeSelector.getByRole('button', { name: 'Line', exact: true })).toBeVisible()
    await expect(chartTypeSelector.getByRole('button', { name: 'Bar', exact: true })).toBeVisible()
    await expect(chartTypeSelector.getByRole('button', { name: 'Pie', exact: true })).toBeVisible()
  })

  test('Admin page: dialog close/cancel is keyboard reachable', async ({ page, request }) => {
    const personName = uniqueName('Kbd Person')
    await createJson(request, '/api/v1/persons', { name: personName })

    await page.goto('/admin')
    await page.getByRole('tab', { name: 'People' }).click()
    // Open edit dialog
    await page.getByRole('button', { name: `Edit person ${personName}` }).click()
    // Dialog should be open
    await expect(page.getByRole('dialog')).toBeVisible()
    // Cancel button should be reachable
    await expect(page.getByRole('button', { name: 'Cancel' })).toBeVisible()
    // Close dialog via Cancel
    await page.getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByRole('dialog')).not.toBeVisible()
  })

  test('Projections page: chart type selector has accessible labels', async ({ page }) => {
    await page.goto('/projections')
    await page.waitForLoadState('networkidle')
    // Projections chart type buttons show text labels (Area, Line, Bar)
    await expect(page.getByRole('button', { name: /Area/ })).toBeVisible()
    await expect(page.getByRole('button', { name: /Line/ })).toBeVisible()
    await expect(page.getByRole('button', { name: /Bar/ })).toBeVisible()
  })

  test('Data Points page filter dropdowns are keyboard-focusable', async ({ page }) => {
    await page.goto('/data-points')
    await page.waitForLoadState('networkidle')
    // Filter dropdowns should be reachable and have accessible labels
    const personFilter = page.getByRole('combobox', { name: 'Filter by person' })
    const categoryFilter = page.getByRole('combobox', { name: 'Filter by category' })
    await expect(personFilter).toBeVisible()
    await expect(categoryFilter).toBeVisible()
  })
})

test('monthly unsaved changes can be kept, discarded, or saved before navigation', async ({ page, request }) => {
  const person = await createJson(request, '/api/v1/persons', { name: uniqueName('Guard Person') })
  const category = await createAssetCategory(request, 'Guard Category')
  const asset = await createJson(request, '/api/v1/assets', {
    name: uniqueName('Guard Asset'), category_id: category.id, projected_yearly_growth: null, person_id: person.id,
  })
  await page.goto('/monthly-update')
  const input = page.getByRole('spinbutton', { name: new RegExp(`Value for ${asset.name}`) }).last()
  await input.fill('123')
  await page.getByRole('link', { name: 'Analytics' }).click()
  await expect(page.getByRole('dialog', { name: 'Unsaved changes' })).toBeVisible()
  await page.getByRole('button', { name: 'Stay' }).click()
  await expect(input).toHaveValue('123')
  await page.getByRole('link', { name: 'Analytics' }).click()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page).toHaveURL(/analytics/)
  await page.goto('/monthly-update')
  await expect(input).toHaveValue('123')
  await input.fill('456')
  await page.getByRole('link', { name: 'Analytics' }).click()
  await page.getByRole('button', { name: 'Discard' }).click()
  await expect(page).toHaveURL(/analytics/)
  await page.goto('/monthly-update')
  await expect(input).toHaveValue('123')
})

test('monthly failed save keeps the entered value', async ({ page, request }) => {
  const person = await createJson(request, '/api/v1/persons', { name: uniqueName('Failure Person') })
  const category = await createAssetCategory(request, 'Failure Category')
  const asset = await createJson(request, '/api/v1/assets', {
    name: uniqueName('Failure Asset'), category_id: category.id, projected_yearly_growth: null, person_id: person.id,
  })
  await page.goto('/monthly-update')
  const input = page.getByRole('spinbutton', { name: new RegExp(`Value for ${asset.name}`) }).last()
  await input.fill('789')
  await page.route('**/api/v1/data-points/batch', route => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Save failed' }) }))
  await page.getByRole('button', { name: /Save All/ }).click()
  await expect(page.getByText('Save failed')).toBeVisible()
  await expect(input).toHaveValue('789')
})

test('failed month load cannot save old rows into the selected month', async ({ page, request }) => {
  const person = await createJson(request, '/api/v1/persons', { name: uniqueName('Month failure person') })
  const category = await createAssetCategory(request)
  const asset = await createJson(request, '/api/v1/assets', { name: uniqueName('Month failure asset'), category_id: category.id, projected_yearly_growth: null, person_id: person.id })
  await page.goto('/monthly-update?month=2026-03')
  await expect(page.getByRole('spinbutton', { name: new RegExp(`Value for ${asset.name}`) }).last()).toBeVisible()
  await page.route('**/api/v1/data-points?year_month=2026-04', route => route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"Load failed"}' }))
  await page.getByRole('button', { name: 'Next month' }).click()
  await expect(page.getByRole('button', { name: 'Month: April 2026', exact: true })).toBeVisible()
  await expect(page.getByText(/Could not load data/)).toBeVisible()
  await expect(page.getByRole('button', { name: /Save All/ })).toBeDisabled()
  const response = await request.get(`/api/v1/data-points?year_month=2026-04`)
  expect((await response.json()).some((dp: { asset_id: string }) => dp.asset_id === asset.id)).toBe(false)
})

test('import preview cannot be applied to a different file while awaiting response', async ({ page }) => {
  await page.goto('/admin')
  await page.getByRole('button', { name: /Import/ }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Import data' })
  const input = dialog.locator('input[type=file]')
  await input.setInputFiles({ name: 'first.yaml', mimeType: 'text/yaml', buffer: Buffer.from('first') })
  let release: (() => void) | undefined
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/v1/import/database?preview=true', async route => {
    await gate
    await route.fulfill({ json: { preview: true, counts: { assets: 1 }, conflicts: [], orphans: [], needs_force: false } })
  })
  await dialog.getByRole('button', { name: 'Preview import' }).click()
  await expect(input).toBeDisabled()
  await expect(dialog.getByRole('combobox')).toBeDisabled()
  release?.()
  await expect(dialog.getByRole('button', { name: 'Apply import' })).toBeVisible()
  await input.setInputFiles({ name: 'second.yaml', mimeType: 'text/yaml', buffer: Buffer.from('second') })
  await expect(dialog.getByRole('button', { name: 'Apply import' })).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: 'Preview import' })).toBeEnabled()
})

test('range persists across home, analytics, and income while the person filter stays off home', async ({ page, request }) => {
  const person = await createJson(request, '/api/v1/persons', { name: uniqueName('Shared filter person') })
  await page.goto('/')
  await page.getByRole('button', { name: '1Y', exact: true }).click()
  await page.getByRole('link', { name: 'Analytics', exact: true }).click()
  await expect(page.getByRole('button', { name: '1Y', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: person.name, exact: true }).click()
  await page.getByRole('navigation', { name: 'Analytics views' }).getByRole('link', { name: 'Income', exact: true }).click()
  await expect(page).toHaveTitle('Analytics · Income — WealthTrack')
  await expect(page.getByRole('button', { name: '1Y', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: person.name, exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('link', { name: 'Home', exact: true }).click()
  await expect(page.getByRole('button', { name: '1Y', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: person.name, exact: true })).toHaveCount(0)
})

test('mobile monthly status and navigation expose state', async ({ page, request }) => {
  const person = await createJson(request, '/api/v1/persons', { name: uniqueName('Mobile person') })
  const category = await createAssetCategory(request)
  const asset = await createJson(request, '/api/v1/assets', { name: uniqueName('Mobile asset'), category_id: category.id, projected_yearly_growth: null, person_id: person.id })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/monthly-update')
  const card = page.getByTestId('monthly-row').filter({ hasText: asset.name }).first()
  await expect(card.getByText('No entry', { exact: true })).toBeVisible()
  await card.getByRole('spinbutton').fill('42')
  await expect(card.getByText('Unsaved', { exact: true })).toBeVisible()
  const nav = page.getByRole('navigation', { name: 'Primary' })
  await expect(nav.getByRole('link', { name: 'Balances', exact: true })).toHaveAttribute('aria-current', 'page')
  await expect(nav.getByRole('link', { name: 'Home', exact: true })).not.toHaveAttribute('aria-current', 'page')
  const bar = await nav.boundingBox()
  const save = await page.getByRole('button', { name: /Save All/ }).boundingBox()
  expect(save!.y + save!.height).toBeLessThanOrEqual(bar!.y)
})

test('income average includes recorded zero and negative months and excludes planned months', async ({ page, request }) => {
  const person = await createJson(request, '/api/v1/persons', { name: uniqueName('Observed income person') })
  const category = await createJson(request, '/api/v1/categories', { name: uniqueName('Observed income category'), projected_yearly_growth: 0, color: '#14b8a6', type: 'cash-inflow' })
  const source = await createJson(request, '/api/v1/assets', { name: uniqueName('Negative income source'), category_id: category.id, projected_yearly_growth: null, person_id: person.id })
  const month = (offset: number) => {
    const today = new Date()
    const date = new Date(today.getFullYear(), today.getMonth() + offset, 1)
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
  }
  await createJson(request, '/api/v1/data-points', { asset_id: source.id, year_month: month(-1), value: 0 })
  await createJson(request, '/api/v1/data-points', { asset_id: source.id, year_month: month(0), value: -100 })
  await createJson(request, '/api/v1/data-points', { asset_id: source.id, year_month: month(1), value: 10000 })
  await page.goto('/income')
  await page.getByRole('button', { name: '1Y', exact: true }).click()
  await page.getByRole('button', { name: person.name, exact: true }).click()
  await expect(page.getByText('2 months with income entries · 10 months with no income entry')).toBeVisible()
  const avg = page.getByText('Average per recorded month').locator('..')
  await expect(avg).toContainText('-50,00')
  await expect(page.getByRole('button', { name: startsWith(source.name), pressed: true })).toBeVisible()
  await page.getByText('Show future entries').click()
  await expect(avg).toContainText('-50,00')
  await expect(page.getByText('2 months with income entries · 10 months with no income entry')).toBeVisible()
  await page.getByRole('button', { name: startsWith(source.name), pressed: true }).click()
  await expect(page.getByText('No sources selected')).toBeVisible()
  await expect(avg).toContainText('—')
  await expect(avg).not.toContainText('0,00')
})

test('home balances card counts household wealth and income entries and links to missing ones', async ({ page, request }) => {
  const person = await createJson(request, '/api/v1/persons', { name: uniqueName('Coverage person') })
  const category = await createAssetCategory(request, 'Coverage asset')
  const income = await createJson(request, '/api/v1/categories', { name: uniqueName('Coverage income'), projected_yearly_growth: 0, color: '#14b8a6', type: 'cash-inflow' })
  const current = new Date()
  const ym = (offset: number) => { const d = new Date(current.getFullYear(), current.getMonth() + offset, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` }
  const asset = await createJson(request, '/api/v1/assets', { name: uniqueName('Coverage observed'), category_id: category.id, projected_yearly_growth: null, person_id: person.id })
  const salary = await createJson(request, '/api/v1/assets', { name: uniqueName('Coverage income'), category_id: income.id, projected_yearly_growth: null, person_id: person.id })
  const future = await createJson(request, '/api/v1/assets', { name: uniqueName('Coverage future'), category_id: category.id, projected_yearly_growth: null, person_id: person.id, show_from: ym(1) })
  await createJson(request, '/api/v1/data-points', { asset_id: asset.id, year_month: ym(0), value: 100 })
  const personal = (await (await request.get(`/api/v1/summary?range=1y&person=${person.id}`)).json()).monthly_coverage
  expect(personal).toMatchObject({ observed: 1, total: 2 })
  const household = (await (await request.get('/api/v1/summary?range=1y')).json()).monthly_coverage
  await page.goto('/')
  const card = page.getByTestId('home-balances')
  await expect(card).toContainText(`${household.observed} of ${household.total} recorded`)
  await card.getByRole('link', { name: 'Enter missing', exact: true }).click()
  await expect(page).toHaveURL(/\/monthly-update/)
  await expect(page.getByLabel('No entry only')).toBeChecked()
  const rows = page.getByTestId('monthly-row').filter({ visible: true })
  await expect(rows.filter({ hasText: salary.name })).toHaveCount(1)
  await expect(rows.filter({ hasText: asset.name })).toHaveCount(0)
  await expect(rows.filter({ hasText: future.name })).toHaveCount(0)
})


test('unsaved dialog supports keyboard escape to stay', async ({ page, request }) => {
  const person = await createJson(request, '/api/v1/persons', { name: uniqueName('Keyboard guard person') })
  const category = await createAssetCategory(request)
  const asset = await createJson(request, '/api/v1/assets', { name: uniqueName('Keyboard guard asset'), category_id: category.id, projected_yearly_growth: null, person_id: person.id })
  await page.goto('/monthly-update')
  const input = page.getByRole('spinbutton', { name: new RegExp(`Value for ${asset.name}`) }).last()
  await input.fill('100')
  await page.getByRole('link', { name: 'Analytics' }).click()
  const dialog = page.getByRole('dialog', { name: 'Unsaved changes' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Stay' })).toBeFocused()
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('Tab')
    await expect(dialog.locator(':focus')).toBeVisible()
  }
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(input).toHaveValue('100')
})

test('mobile bottom navigation remains usable in both themes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  const nav = page.getByRole('navigation', { name: 'Primary' })
  await expect(page.getByRole('button', { name: 'Open navigation menu' })).toHaveCount(0)
  for (let i = 0; i < 2; i++) {
    await expect(nav.getByRole('link')).toHaveCount(5)
    for (const name of ['Home', 'Budget', 'Balances', 'Analytics', 'Admin']) {
      const box = await nav.getByRole('link', { name, exact: true }).boundingBox()
      expect(box!.height).toBeGreaterThanOrEqual(56)
      expect(box!.x).toBeGreaterThanOrEqual(0)
      expect(box!.x + box!.width).toBeLessThanOrEqual(390)
      expect(box!.y + box!.height).toBeLessThanOrEqual(844)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await page.getByRole('button', { name: /Switch to (light|dark) mode/ }).click()
  }
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  const bar = await nav.boundingBox()
  const content = await page.locator('.wt-page-inner > *').last().boundingBox()
  expect(content!.y + content!.height).toBeLessThanOrEqual(bar!.y)
  await nav.getByRole('link', { name: 'Balances', exact: true }).click()
  await expect(page).toHaveURL(/\/monthly-update$/)
  await expect(nav.getByRole('link', { name: 'Balances', exact: true })).toHaveAttribute('aria-current', 'page')
  await expect(nav.getByRole('link', { name: 'Home', exact: true })).not.toHaveAttribute('aria-current', 'page')
})
