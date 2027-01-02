import type { Page } from '@playwright/test'
import { addPocket, copyMonth, create, editMonth, getMonth, openPlan, willowHousehold } from './budget-household'
import { expect, test } from './household-fixture'
import de from '../src/locales/de.json' with { type: 'json' }
import hr from '../src/locales/hr.json' with { type: 'json' }

const line = (page: Page, name: string) => page.locator('.plan-row').filter({ has: page.getByRole('link', { name, exact: true }) })
const options = (page: Page, name: string) => page.getByRole('button', { name: 'More options for ' + name, exact: true })
const left = (page: Page) => page.getByTestId('budget-remaining')
const months = ['2031-01', '2031-02', '2031-03']

async function choose(page: Page, name: string) {
  await expect(page.getByRole('menuitem')).toHaveCount(0)
  await options(page, name).click()
  await page.getByRole('menuitem', { name: 'Open again', exact: true }).click()
}

async function openAgain(page: Page, name: string) {
  await choose(page, name)
  await expect(page.locator('.bar-status')).toHaveText('Saved')
  await expect(line(page, name).locator('s')).toHaveCount(0)
}

test('a stopped cost is struck through in the month it stops from, gone in the next one, and opens again from there', async ({ page, request }) => {
  const { housing, food, salary } = await willowHousehold(request)
  const gym = { id: 'gym', name: 'Gym', category_id: food, amount_cents: 3000, day: 3 }
  for (const month of months) {
    await editMonth(request, month, {
      income: [{ asset_id: salary, amount_cents: 10000 }], costs: [{ id: 'rent', name: 'Rent', category_id: housing, amount_cents: 5000 }, { ...gym, id: 'lunch', name: 'Lunch', amount_cents: 2000 }, gym],
    })
  }
  await editMonth(request, '2031-02', { costs: [{ id: 'gym', amount_cents: null, later: true }, { id: 'rent', skip: true }] })

  await openPlan(page, '2031-02')
  await expect(line(page, 'Gym')).toHaveClass(/grey/)
  await expect(line(page, 'Gym').locator('a s')).toHaveText('Gym')
  await expect(line(page, 'Gym').locator('small')).toHaveText('closed · last month: 30,00 €')
  await expect(line(page, 'Gym').locator('.plan-amount')).toHaveText('0,00 €')
  await expect(line(page, 'Gym').getByRole('textbox')).toHaveCount(0)
  await expect(line(page, 'Rent')).toContainText('Skipped this month')
  await expect(line(page, 'Rent').locator('a s')).toHaveCount(0)
  await expect(line(page, 'Rent').locator('s')).toHaveText('50,00 €')
  await expect(left(page)).toHaveText('80,00 €')
  await openPlan(page, '2031-03')
  await expect(line(page, 'Rent')).toBeVisible()
  await expect(line(page, 'Gym')).toHaveCount(0)
  await page.goto('/budget?month=2031-04')
  await copyMonth(page)
  await expect(line(page, 'Gym')).toHaveCount(0)

  await openPlan(page, '2031-02')
  await options(page, 'Gym').click()
  await expect(page.getByRole('menuitem')).toHaveText(['Open again'])
  await page.keyboard.press('Escape')
  await openAgain(page, 'Gym')
  await expect(page.getByRole('textbox', { name: 'Gym (€)', exact: true })).toHaveValue('30,00')
  await expect(left(page)).toHaveText('50,00 €')
  await openPlan(page, '2031-03')
  await expect(line(page, 'Gym')).toContainText('closed')
  expect((await getMonth(request, '2031-03')).totals.costs_cents).toBe(7000)
})

test('a cost that ends in a month that is not filled yet is closed there without filling it', async ({ page, request }) => {
  const { housing } = await willowHousehold(request)
  await editMonth(request, '2031-01', { costs: [{ id: 'rent', name: 'Rent', category_id: housing, amount_cents: 7000 }, { id: 'garage', name: 'Garage', category_id: housing, amount_cents: 4000 }] })
  await editMonth(request, '2031-03', { costs: [{ id: 'garage', amount_cents: null, later: true }] })
  await openPlan(page, '2031-02')
  await expect(line(page, 'Garage')).toContainText('40,00')
  await expect(line(page, 'Garage').locator('s')).toHaveCount(0)
  await openPlan(page, '2031-03')
  await expect(line(page, 'Garage').locator('a s')).toHaveText('Garage')
  await expect(line(page, 'Rent').locator('s')).toHaveCount(0)
  await openAgain(page, 'Garage')
  await expect(line(page, 'Garage')).toContainText('40,00')
  expect([(await getMonth(request, '2031-03')).filled, (await getMonth(request, '2031-05')).expected?.costs.length]).toEqual([false, 2])
})

test('closed income, pockets, assets and debts are struck through in their closing month and open again', async ({ page, request }) => {
  const { housing, savings, aster, salary, support, loan } = await willowHousehold(request)
  const { id: pocket } = await addPocket(request, { name: 'Boat' })
  const etf = await create(request, 'assets', { name: 'World fund', category_id: savings, person_id: aster, projected_yearly_growth: null })
  await create(request, 'data-points', { asset_id: loan, year_month: '2030-12', value: -500 })
  for (const asset_id of [loan, etf.id]) await create(request, 'data-points', { asset_id, year_month: '2031-02', value: 0 })
  const rent = { id: 'rent', name: 'Rent', category_id: housing, amount_cents: 7000 }
  for (const month of months) await editMonth(request, month, { income: month < '2031-03' ? [{ asset_id: salary, amount_cents: 10000 }] : [], costs: [rent] })
  await editMonth(request, '2031-01', { income: [{ asset_id: support, amount_cents: 2500 }], wealth: [{ asset_id: etf.id, amount_cents: 1000 }] })
  const closed_at = '2031-02'
  for (const id of [support, etf.id, loan, salary]) await expect(await request.patch('/api/v1/assets/' + id, { data: { closed_at } })).toBeOK()
  await expect(await request.patch('/api/v1/budget/pockets/' + pocket, { data: { closed_at } })).toBeOK()

  const names = ['Child support', 'World fund', 'Car loan', 'Boat']
  await openPlan(page, '2031-02')
  for (const name of names) {
    await expect(line(page, name)).toHaveClass(/grey/)
    await expect(line(page, name).locator('a s')).toHaveText(name)
    await expect(line(page, name).locator('small').first()).toContainText('closed')
  }
  await expect(line(page, 'Lantern Works').locator('a s')).toHaveText('Lantern Works')
  await expect(line(page, 'Lantern Works')).not.toHaveClass(/grey/)
  await expect(page.getByRole('textbox', { name: 'Lantern Works (€)', exact: true })).toHaveValue('100,00')
  await openPlan(page, '2031-03')
  for (const name of names) await expect(line(page, name)).toHaveCount(0)

  await openPlan(page, '2031-02')
  await openAgain(page, 'Car loan')
  await openAgain(page, 'Boat')
  await choose(page, 'Child support')
  await expect(line(page, 'Child support')).toHaveCount(0)
  await openPlan(page, '2031-03')
  for (const name of ['Car loan', 'Boat']) await expect(line(page, name)).toBeVisible()
  const assets = await (await request.get('/api/v1/assets')).json() as { id: string; closed_at?: string | null }[]
  expect([support, loan, etf.id].map(id => assets.find(asset => asset.id === id)?.closed_at ?? null)).toEqual([null, null, closed_at])
})

for (const [language, text] of [['de', de], ['hr', hr]] as const) {
  test(`a closed row says so in ${language}`, async ({ page, request }) => {
    const { food } = await willowHousehold(request)
    const gym = { id: 'gym', name: 'Gym', category_id: food, amount_cents: 3000 }
    for (const month of months) await editMonth(request, month, { costs: [gym, { ...gym, id: 'lunch', name: 'Lunch' }] })
    await editMonth(request, '2031-02', { costs: [{ id: 'gym', amount_cents: null, later: true }] })
    await page.addInitScript(value => localStorage.setItem('willow-language', value), language)
    await openPlan(page, '2031-02')
    await expect(line(page, 'Gym')).toContainText(text.closedLabel)
    await page.getByRole('button', { name: text.moreOptionsFor + ' Gym', exact: true }).click()
    await expect(page.getByRole('menuitem')).toHaveText([text.openAgain])
  })
}
