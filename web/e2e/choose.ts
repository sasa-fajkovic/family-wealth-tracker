import type { Locator } from '@playwright/test'

export async function choose(field: Locator, name: string | RegExp) {
  await field.click()
  const option = field.page().getByRole('option', { name, exact: typeof name === 'string' })
  await option.click()
  await option.waitFor({ state: 'hidden' })
}
