import { choose } from './choose'
import type { APIRequestContext, Page } from '@playwright/test'
import { chartValue, drawnCharts } from './drawn-charts'
import { expect, test } from './household-fixture'
import { formatMonth } from '../src/utils/format'
import { wideValues } from './wide-chart'

async function create(request: APIRequestContext, path: string, data: unknown) {
  const response = await request.post(`/api/v1/${path}`, { data })
  expect(response.ok()).toBeTruthy()
  return response.json()
}
function month(offset: number) {
  const now = new Date()
  const date = new Date(now.getFullYear(), now.getMonth() + offset, 1)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}
function startsWith(text: string) { return new RegExp('^' + text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }
function monthLabel(offset: number) { return formatMonth(month(offset), 'short') }
async function plannedPoint(page: Page, targetMonth: string, currentMonth: string, value = 500) {
  const charts = await drawnCharts(page)
  return charts.evaluate((charts, { targetMonth, currentMonth, value }) => {
    for (const chart of charts) {
      const chartData = Reflect.get(chart, 'data')
      const labels: string[] = chartData?.labels ?? []
      const index = labels.indexOf(targetMonth)
      if (index < 2) continue
      const datasets: { data: (number | null)[] }[] = chartData.datasets
      const datasetIndex = datasets.findIndex(dataset => dataset.data[index] === value)
      if (datasetIndex < 0) continue
      const getMeta = Reflect.get(chart, 'getDatasetMeta')
      const points = getMeta.call(chart, datasetIndex).data
      return {
        value: datasets[datasetIndex].data[index],
        missing: [datasets[datasetIndex].data[index - 2], datasets[datasetIndex].data[index - 1]],
        radius: points[index].options.radius,
        skipped: [points[index - 2].skip, points[index - 1].skip],
        spanGaps: Reflect.get(chart, 'options').spanGaps === true,
        marker: Reflect.get(chart, 'options').plugins.plannedMarker.index,
        currentIndex: labels.indexOf(currentMonth),
      }
    }
    return null
  }, { targetMonth, currentMonth, value })
}

async function incomeSource(request: APIRequestContext, prefix: string) {
  const suffix = Date.now()
  const person = await create(request, 'persons', { name: `${prefix} person ${suffix}` })
  const category = await create(request, 'categories', { name: `${prefix} category ${suffix}`, type: 'cash-inflow', projected_yearly_growth: 0, color: '#14b8a6' })
  const source = await create(request, 'assets', { name: `${prefix} source ${suffix}`, category_id: category.id, person_id: person.id, projected_yearly_growth: null })
  return { person, source }
}

test('Income opens with the sources of the remembered person', async ({ page, request }) => {
  const { person, source } = await incomeSource(request, 'Remembered')
  await create(request, 'data-points', { asset_id: source.id, year_month: month(0), value: 100 })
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
    { asset_id: source.id, year_month: month(-1), value: 1000 },
    { asset_id: second.id, year_month: month(0), value: 1300 },
    { asset_id: client.id, year_month: month(0), value: 200 },
  ] })
  await page.goto('/income')
  await page.getByRole('button', { name: '1Y', exact: true }).click()
  await page.getByRole('group', { name: 'Group income by' }).getByText('Category').click()
  await choose(page.getByRole('combobox', { name: 'Filter by person' }), person.name)
  const total = page.getByText('Period total', { exact: true }).locator('..')
  await expect(total).toContainText('2.500,00')
  await page.getByRole('button', { name: startsWith(freelance.name), pressed: true }).click()
  await expect(total).toContainText('2.300,00')
  await expect(page.getByText('Monthly average', { exact: true }).locator('..')).toContainText('1.150,00')
  await page.getByRole('group', { name: 'Group income by' }).getByText('Source').click()
  await expect(page.getByRole('button', { name: startsWith(second.name) })).toContainText('1.300,00')
  await expect(page.getByRole('button', { name: startsWith(source.name) })).toContainText('1.000,00')
})

test('future income is optional on the timeline and never counted as recorded', async ({ page, request }) => {
  const { person, source } = await incomeSource(request, 'Planned income')
  await create(request, 'data-points/batch', { items: [
    { asset_id: source.id, year_month: month(-1), value: 300 },
    { asset_id: source.id, year_month: month(0), value: 1000 },
    { asset_id: source.id, year_month: month(3), value: 500 },
  ] })
  await page.goto('/income')
  await page.getByRole('button', { name: '1Y', exact: true }).click()
  await choose(page.getByRole('combobox', { name: 'Filter by person' }), person.name)
  const total = page.getByText('Period total', { exact: true }).locator('..')
  const average = page.getByText('Monthly average', { exact: true }).locator('..')
  await expect(total).toContainText('1.300,00')
  await expect(average).toContainText('650,00')
  await expect(page.getByText('2 of 12 months recorded')).toBeVisible()
  const toggle = page.getByRole('button', { name: 'Show planned', exact: true })
  await expect(toggle).toBeEnabled()
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  const response = page.waitForResponse(result => {
    const url = new URL(result.url())
    return url.pathname.endsWith('/summary') && url.searchParams.get('tracking') === 'true' && url.searchParams.get('planned') === 'true' && url.searchParams.get('person') === person.id
  })
  await toggle.click()
  await response
  await expect(page.getByText(`${monthLabel(-11)} – ${monthLabel(0)}`)).toBeVisible()
  await expect(page.getByText('1 future month is shown only in the chart.')).toBeVisible()
  await expect(total).toContainText('1.300,00')
  await expect(average).toContainText('650,00')
  await expect.poll(() => plannedPoint(page, month(3), month(0))).toMatchObject({ value: 500, missing: [null, null], skipped: [true, true], spanGaps: false })
  const point = await plannedPoint(page, month(3), month(0))
  expect(point?.radius).toBeGreaterThan(0)
  expect(point?.marker).toBe(point?.currentIndex)
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await expect.poll(() => plannedPoint(page, month(3), month(0))).toBeNull()
  await expect(total).toContainText('1.300,00')
})

test('timeline reports when selected sources have no planned income', async ({ page, request }) => {
  const { person, source } = await incomeSource(request, 'No future income')
  await create(request, 'data-points', { asset_id: source.id, year_month: month(0), value: 0 })
  await page.goto('/income')
  await choose(page.getByRole('combobox', { name: 'Filter by person' }), person.name)
  await page.getByRole('button', { name: 'Show planned', exact: true }).click()
  await expect(page.getByText('No planned income for the selected sources.')).toBeVisible()
  await expect(page.getByText('Period total', { exact: true }).locator('..')).toContainText('0,00')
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
    { asset_id: actual.id, year_month: month(0), value: 300 },
    { asset_id: source.id, year_month: month(3), value: 500 },
  ] })
  await page.goto('/income')
  await choose(page.getByRole('combobox', { name: 'Filter by person' }), person.name)
  const toggle = page.getByRole('button', { name: 'Show planned', exact: true })
  const sourceToggle = page.getByRole('button', { name: startsWith(source.name), pressed: true })
  await expect(sourceToggle).toHaveCount(0)
  const total = page.getByText('Period total', { exact: true }).locator('..')
  await expect(total).toContainText('300,00')
  await toggle.click()
  await expect(sourceToggle).toBeVisible()
  await expect(sourceToggle).toContainText('Future only')
  await expect(sourceToggle).toContainText('—')
  await expect(sourceToggle).not.toContainText('0,00')
  await expect.poll(() => plannedPoint(page, month(3), month(0))).not.toBeNull()
  await sourceToggle.click()
  await expect(page.getByRole('button', { name: startsWith(source.name), pressed: false })).toBeVisible()
  await expect(page.getByText('No planned income for the selected sources.')).toBeVisible()
  await expect(total).toContainText('300,00')
  await toggle.click()
  await expect(page.getByRole('button', { name: startsWith(source.name), pressed: false })).toHaveCount(0)
  await toggle.click()
  await page.getByRole('button', { name: startsWith(source.name), pressed: false }).click()
  await expect.poll(() => plannedPoint(page, month(3), month(0))).not.toBeNull()
  await expect(total).toContainText('300,00')
})

test('recorded zero stays visible in the household and personal income timelines', async ({ page, request }) => {
  const { person, source } = await incomeSource(request, 'Zero timeline')
  await create(request, 'data-points/batch', { items: [
    { asset_id: source.id, year_month: month(0), value: 0 },
    { asset_id: source.id, year_month: month(11), value: 0 },
  ] })
  await page.goto('/income')
  await page.getByRole('button', { name: 'Show planned', exact: true }).click()
  for (const grouping of ['All', person.name]) {
    await choose(page.getByRole('combobox', { name: 'Filter by person' }), grouping)
    await expect.poll(() => plannedPoint(page, month(11), month(0), 0)).toMatchObject({ value: 0, missing: [null, null], skipped: [true, true], spanGaps: false })
    expect((await plannedPoint(page, month(11), month(0), 0))?.radius).toBeGreaterThan(0)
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
    { asset_id: first.id, year_month: month(-1), value: 10 },
    { asset_id: second.id, year_month: month(0), value: 20 },
    { asset_id: third.id, year_month: month(0), value: 30 },
  ] })
  await page.goto('/income')
  const income = 'Line chart of income by month'
  const source = (name: string) => page.getByRole('button', { name: startsWith(name) })
  await expect(source(otherPerson.name)).toContainText('20,00')
  await expect(source(person.name)).toContainText('40,00')
  expect(await chartValue(page, income, month(-2))).toBeNull()
  expect(await chartValue(page, income, month(-1))).toBe(10)
  expect(await chartValue(page, income, month(0))).toBe(50)
  await choose(page.getByRole('combobox', { name: 'Filter by person' }), person.name)
  await expect(source(first.name)).toContainText('10,00')
  await expect(source(third.name)).toContainText('30,00')
  await expect.poll(() => chartValue(page, income, month(0))).toBe(30)
  await source(third.name).click()
  await expect.poll(() => chartValue(page, income, month(0))).toBeNull()
  expect(await chartValue(page, income, month(-1))).toBe(10)
})

test('the Overview starts with a recorded zero debt and leaves unrecorded assets out', async ({ page, request }) => {
  const suffix = Date.now()
  const person = await create(request, 'persons', { name: `Trend zero ${suffix}` })
  const wealth = await create(request, 'categories', { name: `Trend empty wealth ${suffix}`, type: 'asset', projected_yearly_growth: 0, color: '#14b8a6' })
  await create(request, 'assets', { name: `Trend empty asset ${suffix}`, category_id: wealth.id, person_id: person.id, projected_yearly_growth: null })
  const debt = await create(request, 'categories', { name: `Trend zero debt ${suffix}`, type: 'liability', projected_yearly_growth: 0, color: '#f43f5e' })
  const loan = await create(request, 'assets', { name: `Trend zero loan ${suffix}`, category_id: debt.id, person_id: person.id, projected_yearly_growth: null })
  await create(request, 'data-points', { asset_id: loan.id, year_month: month(0), value: 0 })
  await page.goto('/analytics')
  await choose(page.getByRole('combobox', { name: 'Filter by person' }), person.name)
  await expect(page.locator('.wealth-amount')).toHaveText('0,00 €')
  expect((await wideValues(page)).map(text => text.replace(/\s/g, ' '))).toEqual([formatMonth(month(0)) + ' 0,00 €'])
  await expect(page.locator('.own-row')).toHaveCount(0)
})
