import { create, monthFromNow } from './budget-household'
import { choose } from './choose'
import type { APIRequestContext, Page } from '@playwright/test'
import { expect, test } from './household-fixture'
import type { Asset } from '../src/types'
import { formatEur, formatMonth } from '../src/utils/format'
import { wideValues } from './wide-chart'

function startsWith(text: string) { return new RegExp('^' + text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }
function told(offset: number, value: string | number) { return `${formatMonth(monthFromNow(offset))} ${typeof value === 'number' ? formatEur(value) : value}`.replace(/\s/g, ' ') }
async function shownMonths(page: Page) { return (await wideValues(page)).map(text => text.replace(/\s/g, ' ')) }
function totalOf(page: Page) { return page.locator('.source-total') }

async function incomeSource(request: APIRequestContext, prefix: string) {
  const suffix = Date.now()
  const person = await create(request, 'persons', { name: `${prefix} person ${suffix}` })
  const category = await create(request, 'categories', { name: `${prefix} category ${suffix}`, type: 'cash-inflow', projected_yearly_growth: 0, color: '#14b8a6' })
  const source = await create<Asset>(request, 'assets', { name: `${prefix} source ${suffix}`, category_id: category.id, person_id: person.id, projected_yearly_growth: null })
  return { person, source }
}

test('Income opens with the sources of the remembered person', async ({ page, request }) => {
  const { person, source } = await incomeSource(request, 'Remembered')
  await create(request, 'data-points', { asset_id: source.id, year_month: monthFromNow(0), value: 100 })
  await page.addInitScript(id => localStorage.setItem('wealthtrack-person', id), person.id)
  await page.goto('/income')
  await expect(page.getByRole('button', { name: 'Source', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: startsWith(source.name) })).toBeVisible()
})

test('income types combine employers and can be filtered separately from freelance work', async ({ page, request }) => {
  const { person, source } = await incomeSource(request, 'Salary')
  const second = await create(request, 'assets', { name: 'Another employer', category_id: source.category_id, person_id: person.id, projected_yearly_growth: null })
  const freelance = await create(request, 'categories', { name: 'Freelance work', type: 'cash-inflow', projected_yearly_growth: 0, color: '#14b8a6' })
  const client = await create(request, 'assets', { name: 'Side client', category_id: freelance.id, person_id: person.id, projected_yearly_growth: null })
  await create(request, 'data-points/batch', { items: [
    { asset_id: source.id, year_month: monthFromNow(-1), value: 1000 },
    { asset_id: second.id, year_month: monthFromNow(0), value: 1300 },
    { asset_id: client.id, year_month: monthFromNow(0), value: 200 },
  ] })
  await page.goto('/income')
  await page.getByRole('button', { name: '1Y', exact: true }).click()
  const groups = page.locator('.sources').getByRole('group', { name: 'Group income by' })
  await groups.getByText('Category').click()
  await expect(page.getByRole('heading', { name: 'Income by category', exact: true })).toBeVisible()
  await choose(page.getByRole('combobox', { name: 'Filter by person' }), person.name)
  const total = totalOf(page)
  await expect(total).toContainText('2.500,00')
  await page.getByRole('button', { name: startsWith(freelance.name), pressed: true }).click()
  await expect(total).toContainText('2.300,00')
  await expect(page.locator('.wealth-line')).toContainText('Monthly average 1.150 €')
  await groups.getByText('Source').click()
  await expect(page.getByRole('button', { name: startsWith(second.name) })).toContainText('1.300,00')
  await expect(page.getByRole('button', { name: startsWith(source.name) })).toContainText('1.000,00')
})

test('future income is optional on the timeline and never counted as recorded', async ({ page, request }) => {
  const { person, source } = await incomeSource(request, 'Planned income')
  await create(request, 'data-points/batch', { items: [
    { asset_id: source.id, year_month: monthFromNow(-1), value: 300 },
    { asset_id: source.id, year_month: monthFromNow(0), value: 1000 },
    { asset_id: source.id, year_month: monthFromNow(3), value: 500 },
  ] })
  await page.goto('/income')
  await page.getByRole('button', { name: '1Y', exact: true }).click()
  await choose(page.getByRole('combobox', { name: 'Filter by person' }), person.name)
  const total = totalOf(page)
  const average = page.locator('.income-average')
  await expect(total).toContainText('1.300,00')
  await expect(average).toHaveText('Monthly average 650 €')
  await expect(page.locator('.wealth-amount')).toHaveText('1.000,00 €')
  await expect(page.locator('.wealth-line')).toContainText('+700 € vs last month')
  await expect(page.getByText('Today', { exact: true })).toHaveCount(0)
  const toggle = page.getByRole('button', { name: 'Show planned', exact: true })
  await expect(toggle).toBeEnabled()
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  const response = page.waitForResponse(result => {
    const url = new URL(result.url())
    return url.pathname.endsWith('/summary') && url.searchParams.get('tracking') === 'true' && url.searchParams.get('planned') === 'true' && url.searchParams.get('person_id') === person.id
  })
  await toggle.click()
  await response
  await expect(page.getByText('Today', { exact: true })).toBeVisible()
  await expect(page.locator('.sources header span')).toHaveText(`${formatMonth(monthFromNow(-1), 'short')} – ${formatMonth(monthFromNow(0), 'short')}`)
  await expect(total).toContainText('1.300,00')
  await expect(average).toHaveText('Monthly average 650 €')
  expect(await shownMonths(page)).toEqual([told(-1, 300), told(0, 1000), told(1, 'No data'), told(2, 'No data'), told(3, '500 €')])
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByRole('slider', { name: 'Monthly income' })).toHaveAttribute('aria-valuemax', '2')
  await expect(total).toContainText('1.300,00')
})

test('timeline reports when selected sources have no planned income', async ({ page, request }) => {
  const { person, source } = await incomeSource(request, 'No future income')
  await create(request, 'data-points', { asset_id: source.id, year_month: monthFromNow(0), value: 0 })
  await page.goto('/income')
  await choose(page.getByRole('combobox', { name: 'Filter by person' }), person.name)
  await page.getByRole('button', { name: 'Show planned', exact: true }).click()
  await expect(page.getByText('No planned income for the selected sources.')).toBeVisible()
  await expect(totalOf(page)).toContainText('0,00')
  await expect(page.getByRole('button', { name: startsWith(source.name), pressed: true })).toContainText('0,00')
})

test('planned income controls fit 320px in both themes', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 })
  await page.goto('/income')
  for (let theme = 0; theme < 2; theme++) {
    const toggle = page.getByRole('button', { name: 'Show planned' })
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-pressed', String(theme === 0))
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
    await page.getByRole('button', { name: /Switch to (light|dark) mode/ }).click()
  }
})


test('planned-only sources can be excluded and re-enabled without changing actual cards', async ({ page, request }) => {
  const { person, source } = await incomeSource(request, 'Future toggle')
  const category = await create(request, 'categories', { name: `Actual category ${Date.now()}`, type: 'cash-inflow', projected_yearly_growth: 0, color: '#14b8a6' })
  const actual = await create(request, 'assets', { name: `Actual source ${Date.now()}`, category_id: category.id, person_id: person.id, projected_yearly_growth: null })
  await create(request, 'data-points/batch', { items: [
    { asset_id: actual.id, year_month: monthFromNow(0), value: 300 },
    { asset_id: source.id, year_month: monthFromNow(3), value: 500 },
  ] })
  await page.goto('/income')
  await choose(page.getByRole('combobox', { name: 'Filter by person' }), person.name)
  const toggle = page.getByRole('button', { name: 'Show planned', exact: true })
  const sourceToggle = page.getByRole('button', { name: startsWith(source.name), pressed: true })
  await expect(sourceToggle).toHaveCount(0)
  const total = totalOf(page)
  await expect(total).toContainText('300,00')
  await toggle.click()
  await expect(sourceToggle).toBeVisible()
  await expect(sourceToggle).toContainText('Future only')
  await expect(sourceToggle).toContainText('—')
  await expect(sourceToggle).not.toContainText('0,00')
  expect((await shownMonths(page)).at(-1)).toBe(told(3, '500 €'))
  await sourceToggle.click()
  await expect(page.getByRole('button', { name: startsWith(source.name), pressed: false })).toBeVisible()
  await expect(page.getByText('No planned income for the selected sources.')).toBeVisible()
  await expect(total).toContainText('300,00')
  await toggle.click()
  await expect(page.getByRole('button', { name: startsWith(source.name), pressed: false })).toHaveCount(0)
  await toggle.click()
  await page.getByRole('button', { name: startsWith(source.name), pressed: false }).click()
  expect((await shownMonths(page)).at(-1)).toBe(told(3, '500 €'))
  await expect(total).toContainText('300,00')
})

test('recorded zero stays visible in the household and personal income timelines', async ({ page, request }) => {
  const { person, source } = await incomeSource(request, 'Zero timeline')
  await create(request, 'data-points/batch', { items: [
    { asset_id: source.id, year_month: monthFromNow(0), value: 0 },
    { asset_id: source.id, year_month: monthFromNow(11), value: 0 },
  ] })
  await page.goto('/income')
  await page.getByRole('button', { name: 'Show planned', exact: true }).click()
  for (const grouping of ['Everyone', person.name]) {
    await choose(page.getByRole('combobox', { name: 'Filter by person' }), grouping)
    await expect(page.locator('.wide-alone')).toHaveCount(1)
    const shown = await shownMonths(page)
    expect([shown[0], ...shown.slice(-2)]).toEqual([told(0, 0), told(10, 'No data'), told(11, '0 €')])
  }
})

test('income grouping keeps missing values distinct when person and asset IDs collide', async ({ page, request }) => {
  const suffix = Date.now()
  const collisionName = `Collision ${suffix}`
  const otherPerson = await create(request, 'persons', { name: collisionName })
  const person = await create(request, 'persons', { name: `Owner ${suffix}` })
  const category = await create(request, 'categories', { name: `Income collision category ${suffix}`, type: 'cash-inflow', projected_yearly_growth: 0, color: '#14b8a6' })
  const first = await create(request, 'assets', { name: collisionName, category_id: category.id, person_id: person.id, projected_yearly_growth: null })
  const second = await create(request, 'assets', { name: `Other source ${suffix}`, category_id: category.id, person_id: otherPerson.id, projected_yearly_growth: null })
  const third = await create(request, 'assets', { name: `Owner other source ${suffix}`, category_id: category.id, person_id: person.id, projected_yearly_growth: null })
  await create(request, 'data-points/batch', { items: [
    { asset_id: first.id, year_month: monthFromNow(-1), value: 10 },
    { asset_id: second.id, year_month: monthFromNow(0), value: 20 },
    { asset_id: third.id, year_month: monthFromNow(0), value: 30 },
  ] })
  await page.goto('/income')
  const source = (name: string) => page.getByRole('button', { name: startsWith(name) })
  await expect(source(otherPerson.name)).toContainText('20,00')
  await expect(source(person.name)).toContainText('40,00')
  expect(await shownMonths(page)).toEqual([told(-1, 10), told(0, 50)])
  await choose(page.getByRole('combobox', { name: 'Filter by person' }), person.name)
  await expect(source(first.name)).toContainText('10,00')
  await expect(source(third.name)).toContainText('30,00')
  expect(await shownMonths(page)).toEqual([told(-1, 10), told(0, 30)])
  await source(third.name).click()
  await expect(page.locator('.wealth-line')).toHaveText(/1 of 2 months recorded$/)
  expect(await shownMonths(page)).toEqual([told(-1, 10), told(0, 'No data')])
})

test('the Overview starts with a recorded zero debt and leaves unrecorded assets out', async ({ page, request }) => {
  const suffix = Date.now()
  const person = await create(request, 'persons', { name: `Trend zero ${suffix}` })
  const wealth = await create(request, 'categories', { name: `Trend empty wealth ${suffix}`, type: 'asset', projected_yearly_growth: 0, color: '#14b8a6' })
  await create(request, 'assets', { name: `Trend empty asset ${suffix}`, category_id: wealth.id, person_id: person.id, projected_yearly_growth: null })
  const debt = await create(request, 'categories', { name: `Trend zero debt ${suffix}`, type: 'liability', projected_yearly_growth: 0, color: '#f43f5e' })
  const loan = await create(request, 'assets', { name: `Trend zero loan ${suffix}`, category_id: debt.id, person_id: person.id, projected_yearly_growth: null })
  await create(request, 'data-points', { asset_id: loan.id, year_month: monthFromNow(0), value: 0 })
  await page.goto('/analytics')
  await choose(page.getByRole('combobox', { name: 'Filter by person' }), person.name)
  await expect(page.locator('.wealth-amount')).toHaveText('0,00 €')
  expect((await wideValues(page)).map(text => text.replace(/\s/g, ' '))).toEqual([formatMonth(monthFromNow(0)) + ' 0,00 €'])
  await expect(page.locator('.own-row')).toHaveCount(0)
})

test('a month in the income chart names what each person earned and stays on the page', async ({ page, request }) => {
  const category = await create(request, 'categories', { name: 'Monthly pay', type: 'cash-inflow', projected_yearly_growth: 0, color: '#14b8a6' })
  for (const [name, value] of [['Alex', 900], ['Sam', 1500]] as const) {
    const person = await create(request, 'persons', { name })
    const source = await create(request, 'assets', { name: name + ' pay', category_id: category.id, person_id: person.id, projected_yearly_growth: null })
    await create(request, 'data-points/batch', { items: [-2, -1, 0].map(offset => ({ asset_id: source.id, year_month: monthFromNow(offset), value: value + offset })) })
  }
  const box = page.locator('.chart-label')
  for (const size of [{ width: 1280, height: 800 }, { width: 393, height: 852 }]) {
    await page.setViewportSize(size)
    await page.goto('/income')
    await page.locator('.wide-plot').click({ position: { x: size.width / 2, y: 200 } })
    await expect(box).toHaveText(new RegExp(formatMonth(monthFromNow(-1)) + '\\s*2.398,00\\s€\\s*Sam\\s*1.499,00\\s€\\s*Alex\\s*899,00\\s€$'))
    await expect(page).toHaveURL('/income')
    const { x, width } = (await box.boundingBox())!
    expect(x).toBeGreaterThanOrEqual(0)
    expect(x + width).toBeLessThanOrEqual(size.width)
    await page.getByRole('button', { name: /^Alex/ }).click()
    await expect(box).toHaveCount(0)
    await page.locator('.wide-plot').click({ position: { x: size.width / 2, y: 200 } })
    await expect(box).toHaveText(new RegExp(formatMonth(monthFromNow(-1)) + '\\s*899,00\\s€$'))
    await box.click()
    await expect(page).toHaveURL('/budget?month=' + monthFromNow(-1))
    await expect(page.getByRole('heading', { name: 'Income', exact: true })).toBeFocused()
    await page.goBack()
    await choose(page.getByRole('combobox', { name: 'Filter by person' }), 'Everyone')
  }
})

test('the Budget name and views stay in place on Income', async ({ page }) => {
  for (const width of [393, 800, 1280, 1920]) {
    await page.setViewportSize({ width, height: 850 })
    const places: unknown[] = []
    for (const path of ['/budget', '/income']) {
      await page.goto(path)
      const tabs = page.locator('.wt-section-tabs')
      await expect(tabs.getByRole('link', { name: 'Income' })).toBeVisible()
      const at = async (part: typeof tabs) => { const { x, y } = (await part.boundingBox())!; return [Math.round(x), Math.round(y)] }
      places.push([await at(tabs), width > 767 && await at(page.locator('.wt-page-title'))])
    }
    expect(places[1]).toEqual(places[0])
  }
})
