import { expect, test } from '@playwright/test'

test('monthly period controls remain aligned and usable across viewport sizes and themes', async ({ page }) => {
  await page.goto('/monthly-update?month=2026-05')
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    for (let theme = 0; theme < 2; theme++) {
      const fits = async (button: import('@playwright/test').Locator) => {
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
      await expect(trigger).toBeVisible()
      const triggerBox = await trigger.boundingBox()
      expect(triggerBox!.x).toBeGreaterThanOrEqual(0)
      expect(triggerBox!.x + triggerBox!.width).toBeLessThanOrEqual(width)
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
  await page.route('**/api/v1/data-points?year_month=2026-05', async route => {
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
  await expect(page.getByRole('spinbutton', { name: new RegExp(`Value for ${asset.name} in Apr 2026`) }).last()).toBeVisible()
  await page.getByRole('button', { name: 'Next month' }).click()
  const value = page.getByRole('spinbutton', { name: new RegExp(`Value for ${asset.name} in May 2026`) }).last()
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
