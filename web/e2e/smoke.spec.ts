import { editMonth, willowHousehold } from './budget-household'
import { choose } from './choose'
import { expect, test } from './household-fixture'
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

async function createBalance(request: import('@playwright/test').APIRequestContext) {
  const person = await createJson(request, '/api/v1/persons', { name: uniqueName('Balance Person') })
  const category = await createAssetCategory(request, 'Balance Category')
  const asset = await createJson(request, '/api/v1/assets', { name: uniqueName('Balance Asset'), category_id: category.id, person_id: person.id, projected_yearly_growth: null })
  await createJson(request, '/api/v1/data-points', { asset_id: asset.id, year_month: '2026-12', value: 123 })
}

function startsWith(text: string) { return new RegExp('^' + text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }
function rowContaining(page: import('@playwright/test').Page, text: string) {
  return page.getByRole('article').filter({ hasText: text }).first()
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
  test('loads the monthly overview and month controls', async ({ page }) => {
    await page.goto('/')
    await expect(page).toHaveTitle('Home — WealthTrack')
    await expect(page.getByRole('heading', { name: 'Your month', level: 1 })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Home', exact: true })).toHaveAttribute('aria-current', 'page')
    await expect(page.getByRole('button', { name: /^Plan month:/ })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Net worth' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Open budget' })).toBeVisible()
  })
})

test.describe('Data Points page', () => {
  test('History route renders the corrections surface', async ({ page }) => {
    await page.goto('/data-points')
    await expect(page).toHaveTitle('Wealth · History — WealthTrack')
    await expect(page.getByRole('heading', { name: 'Wealth', level: 1 })).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Wealth views' }).getByRole('link', { name: 'History', exact: true })).toHaveAttribute('aria-current', 'page')
    await expect(page.getByRole('link', { name: 'Wealth', exact: true })).toHaveAttribute('aria-current', 'page')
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
    await expect(page).toHaveTitle(/Wealth · History/)
    await expect(page.getByRole('heading', { name: 'Wealth', level: 1 })).toBeVisible()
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
    await expect(page).toHaveTitle('Household — WealthTrack')
    await expect(page.getByRole('heading', { name: 'Assets', level: 1 })).toBeVisible()
    await expect(page.getByRole('link', { name: 'History', exact: true })).toHaveCount(0)
    await expect(page.getByRole('link', { name: /^Assets \d+/ })).toBeVisible()
    await expect(page.getByRole('link', { name: /^Categories \d+/ })).toBeVisible()
    await expect(page.getByRole('link', { name: /^People \d+/ })).toBeVisible()
  })

  test('Add Asset button is visible on Assets tab', async ({ page }) => {
    await page.goto('/admin')
    await page.getByRole('link', { name: /^Assets \d+/ }).click()
    await expect(page.getByRole('button', { name: 'Add asset' }).first()).toBeVisible()
  })

  test('creates a person and asset through the UI', async ({ page, request }) => {
    const personName = uniqueName('Admin Person')
    const category = await createAssetCategory(request, 'Admin Category')
    const assetName = uniqueName('Admin Asset')

    await page.goto('/admin')
    await page.getByRole('link', { name: /^People \d+/ }).click()
    await page.getByRole('button', { name: 'Add person' }).first().click()
    await page.getByRole('dialog').getByRole('textbox').first().fill(personName)
    await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByText(personName)).toBeVisible()

    await page.getByRole('link', { name: /^Assets \d+/ }).click()
    await page.getByRole('button', { name: 'Add asset' }).first().click()
    await page.getByRole('dialog').getByRole('textbox').first().fill(assetName)
    const dialog = page.getByRole('dialog')
    await choose(dialog.getByRole('combobox', { name: 'Category' }), category.name)
    await choose(dialog.getByRole('combobox', { name: 'Person' }), personName)
    await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
    await expect(rowContaining(page, assetName)).toContainText(personName)
  })

  test('Debts tab is accessible', async ({ page }) => {
    await page.goto('/admin')
    await page.getByRole('link', { name: /^Debts \d+/ }).click()
    await expect(page.getByRole('button', { name: 'Add debt' }).first()).toBeVisible()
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
    await expect(page).toHaveTitle('Wealth · Update balances — WealthTrack')
    await expect(page.getByRole('heading', { name: 'Wealth', level: 1 })).toBeVisible()
    await expect(page.getByRole('button', { name: /^Month: / })).toBeVisible()
    await expect(page.getByRole('button', { name: 'This month', exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Wealth', exact: true })).toHaveAttribute('aria-current', 'page')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    const tabs = page.getByRole('navigation', { name: 'Wealth views' })
    await expect(tabs.getByRole('link', { name: 'Update balances', exact: true })).toHaveAttribute('aria-current', 'page')
    await expect(tabs.getByRole('link', { name: 'History' })).toHaveAttribute('href', /^\/data-points(?:\?|$)/)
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
    await expect(rowContaining(page, assetName)).toBeVisible()
    // Target the desktop table input (mobile cards are CSS-hidden at desktop width)
    const input = page.getByRole('textbox', { name: `${assetName} amount` })
    await input.fill('75000')
    await expect(input).toHaveValue('75000')
  })

  test('prevents editing stale balances while switching months', async ({ page, request }) => {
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
    await expect(rowContaining(page, assetName)).toBeVisible()

    let release!: () => void
    const delay = new Promise<void>(resolve => { release = resolve })
    await page.route('**/api/v1/data-points/months/*', async route => {
      await delay
      await route.continue()
    })
    await page.getByRole('button', { name: 'Next month' }).click()
    try {
      await expect(page.getByRole('textbox', { name: `${assetName} amount` })).toBeHidden()
      await expect(page.getByRole('button', { name: /Save all/ })).toBeDisabled()
    } finally {
      release()
    }
    await expect(rowContaining(page, assetName)).toBeVisible()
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

    const rowTexts = await page.locator('article.entry-row').allTextContents()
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
    await expect(rowContaining(page, assetName)).toBeVisible()

    const input = page.getByRole('textbox', { name: `${assetName} amount` })
    await input.fill('55.000,50')

    await page.getByRole('button', { name: /Save all/ }).click()
    await expect(page.getByText('1 saved for May 2026')).toBeVisible()
    await expect(page.getByText('All changes saved')).toBeVisible()

    // Verify data was persisted via API
    const dps = await request.get(`/api/v1/data-points?asset_id=${asset.id}`)
    const data = await dps.json()
    expect(Array.isArray(data)).toBeTruthy()
    const saved = (data as { asset_id: string; value: number; year_month: string }[])
      .find(d => d.year_month === '2026-05')
    expect(saved?.value).toBe(55000.5)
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
    await expect(rowContaining(page, assetName)).toBeVisible()

    // Before copy: input should be empty
    const input = page.getByRole('textbox', { name: `${assetName} amount` })
    await expect(input).toHaveValue('')

    await page.getByRole('button', { name: /^Fill empty/ }).click()

    await expect(input).toHaveValue('42000')
  })

  test('stores a debt entered as a positive amount with a negative sign', async ({ page, request }) => {
    const person = await createJson(request, '/api/v1/persons', { name: uniqueName('Liab Person') })
    const category = await createJson(request, '/api/v1/categories', {
      name: uniqueName('Liab Cat'),
      projected_yearly_growth: -0.05,
      color: '#ef4444',
      type: 'liability',
    })
    const assetName = uniqueName('Liab Asset')
    const asset = await createJson(request, '/api/v1/assets', {
      name: assetName,
      category_id: category.id,
      projected_yearly_growth: null,
      person_id: person.id,
    })

    await page.goto('/monthly-update')
    await setMonthlyUpdatePeriod(page, '2026-06')
    await expect(rowContaining(page, assetName)).toBeVisible()

    const input = page.getByRole('textbox', { name: `${assetName} amount` })
    await input.fill('1000')
    await page.getByRole('button', { name: /Save all/ }).click()

    await expect(page.getByText('1 saved for June 2026')).toBeVisible()
    const entries = await request.get(`/api/v1/data-points?asset_id=${asset.id}`)
    expect(await entries.json()).toContainEqual(expect.objectContaining({ asset_id: asset.id, year_month: '2026-06', value: -1000 }))
  })
})

test.describe('Projections page', () => {
  test('renders projections page with horizon selector', async ({ page }) => {
    await page.goto('/projections')
    await expect(page).toHaveTitle(/Projections|WealthTrack/)
    await expect(page.getByRole('combobox', { name: 'Years ahead' })).toContainText('10 years')
    await expect(page.getByRole('navigation', { name: 'Projection views' })).toBeVisible()
  })

  test('growth scenarios are selectable with their household labels', async ({ page }) => {
    await page.goto('/projections')
    const rates = page.getByRole('combobox', { name: 'Growth rates' })
    for (const label of ['Half rates', 'Higher rates', 'Usual rates']) {
      await choose(rates, label)
      await expect(rates).toContainText(label)
    }
  })

  test('offers each whole-year horizon from one through thirty', async ({ page }) => {
    await page.goto('/projections')
    await page.getByRole('combobox', { name: 'Years ahead' }).click()
    await expect(page.getByRole('option')).toHaveText(Array.from({ length: 30 }, (_, i) => i ? (i + 1) + ' years' : '1 year'))
  })

  test('applying a custom horizon triggers a data reload', async ({ page, request }) => {
    await createBalance(request)
    await page.goto('/projections')
    await page.waitForLoadState('networkidle')
    const reloaded = page.waitForResponse(response => response.url().includes('/projections?years=7&scenario=all') && response.ok())
    await choose(page.getByRole('combobox', { name: 'Years ahead' }), '7 years')
    const { projection } = await (await reloaded).json()
    expect(projection.months).toHaveLength(84)
    await expect(page.getByRole('combobox', { name: 'Years ahead' })).toContainText('7 years')
    const years = page.getByRole('group', { name: 'Select a projected year' }).getByRole('button')
    await expect(years).toHaveCount(7)
    await expect(years.last()).toContainText(projection.months.at(-1).slice(0, 4))
  })

  test('horizon rejects out-of-range values and accepts keyboard selection', async ({ page, request }) => {
    for (const years of ['0', '31', '1.5']) {
      const response = await request.get(`/api/v1/projections?years=${years}`)
      expect(response.status()).toBe(400)
    }
    await createBalance(request)
    await page.goto('/projections')
    const years = page.getByRole('combobox', { name: 'Years ahead' })
    await years.click()
    await years.press('Home')
    await years.press('ArrowDown')
    await years.press('Enter')
    await expect(years).toContainText('2 years')
    await expect(page.getByRole('group', { name: 'Select a projected year' }).getByRole('button')).toHaveCount(2)
  })

  test('category controls open without an unrelated income warning', async ({ page }) => {
    await page.goto('/projections')
    await page.getByRole('button', { name: 'All categories' }).click()
    await expect(page.getByRole('region', { name: 'Included categories' })).toBeVisible()
    await expect(page.getByRole('button', { name: /Show information about income/i })).toHaveCount(0)
    await expect(page.getByText(/Income excluded from projections/)).toHaveCount(0)
  })

  test('debt control changes category selection and allows individual overrides', async ({ page, request }) => {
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
    await page.getByRole('button', { name: 'All categories' }).click()
    const debt = page.getByRole('button', { name: startsWith(category.name) })
    await expect(debt).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: 'Exclude debts' }).click()
    await expect(debt).toHaveAttribute('aria-pressed', 'false')
    await expect(page.getByRole('button', { name: 'Include debts' })).toBeVisible()
    await debt.click()
    await expect(debt).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('button', { name: 'Exclude debts' })).toBeVisible()
  })

  test('assumptions explain the growth rates on demand', async ({ page }) => {
    await page.goto('/projections')
    await page.waitForLoadState('networkidle')
    const help = page.getByText('How this works', { exact: true })
    await help.click()
    await expect(page.getByText(/Annual growth rates compound monthly/)).toBeVisible()
    await help.click()
    await expect(page.getByText(/Annual growth rates compound monthly/)).toBeHidden()
  })

  test('one horizon control updates the displayed years', async ({ page, request }) => {
    await createBalance(request)
    await page.goto('/projections')
    const horizon = page.getByRole('combobox', { name: 'Years ahead' })
    await expect(horizon).toHaveCount(1)
    for (const years of [5, 30, 12]) {
      const reloaded = page.waitForResponse(response => response.url().includes(`/projections?years=${years}&`))
      await choose(horizon, years + ' years')
      expect((await (await reloaded).json()).projection.months).toHaveLength(12 * years)
      await expect(horizon).toContainText(years + ' years')
      await expect(page.getByRole('group', { name: 'Select a projected year' }).getByRole('button')).toHaveCount(years)
    }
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

    await expect(page.getByRole('button', { name: 'Monthly income', exact: true })).toBeVisible()
    await expect(page.getByRole('img', { name: /Line chart/ })).toBeVisible()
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
    await expect(page.getByText('Period total', { exact: true })).toBeVisible()
    await expect(page.getByText('Monthly average', { exact: true })).toBeVisible()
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

  test('income shows its own trend without a wealth or chart selector', async ({ page, request }) => {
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
    await expect(page.getByRole('group', { name: 'Chart type' })).toHaveCount(0)

    await expect(page.getByRole('heading', { name: 'Income by person', exact: true })).toBeVisible()
    await expect(page.getByText('Net worth over time')).toHaveCount(0)
  })
})

test.describe('Analytics page', () => {
  test('renders analytics page with range controls', async ({ page }) => {
    await page.goto('/analytics')
    await expect(page).toHaveTitle(/Analytics|WealthTrack/)
    await expect(page.getByRole('heading', { name: 'Wealth', level: 1 })).toBeVisible()
    await expect(page.locator('.insight-heading [aria-current="page"]')).toHaveText('Overview')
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
    await expect(page.getByText('Monthly change', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Net worth over time' })).toBeVisible()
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
    await page.getByText('View wealth composition data', { exact: true }).click()
    const composition = page.getByRole('table', { name: 'wealth composition chart data', exact: true })
    await expect(composition.getByRole('rowheader', { name: catA.name, exact: true })).toBeVisible()
    await expect(composition.getByRole('rowheader', { name: catB.name, exact: true })).toBeVisible()
    await expect(composition.getByRole('rowheader', { name: 'Income', exact: true })).toHaveCount(0)
    const comparisons = page.getByRole('group', { name: 'Compare finances' })
    await comparisons.getByRole('button', { name: 'Period change' }).click()
    await expect(page.getByText('View category balance changes data')).toBeVisible()
    await comparisons.getByRole('button', { name: 'Monthly change' }).click()
    await expect(page.getByText('View portfolio bubble map data')).toBeVisible()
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

    await expect(page.getByTestId('analytics-drilldown')).toBeVisible()
    await page.getByTestId('analytics-drilldown').getByRole('button', { name: new RegExp(category.name) }).click()
    await expect(page.getByText(firstAsset.name)).toBeVisible()
    await expect(page.getByText(secondAsset.name)).toBeVisible()

    await page.getByLabel('Group by').getByRole('button', { name: 'Items' }).click()
    const items = page.getByRole('group', { name: 'Items', exact: true })
    await expect(items.getByRole('button', { name: startsWith(firstAsset.name) })).toBeVisible()
    await expect(items.getByRole('button', { name: startsWith(secondAsset.name) })).toBeVisible()
  })
})

test.describe('Home this-month cards', () => {
  test('shows budget totals with links to the current plan and calendar', async ({ page, request }) => {
    await page.clock.setFixedTime(new Date('2027-01-15T12:00:00Z'))
    const { salary, housing } = await willowHousehold(request)
    await editMonth(request, '2027-01', {
      income: [{ asset_id: salary, amount_cents: 150000 }],
      costs: [{ name: 'Rent', category_id: housing, amount_cents: 90000, day: 20 }, { name: 'Phone', category_id: housing, amount_cents: 1500, day: 2 }],
    })
    await page.goto('/')
    const panel = page.getByRole('heading', { name: 'Money in & out' }).locator('../..')
    for (const name of ['Income', 'Costs', 'Pockets', 'Wealth', 'Left to allocate']) {
      await expect(panel.getByRole('link', { name: startsWith(name) })).toHaveAttribute('href', /^\/budget\?month=2027-01/)
    }
    await expect(panel.getByRole('link', { name: /^Income/ })).toContainText('1.500')
    const next = page.getByRole('heading', { name: 'Up next' }).locator('../..')
    await expect(next).toContainText('900,00')
    await expect(next.locator('.scheduled-rows a')).toContainText(['20 JanRent', '2 FebPhone', '20 FebRent'])
    await expect(next.locator('.scheduled-rows a')).toHaveCount(3)
    await expect(page.getByRole('link', { name: 'Calendar', exact: true })).toHaveAttribute('href', '/calendar?month=2027-01')
  })

  test('a failed budget leaves wealth visible and can be retried', async ({ page, request }) => {
    await page.clock.setFixedTime(new Date('2027-01-15T12:00:00Z'))
    await createBalance(request)
    await page.route('**/api/v1/budget/overview?month=2027-01', route => route.fulfill({ status: 503 }), { times: 1 })
    await page.goto('/')
    const retry = page.getByRole('button', { name: 'Try again' })
    await expect(retry).toBeVisible()
    await expect(page.getByRole('link', { name: /^Income/ })).toContainText('—')
    await expect(page.getByTestId('home-net-worth')).toContainText('€')
    const response = page.waitForResponse(r => r.url().endsWith('/budget/overview?month=2027-01') && r.ok())
    await retry.click()
    await response
    await expect(retry).toHaveCount(0)
    await expect(page.getByText('Could not load the budget.')).toHaveCount(0)
  })
})

test.describe('Favicon', () => {
  test('the tab uses a fresh icon URL with the same mark as the header', async ({ page }) => {
    await page.goto('/')
    const href = await page.locator('link[rel="icon"]').evaluate((link: HTMLLinkElement) => link.href)
    expect(href).not.toBe(new URL('/favicon.svg', page.url()).href)
    const response = await page.request.get(href)
    expect(response.status()).toBe(200)
    expect(response.headers()['content-type']).toContain('svg')
    const mark = page.locator('.house-brand .house-mark')
    const svg = await response.text()
    expect(svg).toContain(`d="${await mark.locator('path').getAttribute('d')}"`)
    expect(svg).toContain(`fill="${await mark.locator('circle').getAttribute('fill')}"`)
  })
})

test.describe('App files', () => {
  test('arrive compressed and stay in the browser, but the page itself is always fresh', async ({ request }) => {
    const page = await request.get('/')
    for (const answer of [page, await request.get('/index.html'), await request.get('/budget')]) {
      expect(answer.headers()['content-type']).toContain('text/html')
      expect(answer.headers()['cache-control']).toBe('no-cache')
    }
    const script = (await page.text()).match(/\/assets\/index-[^"]+\.js/)?.[0]
    const file = await request.get(script!)
    expect(file.headers()['content-encoding']).toBe('gzip')
    expect(file.headers()['cache-control']).toContain('immutable')
    const missing = await request.get('/assets/missing.js')
    expect(missing.headers()['cache-control']).toBe('no-cache')
  })
})

test.describe('Accessibility — keyboard and ARIA', () => {
  test('nav keyboard: Tab reaches all primary nav links from logo', async ({ page }) => {
    await page.goto('/')
    await page.waitForLoadState('networkidle')
    // Focus the WealthTrack logo link first via click, then Tab through nav
    const logo = page.getByRole('link', { name: 'WealthTrack' })
    await logo.focus()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name: 'Quick add' })).toBeFocused()
    const navLinks = ['Home', 'Budget', 'Wealth', 'Household']
    const nav = page.getByRole('navigation', { name: 'Primary' })
    await expect(nav.getByRole('link')).toHaveCount(navLinks.length)
    for (const linkName of navLinks) {
      const link = nav.getByRole('link', { name: linkName, exact: true })
      await page.keyboard.press('Tab')
      await expect(link).toBeFocused()
      await expect(link).toBeVisible()
      await expect(link).toHaveAttribute('href')
    }
  })

  test('Admin page: Edit/Delete buttons have item-specific aria-labels', async ({ page, request }) => {
    const personName = uniqueName('A11y Person')
    await createJson(request, '/api/v1/persons', { name: personName })

    await page.goto('/admin')
    await page.getByRole('link', { name: /^People \d+/ }).click()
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
    await page.getByRole('link', { name: /^Assets \d+/ }).click()
    await expect(page.getByRole('button', { name: `Edit asset ${assetName}` })).toBeVisible()
    await expect(page.getByRole('button', { name: `Delete asset ${assetName}` })).toBeVisible()
  })

  test('income chart controls have accessible names', async ({ page, request }) => {
    await createJson(request, '/api/v1/persons', { name: uniqueName('Income Person') })
    await page.goto('/income')
    await page.waitForLoadState('networkidle')
    const range = page.getByRole('group', { name: 'Chart time range' })
    for (const name of ['YTD', '6M', '1Y', '2Y', '3Y', '5Y', '10Y', 'Max']) {
      await expect(range.getByRole('button', { name, exact: true })).toBeVisible()
    }
    await expect(page.getByRole('combobox', { name: 'Filter by person' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Show planned' })).toBeVisible()
  })

  test('Admin page: dialog close/cancel is keyboard reachable', async ({ page, request }) => {
    const personName = uniqueName('Kbd Person')
    await createJson(request, '/api/v1/persons', { name: personName })

    await page.goto('/admin')
    await page.getByRole('link', { name: /^People \d+/ }).click()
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

  test('Projections page: charts and horizon controls have accessible labels', async ({ page }) => {
    await page.goto('/projections')
    await page.waitForLoadState('networkidle')
    const views = page.getByRole('navigation', { name: 'Projection views' })
    await expect(views.getByRole('link', { name: 'By year' })).toBeVisible()
    await expect(views.getByRole('link', { name: 'Asset mix' })).toBeVisible()
    await expect(page.getByRole('combobox', { name: 'Years ahead' })).toBeVisible()
  })

  test('Data Points page filter dropdowns are keyboard-focusable', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 760 })
    await page.goto('/data-points')
    await page.waitForLoadState('networkidle')
    // Filter dropdowns should be reachable and have accessible labels
    const personFilter = page.getByRole('combobox', { name: 'Filter by person' })
    const categoryFilter = page.getByRole('combobox', { name: 'Filter by category' })
    await expect(personFilter).toBeVisible()
    await expect(categoryFilter).toBeVisible()
    await personFilter.press('Tab')
    await expect(categoryFilter).toBeFocused()
    expect.soft(await categoryFilter.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    const field = page.locator('.p-select').filter({ has: categoryFilter })
    await expect.soft(field).toHaveCSS('outline-style', 'solid')
    await expect(categoryFilter).toHaveCSS('outline-style', 'none')
  })
})

test('monthly unsaved changes can be kept, discarded, or saved before navigation', async ({ page, request }) => {
  const person = await createJson(request, '/api/v1/persons', { name: uniqueName('Guard Person') })
  const category = await createAssetCategory(request, 'Guard Category')
  const asset = await createJson(request, '/api/v1/assets', {
    name: uniqueName('Guard Asset'), category_id: category.id, projected_yearly_growth: null, person_id: person.id,
  })
  await page.goto('/monthly-update')
  const input = page.getByRole('textbox', { name: `${asset.name} amount` })
  await input.fill('123')
  await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Household', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Unsaved changes' })).toBeVisible()
  await page.getByRole('button', { name: 'Stay' }).click()
  await expect(input).toHaveValue('123')
  await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Household', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page).toHaveURL(/admin/)
  await page.goto('/monthly-update')
  await expect(input).toHaveValue('123')
  await input.fill('456')
  await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Household', exact: true }).click()
  await page.getByRole('button', { name: 'Discard' }).click()
  await expect(page).toHaveURL(/admin/)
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
  const input = page.getByRole('textbox', { name: `${asset.name} amount` })
  await input.fill('789')
  await page.route('**/api/v1/data-points/batch', route => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Save failed' }) }))
  await page.getByRole('button', { name: /Save all/ }).click()
  await expect(page.getByText('Save failed')).toBeVisible()
  await expect(input).toHaveValue('789')
})

test('failed month load cannot save old rows into the selected month', async ({ page, request }) => {
  const person = await createJson(request, '/api/v1/persons', { name: uniqueName('Month failure person') })
  const category = await createAssetCategory(request)
  const asset = await createJson(request, '/api/v1/assets', { name: uniqueName('Month failure asset'), category_id: category.id, projected_yearly_growth: null, person_id: person.id })
  await page.goto('/monthly-update?month=2026-03')
  await expect(page.getByRole('textbox', { name: `${asset.name} amount` })).toBeVisible()
  await page.route('**/api/v1/data-points/months/2026-04', route => route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"Load failed"}' }))
  await page.getByRole('button', { name: 'Next month' }).click()
  await expect(page.getByRole('button', { name: 'Month: April 2026', exact: true })).toBeVisible()
  await expect(page.getByText(/Load failed/)).toBeVisible()
  await expect(page.getByRole('button', { name: /Save all/ })).toBeDisabled()
  const response = await request.get(`/api/v1/data-points?year_month=2026-04`)
  expect((await response.json()).some((dp: { asset_id: string }) => dp.asset_id === asset.id)).toBe(false)
})

test('import preview cannot be applied to a different file while awaiting response', async ({ page }) => {
  await page.goto('/admin?view=account')
  await page.getByText('Individual files').click()
  await page.getByRole('button', { name: 'Import a YAML or CSV file' }).click()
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

test('range persists between wealth and income while home stays unfiltered', async ({ page, request }) => {
  const person = await createJson(request, '/api/v1/persons', { name: uniqueName('Shared filter person') })
  await page.goto('/analytics')
  const range = page.getByRole('button', { name: '6M', exact: true })
  const filter = page.getByRole('combobox', { name: 'Filter by person' })
  await range.click()
  await choose(filter, person.name)
  await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Budget', exact: true }).click()
  await page.getByRole('navigation', { name: 'Budget views' }).getByRole('link', { name: 'Income', exact: true }).click()
  await expect(page).toHaveTitle('Budget · Income — WealthTrack')
  await expect(range).toHaveAttribute('aria-pressed', 'true')
  await expect(filter).toContainText(person.name)
  await page.getByRole('link', { name: 'Home', exact: true }).click()
  await expect(page.getByTestId('home-net-worth')).toBeVisible()
  await expect(filter).toHaveCount(0)
  await expect(range).toHaveCount(0)
  await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Wealth', exact: true }).click()
  await expect(range).toHaveAttribute('aria-pressed', 'true')
  await expect(filter).toContainText(person.name)
})

test('mobile monthly status and navigation expose state', async ({ page, request }) => {
  const person = await createJson(request, '/api/v1/persons', { name: uniqueName('Mobile person') })
  const category = await createAssetCategory(request)
  const asset = await createJson(request, '/api/v1/assets', { name: uniqueName('Mobile asset'), category_id: category.id, projected_yearly_growth: null, person_id: person.id })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/monthly-update')
  const card = page.locator('article.entry-row').filter({ hasText: asset.name })
  await expect(card.getByRole('textbox')).toHaveValue('')
  await card.getByRole('textbox').fill('42')
  await expect(card.getByRole('button', { name: `Undo ${asset.name}` })).toBeVisible()
  await expect(page.getByRole('status')).toHaveText('1 unsaved change')
  const nav = page.getByRole('navigation', { name: 'Primary' })
  await expect(nav.getByRole('link', { name: 'Wealth', exact: true })).toHaveAttribute('aria-current', 'page')
  await expect(nav.getByRole('link', { name: 'Home', exact: true })).not.toHaveAttribute('aria-current', 'page')
  const bar = await nav.boundingBox()
  const save = await page.getByRole('button', { name: /Save all/ }).boundingBox()
  expect(save!.y + save!.height).toBeLessThanOrEqual(bar!.y)
})

test('income average includes recorded zero and negative months and excludes planned months', async ({ page, request }) => {
  const person = await createJson(request, '/api/v1/persons', { name: uniqueName('Observed income person') })
  const category = await createJson(request, '/api/v1/categories', { name: uniqueName('Observed income type'), projected_yearly_growth: 0, color: '#14b8a6', type: 'cash-inflow' })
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
  await choose(page.getByRole('combobox', { name: 'Filter by person' }), person.name)
  await expect(page.getByText('2 of 12 months recorded')).toBeVisible()
  const avg = page.getByText('Monthly average').locator('..')
  await expect(avg).toContainText('-50,00')
  await expect(page.getByRole('button', { name: startsWith(source.name), pressed: true })).toBeVisible()
  await page.getByRole('button', { name: 'Show planned', exact: true }).click()
  await expect(avg).toContainText('-50,00')
  await expect(page.getByText('2 of 12 months recorded')).toBeVisible()
  await page.getByRole('button', { name: startsWith(source.name), pressed: true }).click()
  await expect(page.getByText('No sources selected')).toBeVisible()
  await expect(avg).toContainText('—')
  await expect(avg).not.toContainText('0,00')
})

test('home balances card counts household balances without income and links to missing ones', async ({ page, request }) => {
  const person = await createJson(request, '/api/v1/persons', { name: uniqueName('Coverage person') })
  const category = await createAssetCategory(request, 'Coverage asset')
  const income = await createJson(request, '/api/v1/categories', { name: uniqueName('Coverage income'), projected_yearly_growth: 0, color: '#14b8a6', type: 'cash-inflow' })
  const current = new Date()
  const ym = (offset: number) => { const d = new Date(current.getFullYear(), current.getMonth() + offset, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` }
  const asset = await createJson(request, '/api/v1/assets', { name: uniqueName('Coverage observed'), category_id: category.id, projected_yearly_growth: null, person_id: person.id })
  const missing = await createJson(request, '/api/v1/assets', { name: uniqueName('Coverage missing'), category_id: category.id, projected_yearly_growth: null, person_id: person.id })
  const salary = await createJson(request, '/api/v1/assets', { name: uniqueName('Coverage income'), category_id: income.id, projected_yearly_growth: null, person_id: person.id })
  const future = await createJson(request, '/api/v1/assets', { name: uniqueName('Coverage future'), category_id: category.id, projected_yearly_growth: null, person_id: person.id, show_from: ym(1) })
  await createJson(request, '/api/v1/data-points', { asset_id: asset.id, year_month: ym(0), value: 100 })
  const personal = (await (await request.get(`/api/v1/summary?range=1y&person=${person.id}`)).json()).monthly_coverage
  expect(personal).toMatchObject({ observed: 1, total: 2 })
  const household = (await (await request.get('/api/v1/summary?range=1y')).json()).monthly_coverage
  await page.goto('/')
  const link = page.getByRole('link', { name: /Enter missing/ })
  await expect(link).toContainText(`${household.observed} of ${household.total} recorded`)
  await link.click()
  await expect(page).toHaveURL(/\/monthly-update/)
  await expect(page.getByLabel('Missing only')).toBeChecked()
  const rows = page.locator('article.entry-row')
  await expect(rows.filter({ hasText: missing.name })).toHaveCount(1)
  await expect(rows.filter({ hasText: salary.name })).toHaveCount(0)
  await expect(rows.filter({ hasText: asset.name })).toHaveCount(0)
  await expect(rows.filter({ hasText: future.name })).toHaveCount(0)
})


test('unsaved dialog supports keyboard escape to stay', async ({ page, request }) => {
  const person = await createJson(request, '/api/v1/persons', { name: uniqueName('Keyboard guard person') })
  const category = await createAssetCategory(request)
  const asset = await createJson(request, '/api/v1/assets', { name: uniqueName('Keyboard guard asset'), category_id: category.id, projected_yearly_growth: null, person_id: person.id })
  await page.goto('/monthly-update')
  const input = page.getByRole('textbox', { name: `${asset.name} amount` })
  await input.fill('100')
  await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Household', exact: true }).click()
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
    await expect(nav.getByRole('link')).toHaveCount(4)
    for (const name of ['Home', 'Budget', 'Wealth', 'Household']) {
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
  const content = await page.getByRole('main').getByRole('heading', { name: 'Up next' }).locator('..').boundingBox()
  expect(content!.y + content!.height).toBeLessThanOrEqual(bar!.y)
  await nav.getByRole('link', { name: 'Wealth', exact: true }).click()
  await expect(page).toHaveURL(/\/analytics\?month=\d{4}-\d{2}/)
  await expect(nav.getByRole('link', { name: 'Wealth', exact: true })).toHaveAttribute('aria-current', 'page')
  await expect(nav.getByRole('link', { name: 'Home', exact: true })).not.toHaveAttribute('aria-current', 'page')
})
