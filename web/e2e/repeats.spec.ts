import type { APIRequestContext, Locator, Page } from '@playwright/test'
import { addPocket, editMonth, getMonth, monthFromNow, willowHousehold, willowMonth } from './budget-household'
import { choose } from './choose'
import { expect, test } from './household-fixture'
import en from '../src/locales/en.json' with { type: 'json' }
import de from '../src/locales/de.json' with { type: 'json' }
import hr from '../src/locales/hr.json' with { type: 'json' }

const left = (page: Page) => page.getByTestId('budget-remaining')
const line = (page: Page, name: string) => page.locator('.plan-row').filter({ has: page.getByRole('button', { name: 'Edit ' + name, exact: true }) })
const later = (page: Page, part: string) => page.locator(`#plan-${part} .later-list`)
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true })
const confirmation = (page: Page) => page.locator('dialog.danger-confirm')
const field = (form: Locator, name: string) => form.getByRole('combobox', { name, exact: true })

async function menu(page: Page, name: string, action: string) {
  await page.getByRole('button', { name: 'More options for ' + name, exact: true }).click()
  await page.getByRole('menuitem', { name: action, exact: true }).click()
}

async function save(form: Locator) {
  await form.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(form).toBeHidden()
}

async function household(request: APIRequestContext, month = '2031-01') {
  const ids = await willowHousehold(request)
  const holidays = await addPocket(request, { name: 'Holidays' })
  const plan = willowMonth(ids, holidays.id)
  await editMonth(request, month, { ...plan, wealth: [{ asset_id: ids.fund, amount_cents: 90000, day: 5 }] })
  return ids
}

async function addFee(request: APIRequestContext, category_id: string, first: string, amount_cents = 5508, month = '2031-01') {
  const { costs, pockets } = await editMonth(request, month, {
    costs: [{ name: 'Broadcast fee', category_id, amount_cents, day: 15, pocket: 'Bills', repeat: { every: 3, first } }],
    pockets: [{ pocket: 'Bills', amount_cents: 1836 }],
  })
  return { costs, bills: pockets.find(({ name }) => name === 'Bills')!.id }
}

const copy = async (page: Page, month: string) => {
  await page.goto('/budget?month=' + month)
  await page.getByRole('button', { name: /^Copy \w+ 2031$/ }).click()
  await expect(left(page)).toBeVisible()
}

test('a bill every three months is saved for each month, paid from its pocket and never copied twice', async ({ page, request }) => {
  await household(request)
  await page.goto('/budget?month=2031-01')
  await expect(left(page)).toHaveText('0,00 €')
  await page.locator('#plan-costs').getByRole('button', { name: 'Add cost', exact: true }).click()
  const form = dialog(page, 'Add cost')
  await form.getByLabel('Name', { exact: true }).fill('Broadcast fee')
  await field(form, 'Category').fill('Housing')
  await form.getByLabel('Amount (€)').fill('55,08')
  await expect(field(form, 'Next due')).toHaveCount(0)
  await expect(field(form, 'Paid from')).toHaveValue('This month’s income')
  await choose(field(form, 'Repeats'), 'Every 3 months')
  await choose(field(form, 'Next due'), 'March 2031')
  await expect(form.getByRole('checkbox')).toHaveCount(0)
  await field(form, 'Paid from').click()
  await expect(page.getByRole('option')).toHaveText(['This month’s income', 'Holidays'])
  await page.keyboard.type('Bills')
  await page.keyboard.press('Tab')
  await expect(form.getByRole('checkbox', { name: 'Put 18,36 € a month into Bills from January 2031' })).toBeChecked()
  await expect(form).toContainText('Planned for March 2031 and then every 3 months.')
  await save(form)
  await expect(line(page, 'Broadcast fee')).toHaveCount(0)
  await expect(left(page)).toHaveText('−18,36 €')
  await page.getByRole('textbox', { name: 'Holidays (€)' }).fill('381,64')
  await page.getByRole('textbox', { name: 'Holidays (€)' }).blur()
  await expect(left(page)).toHaveText('0,00 €')

  for (const month of ['2031-02', '2031-03', '2031-04', '2031-05', '2031-06']) {
    await copy(page, month)
    const due = ['2031-03', '2031-06'].includes(month)
    await expect(line(page, 'Broadcast fee')).toHaveCount(due ? 1 : 0)
    await expect(left(page)).toHaveText('0,00 €')
    await expect(line(page, 'Bills')).toContainText(`Balance ${{ '2031-02': '36,72', '2031-04': '18,36', '2031-05': '36,72' }[month] ?? '0,00'} €`)
    if (!due) continue
    await expect(page.locator('.cost-group').last()).toContainText('Paid from pockets')
    await expect(line(page, 'Broadcast fee')).toContainText('from Bills · every 3 months')
    await expect(page.locator('#plan-costs header strong')).toHaveText('1.700,00 €')
    await expect(page.locator('.plan-spent')).toHaveText('Spent 1.755,08 € · Kept 1.244,92 €')
  }
})

test('a month that is not filled shows what a copy gives', async ({ page, request }) => {
  const { housing } = await household(request)
  await addFee(request, housing, '2031-02')
  await page.goto('/calendar?month=2031-02')
  const note = page.locator('.copy-note')
  await expect(note).toContainText('February 2031 is not filled yet. This is what a copy of January 2031 gives.')
  const rent = page.locator('[data-date="2031-02-28"]').getByRole('button', { name: /^Rent/ })
  const fee = page.locator('[data-date="2031-02-15"]').getByRole('button', { name: /^Broadcast fee .*, Repeats$/ })
  await expect(rent).toBeDisabled()
  await expect(page.locator('.calendar-payment.expected')).toHaveCount(5)
  await expect(page.getByRole('button', { name: /^Add cost on/ })).toHaveCount(0)

  await fee.click()
  const form = dialog(page, 'Edit Broadcast fee')
  await expect(form).toContainText('This changes February 2031 and later months that are not filled yet.')
  await field(form, 'Repeats').click()
  await expect(page.getByRole('option')).toHaveText(['Every 2 months', 'Every 3 months', 'Every 6 months', 'Every year', 'Every 2 years'])
  await page.keyboard.press('Escape')
  await form.getByLabel('Amount (€)').fill('60')
  await save(form)
  expect((await getMonth(request, '2031-02')).filled).toBe(false)
  await expect(fee).toContainText('60,00 €')

  await page.setViewportSize({ width: 390, height: 844 })
  await expect(fee).toBeVisible()
  await expect(page.locator('.map-day').nth(1)).toBeDisabled()
  await note.getByRole('button', { name: 'Copy January 2031' }).click()
  await expect(note).toHaveCount(0)
  await expect(rent).toBeEnabled()
  await expect(page.locator('.calendar-payment.expected')).toHaveCount(0)
  await expect(fee).toBeVisible()
})

test('later items change, move, lose one month or stop', async ({ page, request }) => {
  const { housing } = await household(request)
  await addFee(request, housing, '2031-02')
  await page.goto('/budget?month=2031-01')
  await later(page, 'costs').getByText('Coming later (1)').click()
  await expect(later(page, 'costs').getByRole('listitem')).toHaveText('Broadcast feeFebruary 2031, every 3 months55,08 €')
  await expect.poll(() => page.evaluate(() => localStorage.getItem('wealthtrack-later-costs'))).toBe('true')
  await page.reload()
  await later(page, 'costs').getByRole('button', { name: 'Edit Broadcast fee' }).click()
  const form = dialog(page, 'Edit Broadcast fee')
  await form.getByLabel('Amount (€)').fill('58')
  await choose(field(form, 'Repeats'), 'Every 2 months')
  await choose(field(form, 'Next due'), 'January 2031')
  await expect(form.getByRole('checkbox')).toHaveCount(0)
  await save(form)
  await expect(line(page, 'Broadcast fee')).toContainText('every 2 months')
  await copy(page, '2031-02')
  await copy(page, '2031-03')
  await expect(page.getByRole('textbox', { name: 'Broadcast fee (€)' })).toHaveValue('58,00')

  await line(page, 'Broadcast fee').getByRole('button', { name: 'Edit Broadcast fee' }).click()
  await choose(field(form, 'Next due'), 'April 2031')
  await expect(form).toContainText('This removes it from March 2031.')
  await save(form)
  await expect(line(page, 'Broadcast fee')).toHaveCount(0)
  await expect(later(page, 'costs')).toContainText('April 2031, every 2 months')
  await copy(page, '2031-04')

  await menu(page, 'Broadcast fee', 'Remove')
  await expect(confirmation(page)).toContainText('“Stop repeating” removes it from April 2031 and all later months.')
  await confirmation(page).getByRole('button', { name: 'Cancel' }).click()
  await expect(line(page, 'Broadcast fee')).toHaveCount(1)
  await menu(page, 'Broadcast fee', 'Remove')
  await confirmation(page).getByRole('button', { name: 'Only April 2031' }).click()
  await expect(line(page, 'Broadcast fee')).toHaveCount(0)
  await expect(later(page, 'costs')).toContainText('June 2031, every 2 months')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(line(page, 'Broadcast fee')).toContainText('from Bills · every 2 months')
  await expect(later(page, 'costs')).toHaveCount(0)

  await line(page, 'Broadcast fee').getByRole('button', { name: 'Edit Broadcast fee' }).click()
  await form.getByRole('button', { name: 'Remove', exact: true }).click()
  await confirmation(page).getByRole('button', { name: 'Stop repeating' }).click()
  await expect(form).toBeHidden()
  await expect(line(page, 'Broadcast fee')).toHaveCount(0)
  await expect(later(page, 'costs')).toHaveCount(0)
  expect((await getMonth(request, '2031-01')).costs.map(row => row.name)).toContain('Broadcast fee')
})

test('a cost for one month stays there and a yearly income comes back on its own', async ({ page, request }) => {
  await household(request)
  await page.goto('/budget?month=2031-01')
  await page.locator('#plan-costs').getByRole('button', { name: 'Add cost to Food' }).click()
  const cost = dialog(page, 'Add cost')
  await cost.getByLabel('Name', { exact: true }).fill('Birthday dinner')
  await cost.getByLabel('Amount (€)').fill('80')
  await choose(field(cost, 'Repeats'), 'Just once')
  await expect(cost).toContainText('This only changes January 2031.')
  await save(cost)
  await expect(line(page, 'Birthday dinner')).toContainText('just once')

  await page.getByRole('button', { name: 'Add income', exact: true }).click()
  const income = dialog(page, 'Add income')
  await choose(field(income, 'Income source'), 'New income source')
  await income.getByLabel('Name', { exact: true }).fill('Tax refund')
  await choose(field(income, 'Person'), 'Aster Willow')
  await income.getByLabel('Amount (€)').fill('350')
  await choose(field(income, 'Repeats'), 'Every year')
  await choose(field(income, 'Next due'), 'February 2031')
  await save(income)
  await expect(line(page, 'Tax refund')).toHaveCount(0)
  await later(page, 'income').getByText('Coming later (1)').click()
  await expect(later(page, 'income')).toContainText('February 2031, every year')

  await page.getByRole('button', { name: 'Add income', exact: true }).click()
  await choose(field(income, 'Income source'), 'Tax refund · Aster Willow')
  await expect(income.getByLabel('Amount (€)')).toHaveValue('350,00')
  await expect(field(income, 'Repeats')).toHaveText('Every year')
  await choose(field(income, 'Income source'), 'Child support · Briar Willow')
  await expect(income.getByLabel('Amount (€)')).toHaveValue('')
  await expect(field(income, 'Repeats')).toHaveText('Every month')
  await income.getByRole('button', { name: 'Cancel' }).click()

  await copy(page, '2031-02')
  await expect(line(page, 'Tax refund')).toContainText('every year')
  await expect(line(page, 'Birthday dinner')).toHaveCount(0)
  await copy(page, '2031-03')
  await expect(line(page, 'Tax refund')).toHaveCount(0)
  await expect(line(page, 'Lantern Works')).toHaveCount(1)
})

test('a pocket says what its bills need and when it runs short', async ({ page, request }) => {
  const { housing } = await household(request)
  await addFee(request, housing, '2031-03', 9000)
  await page.goto('/budget?month=2031-01')
  const bills = line(page, 'Bills')
  await expect(bills).toContainText('Balance 18,36 € · bills need 30,00 €')
  await expect(bills.locator('.short')).toHaveText('34,92 € short in March 2031')
  await menu(page, 'Bills', 'Set to 30,00 €')
  await expect(page.getByRole('textbox', { name: 'Bills (€)' })).toHaveValue('30,00')
  await expect(bills.locator('.short')).toHaveCount(0)
  await expect(bills).not.toContainText('bills need')

  await page.goto('/pockets?month=2031-01')
  await page.getByRole('button', { name: /^Bills/ }).click()
  const list = page.getByRole('region', { name: 'Bills from this pocket' })
  await expect(list.getByRole('listitem')).toHaveText('Broadcast feeevery 3 months, next March 203190,00 €30,00 € a month')
  await expect(list).toContainText('Total a month30,00 €')
  await list.getByRole('button', { name: 'Edit Broadcast fee' }).click()
  await dialog(page, 'Edit Broadcast fee').getByLabel('Amount (€)').fill('60')
  await save(dialog(page, 'Edit Broadcast fee'))
  await expect(list).toContainText('20,00 € a month')
})

test('the start page looks into a month that is not filled yet', async ({ page, request }) => {
  const [month, next] = [monthFromNow(0), monthFromNow(1)]
  const { housing } = await household(request, month)
  await addFee(request, housing, next, 5508, month)
  await page.goto('/?month=' + next)
  const fee = page.locator('.scheduled-rows').getByRole('link', { name: /Broadcast fee/ })
  await expect(fee).toContainText('−55,08 €')
  await fee.click()
  await expect(page).toHaveURL('/calendar?month=' + next)
  await expect(page.locator('.copy-note')).toBeVisible()
})

test('the keyboard comes back to where a repeating item was opened', async ({ page, request }) => {
  const { housing } = await household(request)
  await addFee(request, housing, '2031-02')
  const form = dialog(page, 'Edit Broadcast fee')
  const open = async (opener: Locator) => {
    await opener.focus()
    await page.keyboard.press('Enter')
    await expect(form.getByLabel('Name', { exact: true })).toBeFocused()
  }
  const openAndClose = async (opener: Locator) => {
    await open(opener)
    await page.keyboard.press('Escape')
    await expect(form).toBeHidden()
    await expect(opener).toBeFocused()
  }
  await page.goto('/budget?month=2031-01')
  const fee = later(page, 'costs').getByRole('button', { name: 'Edit Broadcast fee' })
  await later(page, 'costs').locator('summary').focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await expect(fee).toBeFocused()
  await openAndClose(fee)

  await open(fee)
  await form.getByLabel('Day (optional)').focus()
  for (const name of ['Repeats', 'Next due', 'Paid from']) {
    await page.keyboard.press('Tab')
    await expect(field(form, name)).toBeFocused()
  }
  await form.getByRole('button', { name: 'Remove', exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect(confirmation(page).getByRole('button', { name: 'Cancel' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(confirmation(page).getByRole('button', { name: 'Stop repeating' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(confirmation(page)).toHaveCount(0)
  await expect(form.getByRole('button', { name: 'Remove', exact: true })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(fee).toBeFocused()

  await page.goto('/pockets?month=2031-01')
  await page.getByRole('button', { name: /^Bills/ }).click()
  await openAndClose(page.getByRole('region', { name: 'Bills from this pocket' }).getByRole('button', { name: 'Edit Broadcast fee' }))
  await page.goto('/calendar?month=2031-02')
  await openAndClose(page.getByRole('button', { name: /^Broadcast fee/ }))
})

test('on a phone a yearly bill joins a pocket and opens from anywhere in its row', async ({ page, request }) => {
  await household(request)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/budget?month=2031-01')
  await page.locator('#plan-costs').getByRole('button', { name: 'Add cost', exact: true }).click()
  const form = dialog(page, 'Add cost')
  await form.getByLabel('Name', { exact: true }).fill('Garden tools')
  await field(form, 'Category').fill('Housing')
  await form.getByLabel('Amount (€)').fill('45')
  await choose(field(form, 'Repeats'), 'Every year')
  await choose(field(form, 'Next due'), 'June 2031')
  await choose(field(form, 'Paid from'), 'Holidays')
  await expect(form.getByRole('checkbox', { name: 'Put 3,75 € a month into Holidays from January 2031' })).toBeChecked()
  await save(form)
  await expect(page.getByRole('textbox', { name: 'Holidays (€)' })).toHaveValue('403,75')

  const edit = dialog(page, 'Edit Garden tools')
  const tap = async (row: Locator) => {
    await row.scrollIntoViewIfNeeded()
    const { x, y, width, height } = (await row.boundingBox())!
    await page.mouse.click(x + width - 4, y + height / 2)
    await expect(edit).toBeVisible()
  }
  await later(page, 'costs').getByText('Coming later (1)').click()
  await tap(later(page, 'costs').getByRole('listitem'))
  await edit.getByLabel('Amount (€)').fill('48')
  await save(edit)
  await expect(later(page, 'costs').getByRole('listitem')).toContainText('48,00 €')

  await page.goto('/pockets?month=2031-01')
  await page.getByRole('button', { name: /^Holidays/ }).click()
  const bill = page.getByRole('region', { name: 'Bills from this pocket' }).getByRole('listitem')
  await expect(bill).toContainText('every year, next June 2031')
  await tap(bill)
  await edit.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(confirmation(page).getByRole('button')).toHaveText(['Cancel', 'Stop repeating'])
  await confirmation(page).getByRole('button', { name: 'Stop repeating' }).click()
  await expect(edit).toBeHidden()
  await expect(bill).toHaveCount(0)
})

test('a yearly income can stop and a pocket with bills stays open', async ({ page, request }) => {
  const { housing, support } = await household(request)
  await addFee(request, housing, '2031-02')
  await editMonth(request, '2031-01', { income: [{ asset_id: support, amount_cents: 25000, day: 20, repeat: { every: 12, first: '2031-01' } }] })
  await page.goto('/budget?month=2031-01')
  await expect(line(page, 'Child support')).toContainText('every year')
  await menu(page, 'Child support', 'Remove')
  await expect(confirmation(page).getByRole('button')).toHaveText(['Cancel', 'Only January 2031', 'Stop repeating'])
  await confirmation(page).getByRole('button', { name: 'Only January 2031' }).click()
  await expect(line(page, 'Child support')).toHaveCount(0)
  await later(page, 'income').getByText('Coming later (1)').click()
  await expect(later(page, 'income')).toContainText('January 2032, every year')
  await later(page, 'income').getByRole('button', { name: 'Edit Child support' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Remove', exact: true }).click()
  await confirmation(page).getByRole('button', { name: 'Stop repeating' }).click()
  await expect(later(page, 'income')).toHaveCount(0)

  await page.goto('/pockets?month=2031-01')
  await menu(page, 'Bills', 'Edit pocket')
  const pocket = dialog(page, 'Edit Bills')
  await pocket.getByRole('button', { name: 'Remove', exact: true }).click()
  await confirmation(page).getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(pocket.getByRole('alert')).toHaveText('Bills are paid from this pocket. Change them first.')
  await expect(pocket.getByRole('button', { name: 'Remove', exact: true })).toBeFocused()
})

test('without a filled month the calendar shows only what repeats', async ({ page, request }) => {
  const { housing } = await willowHousehold(request)
  await editMonth(request, '2031-01', { costs: [{ name: 'Broadcast fee', category_id: housing, amount_cents: 5508, day: 15, repeat: { every: 3, first: '2031-02' } }] })
  await page.goto('/calendar?month=2031-02')
  await expect(page.locator('.copy-note')).toHaveText('February 2031 is not filled yet. These are your repeating items.')
  await expect(page.locator('.calendar-payment.expected')).toHaveCount(1)
  await page.getByRole('button', { name: 'Agenda view' }).click()
  await expect(page.locator('[data-date="2031-02-15"] .calendar-payment')).toHaveText('Broadcast fee55,08 €')
})

for (const [language, text] of Object.entries({ en, de, hr })) {
  test(`repeating items fit a phone in ${language}`, async ({ page, request }) => {
    const { housing } = await household(request)
    const { costs } = await addFee(request, housing, '2031-01')
    await page.addInitScript(value => localStorage.setItem('willow-language', value), language)
    await page.setViewportSize({ width: 390, height: 844 })
    const overflow = () => page.evaluate(() => [...document.querySelectorAll('.wt-sheet, .danger-confirm, .pocket-bills, .plan, .calendar-frame')]
      .filter(box => box.scrollWidth > box.clientWidth + 1).map(box => box.className).concat(document.documentElement.scrollWidth > innerWidth ? ['page'] : []))
    await page.goto('/budget?month=2031-01&item=cost:' + costs.find(({ name }) => name === 'Broadcast fee')!.id)
    const form = page.locator('.wt-sheet')
    await choose(field(form, text.repeats), text.every6Months)
    expect(await form.locator('.p-select-label').evaluateAll(labels => labels.map(label => label.clientHeight).filter(height => height > 48))).toEqual([])
    expect(await overflow()).toEqual([])
    await form.getByRole('button', { name: text.remove, exact: true }).click()
    await expect(confirmation(page)).toContainText(text.stopRepeating)
    expect(await overflow()).toEqual([])
    await confirmation(page).getByRole('button', { name: text.cancel }).click()
    await page.goto('/pockets?month=2031-01')
    await page.getByRole('button', { name: /^Bills/ }).click()
    await expect(page.locator('.pocket-bills')).toContainText(text.billsTotal)
    expect(await overflow()).toEqual([])
    await page.goto('/calendar?month=2031-02')
    await expect(page.locator('.copy-note')).toBeVisible()
    expect(await overflow()).toEqual([])
  })
}
