import { formatMonth } from '../src/utils/format'
import { monthFromNow } from './budget-household'
import { choose } from './choose'
import { test, expect } from './household-fixture'

test('a property connects balances and monthly expenses without counting the loan balance as spending', async ({ page, request }) => {
  const post = async (path: string, data: unknown) => {
    const response = await request.post('/api/v1/' + path, { data })
    await expect(response).toBeOK()
    return response.json()
  }
  const month = monthFromNow(0)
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
  await page.goto('/data-points?asset=' + home.id)
  await expect(page.getByRole('main')).toContainText('Equity100.000,00 €')
  await page.goto('/admin?view=debts')
  await page.getByRole('button', { name: 'Edit debt Garden apartment' }).click()
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue(home.name)
  await expect(page.getByRole('combobox', { name: 'Linked property (optional)' })).toContainText(home.name)
  await page.goto('/budget?month=' + month + '&add=cost')
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name', { exact: true }).fill('Window cleaning')
  await dialog.getByLabel('Amount (€)').fill('30')
  await dialog.getByLabel('Category', { exact: true }).fill('Maintenance')
  await choose(dialog.getByRole('combobox', { name: 'Linked property (optional)' }), home.name)
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await page.goto('/admin?view=assets')
  await page.getByRole('link', { name: home.name, exact: true }).click()
  const money = page.locator('.property')
  await expect(money.locator('.line')).toHaveText([
    'Value250.000,00 €', 'Garden apartmentLoan left−150.000,00 €', 'Equity100.000,00 €',
    'Garden rentIncome+1.250,00 €', 'Garden apartmentLoan payment−850,00 €', 'Window cleaningCost−30,00 €', 'Left over+370,00 €',
  ])
  await expect(money.getByRole('heading')).toHaveText(['Value and loans', formatMonth(month)])
  await expect(money.getByRole('link')).toHaveCount(4)
  await expect(page.locator('html')).toHaveJSProperty('scrollWidth', 375)

  await money.getByRole('link', { name: /Window cleaning/ }).click()
  await expect(page.getByRole('dialog', { name: 'Edit Window cleaning' })).toBeVisible()
  await dialog.getByLabel('Amount (€)').fill('80')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page).toHaveURL('/data-points?asset=' + home.id)
  await expect(money).toContainText('Left over+320,00 €')
  const saved = await (await request.get('/api/v1/budget/months/' + month)).json()
  expect(saved.costs).toMatchObject([{ name: 'Window cleaning', amount_cents: 8000, property_id: home.id }])

  const refused = await request.delete('/api/v1/assets/' + loan.id + '?force=true')
  expect(refused.status()).toBe(409)
  expect(await refused.json()).toMatchObject({ error: 'This item is used in your budget. Close it instead of deleting it.' })

  await money.getByRole('link', { name: 'Garden apartment Loan left' }).click()
  await expect(page).toHaveURL('/data-points?asset=' + loan.id)
  await expect(page.locator('.figures')).toContainText('150.000,00 €')
  await page.locator('.item-head').getByRole('link', { name: home.name }).click()
  await expect(page).toHaveURL('/data-points?asset=' + home.id)
})

test('the property switch of a category decides what loans, rent and costs can be linked to', async ({ page, request }) => {
  const post = async (path: string, data: unknown) => {
    const response = await request.post('/api/v1/' + path, { data })
    await expect(response).toBeOK()
    return response.json()
  }
  const person = await post('persons', { name: 'Alex' })
  const loans = await post('categories', { name: 'Loans', type: 'liability', color: '#678abc', projected_yearly_growth: 0 })
  const loan = await post('assets', { name: 'Boat loan', category_id: loans.id, person_id: person.id, projected_yearly_growth: null })
  const dialog = page.getByRole('dialog')
  const property = dialog.getByRole('switch', { name: /^Property/ })
  const saved = async () => (await (await request.get('/api/v1/categories')).json()).find((row: { name: string }) => row.name === 'Boats')
  await page.goto('/admin?view=categories&add=1')
  await dialog.getByLabel('Category name').fill('Boats')
  await expect(property).not.toBeChecked()
  await dialog.getByText('Loans, rent and costs can be linked to it.').click()
  await expect(property).toBeChecked()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  const category = await saved()
  expect(category.item_role).toBe('property')
  const boat = await post('assets', { name: 'Houseboat', category_id: category.id, person_id: person.id, projected_yearly_growth: null })
  await page.goto('/data-points?asset=' + boat.id)
  await expect(page.locator('.property')).toContainText('Choose this property when you edit a debt')

  await page.goto('/admin?view=debts')
  await page.getByRole('button', { name: 'Edit debt Boat loan' }).click()
  await choose(dialog.getByRole('combobox', { name: 'Linked property (optional)' }), 'Houseboat')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  expect((await (await request.get('/api/v1/assets')).json()).find((row: { id: string }) => row.id === loan.id).property_id).toBe(boat.id)

  await page.goto('/admin?view=categories')
  await page.getByRole('button', { name: 'Edit category Boats' }).click()
  await expect(property).toBeChecked()
  await property.click()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog.getByRole('alert')).toHaveText('Choose a property in Assets. Remove existing links before deleting or changing a property.')
  await expect(await request.patch('/api/v1/assets/' + loan.id, { data: { property_id: null } })).toBeOK()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  expect((await saved()).item_role).not.toBe('property')
})
