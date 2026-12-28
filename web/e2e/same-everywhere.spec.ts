import type { Page } from '@playwright/test'
import { formatMonth } from '../src/utils/format'
import { addMove, addPocket, create, editMonth, getMonth, monthFromNow, openCosts, willowHousehold, willowMonth } from './budget-household'
import { choose } from './choose'
import { expect, test } from './household-fixture'

const dialog = (page: Page) => page.getByRole('dialog')
const balances = (page: Page, items: [string, number, number][]) => create(page.request, 'data-points/batch', {
  items: items.map(([asset_id, offset, value]) => ({ asset_id, year_month: monthFromNow(offset), value })),
})
const chartMonth = (page: Page, offset: number) => page.locator('.wide-axis').getByRole('button', { name: formatMonth(monthFromNow(offset)) })
const inside = (page: Page) => page.evaluate(() => [...document.querySelectorAll('header button, header a, main button, main input')]
  .filter(node => node.getClientRects().length && !node.closest('.sr-only, .wt-section-tabs'))
  .filter(node => { const { left, right } = node.getBoundingClientRect(); return left < -1 || right > innerWidth + 1 })
  .map(node => node.getAttribute('aria-label') || node.textContent))
const broken = (page: Page) => page.locator('main h1:visible').evaluateAll(titles => titles.flatMap(title => {
  const text = title.firstChild
  if (!text?.nodeValue) return []
  return [...text.nodeValue.matchAll(/\S+/g)].filter(({ 0: word, index }) => {
    const range = document.createRange()
    range.setStart(text, index)
    range.setEnd(text, index + word.length)
    return new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size > 1
  }).map(([word]) => word)
}))

test('a value below zero stays below zero beside the loan of the same item', async ({ page, request }) => {
  const { fund, loan } = await willowHousehold(request)
  await expect(await request.patch('/api/v1/assets/' + loan, { data: { property_id: fund } })).toBeOK()
  await balances(page, [[fund, 0, -1500], [loan, 0, -25000]])
  await page.goto('/data-points?asset=' + fund)
  await expect(page.locator('.linked-money .line')).toHaveText(['Value−1.500,00 €', 'Car loanLoan left−25.000,00 €', 'Equity−26.500,00 €'])
})

test('a month without an entry never opens an older entry from the chart', async ({ page, request }) => {
  const { fund } = await willowHousehold(request)
  await balances(page, [[fund, -3, 900], [fund, -1, 1000]])
  await page.goto('/data-points?asset=' + fund)
  const plot = page.locator('.wide-plot')
  await plot.focus()
  await page.keyboard.press('End')
  await expect(plot).toHaveAttribute('aria-valuetext', formatMonth(monthFromNow(0)) + ' No entry')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await expect(page.locator(`[data-month="${monthFromNow(-1)}"]`)).toBeFocused()
  await expect(dialog(page)).toHaveCount(0)
  await plot.focus()
  await page.keyboard.press('End')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Enter')
  await expect(page.locator(`[data-month="${monthFromNow(-1)}"] .month-line`)).toBeFocused()

  await page.goto('/analytics')
  await chartMonth(page, 0).click()
  await expect(page.locator(`[data-month="${monthFromNow(-1)}"]`)).toBeInViewport()
  await expect(page.locator('.month-line:focus')).toHaveCount(0)
})

test('a balance entered for a later month keeps its cents and the line is dashed from today', async ({ page, request }) => {
  const { loan } = await willowHousehold(request)
  await expect(await request.patch('/api/v1/assets/' + loan, { data: { expected_end: monthFromNow(12) } })).toBeOK()
  await balances(page, [[loan, -2, -25000], [loan, 2, -23000.75]])
  await page.goto('/data-points?asset=' + loan)
  const plot = page.locator('.wide-plot')
  await plot.focus()
  await page.keyboard.press('ArrowRight')
  await expect(plot).toHaveAttribute('aria-valuetext', new RegExp(formatMonth(monthFromNow(2)) + ' 23\\.000,75\\s€'))
  await page.keyboard.press('ArrowRight')
  await expect(plot).toHaveAttribute('aria-valuetext', /^\w+ \d{4} [\d.]+\s€$/)
  const dashed = await page.locator('.house-trace path[stroke-dasharray]').first().getAttribute('d')
  expect(Number(dashed!.match(/^M([\d.]+)/)![1])).toBeCloseTo(Number(await page.locator('.wide-today').getAttribute('x1')), 1)
})

test('the chosen person stays chosen on the way to the missing balances', async ({ page, request }) => {
  const { aster, fund, loan } = await willowHousehold(request)
  await balances(page, [[fund, -1, 1000], [loan, -1, -500]])
  await page.goto('/analytics?month=' + monthFromNow(0))
  await choose(page.getByRole('combobox', { name: 'Person' }), 'Aster Willow')
  await page.getByRole('link', { name: /Enter missing/ }).click()
  await expect(page).toHaveURL(new RegExp('person=' + aster))
  await expect(page.locator('.entry-row')).toHaveCount(1)
  await expect(page.locator('.entry-row')).toContainText('Index fund')

  await page.getByRole('button', { name: /^Filters/ }).click()
  await choose(page.getByRole('combobox', { name: 'Person' }), 'Briar Willow')
  await expect(page.locator('.entry-row')).toContainText('Car loan')
  await page.reload()
  await expect(page.locator('.entry-row')).toHaveCount(1)
  await expect(page.locator('.entry-row')).toContainText('Car loan')
})

test('a cost added from a category lands in the chosen month', async ({ page, request }) => {
  const { food } = await willowHousehold(request)
  await page.goto('/?month=2026-07')
  await page.getByRole('link', { name: 'Household' }).click()
  await page.getByRole('navigation', { name: 'Household management' }).getByRole('link', { name: 'Categories' }).click()
  await page.getByRole('article').filter({ hasText: 'Food' }).getByRole('link', { name: 'Add item' }).click()
  await dialog(page).getByLabel('Name', { exact: true }).fill('Bakery')
  await dialog(page).getByLabel('Amount (€)').fill('12')
  await dialog(page).getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog(page)).toHaveCount(0)
  expect((await getMonth(request, '2026-07')).costs.map(({ name, category_id }) => [name, category_id])).toEqual([['Bakery', food]])
})

test('income opens on the payment that was tapped in the calendar', async ({ page, request }) => {
  const { salary } = await willowHousehold(request)
  await editMonth(request, monthFromNow(-2), { income: [{ asset_id: salary, amount_cents: 261000, day: 3 }] })
  await editMonth(request, monthFromNow(0), { income: [{ asset_id: salary, amount_cents: 245000, day: 3 }] })
  await page.goto('/calendar?month=' + monthFromNow(-2))
  await page.getByRole('main').getByRole('link', { name: /Lantern Works/ }).first().click()
  await expect(page.locator('.figures > div').first()).toContainText('2.610,00')
})

test('income expected in a month without a plan opens on that month', async ({ page, request }) => {
  const { support } = await willowHousehold(request)
  await balances(page, [[support, -2, 200]])
  await editMonth(request, monthFromNow(0), { income: [{ asset_id: support, amount_cents: 25000, day: 20, repeat: { every: 3, first: monthFromNow(1) } }] })
  await page.goto('/calendar?month=' + monthFromNow(1))
  await page.getByRole('main').getByRole('link', { name: /Child support/ }).first().click()
  await expect(page.locator('.figures > div').first()).toContainText('250,00')
})

test('a projection looks the same after a visit to one of its items', async ({ page, request }) => {
  const { fund } = await willowHousehold(request)
  await balances(page, [[fund, 0, 10000]])
  await page.goto('/projections')
  await page.getByRole('button', { name: '1.5×' }).click()
  await page.locator('.own-group summary').filter({ hasText: 'Savings' }).click()
  const url = page.url()
  await page.getByRole('link', { name: /Index fund/ }).click()
  await expect(page).toHaveURL(/asset=/)
  await page.goBack()
  await expect(page).toHaveURL(url)
  await expect(page.getByRole('button', { name: '1.5×' })).toHaveAttribute('aria-pressed', 'true')

  const year = String(new Date().getFullYear() + 8)
  await page.locator('.wide-axis').getByRole('button', { name: year }).click()
  await page.getByRole('link', { name: /Index fund/ }).click()
  await page.getByRole('main').getByRole('link', { name: 'Projections', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/projections\\?(?=.*rates=aggressive)(?=.*year=${year})`))
  await choose(page.getByRole('combobox', { name: 'Years ahead' }), '2 years')
  await expect(page).not.toHaveURL(/year=/)
  await expect(page).toHaveURL(/years=2/)
})

test('a payment removed in its form waits for Save like one removed in its row', async ({ page, request }) => {
  const ids = await willowHousehold(request)
  const month = '2031-01'
  await editMonth(request, month, { wealth: [{ asset_id: ids.fund, amount_cents: 50000, day: 5, note: 'Two funds' }], costs: [{ id: 'rent', name: 'Rent', category_id: ids.housing, amount_cents: 110000, day: 3 }] })
  await page.goto('/budget?month=' + month)
  await page.getByRole('button', { name: 'More options for Index fund', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).click()
  await dialog(page).getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(dialog(page)).toHaveCount(0)
  const fund = page.locator('[data-line="wealth:index-fund"]')
  await expect(fund).toContainText('Removed')
  expect((await getMonth(request, month)).wealth.map(row => [row.amount_cents, row.day, row.note])).toEqual([[50000, 5, 'Two funds']])
  await page.getByRole('button', { name: 'More options for Index fund', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Bring back', exact: true }).click()
  await expect(fund.getByRole('textbox')).toHaveValue('500,00')
  await expect(fund).toContainText('5th')
  await expect(page.locator('.bar-status')).toHaveText('')

  await page.goto(`/costs?month=${month}&item=rent`)
  await page.locator('.item-actions').getByRole('button', { name: 'Edit', exact: true }).click()
  await dialog(page).getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(page).toHaveURL('/budget?month=' + month)
  await expect(page.locator('[data-line="cost:rent"]')).toContainText('Removed')
  expect((await getMonth(request, month)).costs).toHaveLength(1)
})

test('a payment opened from another month is removed on the plan of its own month', async ({ page, request }) => {
  const ids = await willowHousehold(request)
  const [month, next] = ['2031-01', '2031-02']
  const costs = [{ id: 'rent', name: 'Rent', category_id: ids.housing, amount_cents: 110000, day: 3 }]
  await editMonth(request, '2030-12', { costs })
  await editMonth(request, month, { income: [{ asset_id: ids.salary, amount_cents: 160000 }], wealth: [{ asset_id: ids.fund, amount_cents: 50000, day: 5 }], costs })
  const menu = async (name: string, action: string) => {
    await page.getByRole('button', { name: 'More options for ' + name, exact: true }).click()
    await page.getByRole('menuitem', { name: action, exact: true }).click()
  }
  const undo = () => page.getByRole('button', { name: 'Undo', exact: true }).click()
  const confirm = (name: string) => page.locator('dialog.danger-confirm').getByRole('button', { name, exact: true }).click()
  const invested = async () => (await getMonth(request, month)).wealth.map(row => row.amount_cents)
  const rent = page.locator('.plan-row').filter({ hasText: 'Rent' })

  const fund = page.locator('[data-line="wealth:index-fund"]')

  await page.goto('/budget?month=' + next)
  await menu('Index fund', 'Edit in January 2031')
  await dialog(page).getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(page).toHaveURL(/month=2031-01/)
  await expect(fund).toContainText('Removed')
  await expect(page.getByTestId('budget-remaining')).toHaveText('500,00 €')
  expect(await invested()).toEqual([50000])
  await page.getByRole('button', { name: 'Discard', exact: true }).click()
  await expect(fund.getByRole('textbox')).toHaveValue('500,00')
  expect((await getMonth(request, next)).filled).toBe(false)

  await page.goto('/budget?month=' + next)
  await openCosts(page)
  await menu('Rent', 'Edit')
  await dialog(page).getByRole('button', { name: 'Stop or remove…' }).click()
  await confirm('Skip February 2031 only')
  await expect(rent).toContainText('Skipped this month')
  await undo()
  await expect(rent).not.toContainText('Skipped this month')

  await menu('Rent', 'Edit')
  await dialog(page).getByRole('button', { name: 'Change anything else in January 2031' }).click()
  await dialog(page).getByRole('button', { name: 'Stop or remove…' }).click()
  await confirm('Skip January 2031 only')
  await expect(page).toHaveURL(/month=2031-01/)
  await expect(rent).toContainText('Skipped this month')
  const costsOf = async () => (await getMonth(request, month)).costs.map(row => row.id)
  expect(await costsOf()).toEqual(['rent'])
  await page.getByRole('textbox', { name: 'Index fund (€)', exact: true }).fill('1600')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(costsOf).toEqual([])
  expect(await invested()).toEqual([160000])
})

test('a link to an income that is gone never opens another one', async ({ page, request }) => {
  const ids = await willowHousehold(request)
  await editMonth(request, '2031-01', willowMonth(ids, (await addPocket(request, { name: 'Holidays' })).id))
  for (const item of ['income:gone', 'wealth:gone', 'cost:gone']) {
    await page.goto('/budget?month=2031-01&item=' + item)
    await expect(page.getByText('This item is no longer in the budget.')).toBeVisible()
    await expect(page.getByLabel('Amount (€)')).toHaveCount(0)
  }
})

test('a form with only a changed choice does not close by a click beside it', async ({ page, request }) => {
  await willowHousehold(request)
  await page.goto('/budget?month=2031-01&add=cost')
  await expect(dialog(page)).toBeVisible()
  await choose(dialog(page).getByRole('combobox', { name: 'Category', exact: true }), 'Food')
  await page.mouse.click(5, 300)
  await expect(dialog(page).getByRole('combobox', { name: 'Category', exact: true })).toContainText('Food')
})

test('no window with a changed amount or name closes by a click beside it', async ({ page, request }) => {
  const { fund } = await willowHousehold(request)
  const { id } = await addPocket(request, { name: 'Gifts', starting: { date: monthFromNow(0) + '-01', amount_cents: 38500 } })
  await page.goto('/pocket?item=' + id)
  await page.getByRole('button', { name: 'Spent from Gifts' }).click()
  await dialog(page).getByRole('button', { name: /Use all/ }).click()
  await page.mouse.click(5, 300)
  await expect(dialog(page).getByLabel('Amount (€)')).toHaveValue('385,00')

  await balances(page, [[fund, -1, 1000]])
  await page.goto('/data-points?asset=' + fund)
  await page.getByRole('button', { name: 'Add value' }).click()
  await page.mouse.click(5, 300)
  await expect(dialog(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'Add value' }).click()
  await dialog(page).getByLabel('Amount', { exact: true }).fill('1532,86')
  await page.mouse.click(5, 300)
  await expect(dialog(page).getByLabel('Amount', { exact: true })).toHaveValue('1532,86')

  await page.goto('/admin?view=categories')
  await page.getByRole('button', { name: 'Add category' }).first().click()
  await dialog(page).getByLabel('Category name').fill('Boats')
  await page.mouse.click(5, 300)
  await expect(dialog(page).getByLabel('Category name')).toHaveValue('Boats')
})

test('a renamed person frees the old name and blocks the new one', async ({ page, request }) => {
  const { id } = await create(request, 'persons', { name: 'Ivan' })
  await expect(await request.patch('/api/v1/persons/' + id, { data: { name: 'Petra' } })).toBeOK()
  await page.goto('/admin?view=people')
  await page.getByRole('button', { name: 'Add person' }).first().click()
  await dialog(page).getByLabel('Name', { exact: true }).fill('petra')
  await expect(dialog(page).getByRole('alert')).toHaveText('A person with this name already exists.')
  await expect(dialog(page).getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
  await dialog(page).getByLabel('Name', { exact: true }).fill('Ivan')
  await dialog(page).getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog(page)).toHaveCount(0)
  await expect(page.locator('.person-card')).toHaveCount(2)
})

test('the day picked in the calendar is picked again after coming back', async ({ page, request }) => {
  const ids = await willowHousehold(request)
  await editMonth(request, '2031-01', { costs: [{ name: 'Rent', category_id: ids.housing, amount_cents: 110000, day: 3 }, { name: 'Bakery', category_id: ids.food, amount_cents: 900, day: 9 }] })
  await page.setViewportSize({ width: 393, height: 852 })
  await page.goto('/calendar?month=2031-01')
  await page.locator('.calendar-map').getByRole('button', { name: /^Show 1 payment on \w+ 9 Jan/ }).click()
  await expect(page.getByRole('link', { name: /^Rent/ })).toBeHidden()
  await page.getByRole('link', { name: /^Bakery/ }).click()
  await expect(page.getByRole('heading', { name: 'Bakery', exact: true })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('link', { name: /^Bakery/ })).toBeVisible()
  await expect(page.getByRole('link', { name: /^Rent/ })).toBeHidden()
  await page.getByRole('button', { name: 'Next month', exact: true }).click()
  await expect(page).not.toHaveURL(/day=/)
})

test('an unclear amount can be replaced by a button and is never offered for saving', async ({ page, request }) => {
  const ids = await willowHousehold(request)
  const { id } = await addPocket(request, { name: 'Gifts', starting: { date: monthFromNow(0) + '-01', amount_cents: 38500 } })
  await editMonth(request, monthFromNow(0), willowMonth(ids, id))
  await page.goto('/pocket?item=' + id)
  await page.getByRole('button', { name: 'Spent from Gifts' }).click()
  const amount = dialog(page).getByLabel('Amount (€)')
  await amount.fill('12,3456')
  expect(await amount.evaluate((input: HTMLInputElement) => input.validity.valid)).toBe(false)
  await dialog(page).getByRole('button', { name: /Use all/ }).click()
  await expect.poll(() => amount.evaluate((input: HTMLInputElement) => input.validity.valid)).toBe(true)

  await page.goto('/budget?month=' + monthFromNow(0))
  await page.getByRole('textbox', { name: 'Lantern Works (€)', exact: true }).fill('12,345')
  await page.getByRole('button', { name: 'Next month', exact: true }).click()
  const question = page.getByRole('dialog', { name: 'Unsaved changes' })
  await expect(question).toContainText('two decimal places')
  await expect(question.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
})

test('a pocket that was removed keeps its past and has no amount to type', async ({ page, request }) => {
  const ids = await willowHousehold(request)
  const { id } = await addPocket(request, { name: 'Fresh fund', starting: { date: monthFromNow(-2) + '-02', amount_cents: 100000 } })
  await editMonth(request, monthFromNow(0), { costs: [{ name: 'Rent', category_id: ids.housing, amount_cents: 110000 }], pockets: [{ pocket_id: id, amount_cents: 500 }] })
  await addMove(request, { date: monthFromNow(0) + '-03', from: { kind: 'pocket', id }, to: { kind: 'available' }, amount_cents: 100500 })
  await expect(await request.patch('/api/v1/budget/pockets/' + id, { data: { archived: true } })).toBeOK()
  await page.goto('/budget?month=' + monthFromNow(0))
  const row = page.locator('.plan-row').filter({ hasText: 'Fresh fund' })
  await expect(row).toContainText('5,00')
  await expect(row.getByRole('textbox')).toHaveCount(0)
  await page.goto(`/pocket?month=${monthFromNow(-1)}&item=${id}`)
  await expect(page.locator('.figures dd').first()).toHaveText('1.000,00 €')

  await page.goto('/pocket?item=' + id)
  await page.locator('.month-line').filter({ hasText: '1.005,00' }).first().click()
  await expect(dialog(page)).toContainText('Restore the pocket “Fresh fund” before changing this amount.')
  await dialog(page).getByLabel('Amount (€)').fill('990')
  await dialog(page).getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog(page).getByRole('alert')).toBeInViewport()
})

test('cleared filters stay cleared after coming back', async ({ page, request }) => {
  const { aster, savings } = await willowHousehold(request)
  const cash = await create(request, 'categories', { name: 'Cash', type: 'asset', color: '#11845b', projected_yearly_growth: 0 })
  await create(request, 'assets', { name: 'Purse', category_id: cash.id, person_id: aster, projected_yearly_growth: null })
  await page.goto('/admin?view=assets&category=' + savings)
  await expect(page.getByRole('article')).toHaveCount(1)
  await page.getByRole('button', { name: 'Clear filters' }).first().click()
  await expect(page.getByRole('article')).toHaveCount(3)
  await page.getByRole('link', { name: 'Purse', exact: true }).click()
  await expect(page).toHaveURL(/asset=/)
  await page.goBack()
  await expect(page.getByRole('article')).toHaveCount(3)
})

test('looking at months without a plan does not make the chart longer', async ({ page, request }) => {
  const ids = await willowHousehold(request)
  for (const offset of [-1, 0, 1]) await editMonth(request, monthFromNow(offset), { costs: [{ name: 'Rent', category_id: ids.housing, amount_cents: 110000 }] })
  await page.goto('/budget?card=costs&month=' + monthFromNow(1))
  const last = page.locator('.wide-axis').getByRole('button').last()
  await expect(last).toHaveAccessibleName(formatMonth(monthFromNow(1)))
  await page.getByRole('button', { name: 'Next month', exact: true }).click({ clickCount: 2 })
  await expect(page.locator('[data-month-trigger]')).toHaveAttribute('aria-label', 'Budget month: ' + formatMonth(monthFromNow(3)))
  await expect(last).toHaveAccessibleName(formatMonth(monthFromNow(1)))
})

test('every way back is as large as the way in', async ({ page, request }) => {
  const ids = await willowHousehold(request)
  const holidays = await addPocket(request, { name: 'Holidays' })
  await editMonth(request, '2031-01', willowMonth(ids, holidays.id))
  const size = (selector: string) => page.locator(selector).evaluate(node => getComputedStyle(node).fontSize)
  for (const width of [393, 1510]) {
    await page.setViewportSize({ width, height: 852 })
    await page.goto('/budget?month=2031-01')
    const way = await size('.funnel .income span')
    for (const [address, label] of [
      ['/budget?month=2031-01&card=income', 'Plan'], ['/pocket?month=2031-01&item=' + holidays.id, 'Pockets'], ['/data-points?asset=' + ids.fund, 'Overview'],
    ]) {
      await page.goto(address)
      await expect(page.locator('main .back')).toHaveText(label)
      expect(await size('main .back')).toBe(way)
    }
  }
})

test('every dropdown has the same space on both sides', async ({ page, request }) => {
  await willowHousehold(request)
  for (const width of [393, 1510]) {
    await page.setViewportSize({ width, height: 852 })
    for (const path of ['/analytics', '/projections', '/admin?view=categories', '/budget?add=cost']) {
      await page.goto(path)
      await expect(page.locator('.p-select:visible').first()).toBeVisible()
      const sides = await page.locator('.p-select:visible').evaluateAll(fields => fields.map(field => {
        const text = document.createRange()
        text.selectNodeContents(field.querySelector('.p-select-label')!)
        const { left, right } = field.getBoundingClientRect()
        return [text.getBoundingClientRect().left - left, right - field.querySelector('.p-select-dropdown svg')!.getBoundingClientRect().right]
      }))
      for (const [left, right] of sides) expect(right, path).toBeCloseTo(left, 0)
    }
  }
})

test('an unknown address opens Home', async ({ page }) => {
  await page.goto('/no-such-page')
  await expect(page).toHaveURL(/\/(\?.*)?$/)
  await expect(page.getByRole('main')).toBeVisible()
})

for (const [width, height] of [[393, 852], [641, 900], [744, 1133], [1290, 720]]) {
  test(`every control stays on a screen ${width} wide with twice the text size of the browser`, async ({ page, request }) => {
    test.slow()
    const ids = await willowHousehold(request)
    const { id } = await addPocket(request, { name: 'Emergency savings', starting: { date: monthFromNow(0) + '-01', amount_cents: 1210000 } })
    await editMonth(request, monthFromNow(0), willowMonth(ids, id))
    await balances(page, [[ids.fund, -1, 14200], [ids.loan, -1, -25000]])
    await page.setViewportSize({ width, height })
    const session = await page.context().newCDPSession(page)
    await session.send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } })
    for (const path of ['/', '/budget', '/calendar', '/pockets', '/insights', '/analytics', '/analytics?year=' + monthFromNow(-1).slice(0, 4), '/monthly-update', '/projections', '/admin', '/pocket?item=' + id, '/data-points?asset=' + ids.fund, '/data-points?asset=' + ids.loan, '/data-points?asset=' + ids.salary]) {
      await page.goto(path)
      await expect(page.getByRole('main')).toBeVisible()
      await page.waitForLoadState('networkidle')
      expect(await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize))).toBeGreaterThan(19)
      expect(await inside(page), path).toEqual([])
      expect(await broken(page), path).toEqual([])
    }
  })
}

test('the month picked on the Overview is in view below the bar', async ({ page, request }) => {
  const { fund } = await willowHousehold(request)
  await balances(page, Array.from({ length: 12 }, (_, i) => [fund, i - 11, 1000 + 10 * i] as [string, number, number]))
  await page.setViewportSize({ width: 1290, height: 720 })
  await page.goto('/analytics')
  await chartMonth(page, -5).click()
  const row = page.locator(`[data-month="${monthFromNow(-5)}"]`)
  await expect(row.locator('.month-line')).toBeFocused()
  await expect.poll(async () => {
    const [bar, box] = [await page.locator('.house-nav').boundingBox(), await row.boundingBox()]
    return box!.y >= bar!.y + bar!.height && box!.y < 600
  }).toBe(true)
})

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 393, height: 852 } })

  test('no icon at the top right stays grey after a tap', async ({ page }) => {
    await page.goto('/')
    const tools = page.locator('.house-nav-tools')
    const household = tools.getByRole('link', { name: 'Household', exact: true })
    await household.tap()
    await expect(household).toHaveAttribute('aria-current', 'page')
    await expect(household).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    const theme = tools.getByRole('button').first()
    await theme.tap()
    await expect(page.locator('html')).toHaveClass(/p-dark/)
    await expect(theme).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await expect(household).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  })
})
