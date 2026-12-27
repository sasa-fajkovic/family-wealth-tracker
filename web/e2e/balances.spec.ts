import { willowHousehold } from './budget-household'
import { drawnLine } from './drawn-charts'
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
  await expect(fund).toHaveValue('')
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

test('the small line of an item follows a saved amount', async ({ page }) => {
  await page.goto('/monthly-update?month=2026-01')
  const line = (name: string) => page.getByRole('slider', { name: 'Recorded balances for ' + name })
  await page.getByRole('textbox', { name: 'Index fund amount' }).fill('1100')
  await page.getByRole('button', { name: 'Save all (1)' }).click()
  await expect(line('Index fund')).toHaveAttribute('aria-valuetext', /Jan 2026, 1\.100,00/)
  await page.goto('/monthly-update?month=2025-12')
  await page.getByRole('textbox', { name: 'Car loan amount' }).fill('500')
  await page.getByRole('button', { name: 'Save all (1)' }).click()
  await expect(line('Car loan')).toHaveAttribute('aria-valuetext', /Dec 2025, 500,00/)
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

test('a balance planned for a coming month shows the net worth of that month', async ({ page }) => {
  await page.goto('/monthly-update?month=2099-01')
  await page.getByRole('textbox', { name: 'Index fund amount' }).fill('5000')
  await page.getByRole('button', { name: 'Save all (1)' }).click()
  await expect(page.getByRole('heading', { name: 'Saved for January 2099' })).toBeVisible()
  await expect(page.locator('.entry-worth')).toContainText('Net worth 4.600,00 €')
})

test('a debt is entered, copied and drawn as the amount owed over its whole period', async ({ page }) => {
  await page.goto('/monthly-update?month=2026-02')
  const loan = page.getByRole('textbox', { name: 'Car loan amount' })
  const row = page.locator('.entry-row').filter({ hasText: 'Car loan' })
  const copy = row.getByRole('button', { name: 'Copy previous amount for Car loan' })
  await expect(copy).toContainText('400,00 €')
  await expect(copy).not.toContainText('-')
  await copy.click()
  await expect(loan).toHaveValue('400')
  await expect(row.locator('.balance-amount')).toHaveText('400,00')
  await loan.fill('250,50')
  await page.getByRole('button', { name: 'Save all (1)' }).click()
  await expect(page.getByRole('heading', { name: 'Saved for February 2026' })).toBeVisible()
  await page.goto('/monthly-update?month=2026-04')
  await expect(copy).toContainText('250,50 €')
  await expect(row.locator('.trace-period')).toHaveText('Jan 2026 – Apr 2026')
  const slider = page.getByRole('slider', { name: 'Recorded balances for Car loan' })
  await slider.press('Home')
  await expect(slider).toHaveAttribute('aria-valuetext', /Jan 2026, 400,00/)
  await slider.press('End')
  await expect(slider).toHaveAttribute('aria-valuetext', 'Apr 2026, No entry')
  const line = await drawnLine(row)
  expect(line[0].y).toBe(4)
  expect(new Set(line.filter(({ x }) => x > 58).map(({ y }) => y))).toEqual(new Set([30]))
  await loan.fill('200')
  await expect(page.locator('.balance-group').filter({ has: page.getByRole('heading', { name: 'Debts' }) }).locator('.balance-total')).toHaveText('Total 200,00 €')
  await page.getByRole('button', { name: 'Save all (1)' }).click()
  await expect(page.getByRole('heading', { name: 'Saved for April 2026' })).toBeVisible()
  await page.reload()
  await expect(loan).toHaveValue('200')
})
