import type { APIRequestContext, Page } from '@playwright/test'
import { create, editMonth, getMonth, openPlan, willowHousehold } from './budget-household'
import { choose } from './choose'
import { expect, test } from './household-fixture'

const fact = (page: Page, label: string) => page.locator('.cost-facts dl > div').filter({ hasText: label })

async function flights(request: APIRequestContext) {
  const ids = await willowHousehold(request)
  const { id: travel } = await create(request, 'categories', { name: 'Travel', type: 'expense', color: '#825bce', projected_yearly_growth: 0 })
  const once = { every: 0 as const }
  const flight = { id: 'flights', name: 'Flights', category_id: travel, icon: 'plane' as const, person_id: ids.briar, day: 9, repeat: once }
  const food = { id: 'food', name: 'Groceries', category_id: ids.food, amount_cents: 60000 }
  for (const month of ['2031-03', '2031-05', '2031-07', '2031-08']) await editMonth(request, month, { costs: [food] })
  await editMonth(request, '2031-07', { costs: [{ ...flight, amount_cents: 30000 }, { name: 'Flat tyre', category_id: ids.housing, amount_cents: 5000, repeat: once }] })
  await editMonth(request, '2031-03', { costs: [{ ...flight, amount_cents: 20000 }] })
  return { ...ids, travel }
}
async function addCost(page: Page, month: string) {
  await openPlan(page, month)
  await page.getByRole('button', { name: 'Add cost', exact: true }).click()
  const form = page.getByRole('dialog', { name: 'Add cost' })
  const name = form.getByRole('combobox', { name: 'Name', exact: true })
  const offers = form.getByRole('listbox', { name: 'Costs' }).getByRole('option')
  const save = async (amount: string) => {
    await form.getByLabel('Amount (€)', { exact: true }).fill(amount)
    await form.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(form).toHaveCount(0)
  }
  return { form, name, offers, save }
}

test('an earlier cost is picked while typing and gets one more month', async ({ page, request }) => {
  const { briar, travel } = await flights(request)
  const { form, name, offers, save } = await addCost(page, '2031-05')
  await expect(offers).toHaveCount(0)
  await name.fill('fl')
  await expect(offers).toHaveText(['FlightsTravel · Briar Willow', 'Flat tyreHousing'])
  await offers.first().click()
  await expect(offers).toHaveCount(0)
  await expect(name).toHaveValue('Flights')
  await expect(form.getByRole('combobox', { name: 'Category', exact: true })).toHaveText('Travel')
  await expect(form.getByRole('combobox', { name: 'Person', exact: true })).toHaveText('Briar Willow')
  await expect(form.getByRole('button', { name: /^Change item icon.*Flights/ })).toBeVisible()
  await expect(form.getByLabel('Amount (€)', { exact: true })).toHaveValue('')
  await expect(form.getByLabel('Day (optional)')).toHaveValue('')
  await expect(form.getByRole('combobox', { name: 'Repeats', exact: true })).toHaveText('Just once')
  await save('250')

  const costs = await Promise.all(['2031-03', '2031-05', '2031-07'].map(async month => (await getMonth(request, month)).costs.find(({ id }) => id === 'flights')))
  expect(costs.map(cost => cost?.amount_cents)).toEqual([20000, 25000, 30000])
  expect(costs[1]).toMatchObject({ name: 'Flights', category_id: travel, person_id: briar, icon: 'plane', every: 0, date: null })
  await page.locator('.plan-row').getByRole('link', { name: 'Flights', exact: true }).click()
  await expect(page.locator('.month-line')).toHaveCount(3)
  await page.goto('/costs?month=2031-07&item=flights')
  await expect(fact(page, 'Repeats')).toContainText('Just once')
})

test('the list of earlier costs works with the keys and a new name stays a new cost', async ({ page, request }) => {
  await flights(request)
  const { form, name, offers, save } = await addCost(page, '2031-05')
  await name.fill('groc')
  await expect(offers).toHaveCount(0)
  await name.fill('fli')
  await expect(offers).toHaveCount(1)
  await name.press('Escape')
  await expect(offers).toHaveCount(0)
  await expect(form).toBeVisible()
  await name.press('ArrowDown')
  await name.press('ArrowDown')
  await expect(offers.first()).toHaveAttribute('aria-selected', 'true')
  await name.press('Enter')
  await expect(name).toHaveValue('Flights')
  await expect(form.getByRole('combobox', { name: 'Category', exact: true })).toHaveText('Travel')
  await name.fill('Flights to Oslo')
  await save('90')
  const { costs } = await getMonth(request, '2031-05')
  expect(costs.find(cost => cost.name === 'Flights to Oslo')!.id).not.toBe('flights')
})

test('the same name with the same category and person is the same cost, also when it is typed', async ({ page, request }) => {
  await flights(request)
  for (const [month, category, same] of [['2031-05', 'Housing', true], ['2031-08', 'Travel', false]] as const) {
    const { form, name, offers, save } = await addCost(page, month)
    await name.fill('flat tyre')
    await expect(offers).toHaveCount(1)
    await name.press('Tab')
    await expect(offers).toHaveCount(0)
    await choose(form.getByRole('combobox', { name: 'Category', exact: true }), category)
    await save('40')
    const id = async (key: string) => (await getMonth(request, key)).costs.find(cost => cost.name.toLowerCase() === 'flat tyre')!.id
    expect(await id(month) === await id('2031-07')).toBe(same)
  }
})
