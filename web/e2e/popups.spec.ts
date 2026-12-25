import type { Page } from '@playwright/test'
import { editMonth, getMonth, monthFromNow, quickAdd, willowHousehold, willowMonth, addPocket } from './budget-household'
import { expect, test } from './household-fixture'

const scrolled = (page: Page) => page.evaluate(() => Math.max(scrollY, document.getElementById('root')!.scrollTop))
const header = (page: Page) => page.locator('.house-nav').evaluate(node => node.getBoundingClientRect().top)
const typing = (page: Page) => page.evaluate(() => document.activeElement!.matches('input, textarea, [contenteditable]'))

test.describe('on a phone', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })

  test('nothing in "+" opens the keyboard by itself', async ({ page, request }) => {
    await willowHousehold(request)
    await page.goto('/analytics')
    const dialog = page.getByRole('dialog')
    for (const name of ['Income', 'Cost', 'Pocket', 'Move money', 'Asset', 'Debt', 'Income source']) {
      await quickAdd(page, name)
      await expect(dialog.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible()
      await expect(dialog.getByRole('button', { name: 'Close', exact: true })).toBeFocused()
      expect(await typing(page), name).toBe(false)
      await dialog.getByRole('button', { name: 'Cancel', exact: true }).tap()
      await expect(dialog).toHaveCount(0)
    }
  })

  test('the page behind a popup keeps its place', async ({ page, request }) => {
    const ids = await willowHousehold(request)
    const pocket = await addPocket(request, { name: 'Holidays' })
    const month = monthFromNow(0)
    await getMonth(request, month)
    await editMonth(request, month, willowMonth(ids, pocket.id))
    await page.goto('/budget')
    await expect(page.getByRole('heading', { name: 'Costs', exact: true })).toBeVisible()
    await page.evaluate(() => scrollTo(0, 260))
    const top = await header(page)
    const root = page.locator('#root')
    const dialog = page.getByRole('dialog', { name: 'Add cost' })
    await quickAdd(page, 'Cost')
    await expect(dialog).toBeVisible()
    await expect(root).toHaveCSS('position', 'fixed')
    expect(await scrolled(page)).toBe(260)
    expect(await header(page)).toBe(top)
    await page.evaluate(() => scrollTo(0, 0))
    expect(await scrolled(page)).toBe(260)

    await dialog.getByRole('button', { name: /icon/i }).first().tap()
    const icons = page.getByRole('dialog', { name: 'Choose an icon' })
    await expect(icons).toBeVisible()
    await icons.getByRole('button', { name: 'Close', exact: true }).tap()
    await expect(icons).toHaveCount(0)
    await expect(root).toHaveCSS('position', 'fixed')
    expect(await scrolled(page)).toBe(260)

    await dialog.getByRole('button', { name: 'Cancel', exact: true }).tap()
    await expect(dialog).toHaveCount(0)
    await expect(root).toHaveCSS('position', 'static')
    expect(await page.evaluate(() => scrollY)).toBe(260)
    expect(await header(page)).toBe(top)

    await quickAdd(page, 'Update balances')
    await expect(page).toHaveURL(/\/monthly-update/)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(root).toHaveCSS('position', 'static')
    expect(await page.evaluate(() => scrollY)).toBe(0)
  })
})

test('on a computer the first field is ready to type and the wheel leaves the page behind alone', async ({ page, request }) => {
  const ids = await willowHousehold(request)
  const pocket = await addPocket(request, { name: 'Holidays' })
  const month = monthFromNow(0)
  await getMonth(request, month)
  await editMonth(request, month, willowMonth(ids, pocket.id))
  await page.setViewportSize({ width: 1280, height: 480 })
  await page.goto('/budget')
  await expect(page.getByRole('heading', { name: 'Costs', exact: true })).toBeVisible()
  await page.evaluate(() => scrollTo(0, 60))
  const dialog = page.getByRole('dialog', { name: 'Add cost' })
  await quickAdd(page, 'Cost')
  await expect(dialog.getByLabel('Name', { exact: true })).toBeFocused()
  const wheel = async () => {
    await page.mouse.move(20, 240)
    await page.mouse.wheel(0, 200)
    await page.waitForTimeout(200)
    expect(await page.evaluate(() => scrollY)).toBe(60)
  }
  await wheel()
  await dialog.getByRole('button', { name: /icon/i }).first().click()
  await page.getByRole('dialog', { name: 'Choose an icon' }).getByRole('button', { name: 'Close', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(1)
  await wheel()
})

test('lists of categories show the icon of each category', async ({ page, request }) => {
  await willowHousehold(request)
  await page.goto('/admin?view=assets')
  const withIcons = async (names: string[]) => {
    const options = page.getByRole('option')
    for (const name of names) await expect(options.filter({ hasText: name }).locator('svg')).toHaveCount(1)
    await page.keyboard.press('Escape')
    await expect(options).toHaveCount(0)
  }
  await quickAdd(page, 'Cost')
  await page.getByRole('dialog').getByRole('combobox', { name: 'Category', exact: true }).click()
  await withIcons(['Housing', 'Food'])
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click()
  await quickAdd(page, 'Debt')
  await page.getByRole('dialog').getByRole('combobox', { name: 'Category', exact: true }).click()
  await withIcons(['Loans'])
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.goto('/data-points')
  await page.getByRole('combobox', { name: 'Filter by category' }).click()
  await withIcons(['All categories', 'Savings', 'Loans'])
})
