import type { APIRequestContext, Locator, Page } from '@playwright/test'
import { addMove, addPocket, copyMonth, create, editMonth, getMonth, monthFromNow, willowHousehold } from './budget-household'
import { choose, optionNames } from './choose'
import { expect, test } from './household-fixture'
import { formatEur, formatMonth } from '../src/utils/format'

const card = (page: Page) => page.locator('.plan-columns').getByRole('region', { name: 'Investing & loans', exact: true })
const row = (page: Page, name: string) => card(page).locator('.plan-row').filter({ has: page.getByRole('link', { name, exact: true }) })
const parts = (page: Page, name: string) => row(page, name).getByRole('listitem')
const left = (page: Page) => page.getByTestId('budget-remaining')
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true })
const euro = (cents: number) => formatEur(cents / 100)

async function menu(page: Page, name: string, action: string) {
  await row(page, name).getByRole('button', { name: /^More options/ }).click()
  await page.getByRole('menuitem', { name: action, exact: true }).click()
}
async function save(form: Locator) {
  await form.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(form).toBeHidden()
}
async function household(request: APIRequestContext) {
  const ids = await willowHousehold(request)
  const bank = await addPocket(request, { name: 'Harbour bank', starting: { date: '2020-01-01', amount_cents: 200000 } })
  const reserve = await addPocket(request, { name: 'Reserve', starting: { date: '2020-01-01', amount_cents: 80000 } })
  return { ...ids, bank: bank.id, reserve: reserve.id }
}
const payment = (pocket: string, item: string, date: string, amount_cents: number, note = '') => ({ date, from: { kind: 'pocket' as const, id: pocket }, to: { kind: 'wealth' as const, id: item }, amount_cents, note })
const income = (ids: { salary: string }, amount_cents: number) => [{ asset_id: ids.salary, amount_cents }]

test('a loan paid from a pocket shows its full amount and the plan of the month stays the same', async ({ page, request }) => {
  const ids = await household(request)
  const month = monthFromNow(0)
  await create(request, 'data-points/batch', { items: [{ asset_id: ids.loan, year_month: monthFromNow(-1), value: -9000 }, { asset_id: ids.fund, year_month: monthFromNow(-1), value: 12000 }] })
  const planned = await editMonth(request, month, { income: income(ids, 105000), wealth: [{ asset_id: ids.loan, amount_cents: 100000, day: 5 }, { asset_id: ids.fund, amount_cents: 5000 }] })
  const worth = async () => (await (await request.get('/api/v1/summary?range=1y')).json()).current_total
  const debt = async () => (await (await request.get('/api/v1/summary?range=1y')).json()).total_liabilities
  const [worthBefore, debtBefore] = [await worth(), await debt()]
  await page.goto('/budget?month=' + month)
  await expect(card(page)).not.toContainText('from income')

  await menu(page, 'Car loan', 'Pay from pocket')
  const form = dialog(page, 'Pay from pocket · Car loan')
  await expect(form.getByRole('combobox')).toHaveCount(1)
  await form.getByRole('combobox', { name: 'Pocket', exact: true }).click()
  await expect(page.getByRole('option')).toHaveText([/^Harbour bank/, /^Reserve/])
  await page.keyboard.press('Escape')
  await form.getByLabel('Amount (€)', { exact: true }).fill('100')
  await form.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(form.getByRole('alert')).toHaveText('Choose an option.')
  await choose(form.getByRole('combobox', { name: 'Pocket', exact: true }), /^Harbour bank/)
  await expect(form.locator('.move-preview')).toContainText('Car loan9.000,00 € 8.900,00 €')
  await form.getByLabel('Date', { exact: true }).fill(month + '-14')
  await form.getByLabel('Note (optional)').fill('Extra')
  await save(form)

  await expect(row(page, 'Car loan').locator('> .plan-amount')).toHaveText('1.100,00 €')
  await expect(parts(page, 'Car loan')).toHaveText([/^from income · 5th\s*1.000,00/, /from Harbour bank · 14th\s*100,00/])
  await expect(row(page, 'Index fund')).toContainText('from income')
  await expect(card(page).locator('header strong')).toHaveText('1.150,00 €')
  await expect(page.locator('.funnel').getByRole('button', { name: 'Investing & loans' })).toContainText('1.150,00 €')
  await expect(page.locator('.funnel').getByRole('button', { name: 'From pockets' })).toContainText('100,00 €')
  await expect(left(page)).toHaveText('0,00 €')
  const after = await getMonth(request, month)
  expect(after.totals).toEqual(planned.totals)
  expect(after.pockets.find(({ id }) => id === ids.bank)?.balance_cents).toBe(190000)
  expect([await worth(), await debt()]).toEqual([worthBefore, Math.round((Math.abs(debtBefore) - 100) * 100) / 100 * Math.sign(debtBefore)])
})

test('what several pockets pay for one item adds up, and each payment can be changed or removed', async ({ page, request }) => {
  const ids = await household(request)
  await create(request, 'data-points', { asset_id: ids.loan, year_month: '2030-12', value: -9000 })
  await editMonth(request, '2031-01', { income: income(ids, 5000), wealth: [{ asset_id: ids.fund, amount_cents: 5000 }] })
  await addMove(request, payment(ids.bank, ids.loan, '2031-01-20', 50000, 'By hand'))
  await page.goto('/budget?month=2031-01')
  const amount = row(page, 'Car loan').locator('> .plan-amount')
  await expect(amount).toHaveText('500,00 €')
  await expect(parts(page, 'Car loan')).toHaveText([/^\s*Note\s*from Harbour bank · 20th\s*$/])
  await expect(row(page, 'Car loan').getByRole('textbox')).toHaveCount(0)

  await addMove(request, payment(ids.reserve, ids.loan, '2031-01-03', 2550))
  await page.reload()
  await expect(amount).toHaveText('525,50 €')
  await expect(parts(page, 'Car loan')).toHaveText([/from Reserve · 3rd\s*25,50/, /from Harbour bank · 20th\s*500,00/])

  await parts(page, 'Car loan').getByRole('button', { name: /Harbour bank/ }).click()
  const edit = dialog(page, 'Edit move')
  await expect(edit.getByLabel('Note (optional)')).toHaveValue('By hand')
  await edit.getByLabel('Amount (€)', { exact: true }).fill('400')
  await save(edit)
  await expect(amount).toHaveText('425,50 €')
  await parts(page, 'Car loan').getByRole('button', { name: /Reserve/ }).click()
  await edit.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(edit).toBeHidden()
  await expect(amount).toHaveText('400,00 €')
  await expect(card(page).locator('header strong')).toHaveText('450,00 €')

  await menu(page, 'Car loan', 'Edit')
  const plan = dialog(page, 'Edit Car loan')
  await plan.getByLabel('Amount (€)', { exact: true }).fill('60')
  await save(plan)
  await expect(amount).toHaveText('460,00 €')
  const cell = page.getByRole('textbox', { name: 'Car loan (€)', exact: true })
  await cell.fill('70')
  await expect(amount).toHaveText('470,00 €')
  await expect(parts(page, 'Car loan').first()).toContainText('from income · was 60,00 €')
  await expect(left(page)).toHaveText('−70,00 €')
  await cell.press('Escape')
  await expect(amount).toHaveText('460,00 €')
})

test('an investment that only a pocket paid for has a row, also in a month without a plan', async ({ page, request }) => {
  const ids = await household(request)
  await addMove(request, payment(ids.bank, ids.fund, '2020-05-10', 30000))
  await page.goto('/budget?month=2020-05')
  await expect(row(page, 'Index fund').locator('> .plan-amount')).toHaveText('300,00 €')
  await expect(card(page).getByRole('textbox')).toHaveCount(0)
  await expect(card(page).locator('.plan-row')).toHaveCount(1)
  await menu(page, 'Index fund', 'Pay from pocket')
  await page.keyboard.press('Escape')

  await editMonth(request, '2020-05', { income: income(ids, 1000), wealth: [] , pockets: [{ pocket_id: ids.bank, amount_cents: 1000 }] })
  await editMonth(request, '2020-06', { pockets: [{ pocket_id: ids.bank, amount_cents: 0 }] })
  await page.goto('/budget?month=2020-05')
  await expect(row(page, 'Index fund')).toContainText('from Harbour bank · 10th')
  await page.goto('/budget?month=2020-07')
  await copyMonth(page, 'June 2020')
  await expect(card(page)).toBeVisible()
  await expect(row(page, 'Index fund')).toHaveCount(0)
})

test('the page of an item and of its property list what income and pockets paid', async ({ page, request }) => {
  const ids = await household(request)
  const month = monthFromNow(0)
  const property = await create(request, 'categories', { name: 'Property', type: 'asset', color: '#678ABC', projected_yearly_growth: 0 })
  const flat = await create(request, 'assets', { name: 'Harbour flat', category_id: property.id, person_id: ids.aster, projected_yearly_growth: null })
  const loan = await create(request, 'assets', { name: 'Flat loan', category_id: ids.loans, person_id: ids.aster, property_id: flat.id, projected_yearly_growth: null })
  await create(request, 'data-points/batch', { items: [{ asset_id: flat.id, year_month: month, value: 90000 }, { asset_id: loan.id, year_month: month, value: -50000 }] })
  await editMonth(request, month, { wealth: [{ asset_id: loan.id, amount_cents: 100000, note: 'By direct debit' }] })
  await addMove(request, payment(ids.bank, loan.id, month + '-14', 10000, 'Extra'))
  await page.goto('/data-points?asset=' + loan.id)
  const payments = page.getByRole('region', { name: 'Payments', exact: true })
  await expect(payments.getByRole('listitem')).toHaveText([/^14 .*Harbour bank\s*Extra\s*100,00/, new RegExp('^' + formatMonth(month, 'short') + /\s*Income\s*By direct debit\s*1\.000,00/.source)])
  await payments.getByRole('link', { name: /Harbour bank/ }).click()
  const edit = dialog(page, 'Edit move')
  await edit.getByLabel('Amount (€)', { exact: true }).fill('150')
  await save(edit)
  await expect(payments.getByRole('listitem').first()).toContainText('150,00 €')
  await payments.getByRole('link', { name: /Income/ }).click()
  await page.keyboard.press('Escape')

  await page.goto('/data-points?asset=' + flat.id)
  const money = page.locator('.linked-money')
  await expect(money.getByRole('link', { name: /Loan payment/ })).toHaveText(['Flat loanLoan payment−1.000,00 €', 'Flat loanLoan payment · from Harbour bank−150,00 €'])
  await expect(money.locator('.total').last()).toHaveText('Left over−1.150,00 €')
})

test('a year on Insights is the sum of its months, with income and pockets apart and together', async ({ page, request }) => {
  const ids = await household(request)
  const bill = { id: 'repair', name: 'Repair', category_id: ids.housing, amount_cents: 20000, pocket_id: ids.reserve }
  await editMonth(request, '2031-01', { income: income(ids, 300000), costs: [{ id: 'rent', name: 'Rent', category_id: ids.housing, amount_cents: 90000 }, bill], wealth: [{ asset_id: ids.loan, amount_cents: 100000 }], pockets: [{ pocket_id: ids.bank, amount_cents: 110000 }] })
  await editMonth(request, '2031-02', { income: income(ids, 300000), costs: [{ id: 'rent', name: 'Rent', category_id: ids.housing, amount_cents: 90000 }], wealth: [{ asset_id: ids.fund, amount_cents: 5000 }] })
  await editMonth(request, '2031-03', { pockets: [{ pocket_id: ids.bank, amount_cents: 0 }] })
  for (const move of [payment(ids.bank, ids.loan, '2031-01-14', 10000), payment(ids.reserve, ids.loan, '2031-01-15', 5000), payment(ids.bank, ids.fund, '2031-02-01', 40000), payment(ids.bank, ids.loan, '2031-03-01', 7000)]) await addMove(request, move)
  let sum = 0
  for (const month of ['2031-01', '2031-02', '2031-03']) {
    await page.goto('/budget?month=' + month)
    const total = card(page).locator('header strong')
    await expect(total).toBeVisible()
    sum += Number((await total.innerText()).replace(/[^\d]/g, ''))
  }
  expect(sum).toBe(167000)
  await page.goto('/insights?year=2031')
  const list = (name: string) => page.locator('.money-list').filter({ has: page.getByRole('heading', { name, exact: true }) })
  const wealth = list('Investing & loans')
  await expect(wealth.locator('.money-total')).toContainText(euro(sum))
  await expect(wealth.locator('.money-row')).toHaveText([/Car loan.*1.220,00/, /Index fund.*450,00/])
  await wealth.getByRole('button', { name: 'Paid from', exact: true }).click()
  await expect(wealth.locator('.money-row')).toHaveText([/Harbour bank.*570,00/, /Income.*1.050,00/, /Reserve.*50,00/])
  const figure = page.locator('.wealth-figure').filter({ hasText: 'Investing & loans' })
  await expect(figure).toContainText('Paid from pockets 620 €')
  await wealth.locator('.money-row').filter({ hasText: 'Income' }).click()
  await expect(figure.locator('.wealth-amount')).toHaveText('620,00 €')

  await expect(list('Costs').locator('.money-total')).toContainText('2.000,00 €')
  await list('Costs').getByRole('button', { name: 'Paid from', exact: true }).click()
  await expect(list('Costs').locator('.money-row')).toHaveText([/Income.*1.800,00/, /Reserve.*200,00/])
  await expect(list('Pockets').locator('.money-total')).toContainText('1.100,00 €')
  await expect(list('Income').getByRole('button', { name: 'Paid from' })).toHaveCount(0)
})

test('the move form keeps what you own and what you owe apart', async ({ page, request }) => {
  const ids = await household(request)
  await create(request, 'data-points/batch', { items: [{ asset_id: ids.loan, year_month: '2030-12', value: -900 }, { asset_id: ids.fund, year_month: '2030-12', value: 1200 }] })
  await page.goto('/budget?month=2031-01&add=move')
  await dialog(page, 'Move money').getByRole('combobox', { name: 'To', exact: true }).click()
  await expect.poll(async () => (await optionNames(page)).slice(-4)).toEqual(['Assets', 'Index fund · 1.200,00 €', 'Debts', 'Car loan · 900,00 €'])
})
