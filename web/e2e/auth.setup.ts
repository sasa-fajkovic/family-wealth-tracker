import { test as setup, expect } from '@playwright/test'
import { E2E_CREDENTIALS, E2E_STORAGE_STATE } from '../e2e-target.mjs'

setup('sign in', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveURL(/\/login\?next=%2F$/)
  await page.getByLabel('Username').fill(E2E_CREDENTIALS.username)
  await page.getByLabel('Password').fill(E2E_CREDENTIALS.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(/\/$/)
  await page.context().storageState({ path: E2E_STORAGE_STATE })
})
