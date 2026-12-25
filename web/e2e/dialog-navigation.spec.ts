import { create, quickAdd } from './budget-household'
import { choose } from './choose'
import { expect, test } from './household-fixture'

const types = '/admin?month=2026-12&view=categories'

test('household categories show their type and add an item in place', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 })
  await page.goto(types)
  await page.getByRole('button', { name: 'Add category', exact: true }).click()
  const dialog = page.getByRole('dialog')
  const category = dialog.getByRole('group', { name: 'Type' })
  await expect(category.getByRole('radio')).toHaveCount(4)
  for (const name of ['Assets', 'Debts', 'Costs', 'Income']) {
    await category.getByRole('radio', { name }).check()
    await expect(category.getByRole('radio', { name })).toBeChecked()
  }
  await dialog.getByLabel('Category name').fill('Example salary')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('link', { name: 'Add item to Example salary' }).click()
  await expect(dialog.getByRole('combobox', { name: 'Category', exact: true })).toContainText('Example salary')
  await expect(dialog).toContainText('Add income source')
  await expect(page).toHaveURL(types)
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page).toHaveURL(types)
  await expect(page.getByRole('link', { name: 'Add item to Example salary' })).toBeFocused()
})

test('budget forms open in place from Household and a cost appears in its category', async ({ page, request }) => {
  await create(request, 'categories', { name: 'Subscriptions', type: 'expense', color: '#825bce', projected_yearly_growth: 0 })
  await page.goto(types)
  const plus = page.getByRole('button', { name: 'Quick add' })
  const dialog = page.getByRole('dialog')
  for (const [name, title] of [['Income', 'Add income'], ['Pocket', 'New pocket'], ['Move money', 'Move money'], ['Cost', 'Add cost']]) {
    await plus.click()
    await dialog.getByRole('button', { name, exact: true }).click()
    await expect(dialog).toHaveAccessibleName(title)
    await expect(page).toHaveURL(types)
    if (name !== 'Cost') await page.keyboard.press('Escape')
    else {
      await expect(dialog).toContainText('This changes December 2026 and later months that are not filled yet.')
      await dialog.getByLabel('Name', { exact: true }).fill('Music')
      await choose(dialog.getByRole('combobox', { name: 'Category', exact: true }), 'Subscriptions')
      await dialog.getByLabel('Amount (€)', { exact: true }).fill('8')
      await dialog.getByRole('button', { name: 'Save', exact: true }).click()
    }
    await expect(dialog).toHaveCount(0)
    await expect(page).toHaveURL(types)
    await expect(plus).toBeFocused()
  }
  await expect(page.getByRole('heading', { name: 'Subscriptions' })).toBeVisible()
  await page.goto('/budget?month=2026-12')
  await page.locator('.cost-group').getByRole('button', { name: /^Subscriptions/ }).click()
  await expect(page.getByRole('textbox', { name: 'Music (€)', exact: true })).toHaveValue('8,00')
})

test('forms only offer categories that were added before', async ({ page, request }) => {
  const person = await create(request, 'persons', { name: 'Aster Willow' })
  const forms = async (check: () => Promise<void>) => {
    for (const name of ['Cost', 'Income', 'Asset', 'Debt', 'Income source']) {
      await page.goto('/')
      await quickAdd(page, name)
      await check()
    }
  }
  const dialog = page.getByRole('dialog')
  const category = dialog.getByRole('combobox', { name: 'Category', exact: true })
  const hint = dialog.getByText('Add a category in Household → Categories first.')
  await forms(async () => {
    await expect(hint).toBeVisible()
    await category.click()
    await expect(page.getByRole('option')).toHaveText(['No available options'])
  })
  const add = (type: string, name: string) => create(request, 'categories', { name, type, color: '#825bce', projected_yearly_growth: 0 })
  const savings = await add('asset', 'Savings')
  for (const [type, name] of [['liability', 'Loans'], ['expense', 'Food'], ['cash-inflow', 'Wages']]) await add(type, name)
  await forms(async () => {
    await expect(category).toBeVisible()
    await expect(hint).toHaveCount(0)
    expect(await category.evaluate(node => node.tagName)).not.toBe('INPUT')
    await expect(dialog.getByRole('button', { name: /new category/i })).toHaveCount(0)
  })
  await create(request, 'assets', { name: 'Index fund', category_id: savings.id, person_id: person.id, projected_yearly_growth: null })
  await page.goto(types)
  await page.getByRole('button', { name: 'Delete category Savings' }).click()
  await expect(dialog).toContainText('Add a category in Household → Categories first.')
})
