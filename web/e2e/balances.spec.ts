import { willowHousehold } from './budget-household'
import { expect, test } from './household-fixture'

test.beforeEach(async ({ request }) => {
  const { fund, loan, salary } = await willowHousehold(request)
  const response = await request.post('/api/v1/data-points/batch', { data: { items: [
    { asset_id: fund, year_month: '2026-01', value: 1000 },
    { asset_id: fund, year_month: '2026-02', value: 1200 },
    { asset_id: loan, year_month: '2026-01', value: -400 },
    { asset_id: salary, year_month: '2026-02', value: 3000 },
  ] } })
  await expect(response).toBeOK()
})

test('copy takes only last month, Tab goes to the next amount and saving shows the net worth', async ({ page }) => {
  await page.goto('/monthly-update?month=2026-03')
  const fund = page.getByRole('textbox', { name: 'Index fund amount' })
  const loan = page.getByRole('textbox', { name: 'Car loan amount' })
  const older = page.locator('.entry-previous .older')
  await expect(older).toHaveText('Jan 2026')
  await page.getByRole('button', { name: 'Copy February 2026 (1)' }).click()
  await expect(fund).toHaveValue('1200')
  await expect(loan).toHaveValue('')
  await fund.fill('1.500')
  await page.keyboard.press('Tab')
  await expect(loan).toBeFocused()
  await page.keyboard.type('350')
  await page.getByRole('button', { name: 'Save all (2)' }).click()
  const worth = page.locator('.entry-worth')
  await expect(worth).toContainText('Net worth 1.150,00 €')
  await expect(worth).toContainText('+350,00 € since February 2026')
  await worth.getByRole('link', { name: 'See wealth' }).click()
  await expect(page).toHaveURL('/analytics?month=2026-03')
})

test('on a phone each balance fits in one compact row', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/monthly-update?month=2026-03')
  const row = page.locator('.entry-row').filter({ hasText: 'Index fund' })
  await expect(row).toContainText('Aster Willow')
  await expect(row.locator('.entry-previous')).toContainText('Feb 2026')
  await expect(row.locator('.entry-category')).toBeHidden()
  await expect(row.getByRole('link', { name: 'History for Index fund' })).toBeVisible()
  expect((await row.boundingBox())!.height).toBeLessThanOrEqual(96)
  await row.getByRole('textbox').fill('1300')
  await expect(row.getByRole('button', { name: 'Undo Index fund' })).toBeVisible()
  await expect(row.getByRole('link', { name: 'History for Index fund' })).toBeHidden()
  await expect(page.locator('html')).toHaveJSProperty('scrollWidth', 390)
})

test('a balance planned for a coming month shows no net worth of today', async ({ page }) => {
  await page.goto('/monthly-update?month=2099-01')
  await page.getByRole('textbox', { name: 'Index fund amount' }).fill('5000')
  await page.getByRole('button', { name: 'Save all (1)' }).click()
  await expect(page.getByRole('status').filter({ hasText: /saved/i })).toBeVisible()
  await expect(page.locator('.entry-worth')).toHaveCount(0)
})
