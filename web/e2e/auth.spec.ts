import { test, expect } from '@playwright/test'
import { E2E_CREDENTIALS } from '../e2e-target.mjs'

const API_ROUTES = [
  '/api/v1/summary',
  '/api/v1/persons',
  '/api/v1/categories',
  '/api/v1/assets',
  '/api/v1/data-points',
  '/api/v1/budget',
  '/api/v1/budget/months/2026-12',
  '/api/v1/review',
  '/api/v1/review/months/2026-12',
  '/api/v1/projections',
  '/api/v1/projection-plan',
  '/api/v1/export/database',
  '/api/v1/export/datapoints',
]

test('sign-in follows the device color scheme', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/login')
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(21, 22, 26)')
  await expect(page.locator('.brand')).toHaveCSS('background-color', 'rgb(48, 62, 104)')
  await expect(page.getByRole('button', { name: 'Sign in' })).toHaveCSS('background-color', 'rgb(172, 195, 255)')
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(245, 246, 239)')
})

test('signed-out visitors get no data from the app or API', async ({ request }) => {
  for (const path of ['/', '/budget', '/admin', '/favicon.svg']) {
    const res = await request.get(path, { maxRedirects: 0 })
    expect(res.status(), path).toBe(302)
    expect(res.headers().location, path).toBe(`/login?next=${encodeURIComponent(path)}`)
  }
  for (const path of API_ROUTES) expect((await request.get(path)).status(), path).toBe(401)
  expect((await request.post('/api/v1/persons', { data: { name: 'Intruder' } })).status()).toBe(401)
  expect((await request.get('/api/v1/health')).status()).toBe(200)
  expect((await request.get('/api/v1/assets', { headers: { Authorization: 'Bearer wt_not-a-real-key' } })).status()).toBe(401)
  expect((await request.get('/api/v1/account')).status()).toBe(401)
})

test('signs in to the requested page and signs out', async ({ page }) => {
  await page.goto('/budget?month=2026-12')
  await expect(page).toHaveURL(/\/login\?next=%2Fbudget%3Fmonth%3D2026-12$/)
  await expect(page).toHaveTitle('Sign in · WealthTrack')

  await page.getByLabel('Username').fill(E2E_CREDENTIALS.username)
  await page.getByLabel('Password').fill('not-the-password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('alert')).toHaveText('Incorrect username or password.')

  await page.getByLabel('Password').fill(E2E_CREDENTIALS.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(/\/budget\?month=2026-12$/)
  expect((await page.request.get('/api/v1/assets')).status()).toBe(200)

  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/\/login$/)
  expect((await page.request.get('/api/v1/assets')).status()).toBe(401)
})

test('refuses cross-origin writes', async ({ request }) => {
  const res = await request.post('/api/v1/persons', { data: { name: 'Intruder' }, headers: { Origin: 'https://evil.example' } })
  expect(res.status()).toBe(403)
})
