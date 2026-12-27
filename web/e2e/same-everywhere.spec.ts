import type { Page } from '@playwright/test'
import { formatMonth } from '../src/utils/format'
import { addMove, addPocket, create, editMonth, getMonth, monthFromNow, willowHousehold, willowMonth } from './budget-household'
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
  await expect(plot).toHaveAttribute('aria-valuetext', new RegExp(formatMonth(monthFromNow(0))))
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await expect(dialog(page)).toHaveCount(0)
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Enter')
  await expect(page.locator(`[data-month="${monthFromNow(-1)}"] .month-line`)).toBeFocused()
})

test('the chosen person stays chosen on the way to the missing balances', async ({ page, request }) => {
  const { aster, fund, loan } = await willowHousehold(request)
  await balances(page, [[fund, -1, 1000], [loan, -1, -500]])
  await page.goto('/analytics?month=' + monthFromNow(0))
  await choose(page.getByRole('combobox', { name: 'Person' }), 'Aster Willow')
  await page.getByRole('link', { name: /Enter missing/ }).click()
  await expect(page).toHaveURL(new RegExp('person=' + aster))
  await expect(page.locator('.entry-row')).toHaveCount(1)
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
})

test('a payment removed in its form can be brought back like one removed in its row', async ({ page, request }) => {
  const ids = await willowHousehold(request)
  const month = '2031-01'
  await editMonth(request, month, { wealth: [{ asset_id: ids.fund, amount_cents: 50000, day: 5, note: 'Two funds' }], costs: [{ name: 'Rent', category_id: ids.housing, amount_cents: 110000, day: 3 }] })
  await page.goto('/budget?month=' + month)
  await page.getByRole('button', { name: 'More options for Index fund', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).click()
  await dialog(page).getByRole('button', { name: 'Remove', exact: true }).click()
  await expect.poll(async () => (await getMonth(request, month)).wealth.length).toBe(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(async () => (await getMonth(request, month)).wealth.map(row => [row.amount_cents, row.day, row.note])).toEqual([[50000, 5, 'Two funds']])
})

test('a form with only a changed choice does not close by a click beside it', async ({ page, request }) => {
  await willowHousehold(request)
  await page.goto('/budget?month=2031-01&add=cost')
  await expect(dialog(page)).toBeVisible()
  await choose(dialog(page).getByRole('combobox', { name: 'Category', exact: true }), 'Food')
  await page.mouse.click(5, 300)
  await expect(dialog(page).getByRole('combobox', { name: 'Category', exact: true })).toContainText('Food')
})

test('an unclear amount can be replaced by a button and is never offered for saving', async ({ page, request }) => {
  const ids = await willowHousehold(request)
  const { id } = await addPocket(request, { name: 'Gifts', starting: { date: monthFromNow(0) + '-01', amount_cents: 38500 } })
  await editMonth(request, monthFromNow(0), willowMonth(ids, id))
  await page.goto('/pockets?month=' + monthFromNow(0))
  await page.getByRole('row').filter({ hasText: 'Gifts' }).or(page.locator('.pocket-row').filter({ hasText: 'Gifts' })).first().getByRole('button', { name: /Spent|Spend/ }).click()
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
  await page.goto('/pockets?month=' + monthFromNow(-1))
  await expect(page.locator('.wealth-amount')).toHaveText('1.000,00 €')
})

test('cleared filters stay cleared after coming back', async ({ page, request }) => {
  const { aster, savings } = await willowHousehold(request)
  const cash = await create(request, 'categories', { name: 'Cash', type: 'asset', color: '#11845b', projected_yearly_growth: 0 })
  await create(request, 'assets', { name: 'Purse', category_id: cash.id, person_id: aster, projected_yearly_growth: null })
  await page.goto('/admin?view=assets&category=' + savings)
  await expect(page.getByRole('article')).toHaveCount(1)
  await page.getByRole('button', { name: 'Clear filters' }).first().click()
  await expect(page.getByRole('article')).toHaveCount(2)
  await page.getByRole('link', { name: 'Purse', exact: true }).click()
  await expect(page).toHaveURL(/asset=/)
  await page.goBack()
  await expect(page.getByRole('article')).toHaveCount(2)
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

test('an unknown address opens Home', async ({ page }) => {
  await page.goto('/no-such-page')
  await expect(page).toHaveURL(/\/(\?.*)?$/)
  await expect(page.getByRole('main')).toBeVisible()
})

for (const [width, height] of [[393, 852], [1290, 720]]) {
  test(`every control stays on a screen ${width} wide with twice the text size of the browser`, async ({ page, request }) => {
    const ids = await willowHousehold(request)
    const { id } = await addPocket(request, { name: 'Holidays', starting: { date: monthFromNow(0) + '-01', amount_cents: 1210000 } })
    await editMonth(request, monthFromNow(0), willowMonth(ids, id))
    await balances(page, [[ids.fund, -1, 14200], [ids.loan, -1, -25000]])
    await page.setViewportSize({ width, height })
    const session = await page.context().newCDPSession(page)
    await session.send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } })
    for (const path of ['/', '/budget', '/calendar', '/pockets', '/insights', '/analytics', '/monthly-update', '/data-points', '/projections', '/admin']) {
      await page.goto(path)
      await expect(page.getByRole('main')).toBeVisible()
      await page.waitForLoadState('networkidle')
      expect(await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize))).toBeGreaterThan(19)
      expect(await inside(page), path).toEqual([])
    }
  })
}

test('the month picked on the Overview is in view below the bar in History', async ({ page, request }) => {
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
