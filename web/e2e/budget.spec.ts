import { choose } from './choose'
import { expect, test } from '@playwright/test'
import type { BudgetMonth, BudgetState } from '../src/types/budget'

test('monthly rules prefill new months and isolate overrides, one-offs and later changes', async ({ page, request }) => {
  const name = `Fictional subscription ${Date.now()}`
  const monthTotal = async (month: string) => {
    const response = await request.get(`/api/v1/budget/months/2040-${month}`)
    expect(response.ok()).toBe(true)
    return ((await response.json()) as BudgetMonth).totals.remaining_cents
  }
  const starting = await Promise.all(['01', '02', '03'].map(monthTotal))
  await page.goto('/budget?month=2040-01')
  await page.getByRole('button', { name: 'Recurring rule' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name', { exact: true }).fill(name)
  await dialog.getByLabel('Category', { exact: true }).fill('Fictional fixed costs')
  await dialog.getByLabel('Amount (€)').fill('10.10')
  await choose(dialog.getByLabel('Date certainty'), 'Known')
  await dialog.getByLabel('Day', { exact: true }).fill('31')
  const save = async () => {
    await dialog.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'One-off item' })).toBeVisible()
  }
  await save()
  await page.getByRole('button', { name: 'Recurring rule' }).click()
  const salary = `Fictional salary ${Date.now()}`
  await dialog.getByLabel('Name', { exact: true }).fill(salary)
  await dialog.getByLabel('Category', { exact: true }).fill('Fictional earnings')
  await choose(dialog.getByLabel('Budget group'), 'Income')
  await dialog.getByLabel('Amount (€)').fill('800')
  await save()
  await page.getByRole('button', { name: 'Next month' }).click()
  await expect(page.getByRole('button', { name: `Edit ${salary}` })).toBeVisible()
  const row = page.locator('[data-occurrence-id]').filter({ hasText: name })
  await expect(row).toContainText('29 Feb · Known')
  await row.getByRole('button').click()
  const category = dialog.getByLabel('Category', { exact: true })
  await expect(category).toHaveValue('Fictional fixed costs')
  await dialog.getByRole('button', { name: 'Show all categories' }).click()
  await page.getByRole('option', { name: 'Fictional earnings', exact: true }).click()
  await expect(category).toHaveValue('Fictional earnings')
  await dialog.getByLabel('Day', { exact: true }).fill('27')
  await save()
  await expect(row).toContainText('Fictional earnings')
  await expect(row).toContainText('This month')
  await row.getByRole('button').click()
  await category.click()
  await page.getByRole('option', { name: 'Fictional fixed costs', exact: true }).click()
  await dialog.getByLabel('Day', { exact: true }).fill('29')
  await save()
  await expect(row).toContainText('Rule')
  await row.getByRole('button').click()
  await dialog.getByLabel('Amount (€)').fill('0')
  await choose(dialog.getByLabel('Applies to'), 'Recurring rule from a month')
  await expect(dialog.getByLabel('Amount (€)')).toHaveValue('0')
  await dialog.getByLabel('Amount (€)').fill('18.40')
  await choose(dialog.getByLabel('Applies to'), 'This occurrence only')
  await expect(dialog.getByLabel('Amount (€)')).toHaveValue('0')
  await choose(dialog.getByLabel('Applies to'), 'Recurring rule from a month')
  await expect(dialog.getByLabel('Amount (€)')).toHaveValue('18.40')
  await choose(dialog.getByLabel('Applies to'), 'This occurrence only')
  await save()
  await expect(row).toContainText('This month')
  await page.getByRole('button', { name: 'One-off item' }).click()
  await dialog.getByLabel('Name', { exact: true }).fill('Fictional single ticket')
  await category.click()
  await expect(page.getByRole('option', { name: 'Fictional fixed costs', exact: true })).toBeVisible()
  await dialog.getByLabel('Category', { exact: true }).fill('Fictional travel')
  await choose(dialog.getByLabel('Budget group'), 'Flexible plan')
  await dialog.getByLabel('Amount (€)').fill('4,25')
  await save()
  await row.getByRole('button').click()
  await choose(dialog.getByLabel('Applies to'), 'Recurring rule from a month')
  await dialog.getByLabel('Amount (€)').fill('12.20')
  await dialog.getByLabel('Effective from').fill('2040-03')
  await save()
  expect(await Promise.all(['01', '02', '03'].map(monthTotal))).toEqual([
    starting[0] + 80000 - 1010, starting[1] + 80000 - 425, starting[2] + 80000 - 1220,
  ])
  await row.getByRole('button').click()
  await choose(dialog.getByLabel('Applies to'), 'Skip this occurrence')
  await save()
  await page.getByRole('button', { name: `Restore ${name}` }).click()
  await save()
  await expect(row).toContainText('Rule')
  expect(await monthTotal('02')).toBe(starting[1] + 80000 - 1010 - 425)
})

test('out-of-order month loads and stale edits stay isolated', async ({ page, request }) => {
  let release = () => {}
  let ready = () => {}
  const held = new Promise<void>(resolve => { release = resolve })
  const requested = new Promise<void>(resolve => { ready = resolve })
  await page.route('**/budget/months/2031-02', async route => {
    const response = await route.fetch()
    ready()
    await held
    await route.fulfill({ response })
  })
  await page.goto('/budget?month=2031-02')
  await requested
  await page.getByRole('button', { name: 'Next month' }).click()
  await expect(page.getByRole('button', { name: 'Budget month: March 2031', exact: true })).toBeVisible()
  await expect(page.getByTestId('budget-remaining')).toBeVisible()
  release()
  await page.getByRole('button', { name: 'One-off item' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name', { exact: true }).fill('Fictional stale draft')
  await dialog.getByLabel('Category', { exact: true }).fill('Fictional household')
  await dialog.getByLabel('Amount (€)').fill('1')
  const response = await request.get('/api/v1/budget')
  const latest: BudgetState = await response.json()
  const id = `fictional-concurrent-${Date.now()}`
  latest.budget.one_offs.push({
    id, category: 'Fictional household', label: id, amount_cents: 2, bucket: 'flexible', timing: { month: '2031-03' },
  })
  expect((await request.put('/api/v1/budget', { data: latest })).ok()).toBe(true)
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog.getByRole('alert')).toContainText('Reload the latest plan')
  await dialog.getByRole('button', { name: 'Reload budget' }).click()
  await expect(page.getByRole('button', { name: `Edit ${id}` })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Edit Fictional stale draft' })).toHaveCount(0)
})

test('finishing a save keeps a later month and its open draft', async ({ page }) => {
  let release = () => {}
  let ready = () => {}
  const held = new Promise<void>(resolve => { release = resolve })
  const requested = new Promise<void>(resolve => { ready = resolve })
  await page.route('**/api/v1/budget', async route => {
    if (route.request().method() !== 'PUT') return route.continue()
    const response = await route.fetch()
    ready()
    await held
    await route.fulfill({ response })
  })
  await page.goto('/budget?month=2032-03')
  await page.getByRole('button', { name: 'One-off item' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name', { exact: true }).fill('Fictional March purchase')
  await dialog.getByLabel('Category', { exact: true }).fill('Fictional household')
  await dialog.getByLabel('Amount (€)').fill('3')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await requested
  await page.evaluate(() => {
    window.history.pushState({}, '', '/budget?month=2032-04')
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
  await page.getByRole('button', { name: 'One-off item' }).click()
  const field = dialog.getByLabel('Name', { exact: true })
  await field.fill('Fictional April draft')
  const finished = page.waitForResponse(response => response.request().method() === 'PUT')
  release()
  await finished
  await expect(field).toHaveValue('Fictional April draft')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('button', { name: 'Budget month: April 2032', exact: true })).toBeVisible()
  await expect(page.getByTestId('budget-remaining')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Edit Fictional March purchase' })).toHaveCount(0)
})

test('budget editor fits a small screen and returns keyboard focus', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/budget?month=2038-10')
  const add = page.getByRole('button', { name: 'Recurring rule' })
  for (let theme = 0; theme < 2; theme++) {
    await add.focus()
    await page.keyboard.press('Enter')
    const dialog = page.getByRole('dialog', { name: 'New recurring rule' })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByLabel('Name', { exact: true })).toBeEditable()
    const save = dialog.getByRole('button', { name: 'Save', exact: true })
    await expect(save).toBeInViewport()
    await expect(dialog.locator('select, datalist')).toHaveCount(0)
    const certainty = dialog.getByRole('combobox', { name: 'Date certainty' })
    await certainty.click()
    const options = page.getByRole('listbox')
    await expect(options.getByRole('option')).toHaveText(['Unscheduled', 'Known', 'Estimated'])
    await expect(options).toBeInViewport({ ratio: 1 })
    await page.keyboard.press('Escape')
    await expect(options).toBeHidden()
    await expect(certainty).toBeFocused()
    await certainty.press('Enter')
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await expect(certainty).toHaveText('Estimated')
    await expect(options).toBeHidden()
    await page.keyboard.press('Tab')
    await expect(dialog.getByLabel('Day', { exact: true })).toBeFocused()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
    await page.keyboard.press('Escape')
    await expect(add).toBeFocused()
    await page.getByRole('button', { name: /Switch to (dark|light) mode/ }).click()
  }
})

test('calendar and budget edit the same expected payments across a leap month', async ({ page, request }) => {
  const prefix = 'fictional-calendar-' + Date.now()
  const plan: BudgetState = await (await request.get('/api/v1/budget')).json()
  for (const [label, bucket, amount_cents, day] of [
    ['Salary', 'income', 400000, 1], ['Rent', 'fixed', 110000, 1],
    ['Subscription', 'fixed', 1499, 31], ['Gym', 'fixed', 3600, 1],
  ] as const) {
    plan.budget.rules.push({
      id: prefix + '-' + label.toLowerCase(), frequency: 'monthly', exceptions: [],
      revisions: [{ effective_from: '2047-12', label: `${label} ${prefix}`, category: 'Fictional household', bucket, amount_cents,
        due: { day, confidence: label === 'Salary' ? 'estimated' : 'known' } }],
    })
  }
  plan.budget.one_offs.push({
    id: prefix + '-ticket', label: `Ticket ${prefix}`, category: 'Fictional travel',
    bucket: 'flexible', amount_cents: 1500, timing: { month: '2048-02', due: { day: 1, confidence: 'known' } },
  })
  plan.budget.one_offs.push({
    id: prefix + '-undated', label: `Undated ${prefix}`, category: 'Fictional travel',
    bucket: 'flexible', amount_cents: 5000, timing: { month: '2048-02' },
  })
  expect((await request.put('/api/v1/budget', { data: plan })).ok()).toBe(true)
  await page.goto('/calendar?month=2047-12')
  await page.getByRole('button', { name: 'Next month' }).click()
  await expect(page.getByRole('region', { name: 'Expected payments for January 2048', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Next month' }).click()
  await expect(page.getByRole('region', { name: 'Expected payments for February 2048', exact: true })).toBeVisible()
  const dayOne = page.locator('[data-date="2048-02-01"]')
  const more = dayOne.getByRole('button', { name: /^\+\d+ more payments on/ })
  await more.click()
  await expect(dayOne.getByRole('button', { name: new RegExp(prefix) })).toHaveCount(4)
  await expect(dayOne.getByRole('button', { name: new RegExp(`^Salary ${prefix} Sat 1 Feb`) })).toContainText('Expected inflow · Estimated date')
  await expect(dayOne.getByRole('button', { name: new RegExp(`^Rent ${prefix} Sat 1 Feb`) })).toContainText('Expected outflow · Known date')
  await expect(page.getByRole('region', { name: 'Unscheduled payments' })).toContainText('Undated ' + prefix)
  const id = `rule:${prefix}-subscription:2048-02`
  const occurrence = page.locator(`[data-occurrence-id="${id}"]`)
  await expect(page.locator('[data-date="2048-02-29"]')).toContainText('Subscription ' + prefix)
  const headers = page.locator('.weekday-labels')
  await expect(headers).toBeVisible()
  if (!(await occurrence.isVisible())) await page.locator('[data-date="2048-02-29"]').getByRole('button', { name: /more payments on/ }).click()
  await occurrence.click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Amount (€)').fill('19.99')
  await dialog.getByLabel('Occurrence month').fill('2048-03')
  await dialog.getByLabel('Day', { exact: true }).fill('2')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Expected payments for February 2048', exact: true })).toBeVisible()
  await expect(occurrence).toHaveCount(0)
  await page.getByRole('button', { name: 'Next month' }).click()
  await expect(occurrence).toHaveCount(1)
  await expect(page.locator('[data-date="2048-03-02"]')).toContainText('19,99')
  await page.getByRole('link', { name: 'Budget', exact: true }).click()
  await expect(page).toHaveURL(/\/budget\?month=2048-03$/)
  await expect(occurrence).toContainText('19,99')
  await occurrence.getByRole('button').click()
  await choose(dialog.getByLabel('Date certainty'), 'Unscheduled')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await page.getByRole('link', { name: 'Calendar', exact: true }).click()
  await expect(page).toHaveURL(/\/calendar\?month=2048-03$/)
  await expect(page.getByRole('region', { name: 'Unscheduled payments' }).locator(`[data-occurrence-id="${id}"]`)).toHaveCount(1)
  for (const width of [320, 375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 800 })
    await expect(headers).toBeVisible({ visible: width >= 768 })
    await expect(occurrence).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    const box = await occurrence.boundingBox()
    expect(box!.height).toBeGreaterThanOrEqual(44)
    expect(box!.width).toBeGreaterThanOrEqual(44)
  }
})

test('calendar retries load failures and discards late responses after month changes', async ({ page }) => {
  let release = () => {}
  let ready = () => {}
  const held = new Promise<void>(resolve => { release = resolve })
  const requested = new Promise<void>(resolve => { ready = resolve })
  await page.route('**/budget/months/2034-11', async route => {
    const response = await route.fetch()
    ready()
    await held
    await route.fulfill({ response })
  })
  await page.route('**/budget/months/2034-12', route => route.fulfill({ status: 503, json: { error: 'Calendar temporarily unavailable' } }), { times: 1 })
  await page.goto('/calendar?month=2034-11')
  await requested
  await page.getByRole('button', { name: 'Next month' }).click()
  await expect(page.getByRole('alert')).toContainText('Calendar temporarily unavailable')
  const finished = page.waitForResponse('**/budget/months/2034-11')
  release()
  await finished
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(page.getByRole('region', { name: 'Expected payments for December 2034', exact: true })).toBeVisible()
  await expect(page.locator('[data-date="2034-11-01"]')).toHaveCount(0)
  await expect(page.getByText('No payments have a date this month.')).toBeVisible()
})

test('review closes a fictional month and preserves corrections across overlapping activity files', async ({ page, request }) => {
  const suffix = Date.now()
  const month = '2036-08'
  const category = `Fictional groceries ${suffix}`
  const person = await (await request.post('/api/v1/persons', { data: { name: `Fictional owner ${suffix}` } })).json()
  const plan: BudgetState = await (await request.get('/api/v1/budget')).json()
  for (const [label, bucket, cents] of [['Salary', 'income', 215000], ['Rent', 'fixed', 80000], ['Groceries', 'flexible', 30000]] as const) {
    plan.budget.one_offs.push({
      id: `review-${label.toLowerCase()}-${suffix}`, label: `${label} ${suffix}`, category: bucket === 'flexible' ? category : label,
      bucket, amount_cents: cents, timing: { month, due: { day: 1, confidence: 'known' } },
    })
  }
  expect((await request.put('/api/v1/budget', { data: plan })).ok()).toBe(true)
  await page.goto('/review?month=' + month)
  const salary = page.locator(`[data-review-occurrence="one-off:review-salary-${suffix}"]`)
  await expect(salary).toContainText('Actual —')
  await page.getByRole('button', { name: `Confirm as planned: Salary ${suffix}` }).click()
  await expect(salary).toContainText('Manual confirmation')
  await salary.getByRole('button', { name: /^Correct:/ }).click()
  const dialog = page.getByRole('dialog')
  const save = async () => {
    await dialog.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(salary).toBeVisible()
  }
  await dialog.getByLabel('Actual amount (€)').fill('2160')
  await save()
  await expect(salary).toContainText('Variance 10,00')
  await page.getByRole('button', { name: `Confirm as planned: Rent ${suffix}` }).click()
  await expect(page.getByRole('button', { name: `Confirm as planned: Rent ${suffix}` })).toHaveCount(0)
  await page.getByRole('button', { name: `Edit total for ${category}` }).click()
  await choose(dialog.getByLabel('Count toward spending'), 'Entered monthly total')
  await dialog.getByLabel('Monthly total (€)').fill('320')
  await dialog.getByLabel('Approximate amount').check()
  await dialog.getByRole('checkbox', { name: new RegExp('Groceries ' + suffix) }).check()
  await save()
  await expect(page.getByRole('region', { name: 'Flexible category totals' })).toContainText('Approximate monthly total')
  const ticket = `Fictional basket ${suffix}`
  await page.getByRole('button', { name: 'Manual item', exact: true }).click()
  await dialog.getByLabel('Name', { exact: true }).fill(ticket)
  await dialog.getByLabel('Category', { exact: true }).fill(category)
  await dialog.getByLabel('Actual amount (€)').fill('23.50')
  await dialog.getByLabel('Booking date').fill(month + '-05')
  await save()
  const header = 'Booking Date,Value Date,Partner Name,Partner Iban,Type,Payment Reference,Account Name,Amount (EUR),Original Amount,Original Currency,Exchange Rate'
  const record = (label: string, value: string) => [month + '-05', month + '-05', label, '', 'Card', 'Fictional payment', 'Current', value, '', '', ''].join(',')
  const records = [header, record(ticket, '-23.50'), record('Fictional corner shop', '-7.25')]
  const account = `fictional-current-${suffix}`
  const preview = async (rows: string[]) => {
    await page.getByRole('button', { name: 'Import statement' }).click()
    await choose(dialog.getByLabel('Statement format'), 'N26 personal activity CSV')
    await choose(dialog.getByLabel('Account owner'), person.name)
    await dialog.getByRole('combobox', { name: 'Account identifier' }).fill(account)
    await dialog.getByLabel('Statement CSV').setInputFiles({ name: 'fictional.csv', mimeType: 'text/csv', buffer: Buffer.from(rows.join('\n')) })
    await dialog.getByRole('button', { name: 'Preview statement' }).click()
    await expect(dialog.getByRole('article', { name: 'Statement row 2' })).toBeVisible()
  }
  const apply = async () => {
    await dialog.getByRole('button', { name: 'Apply selected rows' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(salary).toBeVisible()
  }
  await preview(records)
  const first = dialog.getByRole('article', { name: 'Statement row 2' })
  await first.getByRole('button', { name: 'Review choices' }).click()
  await first.getByRole('button', { name: new RegExp('Manual item.*' + ticket) }).click()
  const second = dialog.getByRole('article', { name: 'Statement row 3' })
  await second.getByRole('button', { name: 'Review choices' }).click()
  await choose(second.getByLabel('Classification'), 'Expense')
  await second.getByLabel('Category', { exact: true }).fill(category)
  await page.getByRole('option', { name: category, exact: true }).click()
  await apply()
  await expect(page.getByRole('region', { name: 'Recorded cash' }).getByText(ticket, { exact: true })).toHaveCount(1)
  await page.getByRole('button', { name: `Edit total for ${category}` }).click()
  await choose(dialog.getByLabel('Count toward spending'), 'Itemized bookings and manual items')
  await save()
  const food = page.getByRole('region', { name: 'Flexible category totals' }).getByRole('article').filter({ hasText: category })
  await expect(food).toContainText('Actual 30,75')
  await page.getByRole('button', { name: `Finish itemized review for ${category}` }).click()
  await expect(dialog.getByLabel('Itemized review complete')).toBeChecked()
  await save()
  await expect(food).toContainText('Itemized review complete')
  const estimate = page.locator(`[data-review-occurrence="one-off:review-groceries-${suffix}"]`)
  await expect(estimate).toContainText('Covered by category review')
  await page.getByRole('button', { name: `Reopen review for ${category}` }).click()
  await save()
  await expect(estimate).toContainText('Awaiting confirmation')
  await preview(records)
  await expect(dialog.getByRole('status')).toContainText('already applied')
  await expect(dialog.getByRole('button', { name: 'Apply selected rows' })).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Close', exact: true }).last().click()
  await preview([...records, record('Fictional unclassified booking', '-1.10')])
  await expect(first).toContainText('Possible duplicate')
  await choose(first.getByLabel('Row action'), 'Reuse saved booking')
  await choose(second.getByLabel('Row action'), 'Reuse saved booking')
  await apply()
  await expect(food).toContainText('Actual 30,75')
  await expect(page.getByRole('region', { name: 'Statement bookings' })).toContainText('Unresolved')
  for (const width of [320, 375, 1024, 1440]) {
    await page.setViewportSize({ width, height: 800 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  }
})

test('partial Trade Republic activity links neutral transfers, refunds and split expenses after a stale preview', async ({ page, request }) => {
  const suffix = Date.now()
  const month = '2033-06'
  const owner = await (await request.post('/api/v1/persons', { data: { name: `Fictional pilot owner ${suffix}` } })).json()
  const base = '/api/v1/review'
  const nheader = 'Booking Date,Value Date,Partner Name,Partner Iban,Type,Payment Reference,Account Name,Amount (EUR),Original Amount,Original Currency,Exchange Rate'
  const rows = [
    ['Outbound', 'Transfer', '-40.00'], ['Store', 'Card payment', '-10'], ['Return', 'Refund', '3'],
  ].map(([label, type, value]) => [month + '-01', month + '-01', label + suffix, '', type, 'Fictional booking', 'Current', value, '', '', ''].join(','))
  const n26 = { provider: 'n26', owner_id: owner.id, account_id: 'current-' + suffix, csv: [nheader, ...rows].join('\n') }
  const preview = await (await request.post(base + '/statements/preview', { data: n26 })).json()
  expect((await request.post(base + '/statements/apply', { data: {
    ...n26, revision: preview.revision, fingerprint: preview.fingerprint, choices: [
      { row: 2, action: 'accept' }, { row: 3, action: 'accept', decision: { kind: 'expense', category: 'Fictional travel ' + suffix } }, { row: 4, action: 'accept' },
    ],
  } })).ok()).toBe(true)
  await page.goto('/review?month=' + month)
  await page.getByRole('button', { name: 'Review booking Return' + suffix }).click()
  const dialog = page.getByRole('dialog')
  await choose(dialog.getByLabel('Classification'), 'Linked refund')
  await choose(dialog.getByLabel('Original expense allocation'), /Store/)
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Recorded cash' })).toContainText('Linked refund')
  const header = 'datetime,date,account_type,category,type,asset_class,name,symbol,shares,price,amount,fee,tax,currency,original_amount,original_currency,fx_rate,description,transaction_id,counterparty_name,counterparty_iban,payment_reference,mcc_code'
  const trRows = [['deposit', '40', 'Funding'], ['Card payment', '-12', 'Dinner'], ['BUY', '-100', 'Fund']].map(([type, value, label]) =>
    [month + '-02T12:15:00Z', month + '-02', 'Trading', '', type, '', label, '', '', '', value, '1.00', '0.25', 'EUR', '', '', '', '', label+'-'+suffix, label+suffix, '', 'Fictional booking', ''].join(','))
  await page.getByRole('button', { name: 'Import statement' }).click()
  await choose(dialog.getByLabel('Statement format'), 'Trade Republic partial activity CSV')
  await choose(dialog.getByLabel('Account owner'), owner.name)
  await dialog.getByRole('combobox', { name: 'Account identifier' }).fill('broker-' + suffix)
  await dialog.getByLabel('Statement CSV').setInputFiles({ name: 'fictional-partial.csv', mimeType: 'text/csv', buffer: Buffer.from([header, ...trRows].join('\n')) })
  await dialog.getByRole('button', { name: 'Preview statement' }).click()
  await expect(dialog.getByText('Trade Republic partial activity · Cash balance unknown')).toBeVisible()
  const revision = (await (await request.get(base)).json()).revision
  expect((await request.post(base + '/edit', { data: { revision, change: { kind: 'item', id: 'outside-'+suffix, date: month + '-03',
    bucket: 'flexible', label: 'Fictional separate edit', category: 'Other', amount_cents: 0 } } })).ok()).toBe(true)
  await dialog.getByRole('button', { name: 'Apply selected rows' }).click()
  await expect(dialog.getByRole('alert')).toContainText('changed')
  await dialog.getByRole('button', { name: 'Preview again' }).click()
  const funding = dialog.getByRole('article', { name: 'Statement row 2' })
  await funding.getByRole('button', { name: 'Review choices' }).click()
  await funding.getByRole('button', { name: /Household transfer.*Outbound/ }).click()
  const dinner = dialog.getByRole('article', { name: 'Statement row 3' })
  await dinner.getByRole('button', { name: 'Review choices' }).click()
  await choose(dinner.getByLabel('Classification'), 'Split allocation')
  await dinner.getByLabel('Allocation amount (€)').nth(0).fill('5')
  await dinner.getByLabel('Category', { exact: true }).nth(0).fill('Fictional travel ' + suffix)
  await dinner.getByLabel('Allocation amount (€)').nth(1).fill('7')
  await dinner.getByLabel('Category', { exact: true }).nth(1).fill('Fictional food ' + suffix)
  const investment = dialog.getByRole('article', { name: 'Statement row 4' })
  await investment.getByRole('button', { name: 'Review choices' }).click()
  await choose(investment.getByLabel('Classification'), 'Excluded')
  await dialog.getByRole('button', { name: 'Apply selected rows' }).click()
  await expect(dialog).toHaveCount(0)
  const travel = page.getByRole('region', { name: 'Flexible category totals' }).getByRole('article').filter({ hasText: 'Fictional travel ' + suffix })
  await expect(travel).toContainText('Actual 12,00')
  const bookings = page.getByRole('region', { name: 'Statement bookings' })
  await expect(bookings.getByRole('article').filter({ hasText: 'Outbound'+suffix })).toContainText('Household transfer')
  await expect(bookings.getByRole('article').filter({ hasText: 'Funding'+suffix })).toContainText('Household transfer')
  await expect(bookings.getByRole('article').filter({ hasText: 'Dinner'+suffix })).toContainText('Split · 2 allocations')
  await expect(bookings.getByRole('article').filter({ hasText: 'Fund'+suffix })).toContainText('Excluded')
})

test('whole-category total includes a separately confirmed bill and shows any discrepancy', async ({ page, request }) => {
  const suffix = Date.now()
  const month = '2029-12'
  const name = `Fictional bill ${suffix}`
  const group = `Fictional costs ${suffix}`
  const plan: BudgetState = await (await request.get('/api/v1/budget')).json()
  plan.budget.one_offs.push({ id: 'bill-' + suffix, label: name, category: group, bucket: 'flexible', amount_cents: 9000, timing: { month, due: { day: 5, confidence: 'known' } } })
  expect((await request.put('/api/v1/budget', { data: plan })).ok()).toBe(true)
  await page.goto('/review?month=' + month)
  const editor = page.getByRole('dialog')
  const row = page.getByRole('region', { name: 'Flexible category totals' }).getByRole('article').filter({ hasText: group })
  await row.getByRole('button', { name: `Edit total for ${group}` }).click()
  await choose(editor.getByLabel('Count toward spending'), 'Entered monthly total')
  await editor.getByLabel('Monthly total (€)').fill('85')
  await expect(editor.getByRole('checkbox', { name: new RegExp(name) })).not.toBeChecked()
  await editor.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('button', { name: `Confirm as planned: ${name}` }).click()
  await expect(row).toContainText('Actual 85,00')
  await expect(row).toContainText('Net itemized 90,00')
  await expect(row).toContainText('Recorded details exceed the entered total by 5,00')
  await row.getByRole('button', { name: `Edit total for ${group}` }).click()
  await choose(editor.getByLabel('Count toward spending'), 'Itemized bookings and manual items')
  await editor.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(row).toContainText('Actual 90,00')
  await expect(row).not.toContainText('exceed')
})
