import type { APIRequestContext, Page } from '@playwright/test'
import { formatMonth } from '../src/utils/format'
import { monthFromNow } from './budget-household'
import { choose } from './choose'
import { expect, test } from './household-fixture'

async function create(request: APIRequestContext, path: string, data: unknown) {
  const response = await request.post('/api/v1/' + path, { data })
  await expect(response).toBeOK()
  return response.json()
}

async function wealth(request: APIRequestContext) {
  const alex = (await create(request, 'persons', { name: 'Alex' })).id as string
  const sam = (await create(request, 'persons', { name: 'Sam' })).id as string
  const group = async (name: string, type: string, projected_yearly_growth: number) =>
    (await create(request, 'categories', { name, type, color: '#11845b', projected_yearly_growth })).id as string
  const item = async (name: string, category_id: string, person_id: string, amounts: [number, number][]) => {
    const asset = await create(request, 'assets', { name, category_id, person_id, projected_yearly_growth: null })
    await create(request, 'data-points/batch', { items: amounts.map(([month, value]) => ({ asset_id: asset.id, year_month: monthFromNow(month), value })) })
    return asset.id as string
  }
  const [cash, funds, loans] = [await group('Cash', 'asset', 0), await group('Funds', 'asset', 0), await group('Loans', 'liability', 0)]
  return {
    cash, funds, loans,
    jar: await item('Kitchen jar', cash, alex, [[-26, 1000], [0, 1400]]),
    fund: await item('Aster fund', funds, sam, [[-26, 2000], [-12, 2500], [0, 5000]]),
    loan: await item('Violin loan', loans, sam, [[-12, -900], [0, -400]]),
  }
}

const start = (page: Page, idea: number) => page.addInitScript(idea => {
  if (!localStorage.getItem('wealthtrack-idea')) localStorage.setItem('wealthtrack-idea', String(idea))
}, idea)
const design = (page: Page, name: string | RegExp) => page.getByRole('group', { name: 'Design', exact: true }).getByRole('button', { name })
const head = (page: Page) => page.locator('.wealth-head')
const chart = (page: Page) => page.locator('.wide-plot')
const row = (page: Page, name: string) => page.locator('.own-row').filter({ hasText: name })
const year = (offset: number) => monthFromNow(offset).slice(0, 4)

test('the design switch keeps today\'s pages until another one is chosen and stays chosen', async ({ page, request }) => {
  await wealth(request)
  await page.goto('/analytics')
  await expect(design(page, 'Now')).toHaveAttribute('aria-pressed', 'true')
  await expect(chart(page)).toHaveCount(0)
  await design(page, 'Design 2, Pick a year').click()
  await expect(head(page)).toContainText('6.000,00 €')
  await expect(chart(page)).toBeVisible()
  await page.reload()
  await expect(design(page, /^Design 2/)).toHaveAttribute('aria-pressed', 'true')
  for (const path of ['/data-points', '/projections']) {
    await page.goto(path)
    await expect(chart(page)).toBeVisible()
    await expect(design(page, /^Design 2/)).toHaveAttribute('aria-pressed', 'true')
  }
  await design(page, 'Now').click()
  await expect(chart(page)).toHaveCount(0)
  await expect(page.locator('.fc-toolbar')).toBeVisible()
})

test('Like Home keeps every card of the Overview below one wide chart', async ({ page, request }) => {
  await wealth(request)
  await start(page, 1)
  await page.goto('/analytics')
  await page.getByRole('button', { name: '1Y', exact: true }).click()
  await expect(head(page)).toContainText('+3.400 € since ' + formatMonth(monthFromNow(-12)))
  await page.getByRole('button', { name: 'All', exact: true }).click()
  await expect(head(page)).toContainText('+3.000 € since ' + formatMonth(monthFromNow(-26)))
  await expect(page.locator('.asset-mix')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Explore balances' })).toBeVisible()
  await chart(page).focus()
  await page.keyboard.press('Home')
  await expect(page.locator('.wide-hover')).toHaveText(formatMonth(monthFromNow(-26)) + '3.000,00 €')
  await page.keyboard.press('Escape')
  await expect(page.locator('.wide-hover')).toHaveCount(0)

  await choose(page.getByRole('combobox', { name: 'Filter by person' }), 'Alex')
  await expect(head(page)).toContainText('1.400,00 €')
})

test('Like Home: a tap on the History chart opens that month below', async ({ page, request }) => {
  await wealth(request)
  await start(page, 1)
  await page.goto('/data-points')
  await expect(head(page)).toContainText('+3.000 € since ' + formatMonth(monthFromNow(-26)))
  const month = page.locator(`[data-month="${monthFromNow(-26)}"]`)
  await expect(month.locator('.item-line')).toHaveCount(0)
  await chart(page).focus()
  await page.keyboard.press('Home')
  await page.keyboard.press('Enter')
  await expect(month.locator('.item-line')).toHaveCount(2)
  await expect(month).toBeInViewport()
  await choose(page.getByRole('combobox', { name: 'Filter by item' }), 'Aster fund')
  await expect(page).toHaveURL(/asset=/)
  await expect(chart(page)).toHaveCount(0)
})

test('Like Home: the year chosen in Projections drives the big number and the changes', async ({ page, request }) => {
  await wealth(request)
  await start(page, 1)
  await page.goto('/projections')
  await expect(head(page)).toContainText('6.000 €')
  const years = page.getByRole('group', { name: 'Select a projected year' }).getByRole('button')
  await years.first().click()
  await expect(years.first()).toHaveAttribute('aria-pressed', 'true')
  await expect(head(page)).toContainText('Net worth · ')
  await page.getByRole('button', { name: 'All categories' }).click()
  await page.getByRole('region', { name: 'Included categories' }).getByRole('button', { name: 'Funds' }).click()
  await expect(head(page)).toContainText('1.000 €')
  await page.getByRole('button', { name: 'Asset mix' }).click()
  await expect(page.locator('.fc-tile').filter({ hasText: 'Cash' })).toBeVisible()
  await expect(page).toHaveURL(/view=mix/)
  await page.getByText('How this works', { exact: true }).click()
  await page.getByRole('link', { name: 'What if?' }).click()
  await expect(page).toHaveURL(/view=planning/)
  await expect(chart(page)).toHaveCount(0)
  await expect(page.getByRole('group', { name: 'Design', exact: true })).toHaveCount(0)
})

test('Pick a year: the list opens the history and a year button shows only that year', async ({ page, request }) => {
  await wealth(request)
  await start(page, 2)
  await page.goto('/analytics')
  await page.getByRole('button', { name: '1Y', exact: true }).click()
  await expect(row(page, 'Funds')).toContainText('+2.500 €')
  await expect(row(page, 'Loans')).toContainText('−500 €')
  await row(page, 'Funds').click()
  await expect(page).toHaveURL(/\/data-points\?category=/)
  await expect(head(page)).toContainText('Funds · ' + formatMonth(monthFromNow(0)))
  await expect(head(page)).toContainText('5.000,00 €')
  const years = page.getByRole('group', { name: 'Pick a year' })
  await years.getByRole('button', { name: year(-26) }).click()
  await expect(years.getByRole('button', { name: year(-26) })).toHaveAttribute('aria-pressed', 'true')
  await expect(head(page)).toContainText('2.000,00 €')
  await expect(page).toHaveURL(new RegExp('year=' + year(-26)))
  await expect(page.locator('[data-month]')).toHaveCount(1)
  await page.goBack()
  await expect(page).toHaveURL(/\/analytics/)
})

test('Pick a year: a coming year shows what the household would own then', async ({ page, request }) => {
  await wealth(request)
  await start(page, 2)
  await page.goto('/projections')
  const years = page.getByRole('group', { name: 'Pick a year' }).getByRole('button')
  await expect(years.last()).toHaveAttribute('aria-pressed', 'true')
  const next = String(+year(0) + 1)
  await page.getByRole('group', { name: 'Pick a year' }).getByRole('button', { name: next }).click()
  await expect(head(page)).toContainText('Net worth · December ' + next)
  await expect(page.getByRole('heading', { name: 'What you would own and owe in ' + next })).toBeVisible()
  await row(page, 'Funds').click()
  await expect(page.getByRole('link', { name: /Aster fund/ })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Manage rates' })).toBeVisible()
})

test('One timeline shows the same months on every tab and filters in place', async ({ page, request }) => {
  const { fund } = await wealth(request)
  await start(page, 3)
  await page.goto('/analytics')
  const months = () => chart(page).getAttribute('aria-valuemax')
  await expect(head(page)).toContainText('+3.400 € since ' + formatMonth(monthFromNow(-12)))
  const all = await months()
  await row(page, 'Funds').click()
  await expect(page).toHaveURL(/\/analytics/)
  await expect(head(page)).toContainText('Funds · ')
  await expect(row(page, 'Aster fund')).toHaveAttribute('href', new RegExp('asset=' + fund))
  const tabs = page.locator('.wt-section-tabs')
  await tabs.getByRole('link', { name: 'Projections' }).click()
  await expect(head(page)).toContainText('from today, if growth stays as set')
  await expect(head(page)).toContainText('Funds · ')
  await choose(page.getByRole('combobox', { name: 'Filter by category' }), 'All categories')
  await expect(head(page)).toContainText('6.000 €')
  expect(await months()).toBe(all)
  await tabs.getByRole('link', { name: 'History' }).click()
  await expect(head(page)).toContainText('6.000,00 €')
  expect(await months()).toBe(all)
  await expect(page.locator('[data-month]')).toHaveCount(3)
})

test('One timeline: a category outside net worth has its own history and is not offered elsewhere', async ({ page, request }) => {
  await wealth(request)
  const owner = (await create(request, 'persons', { name: 'Robin' })).id
  const plans = (await create(request, 'categories', { name: 'Plans', type: 'asset', color: '#3565c8', projected_yearly_growth: 0, include_in_current_wealth: false, include_in_projections: false })).id
  const plan = (await create(request, 'assets', { name: 'Company plan', category_id: plans, person_id: owner, projected_yearly_growth: null })).id
  await create(request, 'data-points/batch', { items: [[-3, 700], [0, 900]].map(([month, value]) => ({ asset_id: plan, year_month: monthFromNow(month), value })) })
  await start(page, 3)
  await page.goto('/data-points')
  await expect(head(page)).toContainText('6.000,00 €')
  await choose(page.getByRole('combobox', { name: 'Filter by category' }), 'Plans')
  await expect(head(page)).toContainText('900,00 €')
  await expect(head(page)).toContainText('Not counted in net worth')
  await expect(chart(page)).toBeVisible()
  await choose(page.getByRole('combobox', { name: 'Filter by category' }), 'All categories')
  await expect(head(page)).toContainText('6.000,00 €')
  await page.locator('.wt-section-tabs').getByRole('link', { name: 'Overview' }).click()
  await page.getByRole('combobox', { name: 'Filter by category' }).click()
  await expect(page.getByRole('option')).toHaveText(['All categories', 'Cash', 'Funds', 'Loans'])
})

test('an empty household sees a way to start in every design', async ({ page }) => {
  await page.goto('/analytics')
  for (const name of ['Design 1, Like Home', 'Design 2, Pick a year', 'Design 3, One timeline']) {
    await page.goto('/analytics')
    await design(page, name).click()
    for (const path of ['/analytics', '/data-points', '/projections']) {
      await page.goto(path)
      await expect(design(page, name)).toBeVisible()
      await expect(page.locator('.wide-field')).toBeVisible()
      await expect(page.getByRole('alert')).toHaveCount(0)
    }
  }
})
