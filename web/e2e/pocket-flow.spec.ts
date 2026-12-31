import { addMove, addPocket, editMonth, monthFromNow, openPlan, willowHousehold } from './budget-household'
import { expect, test } from './household-fixture'

test('a pocket shows what it had, what came in and went out, and what is left', async ({ page, request }) => {
  const ids = await willowHousehold(request)
  const [last, month] = [monthFromNow(-1), monthFromNow(0)]
  const bank = await addPocket(request, { name: 'Harbour bank', person_id: ids.briar, starting: { date: last + '-01', amount_cents: 150000 } })
  const trips = await addPocket(request, { name: 'Trips', starting: { date: last + '-01', amount_cents: 5000 } })
  const groceries = { id: 'groceries', name: 'Groceries', category_id: ids.food, amount_cents: 1000 }
  await editMonth(request, last, { costs: [groceries], pockets: [{ pocket_id: bank.id, amount_cents: 70000 }] })
  await editMonth(request, month, {
    income: [{ asset_id: ids.salary, amount_cents: 211000 }],
    costs: [groceries, { name: 'Bank fee', category_id: ids.food, amount_cents: 500, pocket_id: bank.id }],
    pockets: [{ pocket_id: bank.id, amount_cents: 210000 }],
  })
  await addMove(request, { date: month + '-14', from: { kind: 'pocket', id: bank.id }, to: { kind: 'wealth', id: ids.loan }, amount_cents: 400000, note: '' })

  await openPlan(page, month)
  const row = (id: string) => page.locator(`[data-line="pocket:${id}"]`)
  const numbers = (id: string) => row(id).locator('.plan-flow')
  await expect(row(bank.id).locator('.plan-name small')).toHaveText('Briar Willow')
  await expect(numbers(bank.id)).toHaveText('Start 2.200,00 € · In 2.100,00 € · Out 4.005,00 € · Now 295,00 €')
  await expect(numbers(trips.id)).toHaveText('Start 50,00 € · In 0,00 € · Out 0,00 € · Now 50,00 €')
  await expect(page.locator('.pockets')).not.toContainText('last month')

  await page.getByRole('textbox', { name: 'Harbour bank (€)' }).fill('2200')
  await expect(row(bank.id).locator('.plan-name small')).toHaveText('Briar Willow · was 2.100,00 €')
  await expect(numbers(bank.id)).toHaveText('Start 2.200,00 € · In 2.200,00 € · Out 4.005,00 € · Now 395,00 €')
  await page.getByRole('textbox', { name: 'Trips (€)' }).fill('10')
  await expect(numbers(trips.id)).toHaveText('Start 50,00 € · In 10,00 € · Out 0,00 € · Now 60,00 €')
})

test('the numbers of a pocket fit on a small phone', async ({ page, request }) => {
  const ids = await willowHousehold(request)
  const month = monthFromNow(0)
  const bank = await addPocket(request, { name: 'Harbour bank', person_id: ids.briar, starting: { date: monthFromNow(-1) + '-01', amount_cents: 1234567 } })
  await editMonth(request, month, { income: [{ asset_id: ids.salary, amount_cents: 2346678 }], costs: [{ name: 'Groceries', category_id: ids.food, amount_cents: 1000 }], pockets: [{ pocket_id: bank.id, amount_cents: 2345678 }] })
  await addMove(request, { date: month + '-14', from: { kind: 'pocket', id: bank.id }, to: { kind: 'spent' }, amount_cents: 1111111, note: '' })
  await page.setViewportSize({ width: 320, height: 640 })
  await openPlan(page, month)
  const numbers = page.locator('.plan-flow')
  await expect(numbers).toHaveText('Start 12.345,67 € · In 23.456,78 € · Out 11.111,11 € · Now 24.691,34 €')
  const [text, field] = await Promise.all([numbers.boundingBox(), page.getByRole('textbox', { name: 'Harbour bank (€)' }).boundingBox()])
  expect(text!.x + text!.width).toBeLessThanOrEqual(320)
  expect(text!.y).toBeGreaterThanOrEqual(field!.y + field!.height - 1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
})
