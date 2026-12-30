import type { Page } from '@playwright/test'
import { addPocket, copyMonth, editMonth, getMonth, openCosts, openPlan, willowHousehold, willowMonth } from './budget-household'
import { expect, test } from './household-fixture'

const row = (page: Page, name: string) => page.locator('.plan-row').filter({ has: page.getByRole('link', { name, exact: true }) })
const form = (page: Page, name: string) => page.getByRole('dialog', { name: 'Note for ' + name, exact: true })
const text = (page: Page) => page.getByRole('textbox', { name: 'January 2031', exact: true })
const mark = (page: Page, name: string) => row(page, name).getByRole('button', { name: 'Note for ' + name, exact: true })

async function fromMenu(page: Page, name: string, action: string) {
  await row(page, name).getByRole('button', { name: /^More options/ }).click()
  await page.getByRole('menuitem', { name: action, exact: true }).click()
  await expect(page.getByRole('menu')).toHaveCount(0)
}
async function saveNote(page: Page, name: string, note: string) {
  await text(page).fill(note)
  await form(page, name).getByRole('button', { name: 'Save', exact: true }).click()
  await expect(form(page, name)).toHaveCount(0)
}

const notes = { 'Lantern Works': 'With overtime', Rent: 'Two repairs:\n- door\n- window', 'Index fund': 'Extra order', Holidays: 'Coast house' }

test('every line of a month takes a note for that month, which its icon opens and a copy leaves behind', async ({ page, request }) => {
  const ids = await willowHousehold(request)
  const { id: holidays } = await addPocket(request, { name: 'Holidays' })
  const before = await editMonth(request, '2031-01', willowMonth(ids, holidays))
  await openPlan(page, '2031-01')
  for (const [name, note] of Object.entries(notes)) {
    await expect(mark(page, name)).toHaveCount(0)
    await fromMenu(page, name, 'Add note')
    await saveNote(page, name, note)
    await mark(page, name).hover()
    await expect(page.getByRole('tooltip')).toHaveText(note, { timeout: 500 })
    await page.mouse.move(0, 0)
    await expect(page.getByRole('tooltip')).toHaveCount(0)
  }
  const { income, costs, wealth, pockets, totals } = await getMonth(request, '2031-01')
  expect([income[0].note, costs.find(({ id }) => id === 'rent')?.note, wealth[0].note, pockets[0].note]).toEqual(Object.values(notes))
  expect(totals).toEqual(before.totals)

  await mark(page, 'Rent').click()
  await expect(text(page)).toHaveValue(notes.Rent)
  await saveNote(page, 'Rent', '')
  await expect(mark(page, 'Rent')).toHaveCount(0)
  await fromMenu(page, 'Holidays', 'Edit note')
  await expect(text(page)).toHaveValue(notes.Holidays)
  await page.keyboard.press('Escape')

  await page.goto('/budget?month=2031-02')
  await copyMonth(page)
  await openCosts(page)
  await expect(row(page, 'Index fund')).toBeVisible()
  await expect(page.locator('.note-mark')).toHaveCount(0)
  await openPlan(page, '2031-01')
  await expect(page.locator('.note-mark')).toHaveCount(3)
})

test('a note leaves an amount alone that is typed but not saved yet', async ({ page, request }) => {
  const ids = await willowHousehold(request)
  const { id: holidays } = await addPocket(request, { name: 'Holidays' })
  await editMonth(request, '2031-01', willowMonth(ids, holidays))
  await openPlan(page, '2031-01')
  const amount = page.getByRole('textbox', { name: 'Rent (€)', exact: true })
  await amount.fill('1200')
  await fromMenu(page, 'Rent', 'Add note')
  await saveNote(page, 'Rent', 'New lease')
  await expect(mark(page, 'Rent')).toBeVisible()
  await expect(amount).toHaveValue('1200')
  expect((await getMonth(request, '2031-01')).costs.find(({ id }) => id === 'rent')).toMatchObject({ amount_cents: 110000, note: 'New lease' })
})

test('the calendar and the page of an item show the note of the month', async ({ page, request }) => {
  const ids = await willowHousehold(request)
  await editMonth(request, '2031-01', {
    income: [{ asset_id: ids.salary, amount_cents: 300000, day: 1, note: 'With overtime' }],
    costs: [{ id: 'rent', name: 'Rent', category_id: ids.housing, amount_cents: 250000, day: 3, note: 'Two months' }],
    wealth: [{ asset_id: ids.fund, amount_cents: 50000, day: 5, note: 'Extra order' }],
  })
  for (const [name, note] of [['Lantern Works', 'With overtime'], ['Rent', 'Two months'], ['Index fund', 'Extra order']]) {
    await page.goto('/calendar?month=2031-01')
    const entry = page.locator('.calendar-payment').filter({ hasText: name })
    await expect(entry).toHaveAttribute('aria-label', new RegExp(`, Note: ${note}$`))
    await entry.locator('.note-mark svg').hover()
    await expect(page.getByRole('tooltip')).toHaveText(note, { timeout: 500 })
    await entry.click()
    await expect(page.locator('.item-side .note-text')).toHaveText(note)
  }
})

test.describe('on a phone', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })

  test('a tap on the icon opens the note and a tap on the name the page', async ({ page, request }) => {
    const ids = await willowHousehold(request)
    await editMonth(request, '2031-01', { costs: [{ id: 'rent', name: 'Rent', category_id: ids.housing, amount_cents: 110000, day: 3, note: 'Two months' }] })
    await openPlan(page, '2031-01')
    await mark(page, 'Rent').tap()
    await expect(text(page)).toHaveValue('Two months')
    await expect(page.getByRole('tooltip')).toHaveCount(0)
    await expect(text(page)).not.toBeFocused()
    await form(page, 'Rent').getByRole('button', { name: 'Cancel' }).tap()
    await row(page, 'Rent').getByRole('link', { name: 'Rent' }).tap()
    await expect(page).toHaveURL(/\/costs\?/)
  })
})
