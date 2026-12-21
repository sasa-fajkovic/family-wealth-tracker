import { test as setup, expect } from '@playwright/test'
import { E2E_CREDENTIALS, E2E_STORAGE_STATE } from '../e2e-target.mjs'

setup('create the account or sign in', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveURL(/\/login\?next=%2F$/)
  await page.getByLabel('Username').fill(E2E_CREDENTIALS.username)
  if (await page.getByRole('heading', { name: 'Create your account' }).isVisible()) {
    await expect(page).toHaveTitle('Create your account · WealthTrack')
    for (const name of ['Password', 'Repeat password']) {
      await expect(page.getByLabel(name, { exact: true })).toHaveAttribute('minlength', '4')
    }
    await page.getByLabel('Password', { exact: true }).fill(E2E_CREDENTIALS.password)
    await page.getByLabel('Repeat password').fill(`${E2E_CREDENTIALS.password}!`)
    await page.getByRole('button', { name: 'Create account' }).click()
    await expect(page.getByRole('alert')).toHaveText('The passwords do not match.')
    await page.getByLabel('Password', { exact: true }).fill(E2E_CREDENTIALS.password)
    await page.getByLabel('Repeat password').fill(E2E_CREDENTIALS.password)
    await page.getByRole('button', { name: 'Create account' }).click()
  } else {
    await page.getByLabel('Password').fill(E2E_CREDENTIALS.password)
    await page.getByRole('button', { name: 'Sign in' }).click()
  }
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
  await page.context().storageState({ path: E2E_STORAGE_STATE })
})
