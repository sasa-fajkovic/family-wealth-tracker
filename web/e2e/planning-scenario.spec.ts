import { choose } from './choose'
import { test, expect } from '@playwright/test'

test('scenario preview and save remain separate from recorded wealth at phone and desktop sizes', async ({ page, request }) => {
  const opening = await (await request.get('/api/v1/projection-plan')).json()
  const summary = await (await request.get('/api/v1/summary')).json()
  await page.goto('/projections')
  await page.getByText('Planning scenario', { exact: true }).first().click()
  await expect(page.getByRole('heading', { name: 'Monthly balance sheet' })).toBeVisible()
  await page.getByText('Contingent VSOP', { exact: true }).click()
  await expect(page.getByRole('combobox', { name: 'Recipient' })).toHaveText('Household pool')
  await page.getByLabel('Include hypothetical payout').check()
  const date = new Date(opening.plan.as_of + '-01T12:00:00Z')
  date.setUTCMonth(date.getUTCMonth() + 1)
  await page.getByLabel('Payout month').fill(date.toISOString().slice(0, 7))
  const amount = page.getByLabel('Assumed net payout')
  await amount.fill('500')
  await amount.press('Tab')
  await page.getByRole('button', { name: 'Preview', exact: true }).click()
  await expect(page.getByText('Unsaved assumptions', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Save scenario' }).click()
  await expect(page.getByText('Scenario saved.', { exact: true })).toBeVisible()
  const saved = await (await request.get('/api/v1/projection-plan')).json()
  expect(saved.plan.vsop.payout_cents).toBe(50000)
  try {
    await page.setViewportSize({ width: 320, height: 760 })
    await page.getByRole('button', { name: 'Switch to light mode' }).filter({ visible: true }).click()
    await expect(page.locator('html')).not.toHaveClass(/p-dark/)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await choose(page.getByLabel('View owner'), 'Household pool only')
    await expect(page.getByText('No recorded balance', { exact: true })).toBeVisible()
    expect(await (await request.get('/api/v1/summary')).json()).toEqual(summary)
  } finally {
    expect((await request.put('/api/v1/projection-plan', { data: { revision: saved.revision, plan: opening.plan } })).ok()).toBe(true)
  }
})
