import type { Locator } from '@playwright/test'
import { formatMonth } from '../src/utils/format'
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
  for (const [path, width] of [['/', 1440], ['/', 390], ['/budget', 1440], ['/budget', 390]] as const) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(path + '?month=2026-01')
    const phoneBudget = path === '/budget' && width === 390
    const current = page.getByRole('button', { name: 'This month', exact: true })
    const parts = [current, ...path === '/' ? [page.locator('.family-welcome > svg')] : [], ...phoneBudget ? [] : [page.locator('.wt-period-group')]]
    const places = () => Promise.all(parts.map(part => part.boundingBox()))
    await expect(current).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    const start = await places()
    if (!phoneBudget) expect(start[0]!.x + start[0]!.width).toBeLessThan(start.at(-1)!.x)
    for (const month of ['02', '05', '09', '11']) {
      await page.goto(`${path}?month=2026-${month}`)
      await expect(page.locator('[data-month-trigger]')).toContainText(formatMonth(`2026-${month}`))
      await expect(current).toBeAttached()
      expect(await places()).toEqual(start)
    }
    await current.click()
    await expect(current).toBeDisabled()
    expect(await places()).toEqual(start)
  }
})

test('hovering each part of the month picker preserves its top and bottom borders in both themes', async ({ page }) => {
  await page.goto('/budget?month=2027-01')
  const group = page.locator('.wt-period-group')
  await expect(group).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  for (const theme of ['light', 'dark']) {
    const toggle = page.getByRole('button', { name: `Switch to ${theme} mode` })
    if (await toggle.isVisible()) await toggle.click()
    await page.mouse.move(0, 0)
    const bounds = (await group.boundingBox())!
    const cornerInset = await group.getByRole('button').first().evaluate(button =>
      Math.ceil(parseFloat(getComputedStyle(button).borderTopLeftRadius)),
    )
    const edge = (y: number) => page.screenshot({
      animations: 'disabled',
      clip: { x: Math.round(bounds.x) + cornerInset, y: Math.round(y), width: Math.round(bounds.width) - 2 * cornerInset, height: 1 },
    })
    const top = bounds.y
    const bottom = bounds.y + bounds.height - 1
    const topEdge = await edge(top)
    const bottomEdge = await edge(bottom)
    for (const name of ['Previous month', 'Budget month: January 2027', 'Next month']) {
      await group.getByRole('button', { name, exact: true }).hover()
      expect.soft((await edge(top)).equals(topEdge), `${theme} ${name} top border`).toBe(true)
      expect.soft((await edge(bottom)).equals(bottomEdge), `${theme} ${name} bottom border`).toBe(true)
    }
  }
})

test('monthly navigation works by keyboard and retains the year on stay', async ({ page, request }) => {
  const suffix = Date.now()
  const create = async (path: string, data: unknown) => {
    const response = await request.post(`/api/v1/${path}`, { data })
    expect(response.ok()).toBeTruthy()
    return response.json()
  }
  const person = await create('persons', { name: `Navigator person ${suffix}` })
  const category = await create('categories', { name: `Navigator category ${suffix}`, type: 'asset', projected_yearly_growth: 0.05, color: '#6366f1' })
  const asset = await create('assets', { name: `Navigator asset ${suffix}`, person_id: person.id, category_id: category.id, projected_yearly_growth: null })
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
