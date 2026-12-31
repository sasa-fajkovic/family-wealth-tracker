import type { BalanceMonth } from '../../contracts/household'
import { create, monthFromNow, willowHousehold } from './budget-household'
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
  await page.goto('/monthly-update?month=2026-02')
  await page.getByRole('textbox', { name: 'Car loan amount' }).fill('500')
  await page.getByRole('button', { name: 'Save all (1)' }).click()
  await expect(line('Car loan')).toHaveAttribute('aria-valuetext', /Feb 2026, 500,00/)
})

test('an item is listed and counted from the month of its first balance', async ({ page, request }) => {
  const { persons, categories } = await (await request.get('/api/v1/data-points/months/2026-01')).json() as BalanceMonth
  const briar = persons.find(({ name }) => name === 'Briar Willow')!.id
  const savings = categories.find(({ name }) => name === 'Savings')!.id
  const add = async (name: string, year_month?: string) => {
    const { id } = await create(request, 'assets', { name, person_id: briar, category_id: savings, projected_yearly_growth: null })
    if (year_month) await create(request, 'data-points', { asset_id: id, year_month, value: 50 })
    return id
  }
  for (let i = 1; i <= 8; i++) await add('Jar ' + i, '2026-01')
  const kiln = await add('Kiln', '2026-04')
  await add('Loom', '2026-05')
  await add('Boat', monthFromNow(2))
  const count = page.locator('.entry-progress b')
  const amount = (name: string) => page.getByRole('textbox', { name: name + ' amount', exact: true })

  await page.goto('/monthly-update?month=2026-01')
  await expect(count).toHaveText('10 of 10 filled')
  await expect(page.getByRole('progressbar', { name: 'Balances filled' })).toHaveAttribute('max', '10')
  await expect(page.locator('.entry-count')).toContainText(['9 / 9', '1 / 1'])
  await expect(amount('Kiln')).toHaveCount(0)
  await page.getByLabel('Missing only').click()
  await expect(page.getByText('No missing amounts here')).toBeVisible()
  await page.goto('/?month=2026-01')
  await expect(page.getByTestId('home-net-worth')).toContainText('January 2026')
  await expect(page.getByRole('link', { name: /Enter missing/ })).toHaveCount(0)
  await page.goto('/?month=2025-06')
  await expect(page.getByTestId('home-net-worth')).toContainText('June 2025')
  await expect(page.getByRole('link', { name: 'Enter balances' })).toHaveCount(0)

  await page.goto('/admin?view=people')
  await expect(page.locator('.person-card').filter({ hasText: 'Briar Willow' }).locator('.member-progress')).toContainText('0 of 11 entered')
  for (const path of ['/', '/analytics']) {
    await page.goto(path)
    await expect(page.getByRole('link', { name: /Enter missing/ })).toContainText('0 of 12 recorded')
  }

  await page.goto('/data-points?asset=' + kiln)
  await page.getByRole('button', { name: 'Add value' }).click()
  const dialog = page.getByRole('dialog', { name: 'Kiln' })
  await dialog.getByLabel('Month').fill('2026-02')
  await dialog.getByLabel('Amount').fill('40')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  await page.goto('/monthly-update?month=2026-02')
  await expect(amount('Kiln')).toHaveValue('40')
  await expect(count).toHaveText('2 of 11 filled')

  await add('Old coins')
  for (const [month, text] of [['2025-06', '0 of 1 filled'], ['2026-01', '10 of 11 filled']]) {
    await page.goto('/monthly-update?month=' + month)
    await expect(count).toHaveText(text)
    await expect(amount('Old coins')).toHaveValue('')
  }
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
