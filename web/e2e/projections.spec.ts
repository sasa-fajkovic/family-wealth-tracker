import type { APIRequestContext, Page } from '@playwright/test'
import { formatMonth } from '../src/utils/format'
import { expect, test } from './household-fixture'
import { wideValues } from './wide-chart'

async function create(request: APIRequestContext, path: string, data: unknown) {
  const response = await request.post(`/api/v1/${path}`, { data })
  await expect(response).toBeOK()
  return response.json()
}
function month(offset: number) {
  const now = new Date()
  const date = new Date(now.getFullYear(), now.getMonth() + offset, 1)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}
const short = (offset: number) => formatMonth(month(offset), 'short')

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
      await create(request, 'data-points', { asset_id: asset.id, year_month: month(outside ? 1 : 0), value: item.value })
    }
  }
  return ids
}

const group = (page: Page, name: string) => page.locator('.own-group').filter({ has: page.locator('summary').filter({ hasText: name }) })
const pick = (page: Page, offset: number) => page.getByRole('group', { name: 'Pick a year' }).getByRole('button', { name: month(offset).slice(0, 4) }).click()
const monthsToDecember = (years: number) => 12 * years + 11 - new Date().getMonth()

test('a debt with an expected end falls to zero and stays there', async ({ page, request }) => {
  const ids = await household(request, [
    { name: 'Garden loans', rate: 0, type: 'liability', items: [{ name: 'Garden house loan', value: -1200, end: month(12) }] },
    { name: 'Savings', rate: 0, items: [{ name: 'Rainy day account', value: 5000 }] },
  ])
  await page.goto('/projections')
  const loans = group(page, 'Garden loans')
  await expect(page.locator('.wealth-amount')).toHaveText('5.000 €')
  await expect(loans.locator('summary')).toHaveText(new RegExp(`owed · until ${short(12)}−1\\.200\\s€0\\s€$`))
  await loans.locator('summary').press('Enter')
  const item = loans.getByRole('link', { name: /Garden house loan/ })
  await expect(item).toHaveText(new RegExp(`^Garden house loanuntil ${short(12)}−1\\.200\\s€0\\s€$`))
  await expect(item).toHaveAttribute('href', '/data-points?asset=' + ids.get('Garden house loan'))
  const values = (await wideValues(page)).map(text => text.replace(/\s/g, ' '))
  const today = values.indexOf(`${formatMonth(month(0))} 3.800,00 €`)
  expect(values[today + 6]).toBe(`${formatMonth(month(6))} 4.400 €`)
  expect(new Set(values.slice(today + 12).map(text => text.split(' ').slice(-2).join(' ')))).toEqual(new Set(['5.000 €']))

  await page.getByText('How this works', { exact: true }).click()
  const panel = page.locator('.fc-assumptions')
  await expect(panel).toContainText('A debt with an expected end falls evenly to zero by that month.')
  await panel.locator('summary').filter({ hasText: 'Garden loans' }).click()
  await expect(panel.locator('.fc-assumption').filter({ hasText: 'Garden house loan' })).toContainText(new RegExp(`Today · 1\\.200,00.*until ${short(12)}`))
})

test('a category opens into items that add up to it in the chosen year', async ({ page, request }) => {
  const ids = await household(request, [
    { name: 'Funds', rate: .07, items: [{ name: 'Lantern Works fund', value: 1000 }, { name: 'Aster Holdings fund', value: 500, rate: .02 }] },
    { name: 'Vehicles', rate: -.2, items: [{ name: 'Camper van', value: 1000 }] },
  ])
  await page.goto('/projections')
  await pick(page, 12)
  const funds = group(page, 'Funds')
  const passed = monthsToDecember(1) / 12
  const [first, second] = [1000 * 1.07 ** passed, 500 * 1.02 ** passed].map(Math.round)
  const whole = (value: number) => value.toLocaleString('de-DE').replace('.', '\\.') + '\\s€'
  await expect(funds.locator('summary')).toHaveText(new RegExp(`of assets\\+${whole(first + second - 1500)}${whole(first + second)}$`))
  await expect(group(page, 'Vehicles').locator('summary')).toContainText(/of assets · -20\s% per year/)
  await expect(funds.getByRole('link')).toHaveCount(0)
  await funds.locator('summary').press('Enter')
  await expect(funds.getByRole('link')).toHaveText([
    new RegExp(`^Lantern Works fund7\\s% per year\\+${whole(first - 1000)}${whole(first)}$`),
    new RegExp(`^Aster Holdings fund2\\s% per year\\+${whole(second - 500)}${whole(second)}$`),
  ])
  await page.setViewportSize({ width: 320, height: 780 })
  await expect(page.locator('html')).toHaveJSProperty('scrollWidth', 320)
  await funds.getByRole('link', { name: /Lantern Works fund/ }).click()
  await expect(page).toHaveURL('/data-points?asset=' + ids.get('Lantern Works fund'))
})

test('each rate choice changes the forecast and the rates in the explanation', async ({ page, request }) => {
  await household(request, [
    { name: 'Stocks', rate: .07, items: [{ name: 'Lantern Works fund', value: 1000 }] },
    { name: 'Savings', rate: 0, items: [{ name: 'Rainy day account', value: 5000 }] },
  ])
  await page.goto('/projections')
  await page.getByText('How this works', { exact: true }).click()
  await pick(page, 12)
  const rates = page.getByRole('group', { name: 'Growth rates' })
  await expect(rates.getByRole('button', { name: '1×', exact: true })).toHaveAttribute('aria-pressed', 'true')
  for (const [name, rate, text] of [['0.5×', .035, '3,5'], ['1.5×', .105, '10,5'], ['1×', .07, '7']] as const) {
    await rates.getByRole('button', { name, exact: true }).click()
    await expect(rates.getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', 'true')
    const value = Math.round(5000 + 1000 * (1 + rate) ** (monthsToDecember(1) / 12))
    await expect(page.locator('.wealth-amount')).toHaveText(value.toLocaleString('de-DE') + ' €')
    await expect(group(page, 'Stocks').locator('summary')).toContainText(new RegExp(`· ${text}\\s% per year`))
    await expect(page.locator('.fc-assumptions summary').filter({ hasText: 'Stocks' })).toContainText(new RegExp(`${text}\\s% per year`))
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
  await expect(page.locator('.fc-notice')).toHaveText(/forecast includes different assets/)
  await expect(group(page, 'Share plans').locator('summary')).toContainText('8.000 €')
})
