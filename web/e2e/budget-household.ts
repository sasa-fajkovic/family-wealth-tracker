import type { APIRequestContext, Page } from '@playwright/test'
import type { BudgetMonth, MonthEdit, MovementInput, Pocket, PocketInput } from '../src/types/budget'
import { expect } from './household-fixture'

export async function create<T = { id: string; name: string }>(request: APIRequestContext, path: string, data: object): Promise<T> {
  const response = await request.post('/api/v1/' + path, { data })
  await expect(response).toBeOK()
  return response.json()
}

export async function willowHousehold(request: APIRequestContext) {
  const add = async (path: string, data: object) => (await create(request, path, data)).id
  const category = (name: string, type: string, color: string) =>
    add('categories', { name, type, color, projected_yearly_growth: 0 })
  const asset = (name: string, category_id: string, person_id: string) =>
    add('assets', { name, category_id, person_id, projected_yearly_growth: null })
  const aster = await add('persons', { name: 'Aster Willow' })
  const briar = await add('persons', { name: 'Briar Willow' })
  const wages = await category('Wages', 'cash-inflow', '#089981')
  const savings = await category('Savings', 'asset', '#35736C')
  const loans = await category('Loans', 'liability', '#A74D60')
  return {
    aster, briar, wages, savings, loans,
    housing: await category('Housing', 'expense', '#387ADC'),
    food: await category('Food', 'expense', '#BE8119'),
    salary: await asset('Lantern Works', wages, aster),
    support: await asset('Child support', wages, briar),
    fund: await asset('Index fund', savings, aster),
    loan: await asset('Car loan', loans, briar),
  }
}

export function monthFromNow(offset: number) {
  const now = new Date()
  const date = new Date(now.getFullYear(), now.getMonth() + offset, 1)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

export type WillowHousehold = Awaited<ReturnType<typeof willowHousehold>>

export async function getMonth(request: APIRequestContext, month: string): Promise<BudgetMonth> {
  const response = await request.get('/api/v1/budget/months/' + month)
  await expect(response).toBeOK()
  return response.json()
}

export async function editMonth(request: APIRequestContext, month: string, data: MonthEdit): Promise<BudgetMonth> {
  const response = await request.patch('/api/v1/budget/months/' + month, { data })
  await expect(response).toBeOK()
  return response.json()
}

export const addPocket = (request: APIRequestContext, data: PocketInput) => create<Pocket>(request, 'budget/pockets', { open_from: '2010-01', ...data })
export const addMove = (request: APIRequestContext, data: MovementInput) => create<{ id: string }>(request, 'budget/movements', data)

export function willowMonth(ids: WillowHousehold, holidays: string): MonthEdit {
  return {
    income: [{ asset_id: ids.salary, amount_cents: 300000, day: 1 }],
    costs: [
      { id: 'rent', name: 'Rent', category_id: ids.housing, amount_cents: 110000, day: 31 },
      { id: 'groceries', name: 'Groceries', category_id: ids.food, amount_cents: 60000 },
    ],
    pockets: [{ pocket_id: holidays, amount_cents: 40000 }],
    wealth: [{ asset_id: ids.fund, amount_cents: 50000, day: 5 }],
  }
}

export async function quickAdd(page: Page, name: string) {
  await page.getByRole('button', { name: 'Quick add' }).click()
  await page.getByRole('dialog', { name: 'Quick add' }).getByRole('button', { name, exact: true }).click()
}

export async function openCosts(page: Page) {
  const groups = page.locator('.group-head h3 button')
  await groups.first().waitFor()
  for (const group of await groups.all()) if (await group.getAttribute('aria-expanded') === 'false') await group.click()
}

export async function openPlan(page: Page, month: string) {
  await page.goto('/budget?month=' + month)
  await openCosts(page)
}

export async function copyMonth(page: Page, from = '\\w+ \\d{4}') {
  await page.getByRole('button', { name: new RegExp(`^Copy ${from}$`) }).click()
  const copy = page.getByRole('dialog', { name: /^Copy into/ })
  await expect(copy.getByRole('combobox', { name: 'Copy from month' })).toHaveText(new RegExp(`^${from}$`))
  await copy.getByRole('button', { name: 'Copy', exact: true }).click()
  await expect(copy).toBeHidden()
}
