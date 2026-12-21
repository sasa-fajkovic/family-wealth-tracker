import { expect, test } from '@playwright/test'

for (const updated of [true, false]) {
  test(updated ? 'an update opens Calendar in the selected month' : 'an interrupted Calendar download offers a manual retry', async ({ page }) => {
    await page.goto('/budget?month=2026-12')
    const tabs = page.getByRole('navigation', { name: 'Budget views' })
    await expect(tabs.getByRole('link', { name: 'Plan' })).toHaveAttribute('aria-current', 'page')
    const entry = await page.locator('script[type="module"][src]').evaluate((script: HTMLScriptElement) => script.src)
    const missing = { status: 200, contentType: 'text/html', body: '<!doctype html>' }
    let replaced = false
    await page.route(entry, async route => {
      if (updated && route.request().method() === 'HEAD') {
        replaced = true
        await route.fulfill(missing)
      } else await route.continue()
    })
    await page.route('**/assets/PaymentCalendarPage-*.js', route => replaced ? route.continue() : route.fulfill(missing))
    await tabs.getByRole('link', { name: 'Calendar' }).click()
    if (!updated) {
      const retry = page.getByRole('link', { name: 'Reload and try again' })
      await expect(retry).toHaveAttribute('href', '/calendar?month=2026-12')
      await expect(page).toHaveURL(/\/budget\?month=2026-12$/)
      replaced = true
      await retry.click()
    }
    await expect(page).toHaveURL(/\/calendar\?month=2026-12$/)
    await expect(tabs.getByRole('link', { name: 'Calendar' })).toHaveAttribute('aria-current', 'page')
    await expect(page.getByRole('button', { name: 'Budget month: December 2026' })).toBeVisible()
    await tabs.getByRole('link', { name: 'Plan' }).click()
    await expect(page).toHaveURL(/\/budget\?month=2026-12$/)
  })
}
