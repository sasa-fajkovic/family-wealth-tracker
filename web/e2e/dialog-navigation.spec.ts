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

for (const [view, title, button, name] of [['categories', 'Add your first category', 'Add category', 'Category name'], ['people', 'Add your first person', 'Add person', 'Name']]) {
  test(`an empty ${view} page offers the first one in the middle`, async ({ page }) => {
    await page.goto('/admin?view=' + view)
    const add = page.getByRole('button', { name: button, exact: true })
    await expect(page.getByRole('heading', { name: title })).toBeVisible()
    await expect(add).toHaveCount(1)
    await expect(page.getByRole('searchbox')).toHaveCount(0)
    await page.locator('.inventory-empty').getByRole('button', { name: button, exact: true }).click()
    const dialog = page.getByRole('dialog', { name: button })
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(add).toBeFocused()
    await add.click()
    await dialog.getByLabel(name, { exact: true }).fill('Example')
    await dialog.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByRole('article')).toContainText('Example')
    await expect(page.getByRole('heading', { name: title })).toHaveCount(0)
    await expect(page.locator('.house-title').getByRole('button', { name: button, exact: true })).toBeVisible()
  })
}

test('categories and pockets offer the same round colors, and only assets show a yearly rate', async ({ page, request }) => {
  await page.goto(types)
  await page.getByRole('button', { name: 'Add category', exact: true }).click()
  const form = page.getByRole('dialog', { name: 'Add category' })
  const colors = form.getByRole('group', { name: 'Color', exact: true })
  const offered = ['Red', 'Orange', 'Yellow', 'Lime', 'Teal', 'Blue', 'Indigo', 'Pink']
  const names = (group: typeof colors) => group.locator('.color-swatches button').evaluateAll(buttons => buttons.map(button => button.getAttribute('aria-label')))
  expect(await names(colors)).toEqual(offered)
  await expect(colors.locator('[aria-pressed=true]')).toHaveCount(1)
  await form.getByLabel('Category name').fill('Boats')
  await colors.getByRole('button', { name: 'Teal' }).click()
  await expect(form.locator('.house-glyph')).toHaveAttribute('style', /#14b8a6/)
  await colors.getByRole('textbox', { name: 'Custom color', exact: true }).click()
  await page.locator('.p-colorpicker-color-background').click({ position: { x: 100, y: 100 } })
  await expect(colors.getByRole('textbox', { name: /^Custom color #[0-9a-f]{6}$/ })).toBeVisible()
  await expect(colors.locator('[aria-pressed=true]')).toHaveCount(0)
  for (const shape of await colors.locator('button, input').all()) {
    const { width, height } = (await shape.boundingBox())!
    expect(Math.abs(width - height)).toBeLessThan(1)
    await expect(shape).toHaveCSS('border-radius', '50%')
  }
  await page.keyboard.press('Escape')
  await expect(page.locator('.p-colorpicker-panel')).toHaveCount(0)
  await expect(form.getByLabel('Category name')).toHaveValue('Boats')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(form).toHaveCount(0)
  const [saved] = await (await request.get('/api/v1/categories')).json()
  expect(saved.color).toMatch(/^#[0-9a-f]{6}$/)
  expect(saved.color).not.toBe('#14b8a6')

  await create(request, 'categories', { name: 'Loans', type: 'liability', color: '#c0365a', projected_yearly_growth: 0 })
  await page.goto(types)
  const line = (name: string) => page.getByRole('article').filter({ hasText: name }).locator('header p')
  await expect(line('Boats')).toHaveText('Assets · 0% annual projection')
  await expect(line('Loans')).toHaveText('Debts')

  await page.goto('/pockets')
  await page.getByRole('button', { name: 'New pocket' }).click()
  await page.getByRole('button', { name: 'Change item icon, Automatic' }).click()
  expect(await names(page.getByRole('group', { name: 'Icon color' }))).toEqual(offered)
})

test('assets and debts share one page, each in a group of its own', async ({ page, request }) => {
  const owner = await create(request, 'persons', { name: 'Alex' })
  const things = await create(request, 'categories', { name: 'Vehicles', type: 'asset', color: '#0b8f8f', projected_yearly_growth: 0 })
  const loans = await create(request, 'categories', { name: 'Loans', type: 'liability', color: '#c0365a', projected_yearly_growth: 0 })
  const dialog = page.getByRole('dialog')
  const add = (name: string) => page.locator('.inventory-empty').getByRole('button', { name, exact: true })
  await page.goto('/admin?view=assets')
  await expect(page.getByRole('heading', { name: 'Add your first asset or debt' })).toBeVisible()
  await add('Add debt').click()
  await expect(dialog).toHaveAccessibleName('Add debt')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(add('Add debt')).toBeFocused()
  await add('Add asset').click()
  await expect(dialog).toHaveAccessibleName('Add asset')
  await dialog.getByRole('button', { name: 'Cancel' }).click()

  const item = (name: string, category_id: string) => create(request, 'assets', { name, category_id, person_id: owner.id, projected_yearly_growth: null })
  const [car, loan, paid] = [await item('Blue car', things.id), await item('Car loan', loans.id), await item('Paid loan', loans.id)]
  const month = new Date().toISOString().slice(0, 7)
  await create(request, 'data-points/batch', { items: [{ asset_id: car.id, year_month: month, value: 12000 }, { asset_id: loan.id, year_month: month, value: -7000 }, { asset_id: paid.id, year_month: '2020-01', value: 0 }] })
  await expect(await request.patch('/api/v1/assets/' + paid.id, { data: { closed_at: '2020-01' } })).toBeOK()
  await page.reload()
  const group = (name: string) => page.getByRole('region', { name, exact: true }).getByRole('article')
  await expect(page.locator('.inventory-heading')).toHaveText([/^\s*Assets\s*1$/, /^\s*Debts\s*1$/, /^\s*Closed debts\s*1$/])
  await expect(group('Assets')).toHaveText(/Blue car.*12.000,00\s€/s)
  await expect(group('Debts')).toHaveText(/Car loan.*[^−]7.000,00\s€/s)
  await expect(group('Closed debts')).toContainText('Paid loan')
  await expect(page.locator('.house-manage [aria-current=page] b')).toHaveText('2')
  await choose(page.getByRole('combobox', { name: 'Filter by category' }), 'Loans')
  await expect(page.getByRole('article')).toHaveCount(2)
  await expect(group('Assets')).toHaveCount(0)
  await page.getByRole('button', { name: 'Edit debt Car loan' }).click()
  await expect(dialog).toHaveAccessibleName('Edit debt')
})
