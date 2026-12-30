import type { Page } from '@playwright/test'
import { addPocket, create, editMonth, getMonth, monthFromNow, openPlan, willowHousehold } from './budget-household'
import { choose } from './choose'
import { expect, test } from './household-fixture'

const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true })
const personOf = (page: Page) => page.getByRole('dialog').getByRole('combobox', { name: 'Person', exact: true })
const save = (page: Page) => page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()

test('a pocket gets a person in its form, which can be taken away again', async ({ page, request }) => {
  const { aster } = await willowHousehold(request)
  await page.goto('/pockets')
  await page.getByRole('button', { name: 'Add pocket' }).first().click()
  await dialog(page, 'New pocket').getByRole('textbox', { name: 'Name', exact: true }).fill('Trips')
  await expect(personOf(page)).toContainText('Shared')
  await choose(personOf(page), 'Aster Willow')
  await save(page)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const trips = page.locator('[data-pocket=trips]')
  await expect(trips.locator('small').first()).toHaveText('Aster Willow · No change this month')
  expect((await getMonth(request, monthFromNow(0))).pockets[0]).toMatchObject({ person_id: aster, owner: 'Aster Willow' })

  await trips.getByRole('link').click()
  await expect(page.locator('.item-head')).toContainText('Pocket · Aster Willow')
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(personOf(page)).toContainText('Aster Willow')
  await choose(personOf(page), 'Shared')
  await save(page)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('.item-head')).not.toContainText('Aster Willow')
  expect((await getMonth(request, monthFromNow(0))).pockets[0]).not.toHaveProperty('person_id')
})

test('the plan tells whose pocket it is, also before the month is filled', async ({ page, request }) => {
  const { briar, food } = await willowHousehold(request)
  const month = monthFromNow(0)
  await addPocket(request, { name: 'Trips', person_id: briar })
  await addPocket(request, { name: 'Repairs' })
  await editMonth(request, month, {
    costs: [{ id: 'groceries', name: 'Groceries', category_id: food, amount_cents: 1000 }],
    pockets: [{ pocket_id: 'trips', amount_cents: 4000 }, { pocket_id: 'repairs', amount_cents: 1000 }],
  })
  const pockets = page.locator('.plan-row[data-line^="pocket:"]')
  await openPlan(page, month)
  await expect(pockets.filter({ hasText: 'Trips' }).locator('small')).toContainText('Briar Willow · ')
  await expect(pockets.filter({ hasText: 'Repairs' }).locator('small')).not.toContainText('Willow')
  await openPlan(page, monthFromNow(1))
  await expect(pockets.filter({ hasText: 'Trips' })).toContainText('Briar Willow')
})

test('the net worth of a person counts the money in their pockets', async ({ page, request }) => {
  const { aster } = await willowHousehold(request)
  const starting = { date: monthFromNow(-1) + '-01', amount_cents: 70000 }
  await addPocket(request, { name: 'Trips', person_id: aster, starting })
  await addPocket(request, { name: 'Repairs', starting: { ...starting, amount_cents: 30000 } })
  await page.goto('/analytics')
  const pockets = page.locator('.rows .group').filter({ hasText: 'Pockets' })
  await expect(pockets.locator('.line')).toContainText('Aster Willow, Everyone')
  await pockets.locator('.line').click()
  await expect(pockets.locator('.item .name')).toHaveText([/Trips.*Aster Willow/, /Repairs.*Everyone/])
  await choose(page.getByRole('combobox', { name: 'Filter by person' }), 'Aster Willow')
  await expect(pockets.locator('.line')).toContainText('700,00')
  await expect(pockets.locator('.item .name')).toHaveText(['Trips'])
  await choose(page.getByRole('combobox', { name: 'Filter by person' }), 'Briar Willow')
  await expect(pockets).toHaveCount(0)
})

test('deleting a person moves their pockets to someone else', async ({ page, request }) => {
  await willowHousehold(request)
  const { id } = await create(request, 'persons', { name: 'Clover Willow' })
  await addPocket(request, { name: 'Trips', person_id: id })
  await page.goto('/admin?view=people')
  await page.getByRole('button', { name: 'Delete person Clover Willow' }).click()
  const form = page.getByRole('dialog')
  await expect(form.getByRole('listitem')).toHaveText(['Trips'])
  await choose(form.getByRole('combobox'), 'Briar Willow')
  await form.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('button', { name: 'Delete & reassign' }).click()
  await expect(page.locator('.person-card')).toHaveCount(2)
  expect((await getMonth(request, monthFromNow(0))).pockets[0].owner).toBe('Briar Willow')
})
