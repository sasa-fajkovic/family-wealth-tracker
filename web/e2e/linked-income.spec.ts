import { choose } from './choose'
import { editMonth, getMonth, monthFromNow, willowHousehold } from './budget-household'
import { expect, test } from './household-fixture'

test('income typed in the plan is the income on the income page', async ({ page, request }) => {
  const { salary, housing } = await willowHousehold(request)
  const month = monthFromNow(0)
  await editMonth(request, month, { costs: [{ name: 'Rent', category_id: housing, amount_cents: 110000 }] })
  await page.goto('/budget?month=' + month)
  await page.getByRole('button', { name: 'Add income', exact: true }).click()
  const form = page.getByRole('dialog', { name: 'Add income' })
  await choose(form.getByRole('combobox', { name: 'Income source' }), 'Lantern Works · Aster Willow')
  await form.getByLabel('Amount (€)', { exact: true }).fill('3000')
  await form.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(form).toBeHidden()

  const views = page.getByRole('navigation', { name: 'Budget views' })
  const total = page.getByText('Period total', { exact: true }).locator('..')
  await views.getByRole('link', { name: 'Income', exact: true }).click()
  await expect(total).toContainText('3.000,00')
  await expect(page.getByRole('button', { name: /^Aster Willow/ })).toContainText('3.000,00')

  await views.getByRole('link', { name: 'Plan', exact: true }).click()
  const left = page.getByTestId('budget-remaining')
  await expect(left).toHaveText('1.900,00 €')
  const salaryAmount = page.getByRole('textbox', { name: 'Lantern Works (€)', exact: true })
  await salaryAmount.fill('3250,50')
  await page.locator('.plan-bar').getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.locator('.bar-status')).toHaveText('Saved')
  await expect(left).toHaveText('2.150,50 €')
  expect((await getMonth(request, month)).totals).toMatchObject({ income_cents: 325050, left_cents: 215050 })

  await editMonth(request, monthFromNow(1), { income: [{ asset_id: salary, amount_cents: 400000 }] })
  await views.getByRole('link', { name: 'Income', exact: true }).click()
  await expect(total).toContainText('3.250,50')
  await page.getByRole('button', { name: 'Show planned' }).click()
  await expect(page.getByRole('slider', { name: 'Monthly income' })).toHaveAttribute('aria-valuemax', '2')
  await expect(total).toContainText('3.250,50')
})
