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
  await expect(page.getByRole('combobox', { name: 'Belongs to (optional)' })).toContainText(home.name)
  await page.goto('/budget?month=' + month + '&add=cost')
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name', { exact: true }).fill('Window cleaning')
  await dialog.getByLabel('Amount (€)').fill('30')
  await dialog.getByLabel('Category', { exact: true }).fill('Maintenance')
  await choose(dialog.getByRole('combobox', { name: 'Belongs to (optional)' }), home.name)
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await page.goto('/admin?view=assets')
  await page.getByRole('link', { name: home.name, exact: true }).click()
  const money = page.locator('.linked-money')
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

test('a loan, income and costs can belong to any asset, whose page then shows them', async ({ page, request }) => {
  const post = async (path: string, data: unknown) => {
    const response = await request.post('/api/v1/' + path, { data })
    await expect(response).toBeOK()
    return response.json()
  }
  const month = monthFromNow(0)
  const person = await post('persons', { name: 'Alex' })
  const type = (type: string, name: string) => post('categories', { name, type, color: '#678abc', projected_yearly_growth: 0 })
  const vehicles = await type('asset', 'Vehicles')
  const loans = await type('liability', 'Loans')
  const common = { person_id: person.id, projected_yearly_growth: null }
  const car = await post('assets', { ...common, name: 'Blue car', category_id: vehicles.id })
  const loan = await post('assets', { ...common, name: 'Car loan', category_id: loans.id })
  await post('data-points/batch', { items: [{ asset_id: car.id, year_month: month, value: 12000 }, { asset_id: loan.id, year_month: month, value: -7000 }] })
  const dialog = page.getByRole('dialog')
  await page.goto('/admin?view=categories')
  await page.getByRole('button', { name: 'Edit category Vehicles' }).click()
  await expect(dialog.getByLabel('Category name')).toHaveValue('Vehicles')
  await expect(dialog.getByRole('switch')).toHaveCount(2)

  await page.goto('/data-points?asset=' + car.id)
  await expect(page.locator('.figures')).toContainText('12.000,00 €')
  const linked = page.locator('.linked-money')
  await expect(linked).toHaveCount(0)

  await page.goto('/admin?view=debts')
  await page.getByRole('button', { name: 'Edit debt Car loan' }).click()
  await choose(dialog.getByRole('combobox', { name: 'Belongs to (optional)' }), 'Blue car')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Car loan', exact: true })).toContainText('Blue car')
  await page.goto('/data-points?asset=' + car.id)
  await expect(linked.locator('.line')).toHaveText(['Value12.000,00 €', 'Car loanLoan left−7.000,00 €', 'Equity5.000,00 €'])

  const refused = await request.patch('/api/v1/assets/' + car.id, { data: { category_id: loans.id } })
  expect(refused.status()).toBe(400)
  expect(await refused.text()).toContain('Remove its links before deleting or changing it.')
})
