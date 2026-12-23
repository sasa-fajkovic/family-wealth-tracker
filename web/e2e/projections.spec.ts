import type { APIRequestContext, Page } from '@playwright/test'
import { choose } from './choose'
import { formatMonth } from '../src/utils/format'
import { expect, test } from './household-fixture'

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

const change = (page: Page, name: string) => page.locator('.change-group').filter({ has: page.locator('summary').filter({ hasText: name }) })
const card = (page: Page, name: string) => page.locator('.fc-tile').filter({ has: page.getByRole('heading', { name, exact: true }) })

test('a debt with an expected end falls to zero and stays there', async ({ page, request }) => {
  const ids = await household(request, [
    { name: 'Garden loans', rate: 0, type: 'liability', items: [{ name: 'Garden house loan', value: -1200, end: month(12) }] },
    { name: 'Savings', rate: 0, items: [{ name: 'Rainy day account', value: 5000 }] },
  ])
  await page.goto('/projections')
  const loans = change(page, 'Garden loans')
  await expect(loans.locator('summary')).toContainText('1.200,00 € → 0,00 €')
  await expect(loans.locator('summary')).toContainText('−1.200,00 €')
  await loans.locator('summary').click()
  const item = loans.getByRole('link', { name: /Garden house loan/ })
  await expect(item).toContainText(`1.200,00 € → 0,00 € · until ${short(12)}`)
  await expect(item).toHaveAttribute('href', '/data-points?asset=' + ids.get('Garden house loan'))
  const years = page.getByRole('group', { name: 'Select a projected year' }).getByRole('button')
  await years.nth(1).click()
  await expect(item).toContainText('0,00 € → 0,00 €')
  await expect(page.getByRole('heading', { name: '5.000,00 €' })).toBeVisible()

  await page.getByText('How this works', { exact: true }).click()
  const panel = page.locator('.fc-assumptions')
  await expect(panel).toContainText('A debt with an expected end falls evenly to zero by that month.')
  await panel.locator('summary').filter({ hasText: 'Garden loans' }).click()
  await expect(panel.locator('.fc-assumption').filter({ hasText: 'Garden house loan' })).toContainText(new RegExp(`Today · 1\\.200,00.*until ${short(12)}`))

  await page.getByRole('link', { name: 'Asset mix' }).click()
  const tile = card(page, 'Garden loans')
  const slider = page.getByRole('slider', { name: 'Asset mix month' })
  await expect(tile).toContainText('1.200,00 € paid off')
  await slider.fill('5')
  await expect(tile.locator('.fc-number')).toHaveText('600,00 €')
  await expect(tile).toContainText('600,00 € paid off')
  await expect(page.locator('.fc-balance .fc-row').filter({ hasText: 'Debt' })).toHaveText('Debt600,00 €')
  await expect(page.locator('.fc-balance .fc-row').filter({ hasText: 'Net worth' })).toHaveText('Net worth4.400,00 €')
  await slider.press('Home')
  await expect(tile.locator('.fc-number')).toHaveText('1.200,00 €')
  const heights = await tile.locator('polyline').last().evaluate(line => (line.getAttribute('points') ?? '').split(' ').map(point => Number(point.split(',')[1])))
  expect(heights).toHaveLength(121)
  expect(heights[0]).toBe(4)
  expect(heights.slice(12)).toEqual(Array(109).fill(30))
  await expect(tile).toContainText(`${short(0)} – ${short(120)}`)
})

test('asset mix keeps its order, moves a dot with the slider and opens a card into its items', async ({ page, request }) => {
  const ids = await household(request, [
    { name: 'Garden loans', rate: 0, type: 'liability', items: [{ name: 'Garden house loan', value: -9000 }] },
    { name: 'Share plans', rate: 0, outside: true, items: [{ name: 'Lantern Works plan', value: 8000 }] },
    { name: 'Digital coins', rate: .5, items: [{ name: 'Lantern coins', value: 900 }] },
    { name: 'Vehicles', rate: -.2, items: [{ name: 'Camper van', value: 1000, rate: -.5 }, { name: 'Cargo bike', value: 200 }] },
  ])
  await page.goto('/projections?view=mix')
  const names = page.locator('.fc-tile h3')
  const order = ['Vehicles', 'Digital coins', 'Garden loans', 'Share plans']
  const coins = card(page, 'Digital coins')
  const vehicles = card(page, 'Vehicles')
  const slider = page.getByRole('slider', { name: 'Asset mix month' })
  const dot = async () => Number(await coins.locator('circle').getAttribute('cx'))
  await expect(names).toHaveText(order)
  await expect(coins.locator('.fc-number')).toHaveText('51.898,54 €')
  const end = await dot()
  await vehicles.locator('summary').click()
  await expect(vehicles.getByRole('link')).toHaveText(['Camper van-50 % per year0,98 €', 'Cargo bike-20 % per year21,47 €'])

  await slider.fill('11')
  await expect(names).toHaveText(order)
  await expect(coins.locator('.fc-number')).toHaveText('1.350,00 €')
  await expect(vehicles.locator('.fc-number')).toHaveText('660,00 €')
  await expect(vehicles.getByRole('link')).toHaveText(['Camper van-50 % per year500,00 €', 'Cargo bike-20 % per year160,00 €'])
  expect(await dot()).toBeLessThan(end)

  await slider.press('Home')
  await expect(names).toHaveText(order)
  await expect(card(page, 'Share plans').locator('.fc-number')).toHaveText('—')
  await expect(card(page, 'Share plans').locator('polyline')).toHaveCount(1)
  expect(await dot()).toBe(4)
  await vehicles.getByRole('link', { name: /Camper van/ }).click()
  await expect(page).toHaveURL('/data-points?asset=' + ids.get('Camper van'))
})

test('a category in projected changes opens into items that add up to it', async ({ page, request }) => {
  await household(request, [
    { name: 'Funds', rate: .07, items: [{ name: 'Lantern Works fund', value: 1000 }, { name: 'Aster Holdings fund', value: 500, rate: .02 }] },
  ])
  await page.goto('/projections')
  const funds = change(page, 'Funds')
  await expect(funds.locator('summary')).toContainText('1.500,00 € → 1.580,00 €')
  await expect(funds.locator('summary')).toContainText('+80,00 €')
  await expect(funds.getByRole('link')).toHaveCount(0)
  await funds.locator('summary').press('Enter')
  await expect(funds.getByRole('link')).toHaveText([
    'Lantern Works fund1.000,00 € → 1.070,00 € · 7 % per year+70,00 €',
    'Aster Holdings fund500,00 € → 510,00 € · 2 % per year+10,00 €',
  ])
  await page.setViewportSize({ width: 320, height: 780 })
  await expect(page.locator('html')).toHaveJSProperty('scrollWidth', 320)
})

test('every rate choice names the rates it uses', async ({ page, request }) => {
  await household(request, [
    { name: 'Stocks', rate: .07, items: [{ name: 'Lantern Works fund', value: 1000 }, { name: 'Aster Holdings fund', value: 500, rate: .02 }] },
    { name: 'Real estate', rate: .05, items: [{ name: 'Willow studio', value: 900 }] },
    { name: 'Savings', rate: 0, items: [{ name: 'Rainy day account', value: 5000 }] },
  ])
  await create(request, 'categories', { name: 'Antiques', type: 'asset', projected_yearly_growth: .09, color: '#6366f1' })
  await page.goto('/projections')
  const rates = page.getByRole('combobox', { name: 'Growth rates' })
  const chart = page.locator('.fc-card').filter({ has: page.locator('.forecast-chart') })
  await expect(rates).toHaveText('1 × rates')
  await expect(chart).toContainText(/Stocks 7\s%, Real estate 5\s%/)
  await rates.click()
  await expect(page.getByRole('option')).toHaveText([
    /^0\.5 × rates\s*Stocks 3,5\s%, Real estate 2,5\s%$/,
    /^1 × rates\s*Stocks 7\s%, Real estate 5\s%$/,
    /^1\.5 × rates\s*Stocks 10,5\s%, Real estate 7,5\s%$/,
  ])
  await page.keyboard.press('Escape')
  await choose(rates, /^1\.5 × rates/)
  await expect(rates).toHaveText('1.5 × rates')
  await expect(chart).toContainText(/Stocks 10,5\s%, Real estate 7,5\s%/)
  await page.getByRole('button', { name: 'All categories' }).click()
  await page.getByRole('button', { name: 'Stocks', exact: true }).click()
  await expect(chart).not.toContainText('Stocks')
  await expect(chart).toContainText(/Real estate 7,5\s%/)
})
