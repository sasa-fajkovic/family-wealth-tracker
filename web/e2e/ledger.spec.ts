import type { APIRequestContext, Locator, Page } from '@playwright/test'
import { addMove, addPocket, copyMonth, create, editMonth, getMonth, openPlan, quickAdd, willowHousehold, willowMonth } from './budget-household'
import { choose, optionNames } from './choose'
import { expect, test } from './household-fixture'

const ledger = (page: Page) => page.locator('.ledger tbody tr')
const row = (page: Page, name: string) => ledger(page).filter({ hasText: name })
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true })
const field = (form: Locator, name: string) => form.getByRole('combobox', { name, exact: true })
const amount = (form: Locator) => form.getByLabel('Amount (€)', { exact: true })
const day = (form: Locator) => form.getByLabel('Day (optional)', { exact: true })
const note = (form: Locator) => form.getByRole('textbox', { name: /^Note/ })

async function save(form: Locator) {
  await form.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(form).toBeHidden()
}

async function household(request: APIRequestContext) {
  const ids = await willowHousehold(request)
  const holidays = (await addPocket(request, { name: 'Holidays', starting: { date: '2031-01-02', amount_cents: 20000 } })).id
  await editMonth(request, '2031-01', willowMonth(ids, holidays))
  return { ...ids, holidays }
}

function changes(page: Page) {
  const sent: { path: string; body: Record<string, unknown> }[] = []
  page.on('request', request => {
    if (request.method() !== 'PATCH') return
    const { revision: _, ...body } = request.postDataJSON()
    sent.push({ path: new URL(request.url()).pathname.replace('/api/v1/budget/', ''), body })
  })
  return sent
}

test('the ledger lists the plan and every move, filters them and edits a move', async ({ page, request }) => {
  const { holidays, food } = await household(request)
  await addMove(request, { date: '2031-01-18', from: { kind: 'pocket', id: holidays }, to: { kind: 'spent', category_id: food }, amount_cents: 7500, note: 'Birthday dinner' })
  await page.goto('/ledger?month=2031-01')
  await expect(page.getByRole('table', { name: 'Ledger January 2031' })).toBeVisible()
  const rows = ledger(page)
  await expect(rows).toHaveCount(7)
  const filters = page.getByRole('group', { name: 'Show', exact: true })
  await expect(filters.getByRole('button', { name: 'All', exact: true })).toHaveAttribute('aria-pressed', 'true')
  for (const [name, count] of [['Income', 1], ['Costs', 3], ['Pockets', 3], ['Investing & loans', 1], ['Moves', 2]] as const) {
    await filters.getByRole('button', { name, exact: true }).click()
    await expect(filters.getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(rows).toHaveCount(count)
  }
  const dinner = row(page, 'Birthday dinner')
  await expect(dinner).toContainText('75,00 €')
  const options = dinner.getByRole('button', { name: /^More options for Holidays to / })
  await options.click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).click()
  const edit = dialog(page, 'Edit move')
  await expect(field(edit, 'Spent on (optional)')).toHaveText('Food')
  await amount(edit).fill('80')
  await note(edit).fill('Birthday dinner for Clover')
  await edit.getByLabel('Date', { exact: true }).fill('2031-01-19')
  await save(edit)
  await expect(options).toBeFocused()
  await expect(dinner).toContainText('80,00 €')
  await expect(dinner).toContainText('19 Jan')
  await options.click()
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).click()
  const confirmation = page.locator('dialog.danger-confirm')
  await expect(confirmation).toContainText('80,00 € goes back to where it was.')
  await confirmation.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(rows).toHaveCount(1)
  await expect(filters.getByRole('button', { name: 'Moves', exact: true })).toBeFocused()

  await page.goto('/ledger?month=2031-06')
  await expect(page.getByText('Nothing here in June 2031.')).toBeVisible()
})

test('on a phone one icon beside the months filters the ledger', async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const { holidays } = await household(request)
  await addMove(request, { date: '2031-01-18', from: { kind: 'pocket', id: holidays }, to: { kind: 'spent' }, amount_cents: 7500 })
  await page.goto('/ledger?month=2031-01')
  const rows = ledger(page)
  await expect(rows).toHaveCount(7)
  await expect(page.getByRole('group', { name: 'Show', exact: true })).toHaveCount(0)
  const filter = page.getByRole('combobox', { name: 'Show', exact: true })
  const [icon, months] = await Promise.all([page.locator('.ledger-filter'), page.locator('.wt-period-group')].map(part => part.boundingBox()))
  expect(icon!.width).toBeGreaterThanOrEqual(44)
  expect(icon!.height).toBeGreaterThanOrEqual(44)
  expect([icon!.y, icon!.height]).toEqual([months!.y, months!.height])
  expect(icon!.x).toBeGreaterThanOrEqual(months!.x + months!.width)
  expect(icon!.x + icon!.width).toBeGreaterThanOrEqual(364)
  for (const [name, count] of [['Income', 1], ['Costs', 3], ['Pockets', 3], ['Investing & loans', 1], ['All', 7], ['Moves', 2]] as const) {
    await choose(filter, name)
    await expect(filter).toHaveText(name)
    await expect(rows).toHaveCount(count)
  }
  await expect(page).toHaveURL('/ledger?month=2031-01&show=moves')
  await row(page, '75,00 €').getByRole('button', { name: /^More options for / }).click()
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).click()
  await page.locator('dialog.danger-confirm').getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(rows).toHaveCount(1)
  await expect(filter).toBeFocused()
})

test('a click anywhere on a ledger row opens its form in place and saves a note', async ({ page, request }) => {
  const { salary, holidays, fund } = await household(request)
  await addMove(request, { date: '2031-01-18', from: { kind: 'pocket', id: holidays }, to: { kind: 'spent' }, amount_cents: 7500 })
  await page.goto('/ledger?month=2031-01&show=all')
  const lines = [
    [ledger(page).filter({ hasText: '3.000,00 €' }), 'Edit Lantern Works', 'New contract'],
    [row(page, 'Groceries'), 'Edit Groceries', 'Market days:\n- Tuesday\n- Saturday'],
    [ledger(page).filter({ hasText: '400,00 €' }), 'Edit Holidays', 'Coast house'],
    [row(page, 'Index fund'), 'Edit Index fund', 'Monthly order'],
    [ledger(page).filter({ hasText: '75,00 €' }), 'Edit move', 'Birthday dinner\nfor Clover'],
  ] as const
  for (const [line, title, text] of lines) {
    await line.locator('.ledger-amount').click()
    const form = dialog(page, title)
    await expect(note(form)).toHaveValue('')
    await note(form).fill(text)
    await save(form)
    await expect(page).toHaveURL('/ledger?month=2031-01&show=all')
    await expect(line.locator('.ledger-ends button')).toBeFocused()
    await expect.poll(() => line.locator('.ledger-note').innerText()).toBe(text)
  }
  const { income, costs, pockets, wealth, ledger: saved } = await getMonth(request, '2031-01')
  expect(income.find(({ asset_id }) => asset_id === salary)).toMatchObject({ note: 'New contract', amount_cents: 300000, day: 1 })
  expect(costs.find(({ id }) => id === 'groceries')).toMatchObject({ note: 'Market days:\n- Tuesday\n- Saturday', amount_cents: 60000 })
  expect(pockets.find(({ id }) => id === holidays)).toMatchObject({ note: 'Coast house', amount_cents: 40000 })
  expect(wealth.find(({ asset_id }) => asset_id === fund)).toMatchObject({ note: 'Monthly order', amount_cents: 50000, day: 5 })
  expect(saved.find(({ amount_cents }) => amount_cents === 7500)).toMatchObject({ note: 'Birthday dinner\nfor Clover', date: '2031-01-18' })

  await row(page, 'Groceries').click()
  await note(dialog(page, 'Edit Groceries')).fill('')
  await save(dialog(page, 'Edit Groceries'))
  await expect(row(page, 'Groceries').locator('.ledger-note')).toHaveText('Food')
})

test('the ledger works with the keyboard, one stop for each plan line', async ({ page, request }) => {
  const { holidays } = await household(request)
  await addMove(request, { date: '2031-01-18', from: { kind: 'pocket', id: holidays }, to: { kind: 'spent' }, amount_cents: 7500 })
  await page.goto('/ledger?month=2031-01')
  const buttons = ledger(page).locator('.ledger-ends button')
  await expect(buttons).toHaveCount(7)
  await buttons.nth(0).focus()
  await page.keyboard.press('Tab')
  await expect(buttons.nth(1)).toBeFocused()
  await buttons.nth(0).focus()
  for (const [key, close] of [['Enter', 'Escape'], ['Space', 'Escape']]) {
    await page.keyboard.press(key)
    await expect(dialog(page, 'Edit Groceries')).toBeVisible()
    await page.keyboard.press(close)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(buttons.nth(0)).toBeFocused()
  }
  const move = ledger(page).filter({ hasText: '75,00 €' })
  await move.locator('.ledger-ends button').focus()
  await page.keyboard.press('Tab')
  await expect(move.getByRole('button', { name: 'More options for Holidays to Spent', exact: true })).toBeFocused()
})

test('a note stays in its own month', async ({ page, request }) => {
  const { housing } = await household(request)
  await page.goto('/ledger?month=2031-01')
  await row(page, 'Groceries').click()
  const form = dialog(page, 'Edit Groceries')
  await form.getByLabel('Note for January 2031 (optional)', { exact: true }).fill('Guests all week')
  await save(form)
  await openPlan(page, '2031-01')
  await expect(page.locator('.plan-row').getByRole('link', { name: 'Groceries', exact: true })).toBeVisible()
  await expect(page.getByText('Guests all week')).toHaveCount(0)

  await page.goto('/budget?month=2031-02')
  await copyMonth(page)
  await expect(page.getByTestId('budget-remaining')).toBeVisible()
  await page.goto('/ledger?month=2031-02')
  await expect(row(page, 'Groceries')).toBeVisible()
  await expect(row(page, 'Groceries').locator('.ledger-note')).toHaveText('Food')
  await row(page, 'Groceries').click()
  await expect(form.getByLabel('Note for February 2031 (optional)', { exact: true })).toHaveValue('')
  await page.keyboard.press('Escape')
  await page.goto('/ledger?month=2031-01')
  await expect(row(page, 'Groceries')).toContainText('Guests all week')

  await editMonth(request, '2031-01', { costs: [{ name: 'Broadcast fee', category_id: housing, amount_cents: 5508, repeat: { every: 3, first: '2031-01' } }] })
  await page.reload()
  await row(page, 'Broadcast fee').click()
  const fee = dialog(page, 'Edit Broadcast fee')
  await expect(note(fee)).toBeVisible()
  await choose(field(fee, 'Next due'), 'March 2031')
  await expect(note(fee)).toHaveCount(0)
  await choose(field(fee, 'Next due'), 'January 2031')
  await note(fee).fill('New address')
  await save(fee)
  await expect(row(page, 'Broadcast fee')).toContainText('New address')
  expect((await getMonth(request, '2031-04')).costs.find(({ name }) => name === 'Broadcast fee')?.note).toBeUndefined()
})

test('a pocket form changes the amount, day and note of its month and sends only what changed', async ({ page, request }) => {
  const { holidays } = await household(request)
  const repairs = (await addPocket(request, { name: 'Repairs' })).id
  const sent = changes(page)
  await page.goto('/ledger?month=2031-01')
  const line = ledger(page).filter({ hasText: '400,00 €' })
  await line.click()
  const form = dialog(page, 'Edit Holidays')
  const january = form.getByRole('group', { name: 'Set aside in January 2031' })
  await expect(amount(january)).toHaveValue('400,00')
  await day(january).fill('26')
  await note(january).fill('Coast house:\ndeposit')
  await save(form)
  await expect(line).toContainText('26 Jan')
  expect(sent.splice(0)).toEqual([{ path: 'months/2031-01', body: { pockets: [{ pocket_id: holidays, day: 26, note: 'Coast house:\ndeposit' }] } }])

  await line.click()
  await save(form)
  expect(sent).toEqual([])
  await line.click()
  await form.getByLabel('Name', { exact: true }).fill('Coast')
  await save(form)
  await expect(row(page, 'Coast').first()).toBeVisible()
  expect(sent.splice(0)).toEqual([{ path: 'pockets/' + holidays, body: { name: 'Coast' } }])

  const editRepairs = page.locator('.item-actions').getByRole('button', { name: 'Edit', exact: true })
  await page.goto('/pocket?month=2031-01&item=' + repairs)
  await editRepairs.click()
  const empty = dialog(page, 'Edit Repairs')
  await expect(amount(empty)).toHaveValue('0,00')
  await amount(empty).fill('50')
  await note(empty).fill('Boiler')
  await empty.getByLabel('Name', { exact: true }).fill('Coast')
  await empty.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(empty.getByRole('alert')).toHaveText('A pocket with this name already exists.')
  expect(sent.splice(0)).toEqual([{ path: 'pockets/' + repairs, body: { name: 'Coast' } }])
  await empty.getByLabel('Name', { exact: true }).fill('Repairs')
  await save(empty)
  expect(sent.splice(0)).toEqual([{ path: 'months/2031-01', body: { pockets: [{ pocket_id: repairs, amount_cents: 5000, note: 'Boiler' }] } }])
  const { pockets } = await getMonth(request, '2031-01')
  expect(pockets.find(({ id }) => id === holidays)).toMatchObject({ name: 'Coast', amount_cents: 40000, day: 26, note: 'Coast house:\ndeposit' })
  expect(pockets.find(({ id }) => id === repairs)).toMatchObject({ amount_cents: 5000, note: 'Boiler', balance_cents: 5000 })

  await page.goto('/pocket?month=2031-05&item=' + repairs)
  await editRepairs.click()
  await expect(empty.getByLabel('Name', { exact: true })).toHaveValue('Repairs')
  await expect(amount(empty)).toHaveCount(0)
  await expect(note(empty)).toHaveCount(0)
})

test('a line of the pocket history opens the form of its own month', async ({ page, request }) => {
  const { holidays } = await household(request)
  await editMonth(request, '2031-02', { pockets: [{ pocket_id: holidays, amount_cents: 1000, note: 'Less this time' }] })
  const address = `/pocket?month=2031-02&item=${holidays}`
  await page.goto(address)
  const lines = page.locator('.month-list .month-line')
  await expect(lines).toHaveText([/^February 2031 ?Less this time ?\+10,00\s€ ?610,00\s€$/, /^2 Jan 2031 ?Money you already had ?\+200,00\s€ ?600,00\s€$/, /^January 2031 ?\+400,00\s€ ?400,00\s€$/])
  await lines.nth(2).locator('strong').click()
  const form = dialog(page, 'Edit Holidays')
  await expect(amount(form.getByRole('group', { name: 'Set aside in January 2031' }))).toHaveValue('400,00')
  await amount(form).fill('300')
  await note(form).fill('Coast house:\ndeposit')
  await save(form)
  await expect(page).toHaveURL(address)
  await expect(lines.nth(2)).toBeFocused()
  await expect(lines.nth(2)).toContainText('+300,00 €')
  await expect.poll(() => lines.nth(2).locator('.note-text').innerText()).toBe('Coast house:\ndeposit')
  await expect(page.locator('.figures > div').first()).toContainText('510,00 €')

  await lines.nth(1).press('Enter')
  const move = dialog(page, 'Edit move')
  await expect(move.getByLabel('Date', { exact: true })).toHaveValue('2031-01-02')
  await expect(field(move, 'From')).toHaveText('Money you already had')
})

test('a buy and a sale are one step and change the pocket and the investment', async ({ page, request }) => {
  const { holidays, fund } = await household(request)
  await create(request, 'data-points', { asset_id: fund, year_month: '2031-01', value: 1000 })
  const before = (await getMonth(request, '2031-01')).totals
  await page.goto('/ledger?month=2031-01')
  await quickAdd(page, 'Move money')
  const form = dialog(page, 'Move money')
  const options = page.getByRole('option')
  await field(form, 'From').click()
  await expect.poll(() => optionNames(page)).toEqual(['Budget', 'Income left · 400,00 €', 'Money you already had', 'Pockets', 'Holidays · 600,00 €', 'Assets', 'Index fund · 1.000,00 €'])
  await options.filter({ hasText: 'Holidays' }).click()
  await field(form, 'To').click()
  await expect.poll(() => optionNames(page)).toEqual(['Budget', 'Income left · 400,00 €', 'Spent', 'Assets', 'Index fund · 1.000,00 €', 'Debts', 'Car loan · 0,00 €'])
  await options.filter({ hasText: 'Index fund' }).click()
  await amount(form).fill('120')
  await form.getByLabel('Date', { exact: true }).fill('2031-01-24')
  await note(form).fill('Extra order\nafter the sale')
  const preview = form.locator('.move-preview')
  await expect(preview.locator('strong')).toHaveText(/^120,00\s€\s+Holidays\s+Index fund$/)
  await expect(preview.locator('p')).toHaveText([/^Holidays ?600,00\s€\s+480,00\s€$/, /^Index fund ?1\.000,00\s€\s+1\.120,00\s€$/])
  await form.getByRole('button', { name: 'Move', exact: true }).click()
  await expect(form).toBeHidden()
  const line = row(page, 'Extra order')
  await expect(line).toContainText('Index fund')
  await expect(line).toContainText('120,00 €')

  const recorded = async () => (await (await request.get('/api/v1/data-points?asset_id=' + fund)).json()).map(({ value }: { value: number }) => value)
  const month = await getMonth(request, '2031-01')
  expect(month.totals.spent_cents).toBe(before.spent_cents)
  expect(month.totals.kept_cents).toBe(before.kept_cents)
  expect(month.pockets.find(({ id }) => id === holidays)?.balance_cents).toBe(48000)
  expect(month.ledger.find(({ note }) => note === 'Extra order\nafter the sale')?.to).toMatchObject({ kind: 'wealth', id: fund })
  expect(await recorded()).toEqual([1120])
  await page.goto('/budget?month=2031-01')
  const moves = page.getByRole('region', { name: 'Moves this month' })
  await expect.poll(() => moves.locator('.note-text').last().innerText()).toBe('24th · Extra order\nafter the sale')

  await quickAdd(page, 'Move money')
  await choose(field(form, 'From'), 'Index fund · 1.120,00 €')
  await choose(field(form, 'To'), 'Holidays · 480,00 €')
  await amount(form).fill('70,50')
  await expect(preview.locator('p')).toHaveText([/^Index fund ?1\.120,00\s€\s+1\.049,50\s€$/, /^Holidays ?480,00\s€\s+550,50\s€$/])
  await form.getByRole('button', { name: 'Move', exact: true }).click()
  await expect(form).toBeHidden()
  expect(await recorded()).toEqual([1049.5])
  expect((await getMonth(request, '2031-01')).pockets.find(({ id }) => id === holidays)?.balance_cents).toBe(55050)
})

test('changing or deleting a buy and a sale takes the investment and the pocket along', async ({ page, request }) => {
  const { holidays, fund } = await household(request)
  await create(request, 'data-points', { asset_id: fund, year_month: '2031-01', value: 1000 })
  await addMove(request, { date: '2031-01-09', from: { kind: 'pocket', id: holidays }, to: { kind: 'wealth', id: fund }, amount_cents: 5000, note: 'Top-up' })
  await addMove(request, { date: '2031-01-10', from: { kind: 'wealth', id: fund }, to: { kind: 'pocket', id: holidays }, amount_cents: 2000, note: 'Sold a part' })
  const values = async () => [
    (await (await request.get('/api/v1/data-points?asset_id=' + fund)).json())[0].value,
    (await getMonth(request, '2031-01')).pockets.find(({ id }) => id === holidays)!.balance_cents,
  ]
  expect(await values()).toEqual([1030, 57000])
  await page.goto('/ledger?month=2031-01')
  const line = row(page, 'Top-up')
  await line.click()
  const edit = dialog(page, 'Edit move')
  await expect(field(edit, 'To')).toHaveText('Index fund')
  await amount(edit).fill('60')
  await expect(edit.locator('.move-preview')).toContainText(/Holidays ?620,00\s€\s+560,00\s€/)
  await save(edit)
  await expect(line).toContainText('60,00 €')
  expect(await values()).toEqual([1040, 56000])

  await row(page, 'Sold a part').click()
  await expect(field(edit, 'From')).toHaveText('Index fund')
  await field(edit, 'To').click()
  await expect.poll(() => optionNames(page)).toEqual(['Budget', 'Income left · 400,00 €', 'Spent', 'Pockets', 'Holidays · 540,00 €', 'Debts', 'Car loan'])
  await page.keyboard.press('Escape')
  await edit.getByRole('button', { name: 'Cancel' }).click()
  await row(page, 'Sold a part').getByRole('button', { name: /^More options for / }).click()
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).click()
  await page.locator('dialog.danger-confirm').getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(row(page, 'Sold a part')).toHaveCount(0)
  expect(await values()).toEqual([1060, 54000])
})
