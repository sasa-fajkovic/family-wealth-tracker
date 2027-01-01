import type { APIRequestContext, Page } from '@playwright/test'
import { formatMonth } from '../src/utils/format'
import { create, monthFromNow } from './budget-household'
import { expect, test } from './household-fixture'
import { wideValues } from './wide-chart'

const short = (offset: number) => formatMonth(monthFromNow(offset), 'short')

interface Item { name: string; value: number; rate?: number; end?: string }
interface Group { name: string; rate: number; items: Item[]; type?: 'asset' | 'liability'; outside?: boolean }

async function household(request: APIRequestContext, groups: Group[]) {
  const person = await create(request, 'persons', { name: 'Alex Willow' })
  const ids = new Map<string, string>()
  for (const { name, rate, items, type = 'asset', outside } of groups) {
    const category = await create(request, 'categories', { name, type, projected_yearly_growth: rate, color: '#6366f1' })
    for (const item of items) {
      const asset = await create(request, 'assets', {
        name: item.name, person_id: person.id, category_id: category.id, projected_yearly_growth: item.rate ?? null,
        ...(item.end ? { expected_end: item.end } : {}), ...(outside ? { include_in_current_wealth: false } : {}),
      })
      ids.set(item.name, asset.id)
      await create(request, 'data-points', { asset_id: asset.id, year_month: monthFromNow(outside ? 1 : 0), value: item.value })
    }
  }
  return ids
}

const group = (page: Page, name: string) => page.locator('.own-group').filter({ has: page.locator('summary').filter({ hasText: name }) })
const pick = (page: Page, offset: number) => page.getByRole('group', { name: 'Pick a year' }).getByRole('button', { name: monthFromNow(offset).slice(0, 4) }).click()
const monthsToDecember = (years: number) => 12 * years + 11 - new Date().getMonth()

test('a debt with an expected end falls to zero and stays there', async ({ page, request }) => {
  const ids = await household(request, [
    { name: 'Garden loans', rate: 0, type: 'liability', items: [{ name: 'Garden house loan', value: -1200, end: monthFromNow(12) }] },
    { name: 'Savings', rate: 0, items: [{ name: 'Rainy day account', value: 5000 }] },
  ])
  await page.goto('/projections')
  const loans = group(page, 'Garden loans')
  await expect(page.locator('.wealth-amount')).toHaveText('5.000 €')
  await expect(loans.locator('summary')).toHaveText(new RegExp(`Garden loansuntil ${short(12)}\\+1\\.200\\s€0\\s€$`))
  await loans.locator('summary').press('Enter')
  const item = loans.getByRole('link', { name: /Garden house loan/ })
  await expect(item).toHaveText(new RegExp(`^Garden house loanuntil ${short(12)}\\+1\\.200\\s€0\\s€$`))
  await expect(item).toHaveAttribute('href', `/data-points?asset=${ids.get('Garden house loan')}&from=projections`)
  const values = (await wideValues(page)).map(text => text.replace(/\s/g, ' '))
  const today = values.indexOf(`${formatMonth(monthFromNow(0))} 3.800,00 €`)
  expect(values[today + 6]).toBe(`${formatMonth(monthFromNow(6))} 4.400 €`)
  expect(new Set(values.slice(today + 12).map(text => text.split(' ').slice(-2).join(' ')))).toEqual(new Set(['5.000 €']))
})

test('a category opens into items that add up to it in the chosen year', async ({ page, request }) => {
  const ids = await household(request, [
    { name: 'Funds', rate: .07, items: [{ name: 'Lantern Works fund', value: 1000 }, { name: 'Aster Holdings fund', value: 500, rate: .02 }] },
    { name: 'Vehicles', rate: -.2, items: [{ name: 'Camper van', value: 1000 }, { name: 'Moped', value: 200, rate: -.1 }] },
  ])
  await page.goto('/projections')
  await pick(page, 12)
  const funds = group(page, 'Funds')
  const passed = monthsToDecember(1) / 12
  const [first, second] = [1000 * 1.07 ** passed, 500 * 1.02 ** passed]
  const whole = (value: number) => Math.round(value).toLocaleString('de-DE').replace('.', '\\.') + '\\s€'
  await expect(funds.locator('summary')).toHaveText(new RegExp(`of assets · 2\\s% to 7\\s% per year\\+${whole(first + second - 1500)}${whole(first + second)}$`))
  await expect(group(page, 'Vehicles').locator('summary')).toContainText(/of assets · -10\s% to -20\s% per year/)
  await expect(funds.getByRole('link')).toHaveCount(0)
  await funds.locator('summary').press('Enter')
  await expect(funds.getByRole('link')).toHaveText([
    new RegExp(`^Lantern Works fund7\\s% per year\\+${whole(first - 1000)}${whole(first)}$`),
    new RegExp(`^Aster Holdings fund2\\s% per year\\+${whole(second - 500)}${whole(second)}$`),
  ])
  await page.setViewportSize({ width: 320, height: 780 })
  await expect(page.locator('html')).toHaveJSProperty('scrollWidth', 320)
  await funds.getByRole('link', { name: /Lantern Works fund/ }).click()
  await expect(page).toHaveURL(`/data-points?year=${monthFromNow(12).slice(0, 4)}&asset=${ids.get('Lantern Works fund')}&from=projections`)
})

test('past and coming years stand on one line below the chart', async ({ page, request }) => {
  const ids = await household(request, [{ name: 'Funds', rate: .07, items: [{ name: 'Lantern Works fund', value: 1000 }] }])
  await create(request, 'data-points', { asset_id: ids.get('Lantern Works fund'), year_month: monthFromNow(-24), value: 800 })
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/projections')
    await expect(page.locator('.wide-axis > span').first()).toBeVisible()
    const middles = await page.locator('.wide-axis > span, .wide-axis b').evaluateAll(years => years.map(year => {
      const { top, height } = year.getBoundingClientRect()
      return top + height / 2
    }))
    expect(middles.length).toBeGreaterThan(5)
    expect(Math.max(...middles) - Math.min(...middles)).toBeLessThan(1)
  }
})

test('each rate choice changes the forecast and the rates in the list', async ({ page, request }) => {
  await household(request, [
    { name: 'Stocks', rate: .07, items: [{ name: 'Lantern Works fund', value: 1000 }] },
    { name: 'Savings', rate: 0, items: [{ name: 'Rainy day account', value: 5000 }] },
  ])
  await page.goto('/projections')
  await pick(page, 12)
  const rates = page.getByRole('group', { name: 'Growth rates' })
  await expect(rates.getByRole('button', { name: '1×', exact: true })).toHaveAttribute('aria-pressed', 'true')
  for (const [name, rate, text] of [['0.5×', .035, '3,5'], ['1.5×', .105, '10,5'], ['1×', .07, '7']] as const) {
    await rates.getByRole('button', { name, exact: true }).click()
    await expect(rates.getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', 'true')
    const value = Math.round(5000 + 1000 * (1 + rate) ** (monthsToDecember(1) / 12))
    await expect(page.locator('.wealth-amount')).toHaveText(value.toLocaleString('de-DE') + ' €')
    await expect(group(page, 'Stocks').locator('summary')).toContainText(new RegExp(`· ${text}\\s% per year`))
  }
})

test('what starts later says that the forecast holds more than today', async ({ page, request }) => {
  await household(request, [
    { name: 'Savings', rate: 0, items: [{ name: 'Rainy day account', value: 5000 }] },
    { name: 'Share plans', rate: 0, outside: true, items: [{ name: 'Lantern Works plan', value: 8000 }] },
  ])
  await page.goto('/projections')
  await expect(page.locator('.wealth-amount')).toHaveText('13.000 €')
  await expect(page.locator('.wealth-line')).toHaveText('')
  await expect(page.locator('.fc-notice')).toHaveText(/^Lantern Works plan: counted only today or only in the forecast\./)
  await expect(group(page, 'Share plans').locator('summary')).toContainText('8.000 €')
})

test('the list names what the forecast does not count', async ({ page, request }) => {
  await household(request, [
    { name: 'Savings', rate: 0, items: [{ name: 'Rainy day account', value: 5000 }] },
    { name: 'Loans', rate: 0, type: 'liability', items: [{ name: 'Garden house loan', value: -1200 }] },
  ])
  const person = (await create(request, 'persons', { name: 'Robin Willow' })).id
  const plans = (await create(request, 'categories', { name: 'Share plans', type: 'asset', color: '#3565c8', projected_yearly_growth: 0, include_in_current_wealth: false, include_in_projections: false })).id
  const plan = (await create(request, 'assets', { name: 'Lantern Works plan', person_id: person, category_id: plans, projected_yearly_growth: null })).id
  await create(request, 'data-points', { asset_id: plan, year_month: monthFromNow(0), value: 8000 })
  await page.goto('/projections')
  const left = page.locator('.own-foot span')
  await expect(left).toHaveText('Not counted: Share plans')
  await expect(page.locator('.wealth-line')).toHaveText(/^0\s€ from today, without new savings$/)
  const savings = (await (await request.get('/api/v1/categories')).json()).find((category: { name: string }) => category.name === 'Savings').id
  await create(request, 'assets', { name: 'Holiday account', person_id: person, category_id: savings, projected_yearly_growth: null })
  await page.reload()
  await expect(left).toHaveText('Not counted: Holiday account, Share plans')
  await page.setViewportSize({ width: 320, height: 780 })
  await expect(page.locator('html')).toHaveJSProperty('scrollWidth', 320)
})
