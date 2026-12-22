import { test, expect } from './household-fixture'

test('a property connects balances and monthly expenses without counting the loan balance as spending', async ({ page, request }) => {
  const post = async (path: string, data: unknown) => {
    const response = await request.post('/api/v1/' + path, { data })
    await expect(response).toBeOK()
    return response.json()
  }
  const month = '2024-02'
  const person = await post('persons', { name: 'Property owner' })
  const type = (type: string, name: string) => post('categories', { name, type, color: '#678abc', projected_yearly_growth: 0 })
  const realEstate = await type('asset', 'Real estate')
  const loans = await type('liability', 'Home loans')
  const rentals = await type('cash-inflow', 'Rental income')
  const common = { name: 'Garden apartment', person_id: person.id, projected_yearly_growth: null }
  const home = await post('assets', { ...common, category_id: realEstate.id })
  await post('data-points/batch', { items: [{ asset_id: home.id, year_month: month, value: 250000 }] })
  await post('assets/with-budget', {
    asset: { ...common, category_id: loans.id, property_id: home.id },
    plan: { month, amount_cents: 85000, initial_value: -150000 },
  })
  await post('assets/with-budget', {
    asset: { ...common, name: 'Garden rent', category_id: rentals.id, property_id: home.id },
    plan: { month, amount_cents: 120000, initial_value: 1250 },
  })
  await page.setViewportSize({ width: 375, height: 760 })
  await page.goto('/admin?view=debts&month=' + month)
  await page.getByRole('button', { name: 'Edit debt Garden apartment' }).click()
  await expect(page.getByLabel('Loan name')).toHaveValue(home.name)
  await expect(page.getByRole('combobox', { name: 'Linked property (optional)' })).toContainText(home.name)
  await page.goto('/budget?month=' + month + '&add=cost')
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name', { exact: true }).fill('Window cleaning')
  await dialog.getByLabel('Amount (€)').fill('30')
  await dialog.getByLabel('Category', { exact: true }).fill('Maintenance')
  await dialog.getByRole('button', { name: 'Link a household item' }).click()
  await dialog.getByRole('combobox', { name: 'Linked property (optional)' }).click()
  await page.getByRole('option', { name: home.name }).click()
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await page.goto('/admin?view=assets&month=' + month)
  await page.locator('.inventory-item').filter({ hasText: home.name }).getByRole('button', { name: 'Property details' }).click()
  await expect(dialog).toContainText('100.000,00')
  await expect(dialog).toContainText('Window cleaning')
  await expect(dialog).toContainText('370,00')
  await expect(dialog.getByText('Received')).toBeVisible()
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)

  const debt = await post('assets', { ...common, name: 'Repair loan', category_id: loans.id, property_id: home.id })
  await dialog.getByRole('link', { name: /Window cleaning/ }).click()
  await dialog.getByRole('combobox', { name: 'Household debt' }).click()
  await page.getByRole('option', { name: /Repair loan/ }).click()
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await page.getByRole('button', { name: 'Use debt link', exact: true }).click()
  await expect(dialog).toHaveCount(1)
  await expect(page).toHaveURL('/admin?view=assets&month=' + month)
  await expect(dialog).toContainText(home.name)
  const saved = await request.get('/api/v1/budget/months/' + month)
  const expense = (await saved.json()).occurrences.find((row: { label: string }) => row.label === 'Window cleaning')
  expect(expense.link.asset_id).toBe(debt.id)
  expect(expense.property_id).toBeUndefined()
})
