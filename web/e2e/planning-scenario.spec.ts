import { choose } from './choose'
import { expect, test } from './household-fixture'

test('hover preserves the selected projection view in both themes', async ({ page }) => {
  await page.goto('/projections')
  const selected = page.getByRole('link', { name: 'By year', exact: true })
  const other = page.getByRole('link', { name: 'Asset mix', exact: true })
  const content = selected
  const colors = async () => {
    await expect.poll(() => content.evaluate(el => el.getAnimations().length)).toBe(0)
    return content.evaluate(el => {
      const style = getComputedStyle(el)
      return [style.color, style.backgroundColor, style.borderBottomColor]
    })
  }
  await expect(selected).toHaveAttribute('aria-current', 'page')
  for (const theme of ['light', 'dark']) {
    const toggle = page.getByRole('button', { name: `Switch to ${theme} mode` })
    if (await toggle.isVisible()) await toggle.click()
    await other.hover()
    const resting = await colors()
    await selected.hover()
    expect.soft(await colors()).toEqual(resting)
  }
})

test('scenario preview and save remain separate from recorded wealth at phone and desktop sizes', async ({ page, request }) => {
  const opening = await (await request.get('/api/v1/projection-plan')).json()
  const summary = await (await request.get('/api/v1/summary')).json()
  await page.goto('/projections')
  await page.getByText('How this works', { exact: true }).click()
  await page.getByRole('link', { name: 'What if?' }).click()
  await expect(page).toHaveURL(/view=planning/)
  await expect(page.getByRole('heading', { name: 'Month in detail' })).toBeVisible()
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
    const light = page.getByRole('button', { name: 'Switch to light mode' })
    if (await light.isVisible()) await light.click()
    await expect(page.locator('html')).not.toHaveClass(/p-dark/)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await choose(page.getByLabel('View owner'), 'Household pool only')
    await expect(page.getByText('No recorded balance', { exact: true })).toBeVisible()
    expect(await (await request.get('/api/v1/summary')).json()).toEqual(summary)
  } finally {
    expect((await request.put('/api/v1/projection-plan', { data: { revision: saved.revision, plan: opening.plan } })).ok()).toBe(true)
  }
})
