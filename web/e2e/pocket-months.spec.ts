import type { Page } from '@playwright/test'
import { formatMonth } from '../src/utils/format'
import { addMove, addPocket, editMonth, getMonth, monthFromNow, openPlan, willowHousehold } from './budget-household'
import { choose } from './choose'
import { expect, test } from './household-fixture'

const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true })
const save = (page: Page) => page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
const lines = (page: Page) => page.locator('[data-line^="pocket:"]')

test('a pocket is in the plan from its first to its last month, whatever is in it', async ({ page, request }) => {
  const ids = await willowHousehold(request)
  const { id } = await addPocket(request, { name: 'Boat', open_from: '2031-02' })
  await addPocket(request, { name: 'Trips', open_from: '2031-04' })
  const rent = { id: 'rent', name: 'Rent', category_id: ids.housing, amount_cents: 1000 }
  for (const month of ['2031-01', '2031-02', '2031-04', '2031-05']) await editMonth(request, month, { costs: [rent] })
  await editMonth(request, '2031-02', { pockets: [{ pocket_id: id, amount_cents: 5000 }] })
  await addMove(request, { date: '2031-02-20', from: { kind: 'pocket', id }, to: { kind: 'spent' }, amount_cents: 5000 })
  await expect(await request.patch('/api/v1/budget/pockets/' + id, { data: { closed_at: '2031-04' } })).toBeOK()

  const flow = (start: string, flowIn: string, out: string, now: string) => `Start ${start} € · In ${flowIn} € · Out ${out} € · Now ${now} €`
  const zero = flow('0,00', '0,00', '0,00', '0,00')
  for (const [month, expected] of [
    ['2031-01', []], ['2031-02', [flow('0,00', '50,00', '50,00', '0,00')]], ['2031-03', [zero]], ['2031-04', [zero, zero]], ['2031-05', [zero]],
  ] as const) {
    await openPlan(page, month)
    await expect(lines(page).locator('.plan-flow')).toHaveText([...expected])
  }
  await expect(lines(page)).toContainText(['Trips'])
})

test('the form asks from when a pocket is open, and later until when', async ({ page, request }) => {
  await willowHousehold(request)
  const [before, last, month] = [-2, -1, 0].map(monthFromNow)
  await page.goto('/pockets')
  await page.getByRole('button', { name: 'Add pocket' }).first().click()
  const add = dialog(page, 'New pocket')
  await expect(add.getByLabel('Open from', { exact: true })).toHaveValue(month)
  await expect(add.getByLabel('Closed', { exact: true })).toHaveCount(0)
  await add.getByLabel('Name', { exact: true }).fill('Trips')
  await add.getByLabel('Open from', { exact: true }).fill(last)
  await save(page)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const pocketsOf = async (month: string) => (await getMonth(request, month)).pockets.map(({ name }) => name)
  expect([await pocketsOf(before), await pocketsOf(last)]).toEqual([[], ['Trips']])

  const edit = dialog(page, 'Edit Trips')
  await page.getByRole('button', { name: 'Edit Trips' }).click()
  await edit.getByLabel('Closed', { exact: true }).check()
  await expect(edit.getByLabel('Closed at')).toHaveValue(month)
  await edit.getByLabel('Closed at').fill(last)
  await save(page)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('[data-pocket]')).toHaveCount(0)
  const others = page.locator('.other-pockets')
  await others.locator('summary').click()
  await expect(others.locator('summary')).toHaveText('Not open this month (1)')
  await others.getByRole('link', { name: /^Trips/ }).click()
  await expect(page.locator('.item-head')).toContainText('Closes after ' + formatMonth(last, 'short'))
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(edit.getByLabel('Closed at')).toHaveValue(last)
  await page.keyboard.press('Escape')

  await page.goto('/pocket?item=trips')
  await expect(page.locator('.item-head')).toContainText('Closed ' + formatMonth(last, 'short'))
  await expect(page.locator('.item-actions').getByRole('button')).toHaveText(['Edit'])
  await page.goto('/pockets')
  await others.locator('summary').click()
  await others.getByRole('button', { name: 'Open Trips again' }).click()
  await expect(page.locator('[data-pocket=trips]')).toBeVisible()
  await expect(others).toHaveCount(0)
  expect((await getMonth(request, month)).pockets[0]).not.toHaveProperty('closed_at')
})

test('a pocket opened from the card of an old month is open from that month', async ({ page, request }) => {
  const ids = await willowHousehold(request)
  await editMonth(request, '2020-03', { costs: [{ name: 'Rent', category_id: ids.housing, amount_cents: 1000 }] })
  await page.goto('/budget?month=2020-03')
  await page.locator('.pockets').getByRole('button', { name: /Add/ }).first().click()
  const add = dialog(page, 'New pocket')
  await expect(add.getByLabel('Open from', { exact: true })).toHaveValue('2020-03')
  await add.getByLabel('Name', { exact: true }).fill('Trips')
  await save(page)
  await expect(lines(page)).toContainText(['Trips'])
})

test('a pocket has a description that is optional', async ({ page, request }) => {
  await willowHousehold(request)
  await addPocket(request, { name: 'Boat' })
  const text = 'Harbour fees and new sails.\nNot for fuel.'
  await page.goto('/pockets')
  await page.getByRole('button', { name: 'Add pocket' }).first().click()
  const add = dialog(page, 'New pocket')
  await add.getByLabel('Name', { exact: true }).fill('Trips')
  await add.getByLabel('Description (optional)').fill(text)
  await save(page)
  await expect(page.locator('[data-pocket=trips]')).toContainText('Harbour fees and new sails.')
  await expect(page.locator('[data-pocket=boat] small')).toHaveCount(1)
  await page.locator('[data-pocket=trips]').getByRole('link').click()
  const card = page.locator('.item-side .wt-card')
  await expect(card.getByRole('heading')).toHaveText('Description')
  expect(await card.getByRole('paragraph').innerText()).toBe(text)
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  const edit = dialog(page, 'Edit Trips')
  await expect(edit.getByLabel('Description (optional)')).toHaveValue(text)
  await edit.getByLabel('Description (optional)').fill('')
  await save(page)
  await expect(card).toHaveCount(0)
  expect((await getMonth(request, monthFromNow(0))).pockets.find(({ id }) => id === 'trips')).not.toHaveProperty('description')
})

test('a move offers only the pockets that are open in the month of its date', async ({ page, request }) => {
  const ids = await willowHousehold(request)
  const trips = await addPocket(request, { name: 'Trips', open_from: '2031-01', starting: { date: '2031-01-01', amount_cents: 10000 } })
  await addPocket(request, { name: 'Boat', open_from: '2031-02' })
  await editMonth(request, '2031-01', { costs: [{ name: 'Rent', category_id: ids.housing, amount_cents: 1000 }] })
  await page.goto('/pocket?month=2031-01&item=' + trips.id)
  await page.locator('.item-actions').getByRole('button', { name: 'Move money' }).click()
  const move = dialog(page, 'Move money')
  const to = move.getByRole('combobox', { name: 'To', exact: true })
  await to.click()
  await expect(page.getByRole('option', { name: /^Income left/ })).toBeVisible()
  await expect(page.getByRole('option', { name: /^Boat/ })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await move.getByLabel('Date', { exact: true }).fill('2031-02-03')
  await choose(to, 'Boat · 0,00 €')
  await move.getByLabel('Amount (€)', { exact: true }).fill('10')
  await expect(move.locator('.move-preview')).toContainText('10,00 € Trips Boat')
  await move.getByLabel('Date', { exact: true }).fill('2031-01-31')
  await expect(move.locator('.move-preview')).toHaveCount(0)
  await move.getByRole('button', { name: 'Move', exact: true }).click()
  await expect(move.getByRole('alert')).toBeVisible()
})

test('Insights, Wealth and Home list the pockets that are open, also with 0', async ({ page, request }) => {
  const ids = await willowHousehold(request)
  const [before, last, month] = [-2, -1, 0].map(monthFromNow)
  await addPocket(request, { name: 'Trips', open_from: before, starting: { date: before + '-01', amount_cents: 20000 } })
  await addPocket(request, { name: 'Boat', open_from: last })
  const old = await addPocket(request, { name: 'Old jar', open_from: before, starting: { date: before + '-01', amount_cents: 3000 } })
  await addMove(request, { date: last + '-01', from: { kind: 'pocket', id: old.id }, to: { kind: 'spent' }, amount_cents: 3000 })
  await addPocket(request, { name: 'Later', open_from: monthFromNow(1) })
  await expect(await request.patch('/api/v1/budget/pockets/' + old.id, { data: { closed_at: last } })).toBeOK()
  const costs = [{ id: 'rent', name: 'Rent', category_id: ids.housing, amount_cents: 1000 }]
  for (const filled of [before, last, month]) await editMonth(request, filled, { income: [{ asset_id: ids.salary, amount_cents: 1000 }], costs, pockets: [{ pocket_id: 'trips', amount_cents: 500 }] })

  await page.goto('/')
  await expect(page.getByRole('main').getByRole('link', { name: /^Boat/ })).toBeVisible()
  await expect(page.getByRole('main')).not.toContainText('Old jar')
  await expect(page.getByRole('main')).not.toContainText('Later')

  await page.goto('/analytics')
  const group = page.locator('.rows .group').filter({ hasText: 'Pockets' })
  await group.locator('.line').click()
  await expect(group.locator('.item .name')).toHaveText(['Trips', 'Boat', 'Old jar closed'])
  await expect(group.locator('.item').filter({ hasText: 'Old jar' })).toContainText('−30 €')
  await expect(group.locator('.line')).toContainText('−20 €')

  await page.goto('/insights')
  await expect(page.locator('.money-list').filter({ hasText: 'Pockets' }).locator('.money-row')).toHaveText([/^Boat.*0,00\s€$/, /^Old jar.*0,00\s€$/, /^Trips.*15,00\s€$/])
  await expect(page.getByRole('main')).not.toContainText('Later')
})

test('the months of a pocket fit on a phone', async ({ page, request }) => {
  await willowHousehold(request)
  await addPocket(request, { name: 'Trips', open_from: '2020-03' })
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/pockets')
  await page.getByRole('button', { name: 'Edit Trips' }).click()
  const form = dialog(page, 'Edit Trips')
  await form.getByLabel('Closed', { exact: true }).check()
  for (const label of ['Open from', 'Closed at']) {
    const box = (await form.getByLabel(label, { exact: true }).boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(320)
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
})
