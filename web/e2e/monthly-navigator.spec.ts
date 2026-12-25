import type { Locator } from '@playwright/test'
import { formatMonth } from '../src/utils/format'
import { create, monthFromNow } from './budget-household'
import { expect, test } from './household-fixture'

test('monthly period controls remain aligned and usable across viewport sizes and themes', async ({ page }) => {
  await page.goto('/monthly-update?month=2026-05')
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    for (let theme = 0; theme < 2; theme++) {
      const fits = async (button: Locator) => {
        await expect(button).toBeVisible()
        await expect.poll(async () => (await button.boundingBox())!.height).toBe(44)
        const box = await button.boundingBox()
        expect(box!.width).toBeGreaterThanOrEqual(44)
        expect(box!.x).toBeGreaterThanOrEqual(0)
        expect(box!.x + box!.width).toBeLessThanOrEqual(width)
      }
      for (const name of ['Previous month', 'Next month', 'This month']) {
        await fits(page.getByRole('button', { name, exact: true }))
      }
      const trigger = page.getByRole('button', { name: 'Month: May 2026', exact: true })
      await fits(trigger)
      await trigger.click()
      const picker = page.getByRole('dialog', { name: 'Choose month' })
      for (const name of ['Previous year', 'Next year', 'May 2026']) {
        await fits(picker.getByRole('button', { name, exact: true }))
      }
      await page.keyboard.press('Escape')
      await expect(picker).toBeHidden()
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await page.getByRole('button', { name: /Switch to (dark|light) mode/ }).click()
    }
  }
})

test('nothing in the header moves while the month changes', async ({ page }) => {
  for (const [path, width] of [['/', 1440], ['/', 390], ['/budget', 1440]] as const) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(path + '?month=2026-01')
    const current = page.getByRole('button', { name: 'This month', exact: true })
    const parts = [current, ...path === '/' ? [page.locator('.family-welcome > svg')] : [], page.locator('.wt-period-group')]
    const places = () => Promise.all(parts.map(part => part.boundingBox()))
    await expect(current).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    const start = await places()
    expect(start[0]!.x + start[0]!.width).toBeLessThanOrEqual(start.at(-1)!.x)
    for (const month of ['02', '05', '09', '11']) {
      await page.goto(`${path}?month=2026-${month}`)
      await expect(page.locator('[data-month-trigger]')).toContainText(formatMonth(`2026-${month}`))
      await expect(current).toBeAttached()
      expect(await places()).toEqual(start)
    }
    await current.click()
    await expect(current).toHaveCount(0)
    parts.shift()
    expect(await places()).toEqual(start.slice(1))
  }
})

test('monthly navigation works by keyboard and retains the year on stay', async ({ page, request }) => {
  const suffix = Date.now()
  const person = await create(request, 'persons', { name: `Navigator person ${suffix}` })
  const category = await create(request, 'categories', { name: `Navigator category ${suffix}`, type: 'asset', projected_yearly_growth: 0.05, color: '#6366f1' })
  const asset = await create(request, 'assets', { name: `Navigator asset ${suffix}`, person_id: person.id, category_id: category.id, projected_yearly_growth: null })
  let releaseInitial = () => {}
  let initialRequested = () => {}
  const initialGate = new Promise<void>(resolve => { releaseInitial = resolve })
  const initialReady = new Promise<void>(resolve => { initialRequested = resolve })
  await page.route('**/api/v1/data-points/months/2026-05', async route => {
    const response = await route.fetch()
    initialRequested()
    await initialGate
    await route.fulfill({ response })
  })
  await page.goto('/monthly-update?month=2026-05')
  await initialReady
  const previous = page.getByRole('button', { name: 'Previous month' })
  try {
    await previous.focus()
    await expect(previous).toBeFocused()
    await page.keyboard.press('Enter')
  } finally {
    releaseInitial()
  }
  await expect(page.getByRole('button', { name: 'Month: April 2026' })).toBeVisible()
  await expect(page.getByRole('textbox', { name: asset.name + ' amount', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Next month' }).click()
  await expect(page.getByRole('button', { name: 'Month: May 2026' })).toBeVisible()
  const value = page.getByRole('textbox', { name: asset.name + ' amount', exact: true })
  await value.fill('25')
  const trigger = page.getByRole('button', { name: 'Month: May 2026', exact: true })
  await trigger.click()
  const picker = page.getByRole('dialog', { name: 'Choose month' })
  await picker.getByRole('button', { name: 'Previous year', exact: true }).click()
  await picker.getByRole('button', { name: 'May 2025', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Unsaved changes' })).toBeVisible()
  await page.getByRole('button', { name: 'Stay', exact: true }).click()
  await expect(trigger).toBeVisible()
  await expect(value).toHaveValue('25')
})

test('on a phone the row of months offers this month only when it is out of sight', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 })
  const months = page.getByRole('navigation', { name: 'Budget months' })
  const back = months.getByRole('button', { name: 'This month', exact: true })
  for (const away of [-2, 2]) {
    await page.goto('/budget?month=' + monthFromNow(away))
    await expect(back).toBeVisible()
    await expect(months.getByRole('button')).toHaveCount(4)
    const [cell, row, chosen] = await Promise.all([back, months, months.locator('[aria-current]')].map(part => part.boundingBox()))
    expect(cell!.width).toBeGreaterThanOrEqual(44)
    expect(cell!.height).toBeGreaterThanOrEqual(44)
    expect(cell!.x).toBeLessThan(row!.x + 5)
    await back.click()
    await expect(page).toHaveURL('/budget?month=' + monthFromNow(0))
    await expect(back).toHaveCount(0)
    expect(await months.boundingBox()).toEqual(row)
    expect(await months.locator('[aria-current]').boundingBox()).toEqual(chosen)
  }
  for (const away of [-1, 0, 1]) {
    await page.goto('/budget?month=' + monthFromNow(away))
    await expect(months.getByRole('button')).toHaveCount(3)
    await expect(months.getByRole('button').nth(1)).toHaveAttribute('aria-current', 'date')
  }
  await page.setViewportSize({ width: 768, height: 900 })
  await expect(months.getByRole('button')).toHaveCount(7)
})

test.describe('with a finger', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })

  test('a tapped month arrow does not stay grey', async ({ page }) => {
    await page.goto('/?month=' + monthFromNow(-3))
    const next = page.getByRole('button', { name: 'Next month', exact: true })
    const resting = await next.evaluate(button => getComputedStyle(button).backgroundColor)
    await next.tap()
    await expect(page).toHaveURL('/?month=' + monthFromNow(-2))
    await next.hover()
    expect(await next.evaluate(button => button.matches(':hover'))).toBe(true)
    await expect(next).toHaveCSS('background-color', resting)
  })
})
