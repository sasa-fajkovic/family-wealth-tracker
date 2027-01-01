import type { APIRequestContext, Page } from '@playwright/test'
import { formatMonth } from '../src/utils/format'
import { create, monthFromNow } from './budget-household'
import { choose } from './choose'
import { expect, test } from './household-fixture'

async function wealth(request: APIRequestContext) {
  const alex = (await create(request, 'persons', { name: 'Alex' })).id
  const sam = (await create(request, 'persons', { name: 'Sam' })).id
  const group = async (name: string, type: string, projected_yearly_growth: number) =>
    (await create(request, 'categories', { name, type, color: '#11845b', projected_yearly_growth })).id
  const item = async (name: string, category_id: string, person_id: string, amounts: [number, number][]) => {
    const asset = await create(request, 'assets', { name, category_id, person_id, projected_yearly_growth: null })
    await create(request, 'data-points/batch', { items: amounts.map(([month, value]) => ({ asset_id: asset.id, year_month: monthFromNow(month), value })) })
    return asset.id
  }
  const [cash, funds, loans] = [await group('Cash', 'asset', 0), await group('Funds', 'asset', 0), await group('Loans', 'liability', 0)]
  return {
    alex, cash, funds, loans,
    jar: await item('Kitchen jar', cash, alex, [[-26, 1000], [0, 1400]]),
    fund: await item('Aster fund', funds, sam, [[-26, 2000], [-12, 2500], [0, 5000]]),
    loan: await item('Violin loan', loans, sam, [[-12, -900], [0, -400]]),
  }
}

const head = (page: Page) => page.locator('.wealth-head')
const chart = (page: Page) => page.locator('.wide-plot')
const rows = (page: Page) => page.locator('.rows .line')
const row = (page: Page, name: string) => page.locator('.rows .line, .own-row').filter({ hasText: name })
const year = (offset: number) => monthFromNow(offset).slice(0, 4)

test('the range and the person drive the net worth chart, the changes and the list', async ({ page, request }) => {
  await wealth(request)
  await page.goto('/analytics')
  await page.getByRole('button', { name: '1Y', exact: true }).click()
  await expect(head(page)).toContainText('6.000,00 €')
  await expect(head(page)).toContainText('+3.400 € since ' + formatMonth(monthFromNow(-12)))
  await page.getByRole('button', { name: 'All', exact: true }).click()
  await expect(head(page)).toContainText('+3.000 € since ' + formatMonth(monthFromNow(-26)))
  await chart(page).focus()
  await page.keyboard.press('Home')
  await expect(page.locator('.chart-label')).toHaveText(formatMonth(monthFromNow(-26)) + '3.000,00 €')
  await page.keyboard.press('Escape')
  await expect(page.locator('.chart-label')).toHaveCount(0)
  await expect(rows(page)).toHaveText([/Funds/, /Cash/, /Loans.*−400,00\s€/])

  await choose(page.getByRole('combobox', { name: 'Filter by person' }), 'Alex')
  await expect(head(page)).toContainText('1.400,00 €')
  await expect(rows(page)).toHaveText([/Cash/])
})

test('a debt that is paid off counts in the change of its category, so the rows add up to the total change', async ({ page, request }) => {
  const { alex, loans } = await wealth(request)
  const boat = await create(request, 'assets', { name: 'Boat loan', category_id: loans, person_id: alex, projected_yearly_growth: null })
  await create(request, 'data-points/batch', { items: [[-26, -700], [-6, 0]].map(([month, value]) => ({ asset_id: boat.id, year_month: monthFromNow(month), value })) })
  await expect(await request.patch('/api/v1/assets/' + boat.id, { data: { closed_at: monthFromNow(-6) } })).toBeOK()
  await page.goto('/analytics')
  for (const [range, total, changes] of [
    ['1Y', '+4.100 €', [/Funds.*\+2\.500\s€/s, /Cash.*\+400\s€/s, /Loans.*\+1\.200\s€.*−400,00\s€/s]],
    ['All', '+3.700 €', [/Funds.*\+3\.000\s€/s, /Cash.*\+400\s€/s, /Loans.*\+300\s€.*−400,00\s€/s]],
  ] as const) {
    await page.getByRole('button', { name: range, exact: true }).click()
    await expect(head(page)).toContainText(total)
    await expect(rows(page)).toHaveText([...changes])
  }
  await choose(page.getByRole('combobox', { name: 'Filter by category' }), 'Loans')
  await expect(head(page)).toContainText('−400,00 €+300 € since')
  await expect(page.locator('.rows .item')).toHaveText([/Violin loan.*−400\s€−400,00\s€$/, /Boat loan.*paid off.*\+700\s€0,00\s€$/])
})

test('the label over the net worth line opens that month below it', async ({ page, request }) => {
  await wealth(request)
  const label = page.locator('.chart-label')
  const month = (offset: number) => page.locator(`[data-month="${monthFromNow(offset)}"] .month-line`)
  for (const [path, slider] of [['/analytics', 'Net worth trend chart'], ['/', 'Monthly net worth']]) {
    await page.goto(path)
    if (path === '/analytics') await page.getByRole('button', { name: '1Y', exact: true }).click()
    const line = page.getByRole('slider', { name: slider })
    await line.focus()
    await page.keyboard.press('End')
    await page.keyboard.press('ArrowLeft')
    await expect(label).toContainText(formatMonth(monthFromNow(-1)))
    await label.click()
    await expect(page).toHaveURL('/analytics?year=' + year(-12))
    await expect(month(-12)).toHaveAttribute('aria-expanded', 'true')
    await expect(month(-12)).toBeInViewport()
    await expect(month(-12)).not.toBeFocused()
  }
  await expect(page.locator('.month-list .track')).toHaveCount(0)

  await page.locator('.year-all').click()
  await page.getByRole('button', { name: 'All', exact: true }).click()
  await page.mouse.move(0, 0)
  await chart(page).focus()
  await page.keyboard.press('Home')
  await expect(label).toContainText(formatMonth(monthFromNow(-26)))
  await label.dispatchEvent('click')
  await expect(page).toHaveURL('/analytics?year=' + year(-26))
  await expect(month(-26)).toBeFocused()
  await expect(month(-26)).toBeInViewport()
})

test('the label over the line of one item goes to that month in its list', async ({ page, request }) => {
  const { fund } = await wealth(request)
  await page.setViewportSize({ width: 1280, height: 500 })
  await page.goto('/data-points?asset=' + fund)
  await chart(page).focus()
  await page.keyboard.press('Home')
  await page.locator('.chart-label').click()
  await expect(page.locator(`[data-month="${monthFromNow(-26)}"] .month-line`)).toBeFocused()
  await expect(page.locator(`[data-month="${monthFromNow(-26)}"]`)).toBeInViewport({ ratio: 1 })
  await page.goto('/projections')
  await chart(page).focus()
  await page.keyboard.press('Home')
  await expect(page.locator('.chart-label')).toHaveCSS('pointer-events', 'none')
  await expect(page.locator('.chart-label svg')).toHaveCount(0)
})

test('the list opens the page of an item and a year button shows only that year', async ({ page, request }) => {
  const { fund } = await wealth(request)
  await page.goto('/analytics')
  await page.getByRole('button', { name: '1Y', exact: true }).click()
  await expect(row(page, 'Funds')).toContainText('+2.500 €')
  await expect(row(page, 'Loans')).toContainText('+500 €')
  await row(page, 'Funds').click()
  await page.getByRole('link', { name: /^Aster fund/ }).click()
  await expect(page).toHaveURL('/data-points?asset=' + fund + '&from=overview')
  await expect(page.getByRole('heading', { level: 1, name: 'Aster fund' })).toBeVisible()
  await page.locator('.item-head .back').click()
  await expect(page).toHaveURL(/\/analytics/)
  await expect(page.getByRole('link', { name: /^Aster fund/ })).toBeVisible()

  await choose(page.getByRole('combobox', { name: 'Filter by category' }), 'Funds')
  await expect(head(page).locator('h2')).toHaveText('Funds')
  await expect(rows(page)).toHaveText([/Funds/])
  await expect(head(page)).toContainText('5.000,00 €')
  await page.getByRole('button', { name: 'All', exact: true }).click()
  await page.getByRole('group', { name: 'Pick a year' }).getByRole('button', { name: year(-26) }).click()
  await expect(head(page).locator('h2')).toContainText('Funds · ')
  await expect(head(page)).toContainText('2.000,00 €')
  await expect(page).toHaveURL(new RegExp('year=' + year(-26)))
  await expect(page.locator('[data-month]')).toHaveCount(1)
})

test('a chosen year takes the place of the ranges until it is cleared', async ({ page, request }) => {
  await wealth(request)
  await page.goto('/analytics')
  const all = page.getByRole('button', { name: 'All', exact: true })
  await all.click()
  await page.getByRole('group', { name: 'Pick a year' }).getByRole('button', { name: year(-12) }).click()
  await expect(head(page).locator('h2')).toHaveText('Net worth · ' + formatMonth(year(-12) + '-12'))
  await expect(head(page)).toContainText('2.600,00 €')
  await expect(all).toHaveCount(0)
  await expect(chart(page)).toHaveAttribute('aria-valuemax', '13')
  await page.getByRole('button', { name: 'Next year' }).click()
  await expect(page).toHaveURL('/analytics?year=' + year(0))
  await expect(head(page).locator('h2')).toHaveText('Net worth · ' + formatMonth(monthFromNow(0)))
  await expect(page.getByRole('button', { name: 'Next year' })).toBeDisabled()
  await expect(page.locator('.rows')).toHaveCount(0)
  await page.getByRole('button', { name: year(0) + ': Clear filters' }).click()
  await expect(page).toHaveURL('/analytics')
  await expect(head(page).locator('h2')).toHaveText('Net worth')
  await expect(all).toBeVisible()
  await expect(rows(page)).toHaveText([/Funds/, /Cash/, /Loans/])
})

test('a coming year shows what the household would own then', async ({ page, request }) => {
  await wealth(request)
  await page.goto('/projections')
  const years = page.getByRole('group', { name: 'Pick a year' }).getByRole('button')
  await expect(years.last()).toHaveAttribute('aria-pressed', 'true')
  const next = String(+year(0) + 1)
  await page.getByRole('group', { name: 'Pick a year' }).getByRole('button', { name: next }).click()
  await expect(head(page)).toContainText('Net worth · December ' + next)
  await expect(page.getByRole('heading', { name: 'What you would own and owe in ' + next })).toBeVisible()
  await row(page, 'Funds').click()
  await expect(page.getByRole('link', { name: /Aster fund/ })).toBeVisible()
  await page.getByRole('link', { name: 'Manage rates' }).click()
  await expect(page).toHaveURL(/\/admin\?.*view=categories/)
})

test('Wealth keeps its title and tabs in one place on every tab', async ({ page, request }) => {
  await wealth(request)
  for (const width of [1440, 820, 402, 320]) {
    await page.setViewportSize({ width, height: 900 })
    const places = new Set<string>()
    for (const path of ['/analytics', '/monthly-update', '/projections']) {
      await page.goto(path)
      const title = (await page.getByRole('heading', { name: 'Wealth', exact: true }).boundingBox())!
      const tabs = (await page.locator('.wt-section-tabs').boundingBox())!
      places.add([title.x, title.y, tabs.x, tabs.y].map(Math.round).join())
    }
    expect([width, ...places]).toHaveLength(2)
  }
})

test('a category outside net worth has its own chart and stays out of the total', async ({ page, request }) => {
  await wealth(request)
  const owner = (await create(request, 'persons', { name: 'Robin' })).id
  const plans = (await create(request, 'categories', { name: 'Plans', type: 'asset', color: '#3565c8', projected_yearly_growth: 0, include_in_current_wealth: false, include_in_projections: false })).id
  const plan = (await create(request, 'assets', { name: 'Company plan', category_id: plans, person_id: owner, projected_yearly_growth: null })).id
  await create(request, 'data-points/batch', { items: [[-3, 700], [0, 900]].map(([month, value]) => ({ asset_id: plan, year_month: monthFromNow(month), value })) })
  await page.goto('/analytics')
  await expect(head(page)).toContainText('6.000,00 €')
  await choose(page.getByRole('combobox', { name: 'Filter by category' }), 'Plans')
  await expect(head(page)).toContainText('900,00 €')
  await expect(head(page)).toContainText('Not counted in net worth')
  await expect(chart(page)).toBeVisible()
  await choose(page.getByRole('combobox', { name: 'Filter by category' }), 'All categories')
  await expect(head(page)).toContainText('6.000,00 €')
  await expect(rows(page)).toHaveText([/Funds/, /Cash/, /Loans/])
})

test('an empty household sees a way to start on every tab', async ({ page }) => {
  for (const path of ['/analytics', '/projections']) {
    await page.goto(path)
    await expect(page.locator('.wide-field')).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)
  }
})
