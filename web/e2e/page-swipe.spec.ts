import type { Page } from '@playwright/test'
import { addPocket, create, editMonth, monthFromNow, openPlan, willowHousehold } from './budget-household'
import { expect, test } from './household-fixture'

test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })

type Point = [x: number, y: number]
async function swipe(page: Page, from: Point, to: Point, milliseconds = 150) {
  const session = await page.context().newCDPSession(page)
  const steps = 6
  const began = Date.now() / 1000
  const at = (step: number) => from.map((start, axis) => start + (to[axis] - start) * step / steps)
  for (let step = 0; step <= steps; step++) {
    const [x, y] = at(step)
    await session.send('Input.dispatchTouchEvent', {
      type: step ? 'touchMove' : 'touchStart', touchPoints: [{ x, y }], timestamp: began + milliseconds / 1000 * step / steps,
    })
  }
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [], timestamp: began + (milliseconds + 10) / 1000 })
  await session.detach()
}
const left = (page: Page) => swipe(page, [320, 780], [120, 770])
const right = (page: Page) => swipe(page, [120, 780], [320, 790])
const selected = (page: Page) => page.locator('.house-dock [aria-current=page]')
async function atRest(page: Page) {
  await expect(page.locator('html')).not.toHaveAttribute('data-swipe')
  await expect(page.locator('.page-beside')).toHaveCount(0)
  await expect(page.locator('main')).toHaveCSS('translate', /none|0px/)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
}

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`a swipe goes through the three main pages and keeps the month, motion ${reducedMotion}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion })
    await page.goto('/?month=2031-03')
    await right(page)
    await atRest(page)
    await expect(selected(page)).toHaveText('Home')
    for (const [name, path] of [['Budget', '/budget'], ['Wealth', '/analytics'], ['Wealth', '/analytics']]) {
      await left(page)
      await expect(selected(page)).toHaveText(name)
      await expect(page).toHaveURL(new RegExp(path + '\\?month=2031-03$'))
      await atRest(page)
    }
    for (const name of ['Budget', 'Home']) {
      await right(page)
      await expect(selected(page)).toHaveText(name)
      await atRest(page)
    }
  })
}

test('the page beside follows the finger in both directions and leaves when the finger comes back', async ({ page }) => {
  await page.goto('/budget?month=2031-03')
  await expect(page.locator('.wt-page-title')).toHaveText('Budget')
  const finger = await page.context().newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number) => finger.send('Input.dispatchTouchEvent', { type, touchPoints: x ? [{ x, y: 780 }] : [] })
  const beside = page.locator('.page-beside')
  const places = () => page.evaluate(() => ['.page-here', '.page-beside'].map(place => document.querySelector(place + ' > main')!.getBoundingClientRect().x))
  await touch('touchStart', 200)
  await touch('touchMove', 180)
  await touch('touchMove', 140)
  await expect(beside.locator('.wt-page-title')).toHaveText('Wealth')
  await expect(beside).toBeVisible()
  await expect.poll(places).toEqual([-40, 350])
  await touch('touchMove', 260)
  await expect(beside.locator('.worth')).toBeVisible()
  await expect.poll(places).toEqual([80, -310])
  await expect(page).toHaveURL(/\/budget\?month=2031-03$/)
  await touch('touchMove', 190)
  await page.waitForTimeout(120)
  await touch('touchEnd')
  await atRest(page)
  await expect(selected(page)).toHaveText('Budget')
})

test('a second swipe during the first one goes on from there', async ({ page }) => {
  await page.goto('/?month=2031-03')
  await left(page)
  await expect(selected(page)).toHaveText('Budget')
  await left(page)
  await expect(selected(page)).toHaveText('Wealth')
  await atRest(page)
})

test('a tap turns the page once and a finger that slides away does nothing', async ({ page }) => {
  await page.goto('/analytics')
  const steps = () => page.evaluate(() => history.length)
  const before = await steps()
  await page.locator('.wt-section-tabs').getByRole('link', { name: 'Projections' }).tap()
  await expect(page).toHaveURL(/\/projections/)
  await atRest(page)
  expect(await steps()).toBe(before + 1)
  const { x, y } = (await page.locator('.house-dock').getByRole('link', { name: 'Budget' }).boundingBox())!
  await swipe(page, [x + 20, y + 30], [x + 20, y - 200])
  await expect(selected(page)).toHaveText('Wealth')
  await expect(page.locator('.house-dock .chosen')).toHaveText('Wealth')
  await atRest(page)
  expect(await steps()).toBe(before + 1)
})

test('a swipe on a page of a pocket goes to the pages beside Budget', async ({ page, request }) => {
  await willowHousehold(request)
  const { id } = await addPocket(request, { name: 'Holidays' })
  await page.goto('/pocket?month=2031-03&item=' + id)
  await left(page)
  await expect(page).toHaveURL(/\/analytics\?month=2031-03$/)
  await page.goBack()
  await expect(page).toHaveURL(/\/pocket\?month=2031-03&item=/)
  await atRest(page)
  await right(page)
  await expect(page).toHaveURL(/\/\?month=2031-03$/)
})

test('short, vertical, edge and dialog swipes stay on the page', async ({ page, request }) => {
  await willowHousehold(request)
  await page.goto('/budget?month=2031-01')
  await expect(page.locator('.wt-page-title')).toHaveText('Budget')
  await swipe(page, [300, 780], [230, 780], 600)
  await atRest(page)
  await swipe(page, [300, 700], [240, 300])
  await swipe(page, [8, 700], [250, 700])
  await swipe(page, [385, 700], [120, 700])
  await page.getByRole('button', { name: 'Quick add' }).click()
  await expect(page.getByRole('dialog', { name: 'Quick add' })).toBeVisible()
  await left(page)
  await expect(page.getByRole('dialog', { name: 'Quick add' })).toBeVisible()
  await expect(selected(page)).toHaveText('Budget')
  await atRest(page)
})

test('a slow drag reads the chart and a flick over it turns the page', async ({ page, request }) => {
  const person = await create(request, 'persons', { name: 'Alex' })
  const cash = await create(request, 'categories', { name: 'Cash', type: 'asset', color: '#11845b', projected_yearly_growth: 0 })
  const jar = await create(request, 'assets', { name: 'Kitchen jar', category_id: cash.id, person_id: person.id, projected_yearly_growth: null })
  const items = [[-6, 1000], [0, 1400]].map(([month, value]) => ({ asset_id: jar.id, year_month: monthFromNow(month), value }))
  await expect(await request.post('/api/v1/data-points/batch', { data: { items } })).toBeOK()
  await page.goto('/analytics')
  const plot = page.locator('.wide-plot')
  await expect(plot.locator('svg')).toBeVisible()
  const { y, height } = (await plot.boundingBox())!
  await swipe(page, [300, y + height / 2], [100, y + height / 2], 700)
  await expect(plot.locator('.chart-label')).toBeVisible()
  await expect(selected(page)).toHaveText('Wealth')
  await atRest(page)
  await swipe(page, [100, y + height / 2], [300, y + height / 2])
  await expect(selected(page)).toHaveText('Budget')
})

test('by touch a tap on the line reads the month and a tap on its label opens it', async ({ page, request }) => {
  const person = await create(request, 'persons', { name: 'Alex' })
  const cash = await create(request, 'categories', { name: 'Cash', type: 'asset', color: '#11845b', projected_yearly_growth: 0 })
  const jar = await create(request, 'assets', { name: 'Kitchen jar', category_id: cash.id, person_id: person.id, projected_yearly_growth: null })
  const items = Array.from({ length: 12 }, (_, i) => ({ asset_id: jar.id, year_month: monthFromNow(-i), value: 1000 + i }))
  await expect(await request.post('/api/v1/data-points/batch', { data: { items } })).toBeOK()
  const label = page.locator('.chart-label')
  for (const path of ['/', '/analytics']) {
    await page.goto(path)
    const plot = page.locator('.trend-plot, .wide-plot')
    await expect(plot.locator('svg').first()).toBeVisible()
    const { y, height } = (await plot.boundingBox())!
    await page.touchscreen.tap(90, y + height - 20)
    const first = await label.innerText()
    await expect(page).toHaveURL(path)
    await swipe(page, [90, y + height - 20], [250, y + height - 20], 700)
    await expect(label).not.toHaveText(first)
    await expect(page).toHaveURL(path)
    const box = (await label.boundingBox())!
    const [, name, inYear] = (await label.innerText()).match(/^(\w+) (\d{4})/)!
    await swipe(page, [box.x + 8, box.y + 8], [box.x + 11, box.y + 8], 60)
    await expect(page).toHaveURL('/analytics?year=' + inYear)
    await expect(page.locator('.month', { hasText: `${name} ${inYear}` }).locator('.month-line')).toHaveAttribute('aria-expanded', 'true')
  }
})

test('a swipe away from unsaved amounts asks first and puts the page back', async ({ page, request }) => {
  const ids = await willowHousehold(request)
  await editMonth(request, '2031-01', { costs: [{ name: 'Rent', category_id: ids.housing, amount_cents: 330000 }] })
  await openPlan(page, '2031-01')
  const rent = page.getByRole('textbox', { name: 'Rent (€)', exact: true })
  await rent.fill('1300')
  await page.keyboard.press('Tab')
  const question = page.getByRole('dialog', { name: 'Unsaved changes' })
  await left(page)
  await expect(question).toBeVisible()
  await atRest(page)
  await question.getByRole('button', { name: 'Stay', exact: true }).click()
  await expect(rent).toHaveValue('1300')
  await atRest(page)
  await left(page)
  await question.getByRole('button', { name: 'Discard', exact: true }).click()
  await expect(selected(page)).toHaveText('Wealth')
  await atRest(page)
})

test('a laptop window ignores swipes', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 844 })
  await page.goto('/budget')
  await expect(page.locator('.wt-page-title')).toHaveText('Budget')
  await swipe(page, [900, 780], [500, 780])
  await expect(page).toHaveURL(/\/budget/)
})

test('a swipe does nothing while a card fills the screen', async ({ page, request }) => {
  const { salary } = await willowHousehold(request)
  await editMonth(request, '2031-01', { income: [{ asset_id: salary, amount_cents: 300000 }] })
  await page.goto('/budget?month=2031-01&card=income')
  await expect(page.locator('.full-card')).toBeVisible()
  await left(page)
  await right(page)
  await page.waitForTimeout(400)
  await expect(page).toHaveURL('/budget?month=2031-01&card=income')
  await expect(page.locator('.full-card')).toBeVisible()
})
