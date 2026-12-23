import type { APIRequestContext, Page } from '@playwright/test'
import { formatMonth } from '../src/utils/format'
import { editMonth, monthFromNow } from './budget-household'
import { choose } from './choose'
import { chartSeries } from './drawn-charts'
import { expect, test } from './household-fixture'

async function create(request: APIRequestContext, path: string, data: unknown) {
  const response = await request.post('/api/v1/' + path, { data })
  await expect(response).toBeOK()
  return response.json()
}

async function ledger(request: APIRequestContext) {
  const alex = await create(request, 'persons', { name: 'Alex' })
  const sam = await create(request, 'persons', { name: 'Sam' })
  const group = async (name: string, type: string, color: string, fields = {}) =>
    (await create(request, 'categories', { name, type, color, projected_yearly_growth: 0, ...fields })).id as string
  const item = async (name: string, category_id: string, person_id: string, amounts: [number, number][], fields = {}, state?: object) => {
    const asset = await create(request, 'assets', { name, category_id, person_id, projected_yearly_growth: null, ...fields })
    await create(request, 'data-points/batch', { items: amounts.map(([month, value]) => ({ asset_id: asset.id, year_month: monthFromNow(month), value })) })
    if (state) await expect(await request.patch('/api/v1/assets/' + asset.id, { data: state })).toBeOK()
    return asset.id as string
  }
  const cash = await group('Cash', 'asset', '#11845b')
  const investments = await group('Investments', 'asset', '#5b61d6')
  const loans = await group('Loans', 'liability', '#c0365a')
  const pension = await group('Pension', 'asset', '#3565c8', { include_in_current_wealth: false })
  const wages = await group('Wages', 'cash-inflow', '#0b8f8f')
  return {
    alex: alex.id as string, sam: sam.id as string, pension,
    holdings: await item('Aster Holdings', investments, alex.id, [[-14, 1000], [-2, 1500], [0, 1800], [2, 2500]], { notes: 'Bought with the first bonus.\nKeep for ten years.' }),
    account: await item('Harbour account', cash, sam.id, [[-14, 400.5]]),
    violin: await item('Violin loan', loans, sam.id, [[-3, -900], [-1, -600]], { expected_end: monthFromNow(2) }),
    plan: await item('Company plan', pension, alex.id, [[-4, 5000], [0, 5100]]),
    scooter: await item('Old scooter', cash, sam.id, [[-10, 300], [-6, 120], [-5, 0]], {}, { closed_at: monthFromNow(-5) }),
    salary: await item('Lantern Works', wages, alex.id, [[-13, 900], [-1, 2000], [0, 2200]]),
  }
}

const month = (page: Page, offset: number) => page.locator(`[data-month="${monthFromNow(offset)}"]`)
const line = (page: Page, offset: number) => month(page, offset).locator('.month-line')
const items = (page: Page, offset: number) => month(page, offset).locator('.item-line')
const short = (offset: number) => formatMonth(monthFromNow(offset), 'short')
const figures = (page: Page) => page.locator('.figures > div')

test('History shows the same net worth as the Overview for every month, planned ones apart', async ({ page, request }) => {
  await ledger(request)
  const { months, totals } = await (await request.get('/api/v1/summary?range=max&planned=true')).json() as { months: string[]; totals: number[] }
  const euros = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' })
  await page.goto('/data-points?month=2018-01')
  await expect(figures(page)).toHaveText([/^Net worth · .*1\.600,50/, /^Since .*\+200,00.*\+14,3/])
  await expect(figures(page).first()).toContainText(short(0))
  await expect(figures(page).last()).toContainText(short(-14))
  expect(await chartSeries(page, 'Net worth')).toMatchObject({ months: months.slice(0, -2), series: [{ data: totals.slice(0, -2) }] })
  await expect(month(page, 2)).toHaveCount(0)
  await page.getByRole('button', { name: 'Planned 1' }).click()
  await expect(line(page, 2)).toContainText('+700,00')
  const rows = await page.locator('[data-month]').evaluateAll(rows => rows.map(row => [row.getAttribute('data-month')!, row.querySelector('.month-line strong')!.textContent!]))
  expect(rows.map(([month]) => month)).toEqual([2, 0, -1, -2, -3, -4, -5, -6, -10, -14].map(monthFromNow))
  for (const [month, amount] of rows) expect(amount).toBe(euros.format(totals[months.indexOf(month)]))
  for (const year of await page.locator('.year:has(h2:text-matches("^\\\\d{4}$"))').all()) {
    await expect(year.locator('header strong')).toHaveText(await year.locator('.month-line strong').first().innerText())
  }
})

test('a month opens to its changes first, and a click on an amount edits or deletes the entry', async ({ page, request }) => {
  const { holdings, plan } = await ledger(request)
  await page.goto('/data-points')
  await expect(line(page, 0)).toHaveAttribute('aria-expanded', 'true')
  await expect(line(page, -1)).toHaveAttribute('aria-expanded', 'false')
  await expect(items(page, 0).filter({ visible: true })).toHaveText([/Aster Holdings.*Investments · Alex.*\+300,00.*1\.800,00/, /Company plan.*not counted.*\+100,00.*5\.100,00/])
  await month(page, 0).getByText('2 unchanged').click()
  await expect(items(page, 0).filter({ visible: true }).filter({ hasText: 'Violin loan' })).toContainText('Carried from ' + short(-1))
  await line(page, -1).press('Enter')
  await expect(line(page, 0)).toHaveAttribute('aria-expanded', 'true')
  await expect(items(page, -1).first()).toHaveText(/Violin loan.*−300,00.*600,00/)
  await expect(line(page, -1)).toContainText('+300,00')

  const dialog = page.getByRole('dialog')
  const edit = (name: string) => page.getByRole('button', { name: `Edit amount for ${name}, ${formatMonth(monthFromNow(0))}` })
  await edit('Aster Holdings').click()
  await expect(dialog.getByRole('textbox')).toBeFocused()
  await dialog.getByRole('textbox').fill('1900,50')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(edit('Aster Holdings')).toBeFocused()
  await expect(line(page, 0)).toContainText('1.701,00')
  await expect(figures(page).first()).toContainText('1.701,00')
  await edit('Company plan').click()
  await dialog.getByRole('textbox').fill('6000')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(items(page, 0).filter({ hasText: 'Company plan' })).toContainText('6.000,00')
  await expect(line(page, 0)).toContainText('1.701,00')

  await edit('Aster Holdings').click()
  await dialog.getByRole('button', { name: 'Delete entry' }).click()
  const confirm = page.locator('.danger-confirm')
  await expect(confirm).toContainText('1.900,50')
  await confirm.getByRole('button', { name: 'Continue' }).click()
  await confirm.getByRole('button', { name: 'Delete permanently' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(line(page, 0)).toContainText('1.300,50')
  const saved = await (await request.get('/api/v1/data-points?asset_id=' + holdings)).json()
  expect(saved.map((point: { value: number }) => point.value).sort()).toEqual([1000, 1500, 2500])

  await edit('Aster Holdings').click()
  await expect(dialog.getByRole('button', { name: 'Delete entry' })).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await items(page, 0).getByRole('link', { name: 'Company plan' }).click()
  await expect(page).toHaveURL('/data-points?asset=' + plan)
})

test('filters follow the person and category, and a click on the chart opens that month', async ({ page, request }) => {
  const { sam, pension, violin } = await ledger(request)
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/data-points')
  await choose(page.getByRole('combobox', { name: 'Filter by person' }), 'Sam')
  await expect(page).toHaveURL('/data-points?person=' + sam)
  await expect(figures(page)).toHaveText([/^Net worth .*−199,50/, /−600,00/])
  await expect(page.getByRole('main')).not.toContainText('Aster Holdings')
  const chart = page.getByLabel('Net worth', { exact: true })
  const box = (await chart.boundingBox())!
  await chart.click({ position: { x: 40 + (box.width - 50) * 4 / 14, y: box.height / 2 } })
  await expect(line(page, -10)).toBeFocused()
  await expect(line(page, -10)).toBeInViewport({ ratio: 1 })
  await expect(line(page, -10)).toHaveAttribute('aria-expanded', 'true')
  await expect(items(page, -10).first()).toContainText('Old scooter')
  await choose(page.getByRole('combobox', { name: 'Filter by item' }), 'Violin loan')
  await expect(page).toHaveURL(`/data-points?person=${sam}&asset=${violin}`)
  await expect(page.getByRole('heading', { name: 'Violin loan' })).toBeVisible()
  await page.getByRole('link', { name: 'All history' }).click()
  await expect(page).toHaveURL('/data-points?person=' + sam)
  await choose(page.getByRole('combobox', { name: 'Filter by person' }), 'All people')
  await choose(page.getByRole('combobox', { name: 'Filter by category' }), 'Pension')
  await expect(page).toHaveURL('/data-points?category=' + pension)
  await expect(figures(page)).toHaveText([/^Pension .*5\.100,00/, /\+100,00.*\+2/])
  await expect(page.getByText('Not counted in net worth')).toBeVisible()
  await choose(page.getByRole('combobox', { name: 'Filter by category' }), 'Loans')
  await expect(figures(page)).toHaveText([/^Loans .*600,00/, /^Paid off since .*300,00/])
  expect((await chartSeries(page, 'Loans'))!.series[0].data).toEqual([900, 900, 600, 600])
  await expect(line(page, -1)).toHaveText(/−300,00\s€\s*600,00\s€$/)
})

test('the page of an asset shows its whole history, its notes and saves an edit in place', async ({ page, request }) => {
  const { holdings } = await ledger(request)
  await page.goto('/admin?view=assets')
  await page.getByRole('link', { name: 'Aster Holdings', exact: true }).click()
  await expect(page).toHaveURL('/data-points?asset=' + holdings)
  await expect(page.getByRole('main')).toContainText('Investments · Alex')
  await expect(figures(page)).toHaveText([/^Amount · .*1\.800,00/, /^Since .*\+800,00.*\+80/])
  const chart = (await chartSeries(page, 'Recorded balances for Aster Holdings'))!
  expect([chart.months[0], chart.months[chart.months.length - 1]]).toEqual([monthFromNow(-14), monthFromNow(0)])
  await expect(page.locator('.notes .note-text')).toHaveText('Bought with the first bonus.\nKeep for ten years.', { useInnerText: true })
  await expect(line(page, 0)).toContainText('+300,00')
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit Asset' })
  await dialog.getByLabel('Name', { exact: true }).fill('Aster Holdings Europe')
  await dialog.getByLabel('Notes (optional)').fill('Sold in part.')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Aster Holdings Europe' })).toBeVisible()
  await expect(page.locator('.notes .note-text')).toHaveText('Sold in part.')
  await expect(page).toHaveURL('/data-points?asset=' + holdings)
})

test('Add value records any month of an item and never hides what it replaces', async ({ page, request }) => {
  const { holdings } = await ledger(request)
  await create(request, 'data-points/batch', { items: [{ asset_id: holdings, year_month: monthFromNow(-2), value: 1500, notes: 'After the split' }] })
  await page.goto('/admin?view=assets')
  await page.getByRole('article').filter({ hasText: 'Aster Holdings' }).locator('.inventory-value').click()
  await expect(page).toHaveURL('/data-points?asset=' + holdings)
  const dialog = page.getByRole('dialog', { name: 'Aster Holdings' })
  const when = dialog.getByLabel('Month')
  const amount = dialog.getByLabel('Amount')
  const add = () => page.getByRole('button', { name: 'Add value' }).click()
  const save = async () => {
    await dialog.getByRole('button', { name: 'Save' }).click()
    await expect(dialog).toHaveCount(0)
  }
  await add()
  await expect(when).toHaveValue(monthFromNow(0))
  await expect(amount).toBeFocused()
  await expect(amount).toHaveValue('1800')
  await when.fill(monthFromNow(-2))
  await expect(amount).toHaveValue('1500')
  await when.fill(monthFromNow(-1))
  await expect(amount).toHaveValue('')
  await dialog.getByRole('button', { name: 'Use ' + short(-2) }).click()
  await expect(amount).toHaveValue('1500')
  await amount.fill('1650,50')
  await expect(dialog).not.toContainText('Replaces')
  await save()
  await expect(line(page, -1)).toBeFocused()
  await expect(line(page, -1)).toContainText('+150,50')

  await add()
  await amount.fill('1400')
  await expect(dialog).toContainText(/Replaces 1\.800,00/)
  await when.fill(monthFromNow(-2))
  await expect(amount).toHaveValue('1400')
  await expect(dialog).toContainText(/Replaces 1\.500,00/)
  await save()
  await expect(line(page, -2)).toContainText('1.400,00')
  await expect(line(page, 0)).toContainText('1.800,00')

  await add()
  await when.fill(monthFromNow(3))
  await amount.fill('2600')
  await save()
  await expect(line(page, 3)).toBeFocused()
  await expect(line(page, 3)).toContainText('2.600,00')
  const saved = await (await request.get('/api/v1/data-points?order=asc&asset_id=' + holdings)).json() as { year_month: string; value: number; notes?: string }[]
  expect(saved.map(({ year_month, value }) => [year_month, value])).toEqual([[-14, 1000], [-2, 1400], [-1, 1650.5], [0, 1800], [2, 2500], [3, 2600]].map(([offset, value]) => [monthFromNow(offset), value]))
  expect(saved[1].notes).toBe('After the split')
})

test('a debt keeps its start and expected end from the form to its card and page', async ({ page, request }) => {
  await create(request, 'persons', { name: 'Sam' })
  await create(request, 'categories', { name: 'Loans', type: 'liability', color: '#c0365a', projected_yearly_growth: 0 })
  await page.goto('/admin?view=debts&add=1')
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name', { exact: true }).fill('Violin loan')
  await dialog.getByLabel('Start', { exact: true }).fill(monthFromNow(-3))
  await dialog.getByLabel('Owed at the start').fill('900')
  await dialog.getByLabel('Expected end').fill(monthFromNow(3))
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  const debts = await (await request.get('/api/v1/assets')).json()
  const debt = debts.find((item: { name: string }) => item.name === 'Violin loan')
  expect(debt.expected_end).toBe(monthFromNow(3))
  expect(await (await request.get('/api/v1/data-points?asset_id=' + debt.id)).json()).toMatchObject([{ year_month: monthFromNow(-3), value: -900 }])
  await create(request, 'data-points', { asset_id: debt.id, year_month: monthFromNow(0), value: -600 })
  await page.reload()

  const card = page.getByRole('article').filter({ hasText: 'Violin loan' })
  await expect(card.locator('.inventory-value b')).toHaveText('600,00 €')
  await expect(card.locator('.trace-period')).toHaveText(`${short(-3)} – ${short(3)}`)
  await page.getByRole('button', { name: 'Edit debt Violin loan' }).click()
  await expect(dialog).toContainText('Start' + short(-3) + ' · 900,00 €')
  await expect(dialog.getByLabel('Expected end')).toHaveValue(monthFromNow(3))
  await dialog.getByRole('button', { name: 'Cancel' }).click()

  await page.getByRole('link', { name: 'Violin loan', exact: true }).click()
  await expect(figures(page)).toHaveText([/^Amount owed · .*600,00/, /^Paid off since .*300,00.*33,3/, new RegExp('^Expected end ?' + formatMonth(monthFromNow(3)))])
  const chart = (await chartSeries(page, 'Recorded balances for Violin loan'))!
  expect(chart.months).toEqual([-3, -2, -1, 0, 1, 2, 3].map(monthFromNow))
  expect(chart.series[0].data).toEqual([900, null, null, 600, 400, 200, 0])
  await expect(line(page, 0)).toContainText('−300,00')
  await expect(line(page, 0)).toContainText('600,00')
})

test('closed, uncounted and income items have a page that says so', async ({ page, request }) => {
  const { scooter, plan, salary } = await ledger(request)
  const main = page.getByRole('main')
  await page.goto('/data-points?asset=' + scooter)
  await expect(main).toContainText('Closed ' + short(-5))
  await expect(figures(page)).toHaveText([/^Amount · .*0,00/, /^Since .*−300,00.*−100/])
  const chart = (await chartSeries(page, 'Recorded balances for Old scooter'))!
  expect(chart.months[chart.months.length - 1]).toBe(monthFromNow(-5))
  await expect(page.locator('[data-month]')).toHaveCount(3)
  await page.getByRole('button', { name: 'Add value' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByLabel('Month')).toHaveValue(monthFromNow(-5))
  await dialog.getByLabel('Month').fill(monthFromNow(-4))
  await dialog.getByLabel('Amount').fill('5')
  await dialog.getByRole('button', { name: 'Save' }).click()
  expect(await dialog.getByLabel('Month').evaluate((field: HTMLInputElement) => field.validity.rangeOverflow)).toBe(true)
  await dialog.getByLabel('Month').fill(monthFromNow(-7))
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(line(page, -7)).toContainText('5,00')
  await page.goto('/data-points?asset=' + plan)
  await expect(main).toContainText('Not counted in net worth')

  await editMonth(request, monthFromNow(-1), { income: [{ asset_id: salary, amount_cents: 200000 }] })
  await page.goto('/data-points?asset=' + salary)
  await expect(figures(page)).toHaveText([/2\.200,00/, /^Last 12 months ?4\.200,00/, /^Monthly average ?350,00/])
  await expect(main).not.toContainText('Net worth')
  await expect(page.getByRole('button', { name: 'Add value' })).toHaveCount(0)
  await expect(line(page, -1)).toContainText('2.000,00')
  await line(page, -1).click()
  await expect(page.getByRole('dialog', { name: 'Lantern Works' })).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('link', { name: 'All income sources' }).click()
  await expect(page).toHaveURL('/admin?view=income')
})

test('items with only planned, unchanged or uncounted amounts say what they are', async ({ page, request }) => {
  const { pension } = await ledger(request)
  const robin = await create(request, 'persons', { name: 'Robin' })
  const categories: { id: string; name: string }[] = await (await request.get('/api/v1/categories')).json()
  const item = async (name: string, category_id: string, amounts: [number, number][]) => {
    const asset = await create(request, 'assets', { name, category_id, person_id: robin.id, projected_yearly_growth: null })
    for (const [offset, value] of amounts) await create(request, 'data-points', { asset_id: asset.id, year_month: monthFromNow(offset), value })
    return asset.id as string
  }
  const group = (name: string) => categories.find(category => category.name === name)!.id
  await item('Later plan', pension, [[-2, 700], [0, 750]])
  const bonds = await item('Harbour bonds', group('Investments'), [])
  const boat = await item('Paper boat', group('Investments'), [])
  await page.goto('/data-points?person=' + robin.id)
  await expect(figures(page)).toHaveText([/^Amount .*750,00/, /^Since .*\+50,00/])
  await expect(page.getByText('Not counted in net worth')).toBeVisible()

  await create(request, 'data-points', { asset_id: bonds, year_month: monthFromNow(3), value: 400 })
  await page.goto('/data-points?asset=' + bonds)
  await expect(page.getByText('Only planned amounts so far')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Planned 1' })).toBeVisible()

  await page.goto('/admin?view=assets')
  await page.getByRole('article').filter({ hasText: 'Paper boat' }).getByRole('link', { name: 'Add value' }).click()
  await expect(page).toHaveURL('/data-points?asset=' + boat)
  await page.getByRole('button', { name: 'Add value' }).click()
  await page.getByRole('dialog').getByLabel('Amount').fill('80')
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await expect(figures(page)).toHaveText([/^Amount · .*80,00/])

  const loan = await item('Bike loan', group('Loans'), [[-3, -500], [-1, -500]])
  await page.goto('/data-points?asset=' + loan)
  await expect(figures(page)).toHaveText([/^Amount owed .*500,00/, new RegExp('^Since ' + short(-3) + ' ?0,00\\s€\\s*$')])
})

test('History retries a failed load and fits a phone in German with long names', async ({ page, request }) => {
  const { violin } = await ledger(request)
  await expect(await request.patch('/api/v1/assets/' + violin, { data: { name: 'Finanzierungsvereinbarung für die Geigenrestaurierung' } })).toBeOK()
  await page.setViewportSize({ width: 320, height: 740 })
  await page.route(url => url.pathname === '/api/v1/data-points', route =>
    route.fulfill({ status: 503, json: { error: 'Offline' } }), { times: 1 })
  await page.goto('/data-points')
  await expect(page.getByRole('alert')).toContainText('Offline')
  await expect(page.locator('[data-month]')).toHaveCount(0)
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(page.locator('[data-month]')).toHaveCount(9)
  await page.evaluate(() => localStorage.setItem('willow-language', 'de'))
  for (const path of ['/data-points', '/data-points?asset=' + violin, '/admin?view=debts']) {
    await page.goto(path)
    await expect(page.getByText('Geigenrestaurierung').first()).toBeAttached()
    await expect(page.locator('html')).toHaveJSProperty('scrollWidth', 320)
  }
})
