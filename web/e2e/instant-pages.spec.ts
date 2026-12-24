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

const section = (page: Page, name: string) => page.locator('.house-nav nav').getByRole('link', { name, exact: true }).click()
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
  await tab(page, 'Pockets')
  await expect(page.locator('.pocket')).toContainText('Holidays')
  await tab(page, 'Ledger')
  await expect(page.getByText('Rent', { exact: true }).first()).toBeVisible()
  await tab(page, 'Calendar')
  await expect(page.getByText('Rent', { exact: true }).first()).toBeVisible()
  await tab(page, 'Income')
  await expect(page.getByRole('img', { name: 'Line chart of income by month' })).toBeVisible()

  await section(page, 'Wealth')
  await expect(page.locator('.wealth-amount')).toHaveText('1.200,00 €')
  await expect(page.locator('.wide-field')).toHaveAttribute('aria-busy', 'false')
  await tab(page, 'Update balances')
  await expect(amount(page)).toHaveValue('1200')
  await tab(page, 'History')
  await expect(page.locator('.history-page').getByRole('button', { name: /1.200,00/ })).toBeVisible()
  await tab(page, 'Projections')
  await expect(page.locator('.wealth-amount')).toBeVisible()

  await section(page, 'Household')
  await expect(page.locator('.inventory-item')).toContainText('1.200,00 €')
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
  await expect(page.locator('.wealth-amount')).toHaveText('1.200,00 €')
  release()
  await expect(page.locator('.wealth-amount')).toHaveText('1.500,00 €')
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
  await expect(page.locator('.wealth-amount')).not.toContainText('1.200')
  release()
  await expect(page.locator('.wealth-amount')).toHaveText('1.700,00 €')
})

test('an amount typed or saved before the server has answered stays', async ({ page, request }) => {
  const { fund } = await household(request)
  await openApp(page)
  await create(request, 'data-points/batch', { items: [{ asset_id: fund, year_month: month, value: 1500 }] })
  await section(page, 'Wealth')
  await expect(page.locator('.wealth-amount')).toHaveText('1.500,00 €')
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
