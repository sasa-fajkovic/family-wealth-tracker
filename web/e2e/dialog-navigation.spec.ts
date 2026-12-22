import { expect, test } from './household-fixture'

const types = '/admin?month=2026-12&view=categories'

test('household categories show their type and add an item in place', async ({ page }, info) => {
  await page.setViewportSize({ width: 360, height: 760 })
  await page.goto(types)
  await expect(page.getByText('Budget types')).toHaveCount(0)
  await page.getByRole('button', { name: 'Add category', exact: true }).click()
  const dialog = page.getByRole('dialog')
  const category = dialog.getByRole('group', { name: 'Type' })
  await expect(category.getByRole('radio')).toHaveCount(4)
  for (const name of ['Assets', 'Debts', 'Costs', 'Income']) {
    await category.getByRole('radio', { name }).check()
    await expect(category.getByRole('radio', { name })).toBeChecked()
  }
  await dialog.getByLabel('Category name').fill('Example salary')
  await dialog.screenshot({ path: info.outputPath('category.png') })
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

test('budget forms open in place from Household and a new category appears in both', async ({ page }) => {
  await page.goto(types)
  const quickAdd = page.getByRole('button', { name: 'Quick add' })
  const dialog = page.getByRole('dialog')
  for (const [name, title] of [['Income', 'Add income'], ['Pocket', 'New pocket'], ['Move money', 'Move money'], ['Cost', 'Add cost']]) {
    await quickAdd.click()
    await dialog.getByRole('button', { name, exact: true }).click()
    await expect(dialog).toHaveAccessibleName(title)
    await expect(page).toHaveURL(types)
    if (name !== 'Cost') await page.keyboard.press('Escape')
    else {
      await expect(dialog).toContainText('This changes December 2026 and later months that are not filled yet.')
      await dialog.getByLabel('Name', { exact: true }).fill('Music')
      await dialog.getByLabel('Category', { exact: true }).fill('Subscriptions')
      await dialog.getByLabel('Amount (€)', { exact: true }).fill('8')
      await dialog.getByRole('button', { name: 'Save', exact: true }).click()
    }
    await expect(dialog).toHaveCount(0)
    await expect(page).toHaveURL(types)
    await expect(quickAdd).toBeFocused()
  }
  await expect(page.getByRole('heading', { name: 'Subscriptions' })).toBeVisible()
  await page.goto('/budget?month=2026-12')
  await expect(page.locator('.cost-group').getByRole('heading', { name: 'Subscriptions' })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Music (€)', exact: true })).toHaveValue('8,00')
})
