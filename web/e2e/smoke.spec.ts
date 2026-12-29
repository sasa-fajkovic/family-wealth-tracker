import { create, editMonth, monthFromNow, quickAdd, willowHousehold } from './budget-household'
import { choose } from './choose'
import { expect, test } from './household-fixture'
import { formatMonth } from '../src/utils/format'

/**
 * Smoke tests against the built Hono app, including API-backed CRUD flows.
 */

function uniqueName(prefix: string) {
  return `${prefix} ${Date.now()} ${Math.floor(Math.random() * 10_000)}`
}

async function createAssetCategory(request: import('@playwright/test').APIRequestContext, prefix = 'Asset Category') {
  return create(request, 'categories', {
    name: uniqueName(prefix),
    projected_yearly_growth: 0.08,
    color: '#6366f1',
    type: 'asset',
  })
}

async function createBalance(request: import('@playwright/test').APIRequestContext) {
  const person = await create(request, 'persons', { name: uniqueName('Balance Person') })
  const category = await createAssetCategory(request, 'Balance Category')
  const asset = await create(request, 'assets', { name: uniqueName('Balance Asset'), category_id: category.id, person_id: person.id, projected_yearly_growth: null })
  await create(request, 'data-points', { asset_id: asset.id, year_month: '2026-12', value: 123 })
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
    await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Home', exact: true })).toHaveAttribute('aria-current', 'page')
    await expect(page.getByRole('button', { name: /^Plan month:/ })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Net worth' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Open budget' })).toBeVisible()
  })
})

test.describe('Wealth overview', () => {
  test('the old address of the history opens the Overview', async ({ page }) => {
    await page.goto('/data-points?month=2026-12&year=2026')
    await expect(page).toHaveURL('/analytics?month=2026-12&year=2026')
    await expect(page).toHaveTitle('Wealth · Overview — WealthTrack')
    await expect(page.getByRole('heading', { name: 'Wealth', level: 1 })).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Wealth views' }).getByRole('link', { name: 'Overview', exact: true })).toHaveAttribute('aria-current', 'page')
    await expect(page.getByRole('link', { name: 'Wealth', exact: true })).toHaveAttribute('aria-current', 'page')
  })

  test('renders existing data points', async ({ page, request }) => {
    const person = await create(request, 'persons', { name: uniqueName('DP Person') })
    const category = await createAssetCategory(request, 'DP Category')
    const assetName = uniqueName('DP Asset')
    const asset = await create(request, 'assets', {
      name: assetName,
      category_id: category.id,
      projected_yearly_growth: null,
      person_id: person.id,
    })
    await create(request, 'data-points', {
      asset_id: asset.id,
      year_month: monthFromNow(0),
      value: 12345,
    })

    await page.goto('/analytics?year=' + monthFromNow(0).slice(0, 4))
    await expect(page).toHaveTitle(/Wealth · Overview/)
    await expect(page.getByRole('heading', { name: 'Wealth', level: 1 })).toBeVisible()

    await choose(page.getByRole('combobox', { name: 'Filter by person' }), person.name)
    const row = page.locator(`[data-month="${monthFromNow(0)}"]`)
    await expect(row).toContainText('12.345,00')
    await row.getByRole('button').click()
    await expect(row).toContainText(asset.name)
  })
})

test.describe('Admin page', () => {
  test('renders tab list with Assets & debts, Pockets, Categories, People', async ({ page }) => {
    await page.goto('/admin')
    await expect(page).toHaveTitle('Household — WealthTrack')
    await expect(page.getByRole('heading', { name: 'Assets & debts', level: 1 })).toBeVisible()
    await expect(page.getByRole('link', { name: 'History', exact: true })).toHaveCount(0)
    await expect(page.locator('.house-manage a')).toHaveText([/^Assets & debts\s*\d+$/, /^Pockets\s*\d+$/, /^Income\s*\d+$/, /^Categories\s*\d+$/, /^People\s*\d+$/, 'Ledger', 'Settings'])
    const colors = await page.locator('.house-manage a:not(.chosen) svg').evaluateAll(icons => icons.map(icon => getComputedStyle(icon).color))
    expect(new Set(colors).size).toBe(3)
    expect(new Set(colors.slice(2)).size).toBe(1)
  })

  for (const [item, view, title] of [['Asset', 'assets', 'Add asset'], ['Debt', 'debts', 'Add debt'], ['Income source', 'income', 'Add income source']]) {
    test(`Quick add is the one button for a new ${item.toLowerCase()}`, async ({ page }) => {
      await page.goto('/admin?view=' + view)
      await expect(page.locator('.house-title').getByRole('button')).toHaveCount(0)
      await quickAdd(page, item)
      await expect(page.getByRole('dialog', { name: title, exact: true })).toBeVisible()
    })
  }

  test('the old address of the debts opens the page with assets and debts', async ({ page }) => {
    await page.goto('/admin?view=debts')
    await expect(page.getByRole('heading', { name: 'Assets & debts', level: 1 })).toBeVisible()
    await expect(page.locator('.house-manage [aria-current=page]')).toHaveText(/^Assets & debts/)
  })

  test('validates liability data points and shows the amount owed', async ({ page, request }) => {
    const person = await create(request, 'persons', { name: uniqueName('Debt Person') })
    const category = await create(request, 'categories', {
      name: uniqueName('Debt Category'),
      projected_yearly_growth: -0.05,
      color: '#ef4444',
      type: 'liability',
    })
    const asset = await create(request, 'assets', {
      name: uniqueName('Debt Asset'),
      category_id: category.id,
      projected_yearly_growth: null,
      person_id: person.id,
    })

    const rejected = await request.post('/api/v1/data-points', {
      data: { asset_id: asset.id, year_month: monthFromNow(0), value: 1000 },
    })
    expect(rejected.status()).toBe(400)
    await expect((await rejected.json()).error).toContain('Liability values must be zero or negative')

    await create(request, 'data-points', {
      asset_id: asset.id,
      year_month: monthFromNow(0),
      value: -1000,
    })

    await page.goto('/analytics?year=' + monthFromNow(0).slice(0, 4))
    await choose(page.getByRole('combobox', { name: 'Filter by person' }), person.name)
    await expect(page.locator('.wealth-head')).toContainText(/Net worth.*−1\.000,00/)
    const row = page.locator(`[data-month="${monthFromNow(0)}"]`)
    await row.getByRole('button').first().click()
    await expect(row).toContainText(asset.name)
    await expect(row.locator('.item-line')).toContainText('1.000,00 €')
    await expect(row.locator('.item-line')).not.toContainText('−1.000,00')
  })
})

test.describe('Monthly Update page', () => {
  test('loads page title, month selector, and nav link', async ({ page }) => {
    await page.goto('/monthly-update')
    await expect(page).toHaveTitle('Wealth · Update balances — WealthTrack')
    await expect(page.getByRole('heading', { name: 'Wealth', level: 1 })).toBeVisible()
    await expect(page.getByRole('button', { name: /^Month: / })).toBeVisible()
    await expect(page.getByRole('button', { name: 'This month', exact: true })).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Wealth', exact: true })).toHaveAttribute('aria-current', 'page')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    const tabs = page.getByRole('navigation', { name: 'Wealth views' })
    await expect(tabs.getByRole('link', { name: 'Update balances', exact: true })).toHaveAttribute('aria-current', 'page')
    await expect(tabs.getByRole('link', { name: 'Projections' })).toHaveAttribute('href', /^\/projections(?:\?|$)/)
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
    const person = await create(request, 'persons', { name: uniqueName('MU Person') })
    const category = await createAssetCategory(request, 'MU Category')
    const assetName = uniqueName('MU Asset')
    await create(request, 'assets', {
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
    const person = await create(request, 'persons', { name: uniqueName('Stable Month Person') })
    const category = await createAssetCategory(request, 'Stable Month Category')
    const assetName = uniqueName('Stable Month Asset')
    await create(request, 'assets', {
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
    const person = await create(request, 'persons', { name: uniqueName('Sort Person') })
    const category = await createAssetCategory(request, 'Sort Category')
    const suffix = uniqueName('Sort').replace(/\s+/g, '-')
    const laterName = `ZZZ ${suffix}`
    const earlierName = `AAA ${suffix}`

    await create(request, 'assets', {
      name: laterName,
      category_id: category.id,
      projected_yearly_growth: null,
      person_id: person.id,
    })
    await create(request, 'assets', {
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
    const person = await create(request, 'persons', { name: uniqueName('Save Person') })
    const category = await createAssetCategory(request, 'Save Category')
    const assetName = uniqueName('Save Asset')
    const asset = await create(request, 'assets', {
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
    await expect(page.locator('.entry-saved')).toContainText(/Saved for May 2026.*55\.000,50\s€/)
    await expect(page.getByText('All changes saved')).toBeVisible()

    // Verify data was persisted via API
    const dps = await request.get(`/api/v1/data-points?asset_id=${asset.id}`)
    const data = await dps.json()
    expect(Array.isArray(data)).toBeTruthy()
    const saved = (data as { asset_id: string; value: number; year_month: string }[])
      .find(d => d.year_month === '2026-05')
    expect(saved?.value).toBe(55000.5)
  })

  test('stores a debt entered as a positive amount with a negative sign', async ({ page, request }) => {
    const person = await create(request, 'persons', { name: uniqueName('Liab Person') })
    const category = await create(request, 'categories', {
      name: uniqueName('Liab Cat'),
      projected_yearly_growth: -0.05,
      color: '#ef4444',
      type: 'liability',
    })
    const assetName = uniqueName('Liab Asset')
    const asset = await create(request, 'assets', {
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

    await expect(page.locator('.entry-saved')).toContainText(/Saved for June 2026.*1\.000,00\s€/)
    const entries = await request.get(`/api/v1/data-points?asset_id=${asset.id}`)
    expect(await entries.json()).toContainEqual(expect.objectContaining({ asset_id: asset.id, year_month: '2026-06', value: -1000 }))
  })
})

test.describe('Projections page', () => {
  test('renders projections page with horizon selector', async ({ page }) => {
    await page.goto('/projections')
    await expect(page).toHaveTitle('Wealth · Projections — WealthTrack')
    await expect(page.getByRole('combobox', { name: 'Years ahead' })).toContainText('10 years')
    await expect(page.getByRole('group', { name: 'Growth rates' }).getByRole('button')).toHaveText(['0.5×', '1×', '1.5×'])
  })

  test('offers each whole-year horizon from one through thirty', async ({ page }) => {
    await page.goto('/projections')
    await page.getByRole('combobox', { name: 'Years ahead' }).click()
    await expect(page.getByRole('option')).toHaveText(Array.from({ length: 30 }, (_, i) => i ? (i + 1) + ' years' : '1 year'))
  })

  test('horizon accepts keyboard selection', async ({ page, request }) => {
    await createBalance(request)
    await page.goto('/projections')
    const years = page.getByRole('combobox', { name: 'Years ahead' })
    await years.click()
    await years.press('Home')
    await years.press('ArrowDown')
    await years.press('Enter')
    await expect(years).toContainText('2 years')
    const coming = new Set(Array.from({ length: 24 }, (_, i) => monthFromNow(i + 1).slice(0, 4)))
    await expect(page.getByRole('group', { name: 'Pick a year' }).getByRole('button')).toHaveText([...coming])
  })

  test('one horizon control updates the displayed years', async ({ page, request }) => {
    await createBalance(request)
    await page.goto('/projections')
    const horizon = page.getByRole('combobox', { name: 'Years ahead' })
    await expect(horizon).toHaveCount(1)
    for (const years of [5, 30, 12]) {
      const reloaded = page.waitForResponse(response => response.url().includes(`/projections?years=${years}&`))
      await choose(horizon, years + ' years')
      const months: string[] = (await (await reloaded).json()).projection.months
      expect(months).toHaveLength(12 * years)
      await expect(horizon).toContainText(years + ' years')
      const buttons = page.getByRole('group', { name: 'Pick a year' }).getByRole('button')
      await expect(buttons).toHaveCount(new Set(months.map(month => month.slice(0, 4))).size)
      await expect(buttons.last()).toHaveAccessibleName(months.at(-1)!.slice(0, 4))
    }
  })
})

test.describe('Insights page', () => {
  test('shows the income of this month and its trend', async ({ page, request }) => {
    const person = await create(request, 'persons', { name: uniqueName('Trend Income Person') })
    const category = await create(request, 'categories', {
      name: uniqueName('Trend Income'),
      projected_yearly_growth: 0,
      color: '#14b8a6',
      type: 'cash-inflow',
    })
    const source = await create(request, 'assets', {
      name: uniqueName('Trend Salary'),
      category_id: category.id,
      projected_yearly_growth: null,
      person_id: person.id,
    })
    await create(request, 'data-points', { asset_id: source.id, year_month: monthFromNow(0), value: 5000 })

    await page.goto('/income')
    await expect(page).toHaveURL('/insights')
    await expect(page.getByRole('slider', { name: 'Income', exact: true })).toBeVisible()
    await expect(page.locator('.wealth-amount')).toHaveText(['5.000,00 €'])
  })

  test('shows the total and the monthly average when income exists', async ({ page, request }) => {
    const person = await create(request, 'persons', { name: uniqueName('CI Person') })
    const category = await create(request, 'categories', {
      name: uniqueName('Salary'),
      projected_yearly_growth: 0,
      color: '#22c55e',
      type: 'cash-inflow',
    })
    const asset = await create(request, 'assets', {
      name: uniqueName('CI Asset'),
      category_id: category.id,
      projected_yearly_growth: null,
      person_id: person.id,
    })
    await create(request, 'data-points', {
      asset_id: asset.id,
      year_month: monthFromNow(0),
      value: 5000,
    })

    await page.goto('/income')
    await expect(page.locator('.money-total').first()).toContainText('5.000,00 €')
    await expect(page.locator('.wealth-line')).toHaveText(['Monthly average 5.000 €'])
  })

  test('groups income by person and by source and leaves out what is switched off', async ({ page, request }) => {
    const personA = await create(request, 'persons', { name: uniqueName('Income Alice') })
    const personB = await create(request, 'persons', { name: uniqueName('Income Bob') })
    const category = await create(request, 'categories', {
      name: uniqueName('Household Income'),
      projected_yearly_growth: 0,
      color: '#14b8a6',
      type: 'cash-inflow',
    })
    const salaryA = await create(request, 'assets', {
      name: uniqueName('Alice Salary'),
      category_id: category.id,
      projected_yearly_growth: null,
      person_id: personA.id,
    })
    const salaryB = await create(request, 'assets', {
      name: uniqueName('Bob Salary'),
      category_id: category.id,
      projected_yearly_growth: null,
      person_id: personB.id,
    })
    await create(request, 'data-points', { asset_id: salaryA.id, year_month: monthFromNow(0), value: 5200 })
    await create(request, 'data-points', { asset_id: salaryB.id, year_month: monthFromNow(0), value: 4100 })

    await page.goto('/income')
    await page.waitForLoadState('networkidle')
    const income = page.locator('.money-list').filter({ has: page.getByRole('heading', { name: 'Income', exact: true }) })
    const total = income.locator('.money-total')
    await expect(total).toContainText('9.300,00')
    await expect(income.getByRole('button', { name: startsWith(personA.name), pressed: true })).toContainText('5.200,00')
    await income.getByRole('button', { name: startsWith(personB.name), pressed: true }).click()
    await expect(total).toContainText('5.200,00')
    await income.getByRole('group', { name: 'Income: Group by' }).getByRole('button', { name: 'Source', exact: true }).click()
    await expect(income.getByRole('button', { name: startsWith(salaryA.name), pressed: true })).toBeVisible()
    await expect(income.getByRole('button', { name: startsWith(salaryB.name), pressed: false })).toBeVisible()
  })
})

test.describe('Analytics page', () => {
  test('renders analytics page with range controls', async ({ page }) => {
    await page.goto('/analytics')
    await expect(page).toHaveTitle('Wealth · Overview — WealthTrack')
    await expect(page.getByRole('heading', { name: 'Wealth', level: 1 })).toBeVisible()
    await expect(page.locator('.wt-section-tabs [aria-current="page"]')).toHaveText('Overview')
    await expect(page.getByRole('button', { name: '1Y', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'All', exact: true })).toBeVisible()
  })
})

test.describe('Home this-month cards', () => {
  test('shows budget totals with links to the current plan and calendar', async ({ page, request }) => {
    await page.clock.setFixedTime(new Date('2031-01-15T12:00:00Z'))
    const { salary, housing } = await willowHousehold(request)
    await editMonth(request, '2031-01', {
      income: [{ asset_id: salary, amount_cents: 150000 }],
      costs: [{ name: 'Rent', category_id: housing, amount_cents: 90000, day: 20 }, { name: 'Phone', category_id: housing, amount_cents: 1500, day: 2 }],
    })
    await page.goto('/')
    const panel = page.getByRole('heading', { name: 'Money in & out' }).locator('../..')
    for (const name of ['Income', 'Costs', 'Pockets', 'Investing & loans', 'Income left']) {
      await expect(panel.getByRole('link').filter({ has: page.getByText(name, { exact: true }) })).toHaveAttribute('href', /^\/budget\?month=2031-01/)
    }
    await expect(panel.getByRole('link', { name: 'Income 1.500,00 €' })).toBeVisible()
    const next = page.getByRole('heading', { name: 'Up next' }).locator('../..')
    await expect(next).toContainText('900,00')
    await expect(next.locator('.scheduled-rows a')).toContainText(['20 JanRent'])
    await expect(next.locator('.scheduled-rows a')).toHaveCount(1)
    await expect(page.getByRole('link', { name: 'Calendar', exact: true })).toHaveAttribute('href', '/calendar?month=2031-01')
    await page.clock.setFixedTime(new Date('2031-02-15T12:00:00Z'))
    await page.goto('/?month=2031-01')
    const scheduled = page.getByRole('heading', { name: 'Scheduled items' }).locator('../..')
    await expect(scheduled.locator('.scheduled-rows a')).toContainText(['2 JanPhone', '20 JanRent'])
    await expect(scheduled.locator('.scheduled-rows a')).toHaveCount(2)
  })

  test('lists the next five scheduled items from today on, or the first five of another month', async ({ page, request }) => {
    const { housing } = await willowHousehold(request)
    const costs = [25, 6, 18, 8, 10, 20, 12, 14].map(day => ({ name: 'Bill ' + day, category_id: housing, amount_cents: 1000, day }))
    for (const month of ['2031-01', '2031-02']) await editMonth(request, month, { costs })
    await page.clock.setFixedTime(new Date('2031-01-10T12:00:00Z'))
    const items = page.locator('.scheduled-rows a')
    await page.goto('/?month=2031-01')
    await expect(items).toContainText(['10 JanBill 10', '12 JanBill 12', '14 JanBill 14', '18 JanBill 18', '20 JanBill 20'])
    await expect(items).toHaveCount(5)
    await page.goto('/?month=2031-02')
    await expect(items).toContainText(['6 FebBill 6', '8 FebBill 8', '10 FebBill 10', '12 FebBill 12', '14 FebBill 14'])
    await expect(items).toHaveCount(5)
  })

  test('a failed budget leaves wealth visible and can be retried', async ({ page, request }) => {
    await page.clock.setFixedTime(new Date('2027-01-15T12:00:00Z'))
    await createBalance(request)
    await page.route('**/api/v1/budget/overview?month=2027-01', route => route.fulfill({ status: 503 }), { times: 1 })
    await page.goto('/')
    const retry = page.getByRole('button', { name: 'Try again' })
    await expect(retry).toBeVisible()
    await expect(page.getByRole('link', { name: 'Income —' })).toBeVisible()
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
    expect(missing.status()).toBe(404)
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
    const nav = page.getByRole('navigation', { name: 'Primary' })
    await expect(nav.getByRole('link')).toHaveText(['Home', 'Budget', 'Wealth'])
    for (const linkName of ['Home', 'Budget', 'Wealth', 'Household']) {
      const link = page.locator('.house-nav').getByRole('link', { name: linkName, exact: true })
      await page.keyboard.press('Tab')
      await expect(link).toBeFocused()
      await expect(link).toBeVisible()
      await expect(link).toHaveAttribute('href')
    }
  })

  test('Admin page: Edit/Delete buttons have item-specific aria-labels', async ({ page, request }) => {
    const personName = uniqueName('A11y Person')
    await create(request, 'persons', { name: personName })

    await page.goto('/admin')
    await page.getByRole('link', { name: /^People \d+/ }).click()
    await expect(page.getByRole('button', { name: `Edit person ${personName}` })).toBeVisible()
    await expect(page.getByRole('button', { name: `Delete person ${personName}` })).toBeVisible()
  })

  test('Admin Assets tab: Edit/Delete buttons have item-specific aria-labels', async ({ page, request }) => {
    const personName = uniqueName('A11y Asset Person')
    const person = await create(request, 'persons', { name: personName })
    const category = await createAssetCategory(request, 'A11y Asset Category')
    const assetName = uniqueName('A11y Asset')
    await create(request, 'assets', {
      name: assetName,
      category_id: category.id,
      projected_yearly_growth: null,
      person_id: person.id,
    })

    await page.goto('/admin')
    await page.getByRole('link', { name: /^Assets & debts \d+/ }).click()
    await expect(page.getByRole('button', { name: `Edit asset ${assetName}` })).toBeVisible()
    await expect(page.getByRole('button', { name: `Delete asset ${assetName}` })).toBeVisible()
  })

  test('the controls of Insights have accessible names', async ({ page, request }) => {
    const { salary } = await willowHousehold(request)
    await create(request, 'data-points', { asset_id: salary, year_month: monthFromNow(0), value: 3000 })
    await page.goto('/insights')
    const groups = page.getByRole('group', { name: 'Income: Group by' })
    for (const name of ['Person', 'Category', 'Source']) await expect(groups.getByRole('button', { name, exact: true })).toBeVisible()
    await expect(page.getByRole('slider', { name: 'Income', exact: true })).toHaveAttribute('aria-valuetext', /3\.000,00\s€$/)
    await expect(page.getByRole('heading', { name: 'Income', exact: true }).getByRole('button', { pressed: true })).toBeVisible()
  })

  test('Admin page: dialog close/cancel is keyboard reachable', async ({ page }) => {
    await page.goto('/admin')
    await page.getByRole('link', { name: /^People \d+/ }).click()
    await page.getByRole('button', { name: 'Add person' }).click()
    // Dialog should be open
    await expect(page.getByRole('dialog')).toBeVisible()
    // Cancel button should be reachable
    await expect(page.getByRole('button', { name: 'Cancel' })).toBeVisible()
    // Close dialog via Escape
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).not.toBeVisible()
  })

  test('Projections page: the chart, years and horizon have accessible labels', async ({ page, request }) => {
    await createBalance(request)
    await page.goto('/projections')
    await expect(page.getByRole('slider', { name: 'Net worth by month' })).toHaveAttribute('aria-valuetext', /€$/)
    await expect(page.getByRole('group', { name: 'Pick a year' }).getByRole('button').first()).toHaveAccessibleName(/^\d{4}$/)
    await expect(page.getByRole('combobox', { name: 'Years ahead' })).toBeVisible()
  })

  test('the filters of the Overview are keyboard-focusable', async ({ page, request }) => {
    await createBalance(request)
    await page.setViewportSize({ width: 320, height: 760 })
    await page.goto('/analytics')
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
  const person = await create(request, 'persons', { name: uniqueName('Guard Person') })
  const category = await createAssetCategory(request, 'Guard Category')
  const asset = await create(request, 'assets', {
    name: uniqueName('Guard Asset'), category_id: category.id, projected_yearly_growth: null, person_id: person.id,
  })
  await page.goto('/monthly-update')
  const input = page.getByRole('textbox', { name: `${asset.name} amount` })
  await input.fill('123')
  await page.getByRole('link', { name: 'Household', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Unsaved changes' })).toBeVisible()
  await page.getByRole('button', { name: 'Stay' }).click()
  await expect(input).toHaveValue('123')
  await page.getByRole('link', { name: 'Household', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page).toHaveURL(/admin/)
  await page.goto('/monthly-update')
  await expect(input).toHaveValue('123')
  await input.fill('456')
  await page.getByRole('link', { name: 'Household', exact: true }).click()
  await page.getByRole('button', { name: 'Discard' }).click()
  await expect(page).toHaveURL(/admin/)
  await page.goto('/monthly-update')
  await expect(input).toHaveValue('123')
})

test('monthly failed save keeps the entered value', async ({ page, request }) => {
  const person = await create(request, 'persons', { name: uniqueName('Failure Person') })
  const category = await createAssetCategory(request, 'Failure Category')
  const asset = await create(request, 'assets', {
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
  const person = await create(request, 'persons', { name: uniqueName('Month failure person') })
  const category = await createAssetCategory(request)
  const asset = await create(request, 'assets', { name: uniqueName('Month failure asset'), category_id: category.id, projected_yearly_growth: null, person_id: person.id })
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

test('range and person stay chosen on Wealth while Home stays unfiltered', async ({ page, request }) => {
  const person = await create(request, 'persons', { name: uniqueName('Shared filter person') })
  await page.goto('/analytics')
  const range = page.getByRole('button', { name: '3Y', exact: true })
  const filter = page.getByRole('combobox', { name: 'Filter by person' })
  await range.click()
  await choose(filter, person.name)
  await page.getByRole('link', { name: 'Home', exact: true }).click()
  await expect(page.getByTestId('home-net-worth')).toBeVisible()
  await expect(filter).toHaveCount(0)
  await expect(range).toHaveCount(0)
  await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Wealth', exact: true }).click()
  await expect(range).toHaveAttribute('aria-pressed', 'true')
  await expect(filter.locator('.chosen')).toHaveText(person.name)
})

test('mobile monthly status and navigation expose state', async ({ page, request }) => {
  const person = await create(request, 'persons', { name: uniqueName('Mobile person') })
  const category = await createAssetCategory(request)
  const asset = await create(request, 'assets', { name: uniqueName('Mobile asset'), category_id: category.id, projected_yearly_growth: null, person_id: person.id })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/monthly-update')
  const card = page.locator('article.entry-row').filter({ hasText: asset.name })
  await expect(card.getByRole('textbox')).toHaveValue('')
  await card.getByRole('textbox').fill('42')
  await expect(card.getByRole('button', { name: `Undo ${asset.name}` })).toBeVisible()
  await expect(page.locator('.entry-save').getByRole('status')).toHaveText('1 unsaved change')
  const nav = page.getByRole('navigation', { name: 'Primary' })
  await expect(nav.getByRole('link', { name: 'Wealth', exact: true })).toHaveAttribute('aria-current', 'page')
  await expect(nav.getByRole('link', { name: 'Home', exact: true })).not.toHaveAttribute('aria-current', 'page')
  const bar = await nav.boundingBox()
  const save = await page.getByRole('button', { name: /Save all/ }).boundingBox()
  expect(save!.y + save!.height).toBeLessThanOrEqual(bar!.y)
})

test('the income average includes recorded zero and negative months', async ({ page, request }) => {
  const person = await create(request, 'persons', { name: uniqueName('Observed income person') })
  const category = await create(request, 'categories', { name: uniqueName('Observed income type'), projected_yearly_growth: 0, color: '#14b8a6', type: 'cash-inflow' })
  const source = await create(request, 'assets', { name: uniqueName('Negative income source'), category_id: category.id, projected_yearly_growth: null, person_id: person.id })
  await create(request, 'data-points', { asset_id: source.id, year_month: monthFromNow(-1), value: 0 })
  await create(request, 'data-points', { asset_id: source.id, year_month: monthFromNow(0), value: -100 })
  await page.goto('/insights')
  const line = page.locator('.wealth-line')
  await expect(page.locator('.wealth-amount')).toHaveText(['−100,00 €'])
  await expect(line).toHaveText(['−100 € vs last month · Monthly average −50 €'])
  await page.getByRole('button', { name: startsWith(person.name), pressed: true }).click()
  await expect(page.getByText('Nothing selected')).toBeVisible()
  await expect(line).toHaveText(['', ''])
  await expect(page.locator('.wealth-amount')).toHaveText(['—', '—'])
  await expect(page.locator('.money-total').first()).toHaveText(/^Total.*—$/)
})

test('home balances card counts household balances without income and links to missing ones', async ({ page, request }) => {
  const person = await create(request, 'persons', { name: uniqueName('Coverage person') })
  const category = await createAssetCategory(request, 'Coverage asset')
  const income = await create(request, 'categories', { name: uniqueName('Coverage income'), projected_yearly_growth: 0, color: '#14b8a6', type: 'cash-inflow' })
  const asset = await create(request, 'assets', { name: uniqueName('Coverage observed'), category_id: category.id, projected_yearly_growth: null, person_id: person.id })
  const missing = await create(request, 'assets', { name: uniqueName('Coverage missing'), category_id: category.id, projected_yearly_growth: null, person_id: person.id })
  const salary = await create(request, 'assets', { name: uniqueName('Coverage income'), category_id: income.id, projected_yearly_growth: null, person_id: person.id })
  const future = await create(request, 'assets', { name: uniqueName('Coverage future'), category_id: category.id, projected_yearly_growth: null, person_id: person.id, show_from: monthFromNow(1) })
  await create(request, 'data-points', { asset_id: asset.id, year_month: monthFromNow(0), value: 100 })
  const personal = (await (await request.get(`/api/v1/summary?range=1y&person_id=${person.id}`)).json()).monthly_coverage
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
  const person = await create(request, 'persons', { name: uniqueName('Keyboard guard person') })
  const category = await createAssetCategory(request)
  const asset = await create(request, 'assets', { name: uniqueName('Keyboard guard asset'), category_id: category.id, projected_yearly_growth: null, person_id: person.id })
  await page.goto('/monthly-update')
  const input = page.getByRole('textbox', { name: `${asset.name} amount` })
  await input.fill('100')
  await page.getByRole('link', { name: 'Household', exact: true }).click()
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
  for (let i = 0; i < 2; i++) {
    await expect(nav.getByRole('link')).toHaveText(['Home', 'Budget', 'Wealth'])
    for (const name of ['Home', 'Budget', 'Wealth']) {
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

test('unknown API addresses answer 404 as JSON', async ({ request }) => {
  for (const method of ['get', 'post'] as const) {
    const response = await request[method]('/api/v1/summry')
    expect(response.status()).toBe(404)
    expect(await response.json()).toEqual({ error: 'Not found' })
  }
})
