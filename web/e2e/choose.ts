import type { Locator, Page } from '@playwright/test'

export async function choose(field: Locator, name: string | RegExp) {
  await field.click()
  const option = field.page().getByRole('option', { name, exact: typeof name === 'string' })
  await option.click()
  await option.waitFor({ state: 'hidden' })
}

export const optionNames = (page: Page) => page.getByRole('option')
  .evaluateAll(options => options.map(option => (option.getAttribute('aria-label') ?? option.textContent!).replace(/\s+/g, ' ').trim()))
