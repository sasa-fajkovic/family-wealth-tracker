import type { Page } from '@playwright/test'

export async function wideValues(page: Page) {
  const plot = page.locator('.wide-plot')
  await plot.focus()
  await page.keyboard.press('Home')
  const values: string[] = []
  for (let left = Number(await plot.getAttribute('aria-valuemax')); left > 0; left--) {
    values.push((await plot.getAttribute('aria-valuetext'))!)
    await page.keyboard.press('ArrowRight')
  }
  await page.keyboard.press('Escape')
  return values
}
