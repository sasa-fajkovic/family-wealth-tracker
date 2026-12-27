import type { Page } from '@playwright/test'
import { formatMonth } from '../src/utils/format'
import { addPocket, editMonth, getMonth, monthFromNow, openPlan, willowHousehold, willowMonth } from './budget-household'
import { expect, test } from './household-fixture'

const name = (page: Page, text: string) => page.locator('.plan-row').getByRole('link', { name: text, exact: true })
const figure = (page: Page, label: string) => page.locator('.figures > div').filter({ hasText: label })
const fact = (page: Page, label: string) => page.locator('.cost-facts dl > div').filter({ hasText: label })

test('the name of a cost opens its page, where it is changed month by month', async ({ page, request }) => {
  const ids = await willowHousehold(request)
  const holidays = await addPocket(request, { name: 'Holidays' })
  const [older, before, month, next] = [-3, -1, 0, 1].map(monthFromNow)
  for (const period of [older, before, month, next]) await editMonth(request, period, willowMonth(ids, holidays.id))
  await editMonth(request, month, { costs: [{ id: 'rent', amount_cents: 115000, note: 'New contract' }] })
  await openPlan(page, month)
  await name(page, 'Rent').click()
  await expect(page).toHaveURL(`/costs?month=${month}&item=rent`)
  await expect(page.getByRole('heading', { name: 'Rent', level: 1 })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('.item-head')).toContainText('Housing')
  await expect(page.locator('.house-nav [aria-current]').first()).toHaveText('Budget')
  await expect(page.locator('.figures dd').first()).toHaveText('1.150,00 €')
  await expect(figure(page, 'Last 12 months')).toContainText('3.350,00 €')
  await expect(figure(page, 'Monthly average')).toContainText('837,50 €')
  await expect(page.locator('.cost-facts h2')).toHaveText(formatMonth(month))
  await expect(fact(page, 'Day')).toContainText(/(28|29|30|31)(st|th)$/)
  await expect(fact(page, 'Repeats')).toContainText('Every month')
  await expect(fact(page, 'Paid from')).toContainText('This month’s income')
  await expect(page.locator('.cost-facts')).toContainText('New contract')
  await expect(page.locator('.month-line')).toHaveCount(4)

  const form = page.getByRole('dialog', { name: 'Edit Rent' })
  const save = async (amount: string) => {
    await form.getByLabel('Amount (€)', { exact: true }).fill(amount)
    await form.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(form).toBeHidden()
  }
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await save('1170')
  await expect(page.locator('.figures dd').first()).toHaveText('1.170,00 €')
  await page.locator(`[data-month="${older}"] .month-line`).click()
  await expect(form.getByLabel('Amount (€)', { exact: true })).toHaveValue('1100,00')
  await save('1000')
  await expect(page.locator(`[data-month="${older}"]`)).toContainText('1.000,00 €')
  await expect(page).toHaveURL(`/costs?month=${month}&item=rent`)
  expect((await getMonth(request, older)).costs[0].amount_cents).toBe(100000)
  expect((await getMonth(request, month)).costs[0].amount_cents).toBe(117000)

  await page.locator('.item-head').getByRole('link', { name: 'Budget' }).click()
  await expect(page).toHaveURL('/budget?month=' + month)
  await expect(name(page, 'Rent')).toBeFocused()
})

test('a yearly cost says when it is due and which pocket pays it', async ({ page, request }) => {
  const { housing } = await willowHousehold(request)
  const { id: pocket_id } = await addPocket(request, { name: 'Yearly costs' })
  await editMonth(request, '2031-01', { costs: [{ name: 'Vehicle inspection', category_id: housing, amount_cents: 16500, pocket_id, repeat: { every: 12, first: '2031-01' } }] })
  await openPlan(page, '2031-01')
  await name(page, 'Vehicle inspection').click()
  await expect(fact(page, 'Repeats')).toContainText('Every year')
  await expect(fact(page, 'Next due')).toContainText('January 2032')
  await expect(fact(page, 'Paid from')).toContainText('Yearly costs')
  await expect(fact(page, 'Day')).toHaveCount(0)
  await expect(page.locator('.figures > div')).toHaveCount(1)

  await page.goto('/costs?month=2031-01&item=unknown')
  await expect(page.getByText('This item is no longer in the budget.')).toBeVisible()
  await page.getByRole('main').getByRole('link', { name: 'Budget', exact: true }).click()
  await expect(name(page, 'Vehicle inspection')).toHaveCount(0)
  await expect(page).toHaveURL('/budget?month=2031-01')
})

test('income, investments and pockets open their own pages from the plan', async ({ page, request }) => {
  const ids = await willowHousehold(request)
  const holidays = await addPocket(request, { name: 'Holidays' })
  await editMonth(request, '2031-01', willowMonth(ids, holidays.id))
  for (const [text, key] of [['Lantern Works', 'income:' + ids.salary], ['Index fund', 'wealth:' + ids.fund], ['Holidays', 'pocket:' + holidays.id]]) {
    await openPlan(page, '2031-01')
    await name(page, text).click()
    await expect(page.getByRole('heading', { name: text, level: 1 })).toBeVisible()
    const back = page.locator('.item-head').getByRole('link', { name: 'Budget', exact: true })
    await expect(back).toHaveAttribute('href', `/budget?month=2031-01&focus=${key}`)
    await back.click()
    await expect(page).toHaveURL('/budget?month=2031-01')
    await expect(name(page, text)).toBeFocused()
  }
})

test('the label over the line of a cost goes to that month in its list', async ({ page, request }) => {
  const ids = await willowHousehold(request)
  for (let i = 0; i < 15; i++) await editMonth(request, monthFromNow(-i), { costs: [{ id: 'rent', name: 'Rent', category_id: ids.housing, amount_cents: 110000 }] })
  await page.setViewportSize({ width: 390, height: 700 })
  await page.goto('/costs?item=rent')
  await page.getByRole('slider', { name: 'Costs Rent' }).focus()
  await page.keyboard.press('End')
  for (let i = 0; i < 7; i++) await page.keyboard.press('ArrowLeft')
  const middle = monthFromNow(-7)
  await expect(page.locator('.chart-label')).toContainText(formatMonth(middle))
  await page.locator('.chart-label').click()
  const row = page.locator(`[data-month="${middle}"] .month-line`)
  await expect(row).toBeFocused()
  await expect(row).toBeInViewport()
})

test('a cost page fits a phone', async ({ page, request }) => {
  const ids = await willowHousehold(request)
  await editMonth(request, '2031-01', willowMonth(ids, (await addPocket(request, { name: 'Holidays' })).id))
  await page.setViewportSize({ width: 320, height: 700 })
  await page.goto('/costs?month=2031-01&item=rent')
  await expect(page.locator('.cost-facts')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
})
