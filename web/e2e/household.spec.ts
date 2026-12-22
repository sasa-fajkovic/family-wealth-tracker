import { expect, test, type APIRequestContext } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import type { BudgetMonth, BudgetState } from '../src/types/budget'

async function create(request: APIRequestContext, path: string, data: unknown) {
  const response = await request.post('/api/v1/' + path, { data })
  expect(response.ok()).toBe(true)
  return response.json()
}

async function readPlan(request: APIRequestContext): Promise<BudgetState> {
  const response = await request.get('/api/v1/budget')
  expect(response.ok()).toBe(true)
  return response.json()
}

async function setOneOffs(request: APIRequestContext, items: BudgetState['budget']['one_offs']) {
  const state = await readPlan(request)
  const ids = new Set(items.map(item => item.id))
  state.budget.one_offs = state.budget.one_offs.filter(item => !ids.has(item.id)).concat(items)
  expect((await request.put('/api/v1/budget', { data: state })).ok()).toBe(true)
  return readPlan(request)
}

test.describe('Willow', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/?month=2027-01')
    await expect(page.locator('html')).toHaveAttribute('data-family', 'willow')
  })

  test('dark mode carries through navigation, controls and reloads', async ({ page }) => {
    const body = page.locator('body')
    const add = page.getByRole('button', { name: 'Quick add' })
    const initial = await body.evaluate(el => getComputedStyle(el).backgroundColor)
    await page.getByRole('button', { name: 'Switch to dark mode' }).click()
    await expect(body).toHaveCSS('background-color', 'rgb(21, 22, 26)')
    await expect(page.locator('.family-panel.overview')).toHaveCSS('background-color', 'rgb(33, 35, 41)')
    await expect(add).toHaveCSS('background-color', 'rgb(172, 195, 255)')
    await add.hover()
    await expect(add).toHaveCSS('background-color', 'rgb(202, 217, 255)')
    await page.goto('/admin?view=assets&add=1')
    const dialog = page.getByRole('dialog')
    await expect(dialog).toHaveCSS('background-color', 'rgb(33, 35, 41)')
    await dialog.getByText('Notes, dates and settings').click()
    await dialog.getByText('Advanced', { exact: true }).click()
    await expect(dialog.getByRole('radio').first()).toHaveCSS('accent-color', 'rgb(172, 195, 255)')
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await page.reload()
    await expect(body).toHaveCSS('background-color', 'rgb(21, 22, 26)')
    await page.getByRole('button', { name: 'Switch to light mode' }).click()
    await expect(body).toHaveCSS('background-color', initial)
  })

  test('a category and recurring cost carry forward with a one-month exception', async ({ page, request }) => {
    const id = Date.now()
    const name = 'Streaming ' + id
    const category = 'Entertainment ' + id
    const dialog = page.getByRole('dialog')
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const amount = page.getByLabel(name + ' (€)', { exact: true })
    const read = async (month: string) => {
      const response = await request.get('/api/v1/budget/months/' + month)
      expect(response.ok()).toBe(true)
      return ((await response.json()) as BudgetMonth).occurrences.find(row => row.label === name)?.amount_cents
    }

    await page.getByRole('link', { name: 'Open budget' }).click()
    await button('Add category').click()
    await dialog.getByLabel('Category name').fill(category)
    await button('Create category').click()
    await button('Add expense to ' + category).click()
    await expect(dialog.getByLabel('Category', { exact: true })).toHaveValue(category)
    await expect(dialog.getByLabel('Starts in')).toHaveValue('2027-01')
    await dialog.getByLabel('Name', { exact: true }).fill(name)
    await dialog.getByLabel('Amount (€)').fill('17')
    await button('Save').click()
    await expect(dialog).toHaveCount(0)
    await amount.fill('')
    await amount.press('Escape')
    await expect(amount).not.toBeFocused()
    await expect(amount).toHaveValue('17,00')
    await expect(button('Save changes')).toHaveCount(0)
    await amount.fill('917')
    await amount.press('Enter')
    await expect(button('Save changes')).toBeEnabled()
    await page.keyboard.press('Control+s')
    await expect(button('Save changes')).toHaveCount(0)
    await button('Next month').click()
    await expect(button('Budget month: February 2027')).toBeVisible()
    await expect(page.locator('.month-body')).toHaveAttribute('aria-busy', 'false')
    await page.getByLabel('Find an item or category').fill(name)
    await expect(amount).toHaveValue('917,00')
    await amount.fill('19,90')
    await page.getByText('This month only', { exact: true }).first().click()
    await button('Save changes').click()
    await expect(button('Save changes')).toHaveCount(0)
    await button('Edit ' + name).click()
    await expect(dialog.getByLabel('Applies to')).toHaveText('This month only')
    await button('Cancel').click()
    expect(await Promise.all(['2027-01', '2027-02', '2027-03'].map(read))).toEqual([91700, 1990, 91700])
    await button('More options for ' + category).click()
    await page.getByRole('menuitem', { name: 'Remove item' }).click()
    await button('Delete recurring rule').click()
    await button('Delete permanently').click()
    await page.getByRole('button', { name: 'Confirm deletion', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    expect(await read('2027-01')).toBeUndefined()
  })

  test('add an item with a new owner and category, then correct its balance on mobile', async ({ page, request }) => {
    const id = Date.now()
    const item = 'Wallet ' + id
    const person = 'Rowan ' + id
    await create(request, 'persons', { name: person })
    await page.reload()
    const category = 'Cash ' + id
    const dialog = page.getByRole('dialog')
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await page.setViewportSize({ width: 375, height: 812 })
    await page.getByRole('link', { name: 'Manage', exact: true }).click()
    await expect(button('Balance month: January 2027')).toBeVisible()
    await button('Quick add').click()
    await dialog.getByRole('button', { name: 'Asset', exact: true }).click()
    await page.locator('#asset-name').fill(item)
    for (const [type, name] of [['category', category]]) {
      await button('New ' + type).click()
      await page.getByLabel('New ' + type + ' name').fill(name)
      await button('Create ' + type).click()
      await expect(dialog.getByText(name, { exact: true })).toBeVisible()
    }
    await expect(button('New person')).toHaveCount(0)
    await page.getByRole('combobox', { name: 'Person' }).click()
    await page.getByRole('option', { name: person, exact: true }).click()
    await page.getByPlaceholder('0,00', { exact: true }).fill('523,45')
    await button('Save').click()
    const amount = button('Update amount for ' + item)
    await expect(amount).toContainText('523,45')
    await amount.click()
    await expect(dialog).toContainText('January 2027')
    await page.locator('#item-balance').fill('119.09')
    await button('Save').click()
    await expect(amount).toContainText('119,09')
    await page.reload()
    await expect(amount).toContainText('119,09')
    await page.locator('.house-manage').getByText('People', { exact: true }).click()
    await expect(page.locator('.member-card:visible').filter({ hasText: person })).toContainText(item)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  })

  test('a phone previews a single household file, identifies a rename and cancels without changes', async ({ page, request }) => {
    await page.setViewportSize({ width: 360, height: 740 })
    await page.goto('/admin?view=account')
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download backup' }).click(),
    ])
    const raw = await readFile(await download.path(), 'utf8')
    const archive = JSON.parse(raw)
    expect(archive.format).toBe('wealthtrack-household')
    const original = archive.database.persons[0].name
    archive.database.persons[0].name = original + ' edited'
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: 'Restore', exact: true }).click(),
    ])
    await chooser.setFiles({ name: 'household.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(archive)) })
    const preview = page.getByRole('dialog', { name: 'Review backup' })
    await expect(preview.getByRole('row', { name: /People.*1 edited/ })).toBeVisible()
    await expect(preview.getByRole('button', { name: 'Restore household' })).toBeEnabled()
    await preview.getByRole('button', { name: 'Cancel' }).click()
    await expect(preview).toBeHidden()
    const saved = await (await request.get('/api/v1/export/household')).json()
    expect(saved.database.persons[0].name).toBe(original)
    expect(saved.data_points).toEqual(archive.data_points)
  })

  test('Escape leaves a budget amount and restores only that edit in Cards and Quick edit', async ({ page, request }) => {
    const state = await readPlan(request)
    const pockets = state.budget.pockets ??= []
    for (const id of ['holiday', 'repairs']) {
      pockets.push({ id, name: id, targets: [{ month: '2088-01', amount_cents: 30000 }],
        overrides: [], archives: [{ from: '2088-02' }], movements: [] })
    }
    expect((await request.put('/api/v1/budget', { data: state })).ok()).toBe(true)
    const saved = await readPlan(request)
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const holiday = page.getByLabel('holiday (€)', { exact: true })
    const repairs = page.getByLabel('repairs (€)', { exact: true })
    await page.goto('/budget?month=2088-01')
    await expect(holiday).toHaveValue('300,00')
    await holiday.fill('asas')
    await expect(holiday).toHaveValue('300,00')
    await holiday.fill('300,001')
    await expect(holiday).toHaveAttribute('aria-invalid', 'true')
    await holiday.press('Escape')
    await expect(holiday).not.toBeFocused()
    await expect(holiday).toHaveValue('300,00')
    await expect(holiday).toHaveAttribute('aria-invalid', 'false')
    await expect(button('Save changes')).toHaveCount(0)
    await expect(button('New pocket')).toBeEnabled()
    await holiday.fill('251,75')
    await button('This month only').click()
    await repairs.fill('900')
    await repairs.press('Escape')
    await expect(repairs).not.toBeFocused()
    await expect(repairs).toHaveValue('300,00')
    await expect(holiday).toHaveValue('251,75')
    await button('Quick edit').click()
    await holiday.fill('0')
    await holiday.press('Escape')
    await expect(holiday).not.toBeFocused()
    await expect(holiday).toHaveValue('251,75')
    await expect(button('This month only')).toHaveAttribute('aria-pressed', 'true')
    await expect(button('Save changes')).toBeEnabled()
    expect(await readPlan(request)).toEqual(saved)
    await button('Discard').click()
  })

  test('Quick edit compares December, shares drafts with Cards and saves only the chosen month', async ({ page, request }) => {
    const id = 'quick-meal'
    const name = 'School meals'
    const state = await readPlan(request)
    const costs = { label: name, category: 'School', bucket: 'fixed' as const }
    state.budget.rules = state.budget.rules.filter(rule => rule.id !== id)
    state.budget.rules.push({
      id, frequency: 'monthly', exceptions: [], end_from: '2021-03',
      revisions: [
        { ...costs, label: 'Lunch', amount_cents: 1700, effective_from: '2020-12' },
        { ...costs, amount_cents: 1900, effective_from: '2021-01' },
      ],
    })
    expect((await request.put('/api/v1/budget', { data: state })).ok()).toBe(true)
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const amount = page.getByLabel(name + ' (€)', { exact: true })
    const find = page.getByLabel('Find an item or category')
    await page.goto('/budget?month=2021-01')
    await button('Quick edit').click()
    await expect(amount).toHaveValue('19,00')
    await amount.fill('200')
    await button('Undo amount for ' + name).click()
    await expect(amount).toHaveValue('19,00')
    await button('Reuse Dec 2020 amount for ' + name).click()
    await expect(button('This month only')).toHaveAttribute('aria-pressed', 'true')
    await find.fill(name)
    await button('Cards').click()
    await expect(amount).toHaveValue('17.00')
    await button('Quick edit').click()
    await expect(amount).toHaveValue('17.00')
    await button('Save changes').click()
    await expect(button('Save changes')).toHaveCount(0)
    await expect(amount).toHaveValue('17,00')
    await amount.fill('20')
    await expect(button('This month only')).toHaveAttribute('aria-pressed', 'true')
    await button('Discard').click()
    await button('Next month').click()
    await expect(amount).toHaveValue('19,00')
    await expect(button('Reuse Jan 2021 amount for ' + name)).toBeEnabled()
  })

  test('the calendar switches to full names, opens the selected day and offers an earlier plan across gaps', async ({ page, request }) => {
    const saved = await setOneOffs(request, Array.from({ length: 8 }, (_, n) => ({
      id: 'cinema-' + n, label: 'Household subscription for family weekends ' + n, category: 'Cinema',
      bucket: 'flexible', amount_cents: 500, timing: { month: '2017-01', due: { day: 1, confidence: 'known' } },
    })))
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto('/calendar?month=2017-01')
    const agenda = page.getByRole('button', { name: 'Agenda view' })
    await agenda.click()
    const items = page.getByRole('button', { name: /Household subscription for family weekends/ })
    await expect(items).toHaveCount(8)
    expect(await items.first().evaluate(item => item.scrollWidth <= item.clientWidth)).toBe(true)
    await agenda.click()
    await page.setViewportSize({ width: 375, height: 760 })
    await page.getByRole('button', { name: 'Show 8 payments on Sun 1 Jan' }).click()
    await expect(items).toHaveCount(8)
    await page.getByRole('button', { name: 'Add payment on Wed 4 Jan' }).click()
    await expect(page.getByLabel('Day', { exact: true })).toHaveValue('4')
    await page.keyboard.press('Escape')
    await page.goto('/calendar?month=2017-03')
    await page.getByRole('button', { name: 'Copy from Jan 2017' }).click()
    await expect(page).toHaveURL('/calendar?month=2017-03')
    const dialog = page.getByRole('dialog', { name: 'Copy into March 2017' })
    await expect(dialog.getByRole('button', { name: 'Jan 2017' })).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    expect(await readPlan(request)).toEqual(saved)
  })

  test('income can use several balances and discards results for a month that is no longer selected', async ({ page, request }) => {
    const id = Date.now()
    const person = await create(request, 'persons', { name: 'Jo ' + id })
    const category = await create(request, 'categories', {
      name: 'Pay ' + id, type: 'cash-inflow', color: '#3475ed', projected_yearly_growth: 0,
    })
    const income = { category_id: category.id, person_id: person.id, projected_yearly_growth: null }
    const job = await create(request, 'assets', { ...income, name: 'Job ' + id })
    const bonus = await create(request, 'assets', { ...income, name: 'Bonus ' + id })
    await create(request, 'data-points/batch', { items: [
      { asset_id: job.id, year_month: '2030-10', value: 1329.92 },
      { asset_id: bonus.id, year_month: '2030-10', value: 240.08 },
    ] })
    const dialog = page.getByRole('dialog')
    const month = dialog.getByLabel('Starts in')
    const amount = dialog.getByLabel('Amount (€)', { exact: true })
    const toggle = dialog.getByRole('button', { name: 'Use income from Balances' })
    const original = await readPlan(request)
    let release!: () => void
    const pending = new Promise<void>(resolve => { release = resolve })
    await page.route('**/data-points/months/2030-10', async route => {
      await pending
      await route.continue()
    }, { times: 1 })
    await page.setViewportSize({ width: 360, height: 740 })
    await page.goto('/budget?month=2030-10&add=income')
    await dialog.getByLabel('Name', { exact: true }).fill('October income')
    const delayed = page.waitForRequest('**/data-points/months/2030-10')
    await toggle.click()
    await delayed
    await month.fill('2030-11')
    await month.blur()
    await expect(dialog).toContainText('No income entered in Balances for November 2030')
    const returned = page.waitForResponse('**/data-points/months/2030-10')
    release()
    await (await returned).finished()
    await expect(dialog).toContainText('No income entered in Balances for November 2030')
    await month.fill('2030-10')
    await month.blur()
    await dialog.getByRole('checkbox', { name: new RegExp(job.name) }).check()
    await dialog.getByRole('checkbox', { name: new RegExp(bonus.name) }).check()
    await dialog.getByRole('button', { name: /Use 1.570,00/ }).click()
    await expect(amount).toHaveValue('1570.00')
    await expect(dialog.getByLabel('Name', { exact: true })).toHaveValue('October income')
    await expect(dialog.getByLabel('Category', { exact: true })).toHaveValue(category.name)
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog).toHaveCount(0)
    expect(await readPlan(request)).toEqual(original)
  })

  test('moving to Category while the cost editor opens keeps typing in Category', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 })
    await page.addStyleTag({ content: '.wt-sheet.p-dialog-enter-active { transition: opacity 1s linear !important; }' })
    await page.getByRole('button', { name: 'Quick add' }).click()
    await page.getByRole('dialog', { name: 'Quick add' }).getByRole('button', { name: 'Expense', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Add expense' })
    const name = dialog.getByLabel('Name', { exact: true })
    const category = dialog.getByLabel('Category', { exact: true })
    await expect(name).toBeFocused()
    await name.fill('Lunch')
    await category.focus()
    await expect(dialog).not.toHaveClass(/p-dialog-enter-active/)
    await page.keyboard.type('School')
    await expect(category).toHaveValue('School')
    await expect(name).toHaveValue('Lunch')
  })

  test('on a phone a household can set both the payment day and the last month while adding a cost', async ({ page, request }) => {
    await page.setViewportSize({ width: 320, height: 640 })
    const name = 'School meals ' + Date.now()
    const category = await create(request, 'categories', {
      name: 'School fees ' + Date.now(), type: 'expense', projected_yearly_growth: 0, color: '#255981',
    })
    await create(request, 'expenses', { name: 'After-school care', category_id: category.id })
    const dialog = page.getByRole('dialog')
    const action = (name: string) => dialog.getByRole('button', { name, exact: true })
    await page.goto('/budget?month=2031-09&add=cost')
    await action('Link a household item').click()
    await dialog.getByLabel('Household expense').click()
    await expect(page.getByRole('option', { name: /After-school care/ }).first()).toBeVisible()
    await page.keyboard.press('Escape')
    await action('Link a household item').click()
    await expect(action('Set end month')).toBeInViewport({ ratio: 1 })
    await expect(action('Save')).toBeInViewport({ ratio: 1 })
    await dialog.getByLabel('Name', { exact: true }).fill(name)
    await dialog.getByLabel('Amount (€)').fill('17')
    await dialog.getByLabel('Category', { exact: true }).fill('School')
    await dialog.getByLabel('Category', { exact: true }).press('Tab')
    await action('Set end month').click()
    await expect(dialog.getByLabel('Stop from')).toBeFocused()
    await dialog.getByLabel('Stop from').fill('2031-12')
    await expect(dialog).toContainText('through November 2031')
    await action('Add a payment day').click()
    await dialog.getByLabel('Day', { exact: true }).fill('15')
    await action('Save').click()
    await expect(dialog).toHaveCount(0)
    const rule = (await readPlan(request)).budget.rules.find(item => item.revisions[0].label === name)
    expect(rule).toMatchObject({
      frequency: 'monthly', end_from: '2031-12',
      revisions: [{ effective_from: '2031-09', amount_cents: 1700, due: { day: 15 } }],
    })
  })

  test('weekly costs, rule end month and explicit copying preserve earlier budgets', async ({ page, request }) => {
    const name = 'Piano ' + Date.now()
    const category = 'Weekly ' + Date.now()
    const dialog = page.getByRole('dialog')
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const month = async (value: string): Promise<BudgetMonth> => {
      const response = await request.get('/api/v1/budget/months/' + value)
      expect(response.ok()).toBe(true)
      return response.json()
    }
    const count = async (value: string) => (await month(value)).occurrences.filter(row => row.label === name).length
    await page.goto('/budget?month=2027-01')
    const months = page.getByRole('navigation', { name: 'Budget months' }).getByRole('button')
    await expect(months).toHaveCount(7)
    await expect(months.nth(0)).toHaveAttribute('aria-label', 'October 2026')
    await expect(months.nth(3)).toHaveAttribute('aria-current', 'date')
    await button('Add category').click()
    await dialog.getByLabel('Category name').fill(category)
    await button('Create category').click()
    await button('Add expense to ' + category).click()
    await dialog.getByLabel('Name', { exact: true }).fill(name)
    await dialog.getByLabel('Amount (€)').fill('35')
    await dialog.getByLabel('Frequency').click()
    await page.getByRole('option', { name: 'Weekly' }).click()
    await expect(dialog.getByLabel('First payment')).toHaveValue('2027-01-01')
    await expect(dialog.locator('.weekly-preview')).toContainText('5 payments')
    await button('Save').click()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByLabel(name + ' per week (€)', { exact: true })).toHaveValue('35,00')
    expect(await count('2027-01')).toBe(5)
    await button('Edit ' + name).click()
    await expect(dialog).toBeVisible()
    await page.mouse.click(15, 100)
    await expect(dialog).toHaveCount(0)
    await button('Edit ' + name).click()
    await button('End rule').click()
    await dialog.getByLabel('Stop from').fill('2027-03')
    await expect(dialog).toContainText('through February 2027.')
    await button('Save').click()
    await page.getByRole('button', { name: 'Confirm end', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    expect(await count('2027-02')).toBe(4)
    expect(await count('2027-03')).toBe(0)
    await setOneOffs(request, [{
      id: 'excluded-cost', label: 'Movie tickets', category: 'Leisure', bucket: 'flexible',
      amount_cents: 1600, timing: { month: '2027-02' },
    }])
    const previous = await month('2027-02')
    const next = await month('2027-04')
    await months.nth(5).click()
    await expect(months.nth(3)).toHaveAttribute('aria-label', 'March 2027')
    await button('Copy from month').click()
    const source = dialog.getByRole('group', { name: 'Copy from' })
    await expect(source.locator('button')).toHaveText(['Earlier', 'Dec 2026', 'Jan 2027', 'Feb 2027'])
    await expect(source.getByRole('button', { name: 'Feb 2027' })).toHaveAttribute('aria-pressed', 'true')
    await button('Choose source month').click()
    const picker = page.getByRole('dialog', { name: 'Choose source month' })
    await expect(picker.getByRole('button', { name: 'March 2027' })).toBeDisabled()
    await picker.getByRole('button', { name: 'February 2027' }).click()
    await expect(picker).toHaveCount(0)
    await expect(dialog.getByRole('table')).toBeVisible()
    const allItems = dialog.getByRole('checkbox', { name: 'All items', exact: true })
    await allItems.uncheck()
    await expect(button('Copy budget')).toBeDisabled()
    await dialog.getByRole('checkbox', { name: category, exact: true }).check()
    await expect(allItems).toHaveJSProperty('indeterminate', true)
    await expect(dialog.getByRole('checkbox', { name: 'Leisure', exact: true })).not.toBeChecked()
    await button(category + ' items').click()
    const item = dialog.getByRole('checkbox', { name, exact: true })
    await expect(item).toBeChecked()
    await item.uncheck()
    await expect(button('Copy budget')).toBeDisabled()
    await item.check()
    const carry = dialog.getByRole('checkbox', { name: /Carry recurring items/ })
    const final = page.locator('.danger-confirm')
    const before = await readPlan(request)
    await carry.check()
    await button('Copy budget').click()
    await expect(final).toContainText('later months')
    await final.getByRole('button', { name: 'Cancel' }).click()
    expect(await readPlan(request)).toEqual(before)
    await carry.uncheck()
    await button('Copy budget').click()
    await expect(dialog).toHaveCount(0)
    expect(await count('2027-03')).toBe(4)
    expect((await month('2027-03')).occurrences).toHaveLength(4)
    expect((await month('2027-03')).pockets).toHaveLength(0)
    expect(await month('2027-04')).toEqual(next)
    const copied = await readPlan(request)
    await button('Copy from month').click()
    await button('Copy budget').click()
    await expect(final).toContainText('Other months stay unchanged')
    await final.getByRole('button', { name: 'Cancel' }).click()
    await carry.check()
    await button('Copy budget').click()
    await expect(final).toContainText('later months')
    await expect(final).toContainText('replaces the entire March 2027 budget')
    await final.getByRole('button', { name: 'Cancel' }).click()
    await button('Cancel').click()
    await expect(dialog).toHaveCount(0)
    expect(await readPlan(request)).toEqual(copied)
    await page.locator('.plan-month-buttons').getByRole('button', { name: 'Clear month' }).click()
    await dialog.getByRole('button', { name: 'Clear month' }).click()
    await page.getByRole('button', { name: 'Confirm clearing', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(button('Clear month')).toBeDisabled()
    expect(await month('2027-03')).toMatchObject({ occurrences: [], pockets: [], unallocated_cents: 0 })
    expect(await month('2027-02')).toEqual(previous)
    expect(await month('2027-04')).toEqual(next)
  })

  test('debts are editable through their closing month and grouped separately after it', async ({ page, request }) => {
    const id = Date.now()
    const owner = await create(request, 'persons', { name: 'Jo ' + id })
    const category = await create(request, 'categories', {
      name: 'Loans ' + id, type: 'liability', color: '#3475ed', projected_yearly_growth: 0,
    })
    const loan = { name: 'Car ' + id, category_id: category.id, person_id: owner.id, projected_yearly_growth: null }
    const car = await create(request, 'assets', loan)
    const closed = { ...loan, name: 'Bike ' + id }
    const bike = await create(request, 'assets', closed)
    await create(request, 'data-points/batch', { items: [
      { asset_id: car.id, year_month: '2026-11', value: -600 },
      { asset_id: car.id, year_month: '2026-12', value: -1402841.31 },
      { asset_id: bike.id, year_month: '2026-11', value: -50 },
      { asset_id: bike.id, year_month: '2026-12', value: 0 },
    ] })
    const result = await request.put('/api/v1/assets/' + bike.id, { data: { ...closed, closed_at: '2026-12' } })
    expect(result.ok()).toBe(true)
    await page.goto('/admin?view=debts&month=2027-01')
    const active = page.getByRole('region', { name: 'Active debts' })
    const archived = page.getByRole('region', { name: 'Closed debts' })
    const amount = 'Update amount for ' + closed.name
    const carCard = active.getByRole('article').filter({ hasText: loan.name })
    await expect(carCard.locator('.inventory-status')).toHaveText('Active')
    const value = carCard.locator('.inventory-value b')
    await expect(value).toContainText('1.402.841,31')
    for (const width of [320, 1536]) {
      await page.setViewportSize({ width, height: 768 })
      expect(await value.evaluate(el => el.offsetHeight <= Math.ceil(parseFloat(getComputedStyle(el).lineHeight)))).toBe(true)
    }
    await expect(carCard.locator('.house-spark')).toHaveCSS('color', 'rgb(52, 117, 237)')
    await expect(archived.getByRole('button', { name: amount })).toBeDisabled()
    await expect(active).not.toContainText(closed.name)
    await page.getByRole('button', { name: 'Previous month', exact: true }).click()
    await expect(active.getByRole('button', { name: amount })).toBeEnabled()
    await expect(active).toContainText('Closes after')
    await expect(archived.getByRole('button', { name: amount })).toHaveCount(0)
  })

  test('Insights uses the latest balance and sums income over the period in every grouping', async ({ page, request }) => {
    const id = Date.now()
    const person = 'Sam ' + id
    const owner = await create(request, 'persons', { name: person })
    const summary = await request.get('/api/v1/summary?range=1y')
    expect(summary.ok()).toBe(true)
    const months = ((await summary.json()).months as string[]).slice(-2)
    const examples = [
      { type: 'asset', tab: 'Assets', category: 'Savings ' + id, item: 'Reserve ' + id, total: '420,25' },
      { type: 'cash-inflow', tab: 'Income', category: 'Pay ' + id, item: 'Studio ' + id, total: '520,75' },
    ]
    for (const { type, category, item } of examples) {
      const group = await create(request, 'categories', { name: category, type, color: '#07846c', projected_yearly_growth: 0 })
      const asset = await create(request, 'assets', {
        name: item, category_id: group.id, person_id: owner.id, projected_yearly_growth: null,
      })
      await create(request, 'data-points/batch', { items: [
        { asset_id: asset.id, year_month: months[0], value: 100.50 },
        { asset_id: asset.id, year_month: months[1], value: 420.25 },
      ] })
    }
    await page.goto('/analytics')
    await page.getByRole('combobox', { name: 'Filter by person' }).click()
    await page.getByRole('option', { name: person, exact: true }).click()
    await page.getByRole('button', { name: 'Explain monthly change' }).press('Enter')
    const changes = page.getByRole('region', { name: 'What changed' })
    const more = changes.getByRole('button', { name: /Show all/ })
    if (await more.isVisible()) await more.click()
    const reserve = changes.locator('details').filter({ hasText: examples[0].category })
    await expect(reserve.locator('summary')).toContainText('+319,75')
    await reserve.locator('summary').press('Enter')
    await expect(reserve.getByRole('link')).toContainText(examples[0].item)
    await expect(changes).not.toContainText(examples[1].item)
    await page.getByRole('button', { name: 'Show net worth trend' }).click()
    await expect(page.getByLabel('Net worth trend chart')).toBeVisible()
    await page.getByText('Explore more', { exact: true }).click()
    const comparison = page.getByTestId('analytics-explore-grid')
    const controls = comparison.getByRole('group', { name: 'Compare finances' })
    await expect(comparison.locator('.wt-chart-card')).toHaveCount(1)
    await expect(comparison).toContainText(examples[0].category)
    await expect(comparison).not.toContainText(examples[1].category)
    await controls.getByRole('button', { name: 'Income', exact: true }).click()
    await expect(comparison.locator('canvas')).toHaveCount(1)
    await comparison.locator('summary').click()
    await expect(comparison.locator('tbody tr').last().locator('td').last()).toContainText('420,25')
    await controls.getByRole('button', { name: 'Monthly change' }).click()
    await expect(comparison.locator('canvas')).toHaveCount(1)
    const category = comparison.getByRole('button').filter({ hasText: examples[0].category })
    await category.press('Space')
    await expect(category).toHaveAttribute('aria-pressed', 'true')
    await expect(category).toContainText('+319,75')
    await page.getByText('Explore more', { exact: true }).click()
    await expect(comparison).toHaveCount(0)
    const panel = page.getByRole('region', { name: 'Explore balances' })
    const button = (name: string) => panel.getByRole('button', { name, exact: true })
    for (const { tab, category, item, total } of examples) {
      await button(tab).click()
      for (const [mode, label] of [['Categories', category], ['Items', item], ['People', person]]) {
        await button(mode).click()
        await panel.getByRole('button').filter({ hasText: label }).click()
        await expect(panel.getByRole('heading', { name: label, exact: true })).toBeVisible()
        await expect(panel.locator('.explorer-total b')).toContainText(total)
        await expect(panel.getByRole('link').filter({ hasText: item })).toContainText(total)
      }
    }
  })

  test('household charts, people and missing balances follow the same month', async ({ page, request }) => {
    const id = Date.now()
    const person = await create(request, 'persons', { name: 'Louise ' + id })
    const group = await create(request, 'categories', {
      name: 'Family savings ' + id, type: 'asset', color: '#3475ed', projected_yearly_growth: 0,
    })
    const base = { category_id: group.id, person_id: person.id, projected_yearly_growth: null }
    const bank = await create(request, 'assets', { ...base, name: 'Account ' + id })
    const jar = await create(request, 'assets', { ...base, name: 'Coins ' + id })
    await create(request, 'assets', { ...base, name: 'Later ' + id, show_from: '2027-02' })
    await create(request, 'data-points/batch', { items: [
      { asset_id: bank.id, year_month: '2026-11', value: 95 },
      { asset_id: bank.id, year_month: '2027-01', value: 0 },
    ] })
    const requests: string[] = []
    page.on('request', req => {
      const url = new URL(req.url())
      if (url.pathname.startsWith('/api/v1/')) requests.push(url.pathname + url.search)
    })
    await page.goto('/admin?view=assets&month=2027-01&person=' + person.id)
    const trace = page.getByRole('slider', { name: 'Recent balances for ' + bank.name })
    await trace.press('End')
    await expect(trace).toHaveAttribute('aria-valuetext', /Jan 2027, 0/)
    await trace.press('ArrowLeft')
    await expect(trace).toHaveAttribute('aria-valuetext', 'Dec 2026, No entry')
    await trace.press('ArrowLeft')
    await expect(trace).toHaveAttribute('aria-valuetext', /Nov 2026, 95/)
    await page.getByRole('navigation', { name: 'Household management' }).getByText('People').click()
    const personCard = page.getByRole('article').filter({ hasText: person.name })
    const progress = personCard.locator('.member-progress')
    await expect(progress).toContainText('1 of 2 entered')
    expect(requests).toEqual(['/api/v1/data-points/months/2027-01?include=household'])
    await page.setViewportSize({ width: 320, height: 760 })
    await page.getByRole('button', { name: 'Next month', exact: true }).click()
    await expect(progress).toContainText('0 of 3 entered')
    await page.getByRole('button', { name: 'Previous month', exact: true }).click()
    await expect(progress).toContainText('1 missing')
    await progress.click()
    await expect(page.getByLabel('Missing only', { exact: true })).toBeChecked()
    await expect(page.getByLabel(jar.name + ' amount', { exact: true })).toBeVisible()
    await expect(page.locator('.entry-row')).toHaveCount(1)
  })

  test('balances keep zero separate from missing and let a family jump to an older month', async ({ page, request }) => {
    const name = 'Pocket cash ' + Date.now()
    const person = await create(request, 'persons', { name: name + ' owner' })
    const category = await create(request, 'categories', { name: name + ' category', type: 'asset', color: '#14b8a6', projected_yearly_growth: 0 })
    const item = await create(request, 'assets', { name, category_id: category.id, person_id: person.id, projected_yearly_growth: null })
    await create(request, 'data-points/batch', { items: [
      { asset_id: item.id, year_month: '2026-10', value: 42 },
      { asset_id: item.id, year_month: '2026-12', value: 0 },
    ] })
    const reads: string[] = []
    page.on('request', req => {
      const path = new URL(req.url()).pathname
      if (path.startsWith('/api/v1/data-points')) reads.push(path)
    })
    await page.goto('/monthly-update?month=2027-01&asset=' + item.id)
    const field = page.getByLabel(name + ' amount', { exact: true })
    await expect(field).toHaveValue('')
    expect(reads).toEqual(['/api/v1/data-points/months/2027-01'])
    const slider = page.getByRole('slider', { name: 'Recent balances for ' + name })
    await slider.press('End')
    await expect(slider).toHaveAttribute('aria-valuetext', /Dec 2026, 0/)
    await slider.press('ArrowLeft')
    await expect(slider).toHaveAttribute('aria-valuetext', 'Nov 2026, No entry')
    await page.getByRole('button', { name: 'Copy previous amount for ' + name }).click()
    await expect(field).toHaveValue('0')
    await expect(page.locator('.entry-row .balance-amount')).toHaveText('0,00')
    await page.getByRole('button', { name: 'Undo ' + name }).click()
    await page.getByRole('link', { name: 'History for ' + name }).click()
    await page.setViewportSize({ width: 320, height: 760 })
    await page.getByRole('button', { name: 'Filter by month' }).click()
    await page.getByRole('button', { name: 'Previous year' }).click()
    await page.getByRole('button', { name: 'October 2026' }).click()
    await expect(page.locator('.history-entry')).toHaveCount(1)
    await page.getByRole('link', { name: 'Update balances for October 2026' }).click()
    await expect(field).toHaveValue('42')
  })

  test('a copied rule and pocket can start repeating without filling skipped months', async ({ page, request }) => {
    await page.setViewportSize({ width: 360, height: 740 })
    const id = 'copy-' + Date.now()
    const name = 'Music lessons ' + id
    const pocket = 'Holiday ' + id
    const dialog = page.getByRole('dialog')
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const month = async (value: string): Promise<BudgetMonth> => {
      const response = await request.get('/api/v1/budget/months/' + value)
      expect(response.ok()).toBe(true)
      return response.json()
    }
    const state = await readPlan(request)
    state.budget.rules.push({
      id, frequency: 'monthly', end_from: '2054-04', exceptions: [],
      revisions: [{ effective_from: '2054-03', label: name, amount_cents: 4800, bucket: 'fixed', category: 'Music ' + id }],
    })
    const pockets = state.budget.pockets ??= []
    pockets.push({ id, name: pocket, targets: [{ month: '2054-03', amount_cents: 15000 }],
      overrides: [], archives: [{ from: '2054-04' }], movements: [] })
    expect((await request.put('/api/v1/budget', { data: state })).ok()).toBe(true)
    const march = await month('2054-03')
    const april = await month('2054-04')
    const june = await month('2054-06')
    await page.goto('/budget?month=2054-05')
    const openCopy = async () => {
      await page.locator('.plan-month-buttons').getByRole('button', { name: 'Copy from month' }).click()
      await dialog.getByRole('button', { name: 'Mar 2054', exact: true }).click()
      await expect(dialog.getByRole('table')).toBeVisible()
    }
    await openCopy()
    await button('Copy budget').click()
    await expect(dialog).toHaveCount(0)
    expect(await month('2054-06')).toEqual(june)
    await page.getByLabel('Find an item or category').fill(name)
    await button('Edit ' + name).click()
    await expect(dialog.getByLabel('Applies to')).toHaveText('This month only')
    await dialog.getByLabel('Applies to').click()
    await page.getByText('This month and future months', { exact: true }).first().click()
    await dialog.getByLabel('Amount (€)', { exact: true }).fill('62')
    await button('Save').click()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByLabel(name + ' (€)', { exact: true })).toHaveValue('62,00')
    expect((await month('2054-06')).occurrences.find(o => o.source_id === id)?.amount_cents).toBe(6200)
    await page.getByLabel('Find an item or category').fill(pocket)
    await button('Manage ' + pocket).click()
    await button('Monthly target').click()
    const once = dialog.getByRole('checkbox', { name: 'This month only' })
    await expect(once).toBeChecked()
    await once.uncheck()
    await button('Save pocket').click()
    await expect(dialog).toHaveCount(0)
    expect((await month('2054-06')).pockets.find(p => p.id === id)?.target_cents).toBe(15000)
    expect(await month('2054-03')).toEqual(march)
    expect(await month('2054-04')).toEqual(april)
  })

  for (const screen of ['budget', 'calendar']) {
    test(screen + ' keeps the last requested month when a response arrives late or fails', async ({ page, request }) => {
      const february = '**/budget/months/2018-02?include=state'
      let resume!: () => void
      const hold = new Promise<void>(resolve => { resume = resolve })
      const saved = await setOneOffs(request, ['01', '02', '03', '04'].map(month => ({
        id: 'cinema-pass-' + month, label: 'Cinema ' + month, category: 'Cinema ' + month,
        bucket: 'flexible', amount_cents: 500, timing: { month: '2018-' + month, due: { day: 1, confidence: 'known' } },
      })))
      await page.goto('/' + screen + '?month=2018-01')
      const body = page.locator('.month-body')
      const months = page.getByRole('navigation', { name: 'Budget months' }).getByRole('button')
      const next = page.getByRole('button', { name: 'Next month', exact: true })
      await expect(body).toContainText('Cinema 01')
      const originalAmount = body.getByLabel('Cinema 01 (€)', { exact: true })
      if (screen === 'budget') {
        await expect(originalAmount).toBeEditable()
      }
      const height = await body.evaluate(node => node.offsetHeight)
      await page.route(february, async route => {
        await hold
        await route.continue()
      }, { times: 1 })
      const pending = page.waitForRequest(february)
      await next.click()
      await pending
      await expect(months.nth(3)).toHaveAttribute('aria-label', 'February 2018')
      await expect(months.nth(3)).toHaveAttribute('aria-current', 'date')
      await expect(body).toHaveJSProperty('inert', true)
      if (screen === 'budget') await expect(originalAmount).toBeDisabled()
      await expect(page.locator('.budget-tools')).toHaveJSProperty('inert', true)
      expect(await body.evaluate(node => node.offsetHeight)).toBe(height)
      await next.click()
      await expect(body).toContainText('Cinema 03')
      const late = page.waitForResponse(february)
      resume()
      await (await late).finished()
      await expect(body).toHaveJSProperty('inert', false)
      await expect(months.nth(3)).toHaveAttribute('aria-label', 'March 2018')
      await expect(body).toContainText('Cinema 03')
      await page.route('**/budget/months/2018-04?include=state', route =>
        route.fulfill({ status: 503, json: { error: 'Could not load April.' } }), { times: 1 })
      await next.click()
      await expect(body.getByRole('alert')).toBeVisible()
      await expect(body).not.toContainText('Cinema 03')
      await expect(months.nth(3)).toHaveAttribute('aria-label', 'April 2018')
      await body.getByRole('button', { name: 'Retry' }).click()
      await expect(body).toContainText('Cinema 04')
      expect(await readPlan(request)).toEqual(saved)
    })
  }

  test('Willow creates an income source with its own icon and an inline category icon on mobile', async ({ page, request }) => {
    await create(request, 'persons', { name: 'Studio owner' })
    await page.setViewportSize({ width: 360, height: 740 })
    await page.goto('/admin?view=income&add=1&month=2027-01')
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const picker = page.getByRole('dialog', { name: 'Choose an icon' })
    await page.locator('#asset-name').fill('Studio contracts')
    await button('Change item icon, Automatic').click()
    await picker.getByRole('button', { name: 'Computer', exact: true }).click()
    await button('New category').click()
    await page.getByLabel('New category name').fill('Design projects')
    await button('Change category icon, Automatic').click()
    await expect(picker.getByRole('group', { name: 'Icon color' })).toHaveCount(0)
    await picker.getByRole('button', { name: 'Savings', exact: true }).click()
    await button('Create category').click()
    await expect(page.getByRole('dialog')).toContainText('Design projects')
    await page.getByRole('combobox', { name: 'Person' }).click()
    await page.getByRole('option', { name: 'Studio owner', exact: true }).click()
    await expect(page.getByRole('dialog')).toContainText('Studio owner')
    await page.getByRole('checkbox', { name: 'Include in my monthly budget' }).uncheck()
    await page.getByLabel('Income received (€)').fill('279')
    await button('Save').click()
    const source = button('Open Studio contracts')
    await expect(source.locator('.lucide-laptop')).toBeVisible()
    await page.reload()
    await expect(source.locator('.lucide-laptop')).toBeVisible()
    await source.click()
    await expect(page.getByRole('checkbox', { name: 'Closed' })).toBeVisible()
    await expect(page.getByText('Advanced', { exact: true })).toHaveCount(0)
    await button('Change item icon, Computer').click()
    await picker.getByRole('button', { name: 'Automatic' }).click()
    await button('Save').click()
    await expect(source.locator('.lucide-piggy-bank')).toBeVisible()
    await page.reload()
    await expect(source.locator('.lucide-piggy-bank')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
  })

  test('Willow gives an income source its own icon color without changing its category, icon or chart', async ({ page, request }) => {
    const owner = await create(request, 'persons', { name: 'Color owner' })
    const category = await create(request, 'categories', { name: 'Color jobs', color: '#10b981', type: 'cash-inflow', projected_yearly_growth: 0 })
    const job = await create(request, 'assets', { name: 'Birch Labs', person_id: owner.id, category_id: category.id, projected_yearly_growth: null })
    for (const month of ['2026-12', '2027-01']) await create(request, 'data-points', { asset_id: job.id, year_month: month, value: 100 })
    const saved = async () => (await (await request.get('/api/v1/assets')).json()).find((item: { id: string }) => item.id === job.id)
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const picker = page.getByRole('dialog', { name: 'Choose an icon' })
    const colors = picker.getByRole('group', { name: 'Icon color' })
    const color = (name: string) => colors.getByRole('button', { name, exact: true })
    const card = page.getByRole('article').filter({ hasText: 'Birch Labs' })
    const tile = card.locator('.house-glyph')
    const save = async () => {
      await button('Save').click()
      await expect(page.getByRole('dialog')).toHaveCount(0)
    }
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/admin?view=income&month=2027-01')
    const plain = await tile.evaluate(el => getComputedStyle(el).backgroundColor)
    const chart = await card.locator('.house-spark').evaluate(el => getComputedStyle(el).color)

    await button('Open Birch Labs').click()
    await button('Change item icon, Automatic').click()
    await expect(color('Category color')).toHaveAttribute('aria-pressed', 'true')
    await color('Red').click()
    await expect(color('Red')).toHaveAttribute('aria-pressed', 'true')
    await expect(color('Category color')).toHaveAttribute('aria-pressed', 'false')
    await expect(picker.locator('.house-glyph').first()).toHaveCSS('background-color', 'rgb(239, 68, 68)')
    await button('Done').click()
    await expect(picker).toHaveCount(0)
    await save()
    await page.reload()
    await expect(tile).toHaveCSS('background-color', 'rgb(239, 68, 68)')
    await expect(tile.locator('.lucide-tag, .lucide-banknote, .lucide-briefcase-business')).toBeVisible()
    await expect(card.locator('.inventory-group i')).toHaveCSS('background-color', 'rgb(16, 185, 129)')
    await expect(card.locator('.house-spark')).toHaveCSS('color', chart)

    await button('Open Birch Labs').click()
    await button('Change item icon, Automatic').click()
    await color('Yellow').click()
    await picker.getByRole('button', { name: 'Computer', exact: true }).click()
    await expect(picker).toHaveCount(0)
    await save()
    await expect(tile.locator('.lucide-laptop')).toBeVisible()
    await expect(tile).toHaveCSS('background-color', 'rgb(251, 191, 36)')
    await expect(tile).toHaveCSS('color', 'rgb(17, 24, 39)')
    expect(await saved()).toMatchObject({ icon: 'laptop', icon_color: '#fbbf24' })

    await button('Open Birch Labs').click()
    await button('Change item icon, Computer').click()
    await picker.getByRole('button', { name: 'Savings', exact: true }).click()
    await button('Change item icon, Savings').click()
    await expect(color('Yellow')).toHaveAttribute('aria-pressed', 'true')
    await colors.getByRole('textbox', { name: 'Custom color', exact: true }).click()
    await page.locator('.p-colorpicker-color-background').click({ position: { x: 100, y: 100 } })
    await expect(colors.getByRole('textbox', { name: /^Custom color #[0-9a-f]{6}$/ })).toBeVisible()
    await expect(color('Yellow')).toHaveAttribute('aria-pressed', 'false')
    await page.keyboard.press('Escape')
    await expect(page.locator('.p-colorpicker-panel')).toHaveCount(0)
    await expect(picker).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(picker).toHaveCount(0)
    await save()
    const custom = await saved()
    expect(custom.icon).toBe('savings')
    expect(custom.icon_color).toMatch(/^#[0-9a-f]{6}$/)
    expect(custom.icon_color).not.toBe('#fbbf24')

    await page.goto('/monthly-update?month=2027-01')
    const entry = page.getByRole('article').filter({ hasText: 'Birch Labs' }).locator('.house-glyph')
    await expect(entry).toHaveAttribute('style', new RegExp(custom.icon_color))
    await page.goto('/data-points?asset=' + job.id)
    await expect(page.getByRole('article').first().locator('.house-glyph')).toHaveAttribute('style', new RegExp(custom.icon_color))

    await page.goto('/admin?view=income&month=2027-01')
    await button('Open Birch Labs').click()
    await button('Change item icon, Savings').click()
    await color('Category color').click()
    await button('Done').click()
    await save()
    await expect(tile).toHaveCSS('background-color', plain)
    expect(await saved()).toMatchObject({ icon: 'savings', icon_color: null })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  })

  test('Willow gives a household expense its own icon color', async ({ page, request }) => {
    const category = await create(request, 'categories', { name: 'Color hobbies', color: '#7583df', type: 'expense', projected_yearly_growth: 0 })
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const tile = page.getByRole('article').filter({ hasText: 'Pottery' }).locator('.house-glyph')
    await page.goto('/admin?view=expenses&month=2027-01&category=' + category.id)
    await button('Add expense').click()
    await page.getByRole('dialog').getByLabel('Name', { exact: true }).fill('Pottery')
    await button('Change item icon, Automatic').click()
    await button('Teal').click()
    await button('Done').click()
    await button('Save').click()
    await expect(tile).toHaveCSS('background-color', 'rgb(20, 184, 166)')
    await button('Edit expense Pottery').click()
    await button('Change item icon, Automatic').click()
    await expect(button('Teal')).toHaveAttribute('aria-pressed', 'true')
    await page.getByLabel('Search icons').fill('gift')
    await page.keyboard.press('Enter')
    await button('Save').click()
    await expect(tile.locator('.lucide-gift')).toBeVisible()
    await expect(tile).toHaveCSS('background-color', 'rgb(20, 184, 166)')
  })

  test('Willow counts only open debts in the selected month, including the closing month', async ({ page, request }) => {
    const owner = await create(request, 'persons', { name: 'Debt owner' })
    const category = await create(request, 'categories', { name: 'Payment plans', color: '#333333', type: 'liability', projected_yearly_growth: 0 })
    const loan = { person_id: owner.id, category_id: category.id, projected_yearly_growth: null }
    await create(request, 'assets', { ...loan, name: 'Active loan' })
    for (const [name, closed_at] of [['Paid loan', '2026-12'], ['Last instalment', '2027-01']]) {
      const account = await create(request, 'assets', { ...loan, name })
      await create(request, 'data-points', { asset_id: account.id, year_month: closed_at, value: 0 })
      const closed = await request.patch('/api/v1/assets/' + account.id, { data: { closed_at } })
      expect(closed.ok()).toBe(true)
    }
    for (const month of ['2027-01', '2027-02']) {
      await page.goto('/admin?view=debts&month=' + month)
      const active = page.getByRole('region', { name: 'Active debts' })
      const closed = page.getByRole('region', { name: 'Closed debts' })
      await expect(active).toContainText('Active loan')
      await expect(closed).toContainText('Paid loan')
      await expect(month === '2027-01' ? active : closed).toContainText('Last instalment')
      const count = await active.locator('.inventory-name').count()
      await expect(page.locator('.house-manage a[aria-current="page"] b')).toHaveText(String(count))
    }
  })

  test('Willow preserves archived earnings and requires two confirmations before deleting all months', async ({ page, request }) => {
    const owner = await create(request, 'persons', { name: 'Income owner' })
    const group = await create(request, 'categories', { name: 'Consulting', type: 'cash-inflow', color: '#607ba1', projected_yearly_growth: 0 })
    const name = 'Previous employer'
    const source = await create(request, 'assets', { name, category_id: group.id, person_id: owner.id, projected_yearly_growth: null })
    const values = () => request.get('/api/v1/data-points?asset_id=' + source.id).then(response => response.json())
    for (const month of ['2026-12', '2027-01']) await create(request, 'data-points', { asset_id: source.id, year_month: month, value: 4290 })
    const before = await values()
    const url = '/admin?view=income&month=2027-01'
    const button = (label: string) => page.getByRole('button', { name: label, exact: true })
    const amount = button('Update amount for ' + name)
    const remove = button('Delete income source ' + name)
    const deleted: string[] = []
    page.on('request', req => { if (req.method() === 'DELETE') deleted.push(req.url()) })
    await page.goto(url)
    await button('Archive ' + name).click()
    await expect(button('Restore ' + name)).toBeVisible()
    await page.reload()
    await expect(page.getByRole('region', { name: 'Archived income sources' })).toContainText(name)
    await expect(amount).toHaveCount(0)
    await page.getByRole('link', { name: 'History for ' + name }).click()
    await expect(page.locator('.history-entry').filter({ hasText: name })).toHaveCount(2)
    expect(await values()).toEqual(before)
    await page.goto(url)
    await button('Restore ' + name).click()
    await expect(amount).toBeEnabled()
    await button('Archive ' + name).click()
    await expect(button('Restore ' + name)).toBeVisible()
    await page.setViewportSize({ width: 320, height: 640 })
    const confirm = page.locator('.danger-confirm')
    await remove.click()
    await expect(confirm).toContainText('2 recorded entries')
    await expect(button('Cancel')).toBeFocused()
    await button('Continue').press('Enter')
    await expect(confirm).toContainText('across all months')
    await expect(button('Cancel')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(confirm).toHaveCount(0)
    await remove.click()
    await button('Continue').dblclick()
    if (await confirm.count()) await page.keyboard.press('Escape')
    await expect(confirm).toHaveCount(0)
    await remove.click()
    await button('Continue').click()
    await expect(confirm).toContainText('Final confirmation')
    await page.keyboard.press('Escape')
    await expect(confirm).toHaveCount(0)
    expect(deleted).toEqual([])
    expect(await values()).toEqual(before)
    await remove.click()
    await button('Continue').click()
    await button('Delete permanently').click()
    await expect(remove).toHaveCount(0)
    expect(deleted).toHaveLength(1)
    expect(await values()).toEqual([])
    await page.reload()
    await expect(page.locator('.house-manage')).toBeVisible()
    await expect(button('Open ' + name)).toHaveCount(0)
  })

  test('Willow confirms deleting empty people and categories twice and reassigns linked items only on final approval', async ({ page, request }) => {
    const person = await create(request, 'persons', { name: 'Original owner' })
    const target = await create(request, 'persons', { name: 'New owner' })
    const category = await create(request, 'categories', { name: 'Accounts to move', color: '#408282', type: 'asset', projected_yearly_growth: 0 })
    const destination = await create(request, 'categories', { name: 'Other accounts', color: '#3254bc', type: 'asset', projected_yearly_growth: 0 })
    const item = await create(request, 'assets', { name: 'Checking account', category_id: category.id, person_id: person.id, projected_yearly_growth: null })
    await create(request, 'data-points', { asset_id: item.id, year_month: '2027-01', value: 82 })
    const deletes: string[] = []
    page.on('request', req => { if (req.method() === 'DELETE') deletes.push(req.url()) })
    const final = page.locator('.danger-confirm')
    for (const [view, noun, source, replacement] of [['people', 'person', person.name, target.name], ['categories', 'category', category.name, destination.name]]) {
      const empty = 'Unused ' + noun
      await create(request, view === 'people' ? 'persons' : view, noun === 'person' ? { name: empty } : { name: empty, color: '#765432', type: 'asset', projected_yearly_growth: 0 })
      await page.goto('/admin?view=' + view)
      const button = (name: string) => page.getByRole('button', { name, exact: true })
      const remove = button('Delete ' + noun + ' ' + source)
      const removeEmpty = button('Delete ' + noun + ' ' + empty)
      const start = deletes.length
      await removeEmpty.click()
      await button('Continue').click()
      await expect(final).toContainText(empty)
      await final.getByRole('button', { name: 'Cancel' }).click()
      await expect(button('Continue')).toBeVisible()
      expect(deletes).toHaveLength(start)
      await button('Continue').click()
      await button('Delete permanently').click()
      await expect(removeEmpty).toHaveCount(0)
      await remove.click()
      await expect(button('Continue')).toBeDisabled()
      await page.getByRole('combobox', { name: 'Move to ' + noun }).click()
      await page.getByRole('option', { name: replacement, exact: true }).click()
      await button('Continue').click()
      await expect(final).toContainText(replacement)
      expect(deletes).toHaveLength(start + 1)
      await button('Delete & reassign').click()
      await expect(remove).toHaveCount(0)
      expect(deletes).toHaveLength(start + 2)
    }
    const items = await (await request.get('/api/v1/assets')).json()
    expect(items).toContainEqual(expect.objectContaining({ id: item.id, person_id: target.id, category_id: destination.id }))
    expect(await (await request.get('/api/v1/data-points?asset_id=' + item.id)).json()).toMatchObject([{ value: 82 }])
  })

  test('Willow saves category and item icons independently without changing the schedule', async ({ page, request }) => {
    const month = '2014-06'
    const state = await setOneOffs(request, [{
      id: 'willow-install', label: 'Installation', category: 'Utilities', bucket: 'fixed', amount_cents: 5000, timing: { month },
    }])
    const rule: BudgetState['budget']['rules'][number] = {
      id: 'willow-broadcasting', frequency: 'monthly', end_from: '2014-08',
      revisions: [{ effective_from: month, label: 'Rundfunkbeitrag', category: 'Utilities', bucket: 'fixed', amount_cents: 1836 }],
      exceptions: [{ month: '2014-07', amount_cents: 1900 }],
    }
    state.budget.rules.push(rule)
    expect((await request.put('/api/v1/budget', { data: state })).ok()).toBe(true)
    await page.goto('/budget?month=' + month + '&focus=costs&group=Utilities')
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const picker = page.getByRole('dialog', { name: 'Choose an icon' })
    const category = button('Change category icon for Utilities')
    const item = button('Change item icon for Rundfunkbeitrag')
    await category.click()
    await picker.getByLabel('Search icons').fill('heat')
    await button('Heating').click()
    await expect(category.locator('.lucide-flame')).toBeVisible()
    await item.click()
    await picker.getByLabel('Search icons').fill('GEZ')
    await button('Radio').click()
    await expect(item.locator('.lucide-radio')).toBeVisible()
    await button('Change item icon for Installation').click()
    await button('Internet').click()
    await expect(picker).toHaveCount(0)
    await page.reload()
    await expect(button('Change item icon for Installation').locator('.lucide-wifi')).toBeVisible()
    await page.goto('/budget?month=2014-07')
    await expect(category.locator('.lucide-flame')).toBeVisible()
    await expect(item.locator('.lucide-radio')).toBeVisible()
    await button('More options for Utilities').click()
    await page.getByRole('menuitem', { name: 'Change item icon' }).click()
    await expect(button('Radio')).toHaveAttribute('aria-pressed', 'true')
    await button('Automatic').click()
    await expect(picker).toHaveCount(0)
    const saved = (await readPlan(request)).budget
    expect(saved.rules.find(r => r.id === rule.id)).toEqual({ ...rule, expense_id: rule.id })
    expect(saved.one_offs.find(r => r.id === 'willow-install')?.icon).toBe('wifi')
    expect(saved.category_icons).toContainEqual({ section: 'costs', name: 'Utilities', icon: 'heat' })
  })

  test('Willow lets a phone user preview and cancel icon changes without losing the item draft', async ({ page, request }) => {
    const month = '2014-05'
    const before = await setOneOffs(request, [{
      id: 'willow-fee', label: 'License fee', category: 'Broadcasting', bucket: 'fixed', amount_cents: 1836, timing: { month },
    }])
    await page.setViewportSize({ width: 360, height: 740 })
    await page.goto('/budget?month=' + month)
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await button('Edit License fee').click()
    const name = page.getByLabel('Name', { exact: true })
    await name.fill('Broadcast fee')
    const change = button('Change item icon, Automatic')
    await change.click()
    await expect(page.getByRole('group', { name: 'Icon color' })).toHaveCount(0)
    await page.getByLabel('Search icons').fill('Rundfunk')
    await page.keyboard.press('Escape')
    await expect(name).toHaveValue('Broadcast fee')
    await change.click()
    await button('TV').click()
    await expect(button('Change item icon, TV')).toBeVisible()
    await button('Cancel').click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    expect(await readPlan(request)).toEqual(before)
  })

  test('Willow retains earlier category icons when a rename starts next month', async ({ page, request }) => {
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await page.goto('/budget?month=2095-01&add=cost')
    await page.getByLabel('Name', { exact: true }).fill('Monthly pass')
    await page.getByLabel('Amount (€)').fill('12,99')
    await button('Change item icon, Automatic').click()
    await button('TV').click()
    await button('New category').click()
    await page.getByLabel('New category', { exact: true }).fill('Streaming')
    await button('Change category icon, Automatic').click()
    await button('Movies').click()
    await button('Save').click()
    await expect(button('Change category icon for Streaming').locator('.lucide-clapperboard')).toBeVisible()
    await page.goto('/budget?month=2095-02')
    await button('More options for Streaming').click()
    await page.getByRole('menuitem', { name: 'Rename category' }).click()
    await page.getByLabel('Category name').fill('On demand')
    await button('Change category icon, Movies').click()
    await button('Music').click()
    await button('Rename category').click()
    await expect(button('Change category icon for On demand').locator('.lucide-music')).toBeVisible()
    await expect(button('Change item icon for Monthly pass').locator('.lucide-tv')).toBeVisible()
    const { budget } = await readPlan(request)
    expect(budget.category_icons).toEqual(expect.arrayContaining([
      { section: 'costs', name: 'Streaming', icon: 'movie' },
      { section: 'costs', name: 'On demand', icon: 'music' },
    ]))
    await page.goto('/budget?month=2095-01')
    await expect(button('Change category icon for Streaming').locator('.lucide-clapperboard')).toBeVisible()
    await expect(button('Change item icon for Monthly pass').locator('.lucide-tv')).toBeVisible()
  })

  test('Willow keeps single amounts on the card and expands a category into aligned rows', async ({ page, request }) => {
    const month = '2016-12'
    const items = [
      ['Freelance', 'Freelance'], ['Family', 'Child benefit'], ['Rent', 'Garden unit'],
      ['Rent', 'Upper apartment'], ['Rent', 'Garage'], ['Salary', 'Net pay'],
    ]
    await setOneOffs(request, items.map(([category, label], index) => ({
      id: 'willow-card-' + index, label, category, bucket: 'income', amount_cents: 50000,
      timing: { month, due: { day: 10 + index, confidence: 'known' } },
    })))
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/budget?month=' + month)
    const grid = page.locator('.panel.income .willow-cards')
    const cards = grid.locator('[data-budget-category]')
    const salary = grid.getByLabel('Net pay (€)', { exact: true })
    const rent = grid.getByRole('button', { name: 'Rent, 3 items' })
    const rows = grid.locator('.entry')
    await expect(cards).toHaveCount(4)
    await expect(salary).toBeEditable()
    await expect(rows).toHaveCount(0)
    await rent.click()
    await expect(rent).toHaveAttribute('aria-expanded', 'true')
    await expect(rows).toHaveCount(3)
    const cardTops = () => cards.evaluateAll(els => new Set(els.map(el => el.getBoundingClientRect().top)).size)
    expect(await cardTops()).toBe(1)
    expect(await rows.locator('input').evaluateAll(els => new Set(els.map(el => el.getBoundingClientRect().right)).size)).toBe(1)
    const first = grid.getByLabel('Garden unit (€)', { exact: true })
    await first.fill('550')
    await expect(rent).toContainText('1.550,00')
    await salary.fill('875')
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect(salary).toHaveValue('875,00')
    await expect(first).toHaveValue('550,00')
    expect(await cardTops()).toBe(1)
    const options = grid.getByRole('button', { name: 'More options for Salary' })
    await options.click()
    await expect(page.getByRole('menuitem', { name: 'Edit item' })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Remove category' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(options).toBeFocused()
    await options.press('Enter')
    await page.getByRole('menuitem', { name: 'Rename category' }).click()
    await expect(page.getByRole('dialog')).toContainText('Salary')
    await page.getByRole('button', { name: 'Cancel' }).click()
    await grid.getByRole('button', { name: 'More options for Garden unit' }).click()
    await expect(page.getByRole('menuitem', { name: 'Rename category' })).toHaveCount(0)
    await page.getByRole('menuitem', { name: 'Edit item' }).click()
    await expect(page.getByRole('dialog').getByLabel('Name', { exact: true })).toHaveValue('Garden unit')
    await page.getByRole('button', { name: 'Cancel' }).click()
    for (const [width, count] of [[1152, 1], [768, 2], [375, 4], [320, 4]]) {
      await page.setViewportSize({ width, height: 800 })
      await expect.poll(cardTops).toBe(count)
      expect(await grid.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
      await expect(first).toBeEditable()
    }
    await page.getByLabel('Find an item or category').fill('Garden unit')
    await expect(cards).toHaveCount(1)
    await expect(rows).toHaveCount(1)
    await expect(first).toBeEditable()
  })

  test('Willow distinguishes the weekly rate from the monthly total on a phone', async ({ page, request }) => {
    const id = 'willow-weekly'
    const state = await readPlan(request)
    state.budget.rules = state.budget.rules.filter(rule => rule.id !== id)
    state.budget.rules.push({
      id, frequency: 'weekly', first_date: '2015-12-01', end_from: '2016-02', exceptions: [],
      revisions: [{ effective_from: '2015-12', label: 'Family swim', category: 'Sports', amount_cents: 1000, bucket: 'fixed' }],
    })
    expect((await request.put('/api/v1/budget', { data: state })).ok()).toBe(true)
    await page.setViewportSize({ width: 360, height: 740 })
    await page.goto('/budget?month=2015-12')
    await page.getByRole('button', { name: 'Switch to dark mode' }).click()
    const card = page.locator('.panel.costs [data-budget-category="Sports"]')
    const rate = card.getByLabel('Family swim per week (€)', { exact: true })
    await expect(rate).toHaveValue('10,00')
    await expect(card).toContainText('per week')
    await expect(card).toContainText('5 payments · 50,00')
    await rate.fill('12')
    await expect(card).toContainText('5 payments · 60,00')
    await card.getByRole('button', { name: 'This month only' }).click()
    expect(await card.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect(rate).toHaveValue('12,00')
    await page.goto('/budget?month=2016-01')
    await expect(rate).toHaveValue('10,00')
    await expect(card).toContainText('4 payments · 40,00')
    await card.getByRole('button', { name: 'More options for Sports' }).click()
    const menu = page.getByRole('menuitem', { name: 'Edit item' })
    await expect(menu).toBeInViewport()
    await page.mouse.click(10, 100)
    await expect(menu).toBeHidden()
  })

  async function addItems(request: APIRequestContext, types: string[], months: string[] = []) {
    const id = Date.now()
    const owner = await create(request, 'persons', { name: 'Lou ' + id })
    for (const type of types) {
      const group = await create(request, 'categories', {
        name: type + ' ' + id, type, color: '#3475ed', projected_yearly_growth: 0,
      })
      const item = await create(request, 'assets', {
        name: 'Item ' + type + ' ' + id, category_id: group.id, person_id: owner.id, projected_yearly_growth: null,
      })
      if (months.length) {
        await create(request, 'data-points/batch', {
          items: months.map(year_month => ({ asset_id: item.id, year_month, value: 500 })),
        })
      }
    }
  }

  test('Willow fits the same number of cards across all five Household tabs', async ({ page, request }) => {
    await addItems(request, ['asset', 'liability', 'cash-inflow'])
    for (const view of ['assets', 'debts', 'income', 'categories', 'people']) {
      await page.goto('/admin?view=' + view)
      const grid = page.locator('.house-admin :is(.inventory-list,.house-members)').first()
      await expect(grid.locator('article').first()).toBeVisible()
      for (const [width, columns] of [[1280, 4], [1152, 4], [768, 2], [390, 1]]) {
        await page.setViewportSize({ width, height: 800 })
        await expect.poll(() => grid.evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length)).toBe(columns)
        expect(await grid.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
      }
    }
  })

  test('Willow opens the selected month even when the click misses the trend line', async ({ page, request }) => {
    const summary = await request.get('/api/v1/summary?range=1y')
    expect(summary.ok()).toBe(true)
    const { months } = await summary.json() as { months: string[] }
    await addItems(request, ['asset', 'cash-inflow'], months)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize({ width: 1280, height: 800 })
    for (const path of ['/analytics', '/income']) {
      await page.goto(path)
      const chart = page.getByLabel(path === '/analytics' ? 'Net worth trend chart' : 'Line chart of values by month and category')
      await expect(chart).toBeVisible()
      const position = await chart.evaluate(el => ({ x: el.clientWidth * .57, y: el.clientHeight * .15 }))
      await chart.click({ position })
      await expect(page).toHaveURL(url => url.pathname === '/monthly-update' && url.searchParams.get('month') === months[Math.floor(months.length / 2)])
    }
  })

  test('Willow uses flat time range buttons for both Wealth and Income', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    for (const path of ['/analytics', '/income']) {
      await page.goto(path)
      const range = page.locator('.wt-range-select')
      for (const name of ['6M', '2Y']) {
        const button = range.getByRole('button', { name, exact: true })
        await button.click()
        await expect(button).toHaveAttribute('aria-pressed', 'true')
        await expect(range.locator('[aria-pressed=true]')).toHaveCount(1)
        const surface = button.locator('.p-togglebutton-content')
        await expect(surface).toHaveCSS('box-shadow', 'none')
        await expect(surface).toHaveCSS('border-bottom-width', '0px')
        await expect(surface).toHaveCSS('transition-duration', '0s')
      }
    }
  })

  test('Home starts April with the selected March items and leaves the other months alone', async ({ page, request }) => {
    const plan = async (yearMonth: string): Promise<BudgetMonth> => {
      const response = await request.get('/api/v1/budget/months/' + yearMonth)
      expect(response.ok()).toBe(true)
      return response.json()
    }
    await setOneOffs(request, [
      { id: 'main-pay', label: 'Job', category: 'Salary', bucket: 'income', amount_cents: 320000, timing: { month: '2027-03' } },
      { id: 'food', label: 'Food', category: 'Everyday', bucket: 'flexible', amount_cents: 42000, timing: { month: '2027-03' } },
      { id: 'present', label: 'Present', category: 'Everyday', bucket: 'flexible', amount_cents: 3500, timing: { month: '2027-03' } },
    ])
    const march = await plan('2027-03')
    const may = await plan('2027-05')
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto('/?month=2027-03')
    await page.locator('.envelopes.costs').getByRole('link', { name: /Everyday/ }).click()
    await expect(page.getByLabel('Food (€)', { exact: true })).toBeInViewport({ ratio: 1 })
    await expect(page.getByLabel('Present (€)', { exact: true })).toBeInViewport({ ratio: 1 })
    await expect(page.locator('.sheet .costs .plan-details-title:visible')).toHaveCount(0)
    await page.getByRole('button', { name: 'All costs', exact: true }).click()
    await expect(page.locator('.plan-reset')).toHaveText('Show all items')
    await page.goto('/?month=2027-04')
    await page.getByRole('link', { name: 'Copy from Mar 2027' }).click()
    const dialog = page.getByRole('dialog', { name: 'Copy into April 2027' })
    await expect(dialog.getByRole('button', { name: 'Mar 2027' })).toHaveAttribute('aria-pressed', 'true')
    await dialog.getByRole('button', { name: 'Everyday items' }).click()
    await dialog.getByRole('checkbox', { name: 'Present', exact: true }).uncheck()
    await expect(dialog.getByRole('checkbox', { name: 'Everyday', exact: true })).toHaveJSProperty('indeterminate', true)
    await dialog.getByRole('button', { name: 'Copy budget' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(page).toHaveURL('/?month=2027-04')
    expect((await plan('2027-04')).occurrences.map(o => o.label).sort()).toEqual(['Food', 'Job'])
    expect(await plan('2027-03')).toEqual(march)
    expect(await plan('2027-05')).toEqual(may)
    await expect(page.locator('.money-lines')).toContainText('3.200,00')
    await expect(page.locator('.money-summary')).toContainText('13%')
    await page.locator('.money-lines').getByRole('link', { name: /Expenses/ }).click()
    await expect(page).toHaveURL(/month=2027-04/)
    const costGroup = '[data-budget-category]'
    await expect(page.locator('.sheet .costs ' + costGroup).filter({ hasText: 'Everyday' })).toBeInViewport({ ratio: 1 })
    await expect(page.locator('.sheet')).not.toContainText('Present')
  })

  test('History retries an interrupted scroll, keeps the first entries and returns to the top', async ({ page, request }) => {
    const id = Date.now()
    const person = await create(request, 'persons', { name: 'Mika ' + id })
    const group = await create(request, 'categories', { name: 'Cash ' + id, type: 'asset', color: '#117750', projected_yearly_growth: 0 })
    const asset = await create(request, 'assets', {
      name: 'Savings ' + id, category_id: group.id, person_id: person.id, projected_yearly_growth: null,
    })
    await create(request, 'data-points/batch', { items: Array.from({ length: 28 }, (_, n) => ({
      asset_id: asset.id, year_month: new Date(Date.UTC(2024, n, 1)).toISOString().slice(0, 7), value: n,
    })) })
    await page.setViewportSize({ width: 375, height: 740 })
    await page.goto('/data-points?asset=' + asset.id)
    const entries = page.locator('.history-entry')
    const end = page.locator('.history-end')
    await expect(entries).toHaveCount(25)
    await page.route(url => url.pathname === '/api/v1/data-points' && url.searchParams.get('offset') === '25', route =>
      route.fulfill({ status: 503, json: { error: 'Offline' } }), { times: 1 })
    await end.scrollIntoViewIfNeeded()
    await expect(end.getByRole('alert')).toBeVisible()
    await expect(entries).toHaveCount(25)
    await end.getByRole('button', { name: 'Retry' }).click()
    await expect(entries).toHaveCount(28)
    await expect(entries.first()).toContainText('27,00')
    await expect(entries.last()).toContainText('0,00')
    await end.getByRole('button', { name: 'Back to top' }).click()
    await expect(page.getByRole('heading', { name: 'Balances', exact: true })).toBeInViewport()
  })

  test('a single navigation keeps the active section across subpages', async ({ page }) => {
    const main = page.getByRole('navigation', { name: 'Primary', exact: true })
    await expect(main.getByRole('link')).toHaveText(['Home', 'Budget', 'Balances', 'Insights', 'Household'])
    await expect(page.getByRole('group', { name: 'Home view' })).toHaveCount(0)
    await page.goto('/calendar?month=2027-04')
    await expect(main.locator('[aria-current]')).toHaveText('Budget')
    await main.getByRole('link', { name: 'Household', exact: true }).click()
    await expect(page).toHaveURL(/month=2027-04/)
    await page.locator('.house-manage').getByText('Categories', { exact: true }).click()
    await expect(page).toHaveURL('/admin?month=2027-04&view=categories')
    await main.getByRole('link', { name: 'Insights' }).click()
    const tabs = page.locator('.wt-section-tabs')
    await tabs.getByRole('link', { name: 'Income' }).click()
    await expect(page).toHaveURL(/income\?month=2027-04/)
    await expect(main.locator('[aria-current]')).toHaveText('Insights')
    await expect(page.getByRole('group', { name: 'Chart style' })).toHaveCount(0)
    await tabs.getByRole('link', { name: 'Projections' }).click()
    await expect(page).toHaveURL(/projections\?month=2027-04/)
    await page.goto('/projections?month=2027-04&view=goal')
    const choices = page.getByRole('navigation', { name: 'Projection views' })
    await expect(choices.getByRole('link')).toHaveText(['By year', 'Asset mix'])
    await expect(choices.locator('[aria-current]')).toHaveText('By year')
    await choices.getByRole('link', { name: 'Asset mix' }).click()
    await expect(choices.locator('[aria-current]')).toHaveText('Asset mix')
    await page.reload()
    await expect(choices.locator('[aria-current]')).toHaveText('Asset mix')
    await expect(main.locator('[aria-current]')).toHaveText('Insights')
    await expect(main.getByRole('link', { name: 'Budget' })).toHaveAttribute('href', '/budget?month=2027-04')
    await main.getByRole('link', { name: 'Balances' }).click()
    await tabs.getByRole('link', { name: 'History' }).click()
    await expect(page).toHaveURL(/data-points\?month=2027-04/)
    await page.reload()
    await expect(tabs.getByRole('link', { name: 'Update' })).toHaveAttribute('href', '/monthly-update?month=2027-04')
  })

  test('Home links envelopes to their month and offers the last filled plan across a gap', async ({ page, request }) => {
    const saved = await setOneOffs(request, [{
      id: 'home-gift', label: 'Birthday', category: 'Gifts', bucket: 'flexible', amount_cents: 5000, timing: { month: '2019-03' },
    }])
    await page.setViewportSize({ width: 320, height: 730 })
    await page.goto('/?month=2019-03')
    const costName = page.locator('.envelope-rows a').filter({ hasText: 'Gifts' })
    await expect(costName).toBeVisible()
    await expect(costName).toHaveAttribute('href', /month=2019-03.*group=Gifts/)
    await expect(page.getByRole('link', { name: 'All costs' })).toHaveAttribute('href', /month=2019-03/)
    await expect(page.locator('html')).toHaveJSProperty('scrollWidth', 320)
    await page.goto('/?month=2019-05')
    await page.getByRole('link', { name: 'Copy from Mar 2019' }).click()
    const dialog = page.getByRole('dialog', { name: 'Copy into May 2019' })
    await expect(dialog.getByRole('button', { name: 'Mar 2019' })).toHaveAttribute('aria-pressed', 'true')
    await expect(dialog.getByRole('checkbox', { name: 'Gifts', exact: true })).toBeChecked()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(page).toHaveURL('/?month=2019-05')
    await expect(page.getByRole('link', { name: 'Copy from Mar 2019' })).toBeVisible()
    expect(await readPlan(request)).toEqual(saved)
  })

  test('the two projection views share settings, respect the time window and leave balances alone', async ({ page, request }) => {
    const id = Date.now()
    const person = await create(request, 'persons', { name: 'Lou ' + id })
    const group = await create(request, 'categories', {
      name: 'Invested ' + id, type: 'asset', color: '#3475ed', projected_yearly_growth: 0.04,
    })
    const asset = await create(request, 'assets', {
      name: 'Fund ' + id, category_id: group.id, person_id: person.id, projected_yearly_growth: null,
    })
    const summary = await request.get('/api/v1/summary?range=1y')
    const month = (await summary.json()).months.slice(-1)[0]
    await create(request, 'data-points/batch', { items: [{ asset_id: asset.id, year_month: month, value: 10200 }] })
    const saved = await (await request.get('/api/v1/projections?years=1')).json()
    await page.goto('/projections')
    const nav = page.getByRole('navigation', { name: 'Projection views' })
    const view = (name: string) => nav.getByRole('link', { name, exact: true })
    await expect(page.getByRole('heading', { name: 'Year by year' })).toBeVisible()
    await page.getByRole('combobox', { name: 'Years ahead' }).click()
    await page.getByRole('option', { name: '1 year', exact: true }).click()
    await expect(page.locator('.fc-years button')).toHaveCount(1)
    await page.setViewportSize({ width: 320, height: 780 })
    await view('Asset mix').click()
    await expect(page.getByRole('heading', { name: group.name })).toBeVisible()
    await page.getByRole('slider', { name: 'Asset mix month' }).press('Home')
    await expect(page.locator('.fc-tile').filter({ hasText: group.name })).toContainText('10.200,00')
    await expect(page.locator('html')).toHaveJSProperty('scrollWidth', 320)
    await view('By year').click()
    await expect(page.locator('.fc-years button')).toHaveCount(1)
    expect(await (await request.get('/api/v1/projections?years=1')).json()).toEqual(saved)
  })

  test('the top navigation becomes a bottom bar on phones and keeps the selected month', async ({ page }) => {
    const nav = page.getByRole('navigation', { name: 'Primary', exact: true })
    await page.setViewportSize({ width: 1366, height: 768 })
    await expect(nav.getByRole('link', { name: 'Household' })).toBeVisible()
    await nav.getByRole('link', { name: 'Budget', exact: true }).click()
    await page.setViewportSize({ width: 950, height: 720 })
    const tabs = page.locator('.budget-toolbar .wt-section-tabs')
    await expect(tabs).toBeVisible()
    expect(await tabs.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await page.setViewportSize({ width: 360, height: 800 })
    await expect(nav).toHaveClass(/house-dock/)
    await expect(nav.getByRole('link', { name: 'Manage' })).toHaveAttribute('href', '/admin?month=2027-01')
    await page.reload()
    await expect(nav.locator('[aria-current]')).toHaveText('Budget')
    await expect(page.locator('html')).toHaveJSProperty('scrollWidth', 360)
  })

  test('Home follows past balances and keeps future budgets apart from recorded net worth', async ({ page, request }) => {
    const id = Date.now()
    const person = await create(request, 'persons', { name: 'Noa ' + id })
    const group = await create(request, 'categories', {
      name: 'Savings ' + id, type: 'asset', color: '#3475ed', projected_yearly_growth: 0,
    })
    const asset = await create(request, 'assets', {
      name: 'Family ' + id, category_id: group.id, person_id: person.id, projected_yearly_growth: null,
    })
    for (const [year_month, value] of [['2018-02', 200], ['2018-03', 350], ['2098-01', 9000]]) {
      await create(request, 'data-points', { asset_id: asset.id, year_month, value })
    }
    const money = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' })
    async function worth(date = '') {
      const response = await request.get('/api/v1/summary?range=1y' + (date && '&as_of=' + date))
      return money.format((await response.json()).current_total)
    }
    await page.goto('/?month=2018-02')
    const value = page.getByTestId('home-net-worth')
    const february = await worth('2018-02')
    const march = await worth('2018-03')
    expect(february).not.toEqual(march)
    await expect(value).toHaveText(february)
    await page.getByRole('button', { name: 'Next month' }).click()
    await expect(value).toHaveText(march)
    await expect(page.locator('.worth-change')).toContainText('March 2018')
    await page.goto('/?month=2098-01')
    await expect(value).toHaveText(await worth())
  })
})
