import type { APIRequestContext, Page } from '@playwright/test'
import { addPocket, create, editMonth, monthFromNow, willowHousehold, willowMonth } from './budget-household'
import { expect, test } from './household-fixture'

const month = monthFromNow(0)

async function household(request: APIRequestContext) {
  const ids = await willowHousehold(request)
  const { id: holidays } = await addPocket(request, { name: 'Holidays' })
  await editMonth(request, month, willowMonth(ids, holidays))
  await create(request, 'data-points', { asset_id: ids.fund, year_month: month, value: 1200 })
  return ids
}

async function openApp(page: Page, path = '/') {
  const last = page.waitForResponse(/account\/api-keys/)
  await page.goto(path)
  await last
  await page.waitForLoadState('networkidle')
}

async function holdAnswers(page: Page) {
  let release = () => {}
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/v1/**', async route => {
    if (route.request().method() !== 'GET') return route.continue()
    const response = await route.fetch()
    await gate
    await route.fulfill({ response })
  })
  return release
}

const section = (page: Page, name: string) => page.locator('.house-nav').getByRole('link', { name, exact: true }).click()
const tab = (page: Page, name: string) => page.locator('.wt-section-tabs').getByRole('link', { name, exact: true }).click()
const amount = (page: Page) => page.getByRole('textbox', { name: 'Index fund amount' })

test('every page and tab shows its content before the server has answered again', async ({ page, request }) => {
  await household(request)
  await openApp(page)
  const release = await holdAnswers(page)
  const files: string[] = []
  page.on('request', sent => { if (sent.url().includes('/assets/')) files.push(sent.url()) })

  await section(page, 'Budget')
  await expect(page.getByRole('button', { name: /Housing/ }).first()).toBeVisible()
  await tab(page, 'Calendar')
  await expect(page.getByText('Rent', { exact: true }).first()).toBeVisible()
  await tab(page, 'Insights')
  await expect(page.getByRole('slider', { name: 'Income, Costs' })).toBeVisible()

  await section(page, 'Wealth')
  await expect(page.locator('.wealth-amount')).toHaveText('1.600,00 €')
  await expect(page.locator('.wide-field')).toHaveAttribute('aria-busy', 'false')
  await tab(page, 'Update balances')
  await expect(amount(page)).toHaveValue('1200')
  await tab(page, 'History')
  await expect(page.locator('.history-page').getByRole('button', { name: /1.600,00/ })).toBeVisible()
  await tab(page, 'Projections')
  await expect(page.locator('.wealth-amount')).toBeVisible()

  await section(page, 'Household')
  await expect(page.locator('.inventory-item').filter({ hasText: 'Index fund' })).toContainText('1.200,00 €')
  await page.locator('.house-manage').getByRole('link', { name: 'Pockets' }).click()
  await expect(page.locator('.pocket')).toContainText('Holidays')
  await page.locator('.house-manage').getByRole('link', { name: 'Settings' }).click()
  await expect(page.getByText('0 keys.')).toBeVisible()
  await section(page, 'Home')
  await expect(page.locator('.money-bar i').first()).toBeVisible()
  expect(files).toEqual([])
  release()
})

test('a change made on another device appears once the server has answered', async ({ page, request }) => {
  const { fund } = await household(request)
  await openApp(page)
  await create(request, 'data-points/batch', { items: [{ asset_id: fund, year_month: month, value: 1500 }] })
  const release = await holdAnswers(page)
  await section(page, 'Wealth')
  await expect(page.locator('.wealth-amount')).toHaveText('1.600,00 €')
  release()
  await expect(page.locator('.wealth-amount')).toHaveText('1.900,00 €')
})

test('an amount from before my own save is never shown again', async ({ page, request }) => {
  await household(request)
  await openApp(page, '/monthly-update')
  await amount(page).fill('1700')
  const release = await holdAnswers(page)
  await page.getByRole('button', { name: /Save all/ }).click()
  await expect(page.getByText('All changes saved')).toBeVisible()
  await tab(page, 'Overview')
  await expect(page.locator('.wealth-wait')).toBeVisible()
  await expect(page.locator('.wealth-amount')).not.toContainText('1.600')
  release()
  await expect(page.locator('.wealth-amount')).toHaveText('2.100,00 €')
})

test('an amount typed or saved before the server has answered stays', async ({ page, request }) => {
  const { fund } = await household(request)
  await openApp(page)
  await create(request, 'data-points/batch', { items: [{ asset_id: fund, year_month: month, value: 1500 }] })
  await section(page, 'Wealth')
  await expect(page.locator('.wealth-amount')).toHaveText('1.900,00 €')
  const release = await holdAnswers(page)
  await tab(page, 'Update balances')
  await expect(amount(page)).toHaveValue('1200')
  await amount(page).fill('1800')
  await page.getByRole('button', { name: /Save all/ }).click()
  await expect(page.getByText('All changes saved')).toBeVisible()
  await amount(page).fill('1900')
  release()
  await page.waitForLoadState('networkidle')
  await expect(amount(page)).toHaveValue('1900')
  await page.getByRole('button', { name: 'Undo Index fund' }).click()
  await expect(amount(page)).toHaveValue('1800')
})

test('pressing a link marks it and prepares its page, letting go opens that same page', async ({ page, request }) => {
  await household(request)
  await openApp(page)
  const chosen = page.locator('.house-nav nav .chosen')
  const wealth = page.locator('.house-nav nav').getByRole('link', { name: 'Wealth', exact: true })
  const prepared = page.locator('.page-beside > main')
  await wealth.hover()
  await page.mouse.down()
  await expect(chosen).toHaveText('Wealth')
  await expect(prepared.locator('.wealth-amount')).toBeHidden()
  await expect(prepared.locator('.wealth-amount')).toHaveText('1.600,00 €')
  await expect(page).toHaveURL(/\/$/)
  await expect(page.locator('.house-nav nav [aria-current]')).toHaveText('Home')
  await prepared.evaluate(element => element.setAttribute('data-prepared', ''))
  await page.mouse.up()
  await expect(page.locator('.page-here > main[data-prepared] .wealth-amount')).toBeVisible()
  await expect(page).toHaveURL(/\/analytics/)
  await expect(prepared).toHaveCount(0)

  await page.locator('.house-nav nav').getByRole('link', { name: 'Budget', exact: true }).hover()
  await page.mouse.down()
  await expect(chosen).toHaveText('Budget')
  await expect(prepared).toHaveCount(1)
  await page.mouse.move(600, 500)
  await page.mouse.up()
  await expect(prepared).toHaveCount(0)
  await expect(chosen).toHaveText('Wealth')
  await expect(page).toHaveURL(/\/analytics/)
})

test('a calendar prepared from a scrolled page shows as many payments as one opened directly', async ({ page, request }) => {
  const { housing } = await willowHousehold(request)
  const costs = Array.from({ length: 28 }, (_, index) => ({ name: `Bill ${index + 1}`, category_id: housing, amount_cents: 1000, day: 3 + index % 4 * 7 }))
  await editMonth(request, month, { costs })
  await page.setViewportSize({ width: 1280, height: 900 })
  const payments = page.locator('.calendar-days .calendar-payment').filter({ visible: true })
  await openApp(page, '/calendar')
  await expect(payments).not.toHaveCount(0)
  const direct = await payments.count()
  expect(direct).toBeLessThan(24)
  await openApp(page, '/budget')
  await page.addStyleTag({ content: 'body { min-height: 200vh }' })
  await page.mouse.wheel(0, 40)
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(40)
  const link = (await page.locator('.wt-section-tabs').getByRole('link', { name: 'Calendar', exact: true }).boundingBox())!
  await page.mouse.move(link.x + link.width / 2, link.y + link.height - 5)
  await page.mouse.down()
  await expect(page.locator('.page-beside .calendar-days')).toHaveCount(1)
  await page.mouse.up()
  await expect(page.locator('.page-beside')).toHaveCount(0)
  await expect(payments).toHaveCount(direct)
})

test('a page seen before opens without touching the style sheets', async ({ page, request }) => {
  await household(request)
  await openApp(page)
  const visit = async () => {
    for (const name of ['Budget', 'Wealth', 'Household', 'Home']) {
      await section(page, name)
      await expect(page.locator('.house-nav :is(nav, .house-nav-tools)').getByRole('link', { name, exact: true })).toHaveAttribute('aria-current', 'page')
      await page.waitForLoadState('networkidle')
    }
  }
  await visit()
  await page.evaluate(() => {
    const changes: string[] = []
    Object.assign(window, { changes })
    new MutationObserver(records => {
      for (const { target } of records) if (target.nodeName === 'STYLE' || target.nodeName === 'HEAD') changes.push(target.nodeName)
    }).observe(document.head, { subtree: true, childList: true, characterData: true })
  })
  await visit()
  expect(await page.evaluate(() => (window as unknown as { changes: string[] }).changes)).toEqual([])
})
