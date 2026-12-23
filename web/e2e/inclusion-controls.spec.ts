import { choose } from './choose'
import type { APIRequestContext } from '@playwright/test'
import { monthFromNow, willowHousehold } from './budget-household'
import { formatMonth } from '../src/utils/format'
import { expect, test } from './household-fixture'

async function create(request: APIRequestContext, path: string, data: unknown) {
  const response = await request.post(`/api/v1/${path}`, { data })
  expect(response.ok()).toBeTruthy()
  return response.json()
}

test('category defaults and asset overrides control current wealth and planned projections', async ({ page, request }) => {
  const suffix = Date.now()
  const person = await create(request, 'persons', { name: `Inclusion person ${suffix}` })
  await page.goto('/admin')
  await page.getByRole('link', { name: /^Categories \d+/ }).click()
  await page.getByRole('button', { name: 'Add category' }).click()
  let dialog = page.getByRole('dialog', { name: 'Add category' })
  const categoryName = `Inclusion category ${suffix}`
  await dialog.getByRole('textbox').first().fill(categoryName)
  await dialog.getByRole('spinbutton').fill('5')
  const currentSwitch = dialog.getByRole('switch', { name: 'Net worth' })
  const projectionSwitch = dialog.getByRole('switch', { name: 'Projections' })
  await expect(currentSwitch).toBeChecked()
  await expect(projectionSwitch).toBeChecked()
  const timingHint = 'Projections start with the first entry after this month.'
  await expect(dialog.getByText(timingHint)).toHaveCount(0)
  await currentSwitch.click()
  await expect(dialog.getByText(timingHint)).toBeVisible()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText(categoryName, { exact: true })).toBeVisible()
  const categories = await (await request.get('/api/v1/categories')).json()
  const category = categories.find((item: { name: string }) => item.name === categoryName)
  expect(category.include_in_current_wealth).toBe(false)
  expect(category.include_in_projections).toBe(true)

  await page.getByRole('link', { name: /^Assets \d+/ }).click()
  await page.getByRole('button', { name: 'Add Asset' }).first().click()
  dialog = page.getByRole('dialog', { name: 'Add Asset' })
  const plannedName = `Future planned ${suffix}`
  await dialog.getByRole('textbox').first().fill(plannedName)
  await dialog.getByRole('combobox').nth(0).click()
  await page.getByRole('option', { name: categoryName, exact: true }).click()
  await dialog.getByRole('combobox').nth(1).click()
  await page.getByRole('option', { name: person.name, exact: true }).click()
  let current = dialog.getByRole('radiogroup', { name: 'Net worth', exact: true })
  let projected = dialog.getByRole('radiogroup', { name: 'Projections', exact: true })
  await expect(current.getByRole('radio', { name: 'Like the category (no)' })).toBeChecked()
  await expect(projected.getByRole('radio', { name: 'Like the category (yes)' })).toBeChecked()
  await expect(dialog.getByText(timingHint)).toBeVisible()
  await expect(dialog.getByRole('radio')).toHaveCount(6)
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
  for (const radio of await dialog.getByRole('radio').all()) {
    const box = await radio.boundingBox()
    expect(box!.x).toBeGreaterThanOrEqual(0)
    expect(box!.x + box!.width).toBeLessThanOrEqual(390)
  }
  await page.setViewportSize({ width: 320, height: 780 })
  const from = dialog.getByLabel('Monthly entry from (optional)')
  const through = dialog.getByLabel('Monthly entry through (optional)')
  for (const field of [from, through]) expect(await field.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await dialog.getByRole('button', { name: 'Cancel' }).focus()
  await page.keyboard.press('Shift+Tab')
  await expect(through).toBeFocused()
  await expect(through).toBeInViewport({ ratio: 1 })
  await page.setViewportSize({ width: 1280, height: 720 })
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText(plannedName, { exact: true })).toBeVisible()
  const assets = await (await request.get('/api/v1/assets')).json()
  const planned = assets.find((item: { name: string }) => item.name === plannedName)
  expect(planned.include_in_current_wealth ?? null).toBeNull()
  expect(planned.include_in_projections ?? null).toBeNull()

  await page.getByRole('button', { name: `Edit asset ${plannedName}` }).click()
  dialog = page.getByRole('dialog', { name: 'Edit Asset' })
  current = dialog.getByRole('radiogroup', { name: 'Net worth', exact: true })
  projected = dialog.getByRole('radiogroup', { name: 'Projections', exact: true })
  await current.getByRole('radio', { name: 'Yes', exact: true }).check()
  await expect(dialog.getByText(timingHint)).toHaveCount(0)
  await projected.getByRole('radio', { name: 'No', exact: true }).check()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toBeHidden()
  let updated = (await (await request.get('/api/v1/assets')).json()).find((item: { id: string }) => item.id === planned.id)
  expect(updated.include_in_current_wealth).toBe(true)
  expect(updated.include_in_projections).toBe(false)
  await page.getByRole('button', { name: `Edit asset ${plannedName}` }).click()
  dialog = page.getByRole('dialog', { name: 'Edit Asset' })
  await dialog.getByRole('radiogroup', { name: 'Net worth' }).getByRole('radio', { name: 'Like the category (no)' }).check()
  await dialog.getByRole('radiogroup', { name: 'Projections' }).getByRole('radio', { name: 'Like the category (yes)' }).check()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toBeHidden()
  updated = (await (await request.get('/api/v1/assets')).json()).find((item: { id: string }) => item.id === planned.id)
  expect(updated.include_in_current_wealth ?? null).toBeNull()
  expect(updated.include_in_projections ?? null).toBeNull()

  const actualOnly = await create(request, 'assets', { name: `Actual only ${suffix}`, category_id: category.id, person_id: person.id, projected_yearly_growth: null, include_in_current_wealth: true, include_in_projections: false })
  const outside = await create(request, 'assets', { name: `Beyond horizon ${suffix}`, category_id: category.id, person_id: person.id, projected_yearly_growth: null })
  const none = await create(request, 'assets', { name: `No plan ${suffix}`, category_id: category.id, person_id: person.id, projected_yearly_growth: null })
  const now = new Date()
  const month = (offset: number) => { const date = new Date(now.getFullYear(), now.getMonth() + offset, 1); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}` }
  await create(request, 'data-points/batch', { items: [
    { asset_id: planned.id, year_month: month(0), value: 999 },
    { asset_id: planned.id, year_month: month(3), value: 700 },
    { asset_id: actualOnly.id, year_month: month(0), value: 100 },
    { asset_id: outside.id, year_month: month(0), value: 200 },
    { asset_id: outside.id, year_month: month(72), value: 400 },
    { asset_id: none.id, year_month: month(0), value: 300 },
  ] })
  const summary = await (await request.get(`/api/v1/summary?range=1y&person=${person.id}`)).json()
  expect(summary.current_total).toBe(100)
  const result = await (await request.get('/api/v1/projections?years=5&scenario=base')).json()
  const series = result.projection.series.find((item: { category_id: string }) => item.category_id === category.id)
  expect(series.available.slice(0, 3)).toEqual([false, false, true])
  expect(series.values.slice(0, 3)).toEqual([0, 0, 700])

  await page.goto('/monthly-update')
  await expect(page.getByRole('textbox', { name: plannedName + ' amount' })).toBeVisible()
  await expect(page.getByRole('textbox', { name: actualOnly.name + ' amount' })).toBeVisible()
  await page.goto('/projections')
  await choose(page.getByRole('combobox', { name: 'Years ahead' }), '5 years')
  const assumptions = page.locator('.fc-assumptions')
  await assumptions.getByText('How this works').click()
  await assumptions.locator('summary').filter({ hasText: categoryName }).click()
  const row = (name: string) => assumptions.getByText(name, { exact: true }).locator('..')
  await expect(row(plannedName)).toContainText('Today · Excluded')
  await expect(row(plannedName)).toContainText(`Forecast · From ${formatMonth(month(3), 'short')}`)
  await expect(row(outside.name)).toContainText(`Forecast · From ${formatMonth(month(72), 'short')}`)
  await expect(row(none.name)).toContainText('No starting balance')
  await expect(row(actualOnly.name)).toContainText('Today · 100,00')
  await expect(row(actualOnly.name)).toContainText('Forecast · Excluded')
  await page.getByRole('button', { name: 'All categories', exact: true }).click()
  const includes = page.getByRole('region', { name: 'Included categories' })
  for (const button of await includes.locator('button[aria-pressed]').all()) {
    if ((await button.innerText()).trim() !== categoryName) await button.click()
  }
  const measure = await includes.locator('button[aria-pressed]').count() === 1 ? 'Net worth' : 'Selected balances'
  const chart = page.getByRole('slider', { name: measure + ' by month' })
  await chart.press('Home')
  for (const offset of [1, 2]) {
    await expect(chart).toHaveAttribute('aria-valuetext', formatMonth(month(offset)) + ', ' + measure + ' —')
    await chart.press('ArrowRight')
  }
  await expect(chart).toHaveAttribute('aria-valuetext', /700,00/)

  await page.goto('/admin')
  await page.getByRole('link', { name: /^Categories \d+/ }).click()
  await page.getByRole('button', { name: `Edit category ${categoryName}` }).click()
  dialog = page.getByRole('dialog', { name: 'Edit category' })
  await dialog.getByRole('switch', { name: 'Net worth' }).click()
  await dialog.getByRole('switch', { name: 'Projections' }).click()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toBeHidden()
  const changedSummary = await (await request.get(`/api/v1/summary?range=1y&person=${person.id}`)).json()
  expect(changedSummary.current_total).toBe(1599)
  const changedProjection = await (await request.get('/api/v1/projections?years=5&scenario=base')).json()
  const metadata = changedProjection.projection.asset_metadata.find((item: { asset_id: string }) => item.asset_id === planned.id)
  expect(metadata.effective_include_in_current_wealth).toBe(true)
  expect(metadata.effective_include_in_projections).toBe(false)
})


test('unavailable projection milestones are not shown as zero', async ({ page, request }) => {
  const { fund } = await willowHousehold(request)
  await create(request, 'data-points', { asset_id: fund, year_month: monthFromNow(0), value: 1000 })
  await page.route('**/api/v1/projections?*', async route => {
    const response = await route.fetch()
    const json = await response.json()
    json.projection.available = json.projection.months.map(() => false)
    for (const series of json.projection.series) series.available = json.projection.months.map(() => false)
    await route.fulfill({ response, json })
  })
  await page.goto('/projections')
  await expect(page.getByText(/No future values for this selection/)).toBeVisible()
  const milestones = page.getByRole('group', { name: 'Select a projected year' })
  await expect(milestones.locator('strong').first()).toHaveText('—')
  await expect(milestones.locator('strong').filter({ hasText: '0 €' })).toHaveCount(0)
  await page.unrouteAll({ behavior: 'wait' })
})


test('income forms do not offer wealth inclusion controls', async ({ page, request }) => {
  const suffix = Date.now()
  const person = await create(request, 'persons', { name: `Income inclusion person ${suffix}` })
  const category = await create(request, 'categories', { name: `Income inclusion category ${suffix}`, type: 'cash-inflow', projected_yearly_growth: 0, color: '#14b8a6' })
  await create(request, 'assets', { name: `Income inclusion source ${suffix}`, category_id: category.id, person_id: person.id, projected_yearly_growth: null })
  await page.goto('/admin')
  await page.getByRole('link', { name: /^Categories \d+/ }).click()
  await page.getByRole('button', { name: `Edit category ${category.name}` }).click()
  let dialog = page.getByRole('dialog', { name: 'Edit category' })
  await expect(dialog.getByRole('switch')).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('link', { name: /^Income \d+/ }).click()
  await page.getByRole('button', { name: `Edit income source Income inclusion source ${suffix}` }).click()
  dialog = page.getByRole('dialog', { name: 'Edit income source' })
  await expect(dialog.getByRole('checkbox', { name: 'Closed' })).toBeVisible()
  await expect(dialog.getByRole('radio')).toHaveCount(0)
})
