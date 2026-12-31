import type { Page } from '@playwright/test'
import { addMove, addPocket, create, editMonth, monthFromNow, openPlan, willowHousehold } from './budget-household'
import { expect, test } from './household-fixture'

const top = (page: Page, name: string) => page.locator('.funnel').getByRole('button', { name })
const moves = (page: Page) => page.getByRole('region', { name: 'Moves this month' })
const left = (page: Page) => page.getByTestId('budget-remaining')

test('what a pocket paid counts in full at the top, in its category and on Home', async ({ page, request }) => {
  const ids = await willowHousehold(request)
  const month = monthFromNow(0)
  await create(request, 'data-points', { asset_id: ids.loan, year_month: monthFromNow(-1), value: -9000 })
  const bank = await addPocket(request, { name: 'Harbour bank', starting: { date: monthFromNow(-1) + '-01', amount_cents: 300000 } })
  const holidays = await addPocket(request, { name: 'Holidays' })
  await editMonth(request, month, {
    income: [{ asset_id: ids.salary, amount_cents: 200000 }],
    costs: [
      { id: 'groceries', name: 'Groceries', category_id: ids.food, amount_cents: 60000 },
      { id: 'rent', name: 'Rent', category_id: ids.housing, amount_cents: 80000 },
      { id: 'roof', name: 'Roof repair', category_id: ids.housing, amount_cents: 9000, pocket_id: bank.id, day: 12, note: 'Second visit' },
    ],
    pockets: [{ pocket_id: holidays.id, amount_cents: 10000 }],
    wealth: [{ asset_id: ids.fund, amount_cents: 50000 }],
  })
  await addMove(request, { date: month + '-14', from: { kind: 'pocket', id: bank.id }, to: { kind: 'wealth', id: ids.loan }, amount_cents: 40000, note: '' })
  await addMove(request, { date: month + '-20', from: { kind: 'pocket', id: bank.id }, to: { kind: 'pocket', id: holidays.id }, amount_cents: 2500, note: '' })

  await openPlan(page, month)
  await expect(top(page, 'Income')).toContainText('2.000,00 €')
  await expect(top(page, 'From pockets')).toContainText('490,00 €')
  await expect(top(page, 'Costs')).toContainText('1.490,00 €')
  await expect(top(page, 'Investing & loans')).toContainText('900,00 €')
  await expect(top(page, 'Pockets')).toHaveText(['From pockets 490,00 €', /^Pockets\s*100,00\s€$/])
  await expect(left(page)).toHaveText('0,00 €')
  await expect(page.locator('#plan-costs header strong')).toHaveText('1.490,00 €')
  await expect(page.locator('#plan-costs .group-head')).toHaveText([/^Housing 2\s*890,00\s€$/, /^Food 1\s*600,00\s€$/])
  await expect(page.locator('[data-line="cost:roof"]')).toContainText('from Harbour bank')
  await expect(moves(page).getByRole('listitem')).toHaveText([/Harbour bank\s+Car loan\s*14th\s*400,00/, /Harbour bank\s+Roof repair\s*12th · Second visit\s*90,00/, /Harbour bank\s+Holidays\s*20th\s*25,00/])

  await page.getByRole('textbox', { name: 'Roof repair (€)' }).fill('500')
  await expect(top(page, 'From pockets')).toContainText('900,00 €')
  await expect(top(page, 'Costs')).toContainText('1.900,00 €')
  await expect(page.locator('#plan-costs header strong')).toHaveText('1.900,00 €')
  await expect(page.locator('#plan-costs .group-head').first()).toContainText('1.300,00 €')
  await expect(moves(page).getByRole('listitem').nth(1)).toContainText('500,00 €')
  await expect(left(page)).toHaveText('0,00 €')
  await page.getByRole('button', { name: 'Discard', exact: true }).click()

  await top(page, 'From pockets').click()
  await expect(moves(page)).toBeInViewport()
  await moves(page).getByRole('link', { name: 'Roof repair' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Roof repair' })).toBeVisible()

  await page.goto('/?month=' + month)
  const money = page.locator('.money-lines > div')
  await expect(money).toHaveText([/^Income\s*2\.000,00\s€$/, /^From pockets\s*490,00\s€$/, /^Costs\s*60%\s*1\.490,00\s€$/, /^Pockets\s*4%\s*100,00\s€$/, /^Investing & loans\s*36%\s*900,00\s€/, /^Income left\s*0%\s*0,00\s€$/])
  await expect(page.locator('.invested-lines p')).toHaveText([/Index fund.*500,00/, /Car loan.*400,00/])
  await expect(page.locator('.envelopes.costs .envelope-rows a')).toHaveText([/Housing\s*890,00/, /Food\s*600,00/])
  await money.getByRole('link', { name: 'From pockets' }).click()
  await expect(moves(page)).toBeInViewport()
})

test('a month in which no pocket paid anything says so in the card of the moves', async ({ page, request }) => {
  const ids = await willowHousehold(request)
  const month = monthFromNow(0)
  await openEmpty(page, month)
  await editMonth(request, month, { income: [{ asset_id: ids.salary, amount_cents: 1000 }], costs: [{ name: 'Groceries', category_id: ids.food, amount_cents: 1000 }] })
  await openPlan(page, month)
  await expect(moves(page)).toContainText('No money was moved this month.')
  await expect(top(page, 'From pockets')).toHaveCount(0)
  await page.goto('/?month=' + month)
  await expect(page.locator('.money-lines')).toContainText('Income left')
  await expect(page.locator('.money-lines')).not.toContainText('From pockets')
})

async function openEmpty(page: Page, month: string) {
  await page.goto('/budget?month=' + month)
  await expect(page.locator('.empty-month')).toBeVisible()
  await expect(moves(page)).toHaveCount(0)
}

test('an old month shows money from pockets and money moved in below each other on a small phone', async ({ page, request }) => {
  const ids = await willowHousehold(request)
  const month = '2031-01'
  const bank = await addPocket(request, { name: 'Harbour bank', starting: { date: '2030-12-31', amount_cents: 99999999 } })
  await editMonth(request, month, {
    income: [{ asset_id: ids.salary, amount_cents: 1234567 }],
    costs: [{ name: 'Groceries', category_id: ids.food, amount_cents: 3580245 }, { name: 'Roof repair', category_id: ids.housing, amount_cents: 1234567, pocket_id: bank.id }],
  })
  await addMove(request, { date: month + '-03', from: { kind: 'pocket', id: bank.id }, to: { kind: 'available' }, amount_cents: 2345678, note: '' })
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 700 })
    await page.goto('/budget?month=' + month)
    await expect(top(page, 'Moved in')).toContainText('23.456,78 €')
    await expect(top(page, 'From pockets')).toContainText('12.345,67 €')
    await expect(top(page, 'Costs')).toContainText('48.148,12 €')
    await expect(left(page)).toHaveText('0,00 €')
    const boxes = await Promise.all([top(page, 'Income').first(), top(page, 'From pockets'), top(page, 'Moved in'), page.locator('.funnel .balance'), page.locator('.funnel .target').first()].map(async item => (await item.boundingBox())!))
    const [income, fromPockets, , balance] = boxes
    if (width === 320) expect(balance.y).toBeLessThan(income.y + income.height)
    expect(fromPockets.y).toBeGreaterThanOrEqual(income.y + income.height - 1)
    for (const [index, box] of boxes.entries()) {
      expect(box.x + box.width).toBeLessThanOrEqual(width)
      for (const other of boxes.slice(index + 1)) {
        expect(box.x + box.width <= other.x + 1 || other.x + other.width <= box.x + 1 || box.y + box.height <= other.y + 1 || other.y + other.height <= box.y + 1).toBe(true)
      }
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  }
})
