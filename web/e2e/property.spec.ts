import { choose } from './choose'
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
  const loan = await post('assets', { ...common, category_id: loans.id, property_id: home.id })
  const rent = await post('assets', { ...common, name: 'Garden rent', category_id: rentals.id, property_id: home.id })
  await post('data-points/batch', { items: [{ asset_id: home.id, year_month: month, value: 250000 }, { asset_id: loan.id, year_month: month, value: -150000 }] })
  await expect(await request.patch('/api/v1/budget/months/' + month, { data: {
    income: [{ asset_id: rent.id, amount_cents: 125000 }], wealth: [{ asset_id: loan.id, amount_cents: 85000 }],
  } })).toBeOK()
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
  await choose(dialog.getByRole('combobox', { name: 'Linked property (optional)' }), home.name)
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await page.goto('/admin?view=assets&month=' + month)
  await page.locator('.inventory-item').filter({ hasText: home.name }).getByRole('button', { name: 'Property details' }).click()
  await expect(dialog).toContainText('Equity 100.000,00 €')
  await expect(dialog.getByRole('link', { name: 'Garden rent Income' })).toContainText('+1.250,00 €')
  await expect(dialog.getByRole('link', { name: 'Garden apartment Loan payment' })).toContainText('−850,00 €')
  await expect(dialog.getByRole('link', { name: 'Window cleaning Cost' })).toContainText('−30,00 €')
  await expect(dialog).toContainText('Net cash flow +370,00 €')
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)

  await dialog.getByRole('link', { name: /Window cleaning/ }).click()
  await expect(page.getByRole('dialog', { name: 'Edit Window cleaning' })).toBeVisible()
  await dialog.getByLabel('Amount (€)').fill('80')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog).toHaveCount(1)
  await expect(page).toHaveURL('/admin?view=assets&month=' + month)
  await expect(dialog).toContainText('Net cash flow +320,00 €')
  const saved = await (await request.get('/api/v1/budget/months/' + month)).json()
  expect(saved.costs).toMatchObject([{ name: 'Window cleaning', amount_cents: 8000, property_id: home.id }])

  const refused = await request.delete('/api/v1/assets/' + loan.id + '?force=true')
  expect(refused.status()).toBe(409)
  expect(await refused.json()).toMatchObject({ error: 'This item is used in your budget. Close it instead of deleting it.' })
})
