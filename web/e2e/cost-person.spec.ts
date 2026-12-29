import type { APIRequestContext, Page } from '@playwright/test'
import { create, editMonth, getMonth, openPlan, willowHousehold } from './budget-household'
import { choose } from './choose'
import { expect, test } from './household-fixture'

const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true })
const lines = (page: Page) => page.locator('.plan-row[data-line^="cost:"]')

async function lessons(request: APIRequestContext, month: string) {
  const ids = await willowHousehold(request)
  const lesson = { name: 'Lessons', category_id: ids.food, amount_cents: 4000, day: 4 }
  await editMonth(request, month, { costs: [
    { ...lesson, id: 'one', person_id: ids.briar }, { ...lesson, id: 'two', person_id: ids.aster }, { ...lesson, id: 'all', name: 'Swimming', amount_cents: 1000 },
  ] })
  return ids
}

test('a cost gets a person in its form, which can be taken away again', async ({ page, request }) => {
  const { aster, food } = await willowHousehold(request)
  await editMonth(request, '2031-01', { costs: [{ id: 'club', name: 'Club', category_id: food, amount_cents: 2500, day: 4 }] })
  await openPlan(page, '2031-01')
  const club = lines(page).filter({ hasText: 'Club' })
  await club.getByRole('button', { name: /^More options/ }).click()
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).click()
  const form = dialog(page, 'Edit Club')
  const person = form.getByRole('combobox', { name: 'Person', exact: true })
  await expect(person).toContainText('Shared')
  await choose(person, 'Aster Willow')
  await form.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(form).toHaveCount(0)
  await expect(club.locator('small')).toHaveText('4th · Aster Willow')
  expect((await getMonth(request, '2031-01')).costs[0]).toMatchObject({ person_id: aster, owner: 'Aster Willow' })

  await club.getByRole('link', { name: 'Club' }).click()
  await expect(page.locator('.item-head')).toContainText('Food · Aster Willow')
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await choose(person, 'Shared')
  await form.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(form).toHaveCount(0)
  await expect(page.locator('.item-head')).not.toContainText('Aster Willow')
  expect((await getMonth(request, '2031-01')).costs[0]).not.toHaveProperty('person_id')
})

test('costs with the same name tell their person in the plan, the calendar and the ledger', async ({ page, request }) => {
  await lessons(request, '2031-01')
  await openPlan(page, '2031-01')
  await expect(lines(page).locator('small')).toHaveText(['4th · Aster Willow', '4th · Briar Willow', '4th'])
  await page.goto('/calendar?month=2031-01')
  await expect(page.locator('.calendar-payment > span:first-child')).toHaveText(['Lessons · Aster Willow', 'Lessons · Briar Willow', 'Swimming'])
  await expect(page.getByRole('link', { name: /^Lessons · Briar Willow .*Cost 40,00 €$/ })).toBeVisible()
  await page.goto('/ledger?month=2031-01')
  for (const name of ['Aster', 'Briar']) await expect(page.locator('.ledger tbody tr').filter({ hasText: `Lessons · ${name} Willow` })).toHaveCount(1)
})

test('Insights adds up the costs of each person and what the household shares', async ({ page, request }) => {
  const month = new Date().toISOString().slice(0, 7)
  await lessons(request, month)
  await page.goto('/insights')
  const costs = page.locator('.money-list').filter({ has: page.getByRole('heading', { name: 'Costs' }) })
  await costs.getByRole('button', { name: 'Person', exact: true }).click()
  await expect(costs.locator('.money-row')).toHaveText([/Aster Willow.*40/, /Briar Willow.*40/, /Shared.*10/])
  await costs.getByRole('button', { name: 'Cost', exact: true }).click()
  await expect(costs.locator('.money-row')).toHaveText([/Lessons · Aster Willow/, /Lessons · Briar Willow/, /Swimming/])
})

test('deleting a person moves their costs to someone else', async ({ page, request }) => {
  const { food } = await willowHousehold(request)
  const { id } = await create(request, 'persons', { name: 'Clover Willow' })
  const cost = { name: 'Club', category_id: food, amount_cents: 2500, person_id: id }
  await editMonth(request, '2031-01', { costs: [{ ...cost, id: 'club' }, { ...cost, id: 'camp', name: 'Camp' }] })
  await editMonth(request, '2031-01', { costs: [{ id: 'camp', skip: true }] })
  await page.goto('/admin?view=people')
  await page.getByRole('button', { name: 'Delete person Clover Willow' }).click()
  const form = page.getByRole('dialog')
  await expect(form.getByRole('listitem')).toHaveText(['Club', 'Camp'])
  await choose(form.getByRole('combobox'), 'Briar Willow')
  await form.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('button', { name: 'Delete & reassign' }).click()
  await expect(page.locator('.person-card')).toHaveCount(2)
  const { costs, skipped } = await getMonth(request, '2031-01')
  expect([costs[0].owner, skipped![0].owner]).toEqual(['Briar Willow', 'Briar Willow'])
})
