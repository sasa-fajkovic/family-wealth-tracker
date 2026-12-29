import type { Locator, Page } from '@playwright/test'
import { addMove, addPocket, create, editMonth, monthFromNow, willowHousehold, willowMonth, type WillowHousehold } from './budget-household'
import { expect, test } from './household-fixture'
import { formatMonth } from '../src/utils/format'

const month = monthFromNow(0)
let ids: WillowHousehold
const card = (page: Page) => page.locator('.full-card')
const back = (page: Page, name: string) => card(page).getByRole('button', { name, exact: true })
const link = (page: Page, name: string) => page.getByRole('main').getByRole('link', { name, exact: true })
const top = (page: Page) => page.evaluate(() => Math.round(window.scrollY))

test.beforeEach(async ({ page, request }) => {
  ids = await willowHousehold(request)
  const holidays = await addPocket(request, { name: 'Holidays' })
  await editMonth(request, month, willowMonth(ids, holidays.id))
  await addMove(request, { date: month + '-10', from: { kind: 'pocket', id: holidays.id }, to: { kind: 'wealth', id: ids.fund }, amount_cents: 2500, note: '' })
  await create(request, 'data-points', { asset_id: ids.fund, year_month: month, value: 5000 })
  await page.setViewportSize({ width: 393, height: 700 })
})

async function expectOnly(page: Page, title: string | RegExp) {
  await expect(card(page).getByRole('heading', { level: 2 })).toHaveText(title)
  await expect(page.locator('.wt-card:visible')).toHaveCount(1)
  await expect(page.locator(':is(.house-nav, .house-dock, .wt-section-tabs, .wt-month-picker, .wide-plot):visible')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
}

test('every card with a table fills the screen and goes back to where it was', async ({ page }) => {
  for (const [path, label, titles] of [
    ['/budget', 'Plan', ['Income', 'Costs', 'Pockets', 'Investing & loans', 'Moves this month']],
    ['/insights', 'Insights', ['Income', 'Costs', 'Investing & loans', 'Pockets']],
    ['/analytics', 'Overview', ['What you own and owe']],
    ['/projections', 'Projections', [/^What you would own and owe/]],
  ] as const) {
    await page.goto(`${path}?month=${month}`)
    for (const title of titles) {
      const way = page.getByRole('main').getByRole('link', { name: path === '/insights' ? title + ': Full screen' : title, exact: true })
      await way.evaluate(element => element.scrollIntoView({ block: 'center' }))
      const before = await top(page)
      const entries = await page.evaluate(() => history.length)
      await way.click()
      await expectOnly(page, title)
      expect(await top(page)).toBe(0)
      await back(page, label).click()
      await expect(card(page)).toHaveCount(0)
      await expect(way).toBeFocused()
      await expect.poll(() => top(page)).toBe(before)
      expect(await page.evaluate(() => history.length)).toBeLessThanOrEqual(entries + 1)
    }
    await expect(page.locator('.house-dock')).toBeVisible()
  }
})

test('a full-screen card that fits the screen does not scroll', async ({ page }) => {
  for (const path of ['/budget?card=income', '/budget?card=pockets', '/budget?card=moves', '/insights?card=income', '/analytics?card=own']) {
    await page.goto(path)
    const { y, height } = (await card(page).locator('.wt-card').boundingBox())!
    await page.setViewportSize({ width: 393, height: Math.ceil(y + height) + 40 })
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight - innerHeight), path).toBe(0)
  }
})

test('the title and the amount of a full-screen card stay in place while its rows scroll', async ({ page, request }) => {
  await editMonth(request, month, { costs: Array.from({ length: 14 }, (_, i) => ({ name: 'Cost ' + (i + 1), category_id: ids.housing, amount_cents: 1000 })) })
  await page.goto('/budget?card=costs')
  const title = card(page).locator('.wt-card > header')
  const bottom = async (part: Locator) => { const { y, height } = (await part.boundingBox())!; return y + height }
  await expect(title).toBeVisible()
  await page.evaluate(() => Promise.all(document.getAnimations().map(({ finished }) => finished)))
  const before = await bottom(title)
  await page.mouse.wheel(0, 5000)
  await expect.poll(() => top(page)).toBeGreaterThan(200)
  expect(await bottom(title)).toBeCloseTo(before, 0)
  expect((await title.boundingBox())!.y).toBeCloseTo(await bottom(card(page).locator('.full-top')), 0)
  const rent = page.getByRole('textbox', { name: 'Rent (€)', exact: true })
  await rent.focus()
  await expect.poll(async () => (await rent.boundingBox())!.y).toBeGreaterThan(before)
})

test('on a computer the full card is a box with a close button in its title row', async ({ page, request }) => {
  await editMonth(request, month, { costs: Array.from({ length: 40 }, (_, i) => ({ name: 'Cost ' + (i + 1), category_id: ids.housing, amount_cents: 1000 })) })
  const [width, height] = [1440, 800]
  await page.setViewportSize({ width, height })
  for (const [path, label, title] of [
    ['/budget', 'Plan', 'Income'], ['/budget', 'Plan', 'Costs'], ['/budget', 'Plan', 'Moves this month'],
    ['/insights', 'Insights', 'Costs'], ['/analytics', 'Overview', 'What you own and owe'], ['/projections', 'Projections', /^What you would own and owe/],
  ] as const) {
    await page.goto(`${path}?month=${month}`)
    const way = page.getByRole('main').getByRole('link', { name: path === '/insights' ? title + ': Full screen' : title, exact: true })
    await way.click()
    await expectOnly(page, title)
    await expect(back(page, label)).toBeHidden()
    await page.evaluate(() => Promise.all(document.getAnimations().map(({ finished }) => finished)))
    const box = (await card(page).locator('.wt-card').boundingBox())!
    expect(box.x).toBeGreaterThan(30)
    expect(box.x * 2 + box.width).toBeCloseTo(width, 0)
    expect(box.y).toBe(24)
    const close = card(page).getByRole('button', { name: 'Close', exact: true })
    const header = card(page).locator('.wt-card > header')
    const inTitle = async () => {
      const [x, row] = [(await close.boundingBox())!, (await header.boundingBox())!]
      expect(Math.abs(x.y + x.height / 2 - row.y - row.height / 2)).toBeLessThanOrEqual(3)
      expect(box.x + box.width - x.x - x.width).toBeLessThan(24)
      for (const part of await header.locator(':scope > *').filter({ visible: true }).all()) {
        const { x: start, y, width, height } = (await part.boundingBox())!
        expect(start + width).toBeLessThanOrEqual(x.x)
        expect(Math.abs(y + height / 2 - row.y - row.height / 2)).toBeLessThanOrEqual(4)
      }
      return row.y
    }
    const before = await inTitle()
    if (path === '/budget' && title === 'Costs') {
      await page.mouse.move(width / 2, height / 2)
      await page.mouse.wheel(0, 600)
      await expect.poll(() => top(page)).toBeGreaterThan(300)
      expect(Math.abs(await inTitle() - before)).toBeLessThanOrEqual(1)
    }
    await close.click()
    await expect(card(page)).toHaveCount(0)
    await expect(way).toBeFocused()
    await expect(page.locator('.house-nav')).toBeVisible()
  }
})

test('Escape and the browser leave a full-screen card, but not while an amount is typed or a menu is open', async ({ page }) => {
  await page.goto('/budget?month=' + month)
  await link(page, 'Costs').click()
  await expect(card(page)).toContainText(formatMonth(month))
  await page.goBack()
  await expect(card(page)).toHaveCount(0)
  await link(page, 'Costs').click()
  await page.getByRole('textbox', { name: 'Rent (€)', exact: true }).press('Escape')
  await expect(card(page)).toBeVisible()
  await page.getByRole('button', { name: 'More options for Rent' }).click()
  await expect(page.getByRole('menu')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toBeHidden()
  await expect(card(page)).toBeVisible()
  await card(page).getByRole('button', { name: 'Add cost', exact: true }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(card(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(card(page)).toHaveCount(0)
  await expect(link(page, 'Costs')).toBeFocused()
})

test('a full-screen card opened from Home goes back to Home, one opened by its address to its page', async ({ page }) => {
  await page.goto('/?month=' + month)
  await link(page, 'Open costs').click()
  await back(page, 'Home').click()
  await expect(page).toHaveURL('/?month=' + month)
  await page.goto(`/budget?month=${month}&card=pockets`)
  await back(page, 'Plan').click()
  await expect(page).toHaveURL('/budget?month=' + month)
  await expect(link(page, 'Pockets')).toBeFocused()
  await expect(link(page, 'Pockets')).toBeInViewport()
})

test('a full-screen card without anything to show stays on the page', async ({ page }) => {
  for (const path of [`/budget?month=${monthFromNow(-5)}&card=costs`, `/budget?month=${month}&card=nothing`, '/insights?card=own']) {
    await page.goto(path)
    await expect(page.locator('.wt-section-tabs')).toBeVisible()
    await expect(page.locator('.wt-card').first()).toBeVisible()
    await expect(card(page)).toHaveCount(0)
  }
})

test('the full-screen lists show every row and what the page was filtered by', async ({ page, request }) => {
  const { housing, aster, savings } = ids
  await editMonth(request, month, { costs: Array.from({ length: 14 }, (_, i) => ({ name: 'Cost ' + (i + 1), category_id: housing, amount_cents: 1000 * (i + 1) })) })
  const { id } = await create(request, 'assets', { name: 'Purse', category_id: savings, person_id: aster, projected_yearly_growth: null })
  await create(request, 'data-points', { asset_id: id, year_month: month, value: 70 })
  await page.goto('/insights')
  await page.getByRole('group', { name: 'Costs: Group by' }).getByRole('button', { name: 'Cost', exact: true }).click()
  await expect(page.locator('.money-list.out .money-row')).toHaveCount(8)
  await link(page, 'Costs: Full screen').click()
  await expect(page.locator('.money-row')).toHaveCount(16)
  await page.goto('/analytics')
  await page.getByRole('combobox', { name: 'Filter by person' }).click()
  await page.getByRole('option', { name: 'Aster Willow' }).click()
  await link(page, 'What you own and owe').click()
  await expect(card(page).locator('.full-top')).toContainText(`${formatMonth(month)} · Aster Willow`)
  await expect(card(page).getByRole('link', { name: /^Purse/ })).toBeVisible()
})
