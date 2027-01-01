import { addPocket, create, editMonth, monthFromNow, willowHousehold, willowMonth } from './budget-household'
import { choose } from './choose'
import type { APIRequestContext, Page } from '@playwright/test'
import { expect, test } from './household-fixture'
import type { Asset } from '../src/types'
import { formatEur, formatMonth } from '../src/utils/format'
import { wideValues } from './wide-chart'

function startsWith(text: string) { return new RegExp('^' + text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }
function told(offset: number, value: string | number) { return `${formatMonth(monthFromNow(offset))} ${typeof value === 'number' ? formatEur(value) : value}`.replace(/\s/g, ' ') }
async function shownMonths(page: Page) { return (await wideValues(page)).map(text => text.replace(/\s/g, ' ')) }
function totalOf(page: Page) { return page.locator('.money-total').first() }
function groupBy(page: Page, name: string) { return page.getByRole('group', { name: 'Income: Group by' }).getByRole('button', { name, exact: true }).click() }

async function incomeSource(request: APIRequestContext, prefix: string) {
  const suffix = Date.now()
  const person = await create(request, 'persons', { name: `${prefix} person ${suffix}` })
  const category = await create(request, 'categories', { name: `${prefix} category ${suffix}`, type: 'cash-inflow', projected_yearly_growth: 0, color: '#14b8a6' })
  const source = await create<Asset>(request, 'assets', { name: `${prefix} source ${suffix}`, category_id: category.id, person_id: person.id, projected_yearly_growth: null })
  return { person, source }
}

test('income types combine employers and can be left out apart from freelance work', async ({ page, request }) => {
  const { person, source } = await incomeSource(request, 'Salary')
  const second = await create(request, 'assets', { name: 'Another employer', category_id: source.category_id, person_id: person.id, projected_yearly_growth: null })
  const freelance = await create(request, 'categories', { name: 'Freelance work', type: 'cash-inflow', projected_yearly_growth: 0, color: '#14b8a6' })
  const client = await create(request, 'assets', { name: 'Side client', category_id: freelance.id, person_id: person.id, projected_yearly_growth: null })
  await create(request, 'data-points/batch', { items: [
    { asset_id: source.id, year_month: monthFromNow(-1), value: 1000 },
    { asset_id: second.id, year_month: monthFromNow(0), value: 1300 },
    { asset_id: client.id, year_month: monthFromNow(0), value: 200 },
  ] })
  await page.goto('/insights')
  await groupBy(page, 'Category')
  const total = totalOf(page)
  await expect(total).toContainText('2.500,00')
  await page.getByRole('button', { name: startsWith(freelance.name), pressed: true }).click()
  await expect(total).toContainText('2.300,00')
  await expect(page.locator('.wealth-line')).toContainText('Monthly average 1.150 €')
  await groupBy(page, 'Source')
  await expect(page.getByRole('button', { name: startsWith(second.name) })).toContainText('1.300,00')
  await expect(page.getByRole('button', { name: startsWith(source.name) })).toContainText('1.000,00')
  await expect(page.getByRole('button', { name: startsWith(client.name), pressed: false })).toBeVisible()
})

test('planned income stands on the same line and counts in the total', async ({ page, request }) => {
  const { source } = await incomeSource(request, 'Planned income')
  await create(request, 'data-points/batch', { items: [
    { asset_id: source.id, year_month: monthFromNow(-1), value: 300 },
    { asset_id: source.id, year_month: monthFromNow(0), value: 1000 },
    { asset_id: source.id, year_month: monthFromNow(3), value: 500 },
  ] })
  await page.goto('/insights')
  await expect(page.locator('.wealth-amount')).toHaveText(['1.000,00 €'])
  await expect(page.locator('.wealth-line')).toHaveText(['+700 € vs last month · Monthly average 650 €'])
  await expect(totalOf(page)).toHaveText(new RegExp(`^Total ${formatMonth(monthFromNow(-1), 'short')} – ${formatMonth(monthFromNow(3), 'short')} ?1\\.800,00\\s€$`))
  expect(await shownMonths(page)).toEqual([told(-1, 300), told(0, 1000), told(1, 'No data'), told(2, 'No data'), told(3, 500)])
})

test('Insights shows the last 6 months, 1, 3 or 5 years or everything and remembers the choice', async ({ page, request }) => {
  const { source } = await incomeSource(request, 'Ranges')
  await create(request, 'data-points/batch', { items: [...Array.from({ length: 81 }, (_, i) => [i - 80, i === 80 ? 700 : 100]), [3, 500]]
    .map(([offset, value]) => ({ asset_id: source.id, year_month: monthFromNow(offset), value })) })
  await page.setViewportSize({ width: 393, height: 852 })
  await page.goto('/insights')
  const range = page.getByRole('group', { name: 'Chart time range' })
  const plot = page.locator('.wide-plot')
  await expect(range.getByRole('button')).toHaveText(['6M', '1Y', '3Y', '5Y', 'All'])
  await expect(range.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true')
  for (const [name, first, last, total, average] of [
    ['6M', -5, 0, '1.200,00', '200'], ['1Y', -11, 0, '1.800,00', '150'], ['3Y', -35, 0, '4.200,00', '117'], ['5Y', -59, 0, '6.600,00', '110'], ['All', -80, 3, '9.200,00', '107'],
  ] as const) {
    await range.getByRole('button', { name }).click()
    await expect(totalOf(page)).toHaveText(new RegExp(`^Total ${formatMonth(monthFromNow(first), 'short')} – ${formatMonth(monthFromNow(last), 'short')} ?${total}\\s€$`))
    await expect(page.locator('.wealth-line')).toHaveText(`+600 € vs last month · Monthly average ${average} €`)
    await expect(page.locator('.wealth-amount')).toHaveText(['700,00 €'])
    await expect(plot).toHaveAttribute('aria-valuemax', String(last - first + 1))
  }

  await range.getByRole('button', { name: '3Y' }).click()
  const top = (await plot.boundingBox())!.y
  const year = String(new Date().getFullYear() - 1)
  await page.getByRole('group', { name: 'Pick a year' }).getByRole('button', { name: year }).click()
  await expect(page).toHaveURL('/insights?year=' + year)
  await expect(range).toHaveCount(0)
  await expect(totalOf(page)).toContainText('1.200,00')
  expect((await plot.boundingBox())!.y).toBeCloseTo(top, 0)
  await page.getByRole('button', { name: year + ': Clear filters' }).click()
  await expect(range.getByRole('button', { name: '3Y' })).toHaveAttribute('aria-pressed', 'true')
  await expect(totalOf(page)).toContainText('4.200,00')

  await range.getByRole('button', { name: '6M' }).click()
  await page.reload()
  await expect(range.getByRole('button', { name: '6M' })).toHaveAttribute('aria-pressed', 'true')
  await expect(totalOf(page)).toContainText('1.200,00')
})

test('a range without income says so', async ({ page, request }) => {
  const { source } = await incomeSource(request, 'Long ago')
  await create(request, 'data-points', { asset_id: source.id, year_month: monthFromNow(-20), value: 900 })
  await page.goto('/insights')
  await page.getByRole('group', { name: 'Chart time range' }).getByRole('button', { name: '6M' }).click()
  const none = `Nothing in ${formatMonth(monthFromNow(-5), 'short')} – ${formatMonth(monthFromNow(0), 'short')}`
  await expect(page.locator('.money-chart > p')).toHaveText(none)
  await expect(page.locator('.money-none').first()).toHaveText(none)
})

test('costs are listed by category or one by one, and what is left out stays left out in both', async ({ page, request }) => {
  const { housing, food } = await willowHousehold(request)
  await editMonth(request, monthFromNow(0), { costs: [
    { name: 'Rent', category_id: housing, amount_cents: 90000 },
    { name: 'Groceries', category_id: food, amount_cents: 40000 }, { name: 'Restaurants', category_id: food, amount_cents: 10000 },
  ] })
  await page.goto('/insights')
  const costs = page.locator('.money-list').filter({ has: page.getByRole('heading', { name: 'Costs' }) })
  const rows = costs.locator('.money-row')
  const by = (name: string) => costs.getByRole('group', { name: 'Costs: Group by' }).getByRole('button', { name, exact: true }).click()
  await expect(rows).toHaveText([/^Food.*500,00/, /^Housing.*900,00/])
  await by('Cost')
  await expect(rows).toHaveText([/^Groceries.*400,00/, /^Rent.*900,00/, /^Restaurants.*100,00/])
  await rows.filter({ hasText: 'Restaurants' }).click()
  await expect(costs.locator('.money-total')).toContainText('1.300,00')
  await expect(page.locator('.wealth-amount').last()).toHaveText('1.300,00 €')
  await by('Category')
  await expect(rows.filter({ hasText: 'Food' })).toHaveAttribute('aria-pressed', 'mixed')
  await rows.filter({ hasText: 'Housing' }).click()
  await by('Cost')
  await expect(rows.filter({ hasText: 'Rent' })).toHaveAttribute('aria-pressed', 'false')
  await expect(rows.filter({ hasText: 'Groceries' })).toHaveAttribute('aria-pressed', 'true')
  await expect(costs.locator('.money-total')).toContainText('400,00')
})

test('pockets stand next to income and costs once the plan puts money into one', async ({ page, request }) => {
  const { housing } = await willowHousehold(request)
  const { source } = await incomeSource(request, 'Harbour Studio')
  const [holidays, car] = [await addPocket(request, { name: 'Holidays' }), await addPocket(request, { name: 'New car' })]
  const costs = [{ name: 'Rent', category_id: housing, amount_cents: 90000 }]
  await editMonth(request, monthFromNow(0), { income: [{ asset_id: source.id, amount_cents: 200000 }], costs: [...costs, { name: 'Flights', category_id: housing, amount_cents: 7000, pocket_id: holidays.id }] })
  await page.goto('/insights')
  const figures = page.locator('.wealth-amount')
  await expect(figures).toHaveText(['2.000,00 €', '970,00 €'])
  await expect(page.locator('.money-list')).toHaveCount(2)

  await editMonth(request, monthFromNow(0), { pockets: [{ pocket_id: holidays.id, amount_cents: 30000 }, { pocket_id: car.id, amount_cents: 80000 }] })
  await page.reload()
  await expect(figures).toHaveText(['2.000,00 €', '970,00 €', '1.100,00 €'])
  const pockets = page.locator('.money-list').filter({ has: page.getByRole('heading', { name: 'Pockets' }) })
  await expect(pockets.locator('.money-row')).toHaveText([/^Holidays.*300,00/, /^New car.*800,00/])
  await expect(page.getByRole('slider', { name: 'Income, Costs, Pockets' })).toHaveAttribute('aria-valuetext', /Income 2\.000,00\s€, Costs 970,00\s€, Pockets 1\.100,00\s€$/)
  await pockets.locator('.money-row').first().click()
  await expect(figures).toHaveText(['2.000,00 €', '970,00 €', '800,00 €'])
  await pockets.getByRole('button', { name: 'Pockets' }).click()
  await pockets.getByRole('button', { name: 'Pockets' }).click()
  await expect(figures).toHaveText(['2.000,00 €', '970,00 €'])
})

test('investing and loans stand next to the other money of the plan, also after the loan is gone', async ({ page, request }) => {
  const { housing, loan, fund, salary } = await willowHousehold(request)
  const savings = await addPocket(request, { name: 'Holidays' })
  const old = monthFromNow(-14)
  const income = [{ asset_id: salary, amount_cents: 200000 }]
  const costs = [{ name: 'Rent', category_id: housing, amount_cents: 90000 }]
  await editMonth(request, old, { income, costs, pockets: [{ pocket_id: savings.id, amount_cents: 60000 }], wealth: [{ asset_id: loan, amount_cents: 23400 }, { asset_id: fund, amount_cents: 26600 }] })
  await editMonth(request, monthFromNow(0), { income, costs, pockets: [{ pocket_id: savings.id, amount_cents: 80000 }], wealth: [{ asset_id: fund, amount_cents: 30000 }] })
  await create(request, 'data-points', { asset_id: loan, year_month: monthFromNow(-13), value: 0 })
  await expect(await request.patch('/api/v1/assets/' + loan, { data: { closed_at: monthFromNow(-13) } })).toBeOK()
  await page.goto('/insights')
  const figures = page.locator('.wealth-amount')
  const list = page.locator('.money-list').filter({ has: page.getByRole('heading', { name: 'Investing & loans' }) })
  await expect(figures).toHaveText(['2.000,00 €', '900,00 €', '800,00 €', '300,00 €'])
  await expect(list.locator('.money-row')).toHaveText([/^Car loan.*234,00/, /^Index fund.*566,00/])
  await expect(list.locator('.money-total')).toContainText('800,00')
  await expect(page.getByRole('slider', { name: 'Income, Costs, Pockets, Investing & loans' })).toHaveAttribute('aria-valuetext', /Pockets 800,00\s€, Investing & loans 300,00\s€$/)

  await page.goto('/insights?year=' + old.slice(0, 4))
  await expect(figures).toHaveText(['2.000,00 €', '900,00 €', '600,00 €', '500,00 €'])
  await list.getByRole('button', { name: /^Index fund/ }).click()
  await expect(figures.last()).toHaveText('234,00 €')
  await list.getByRole('button', { name: 'Investing & loans' }).click()
  await expect(figures.last()).toHaveText('500,00 €')
  await list.getByRole('button', { name: 'Investing & loans' }).click()
  await expect(figures).toHaveCount(3)
})

test('the label over the chart never covers the ranges above it or the years below it', async ({ page, request }) => {
  const ids = await willowHousehold(request)
  const holidays = await addPocket(request, { name: 'Holidays' })
  for (const offset of [-62, -61, -60, -1, 0]) await editMonth(request, monthFromNow(offset), willowMonth(ids, holidays.id))
  const box = page.locator('.chart-label')
  const plot = page.locator('.wide-plot')
  const range = (name: string) => page.getByRole('button', { name, exact: true })
  for (const size of [{ width: 960, height: 700 }, { width: 1485, height: 812 }, { width: 1920, height: 1080 }, { width: 393, height: 852 }]) {
    await page.setViewportSize(size)
    await page.goto('/insights')
    await range('All').click()
    const area = (await plot.boundingBox())!
    const tools = (await page.locator('.wealth-tools').boundingBox())!
    for (let x = area.x + 3; x < area.x + area.width; x += 23) {
      await page.mouse.move(x, area.y + area.height - 4)
      await expect(box.locator('.wide-each')).toHaveCount(4)
      const label = (await box.boundingBox())!
      const place = `${size.width} ${x} ${await box.innerText()}`
      expect(label.y, place).toBeGreaterThanOrEqual(area.y - 1)
      expect(label.y + label.height, place).toBeLessThanOrEqual(area.y + area.height + 1)
      expect(label.y >= tools.y + tools.height || label.x >= tools.x + tools.width || label.x + label.width <= tools.x, place).toBe(true)
    }
    const press = async (name: string) => {
      const { x, y, width, height } = (await range(name).boundingBox())!
      await page.mouse.move(x + width / 2, area.y + area.height / 2)
      await expect(box).toBeVisible()
      await page.mouse.move(x + width / 2, y + height / 2, { steps: 12 })
      await expect(box).toHaveCount(0)
      await page.mouse.down()
      await page.mouse.up()
    }
    await press('3Y')
    await expect(range('3Y')).toHaveAttribute('aria-pressed', 'true')
    await press('All')
    await expect(range('All')).toHaveAttribute('aria-pressed', 'true')
    const year = monthFromNow(-24).slice(0, 4)
    await press(year)
    await expect(page).toHaveURL('/insights?year=' + year)
  }
})

test('the numbers and the cards of Insights line up at every width', async ({ page, request }) => {
  const ids = await willowHousehold(request)
  const holidays = await addPocket(request, { name: 'Holidays' })
  await editMonth(request, monthFromNow(0), willowMonth(ids, holidays.id))
  for (const width of [360, 700, 1000, 1290, 1509]) {
    await page.setViewportSize({ width, height: 850 })
    await page.goto('/insights')
    await expect(page.locator('.money-list')).toHaveCount(4)
    const tops = await page.locator('.wealth-amount').evaluateAll(all => all.map(amount => Math.round(amount.getBoundingClientRect().top)))
    expect(new Set(tops).size, String(width)).toBe(width < 641 ? 2 : 1)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    const places = await page.locator('.money-list').evaluateAll(all => all.map(card => { const { left, top, bottom } = card.getBoundingClientRect(); return { name: card.querySelector('h2')!.textContent!.trim(), left, top, bottom } }))
    const [income, costs, pockets, investing] = ['Income', 'Costs', 'Pockets', 'Investing & loans'].map(name => places.find(place => place.name === name)!)
    const gap = pockets.top - (width < 1000 ? costs : income).bottom
    expect(gap).toBeGreaterThan(5)
    expect(gap).toBeLessThan(30)
    expect(investing.top - (width < 1000 ? pockets : costs).bottom).toBeCloseTo(gap, 0)
    expect([costs.left === investing.left, income.left === pockets.left, income.left === costs.left]).toEqual([true, true, width < 1000])
  }
})

test('Insights fits 320px in both themes', async ({ page, request }) => {
  const { source } = await incomeSource(request, 'Narrow')
  await create(request, 'data-points/batch', { items: [-1, 0, 3].map(offset => ({ asset_id: source.id, year_month: monthFromNow(offset), value: 12345.67 })) })
  await page.setViewportSize({ width: 320, height: 800 })
  await page.goto('/insights')
  for (let theme = 0; theme < 2; theme++) {
    await expect(totalOf(page)).toBeVisible()
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
    await page.getByRole('button', { name: /Switch to (light|dark) mode/ }).click()
  }
})


test('a source with only planned income is in the list and can be left out', async ({ page, request }) => {
  const { person, source } = await incomeSource(request, 'Future toggle')
  const actual = await create(request, 'assets', { name: 'Actual source', category_id: source.category_id, person_id: person.id, projected_yearly_growth: null })
  await create(request, 'data-points/batch', { items: [
    { asset_id: actual.id, year_month: monthFromNow(0), value: 300 },
    { asset_id: source.id, year_month: monthFromNow(3), value: 500 },
  ] })
  await page.goto('/insights')
  await groupBy(page, 'Source')
  const total = totalOf(page)
  const planned = page.getByRole('button', { name: startsWith(source.name) })
  await expect(planned).toContainText('500,00')
  await expect(total).toContainText('800,00')
  expect((await shownMonths(page)).at(-1)).toBe(told(3, 500))
  await planned.click()
  await expect(planned).toHaveAttribute('aria-pressed', 'false')
  await expect(total).toContainText('300,00')
  expect((await shownMonths(page)).at(-1)).toBe(told(3, 'No data'))
  await planned.click()
  await expect(total).toContainText('800,00')
})

test('recorded zero stays visible on the income line', async ({ page, request }) => {
  const { source } = await incomeSource(request, 'Zero timeline')
  await create(request, 'data-points/batch', { items: [
    { asset_id: source.id, year_month: monthFromNow(0), value: 0 },
    { asset_id: source.id, year_month: monthFromNow(11), value: 0 },
  ] })
  await page.goto('/insights')
  const shown = await shownMonths(page)
  expect([shown[0], ...shown.slice(-2)]).toEqual([told(0, 0), told(10, 'No data'), told(11, 0)])
})

test('income grouping keeps missing values distinct when person and asset IDs collide', async ({ page, request }) => {
  const suffix = Date.now()
  const collisionName = `Collision ${suffix}`
  const otherPerson = await create(request, 'persons', { name: collisionName })
  const person = await create(request, 'persons', { name: `Owner ${suffix}` })
  const category = await create(request, 'categories', { name: `Income collision category ${suffix}`, type: 'cash-inflow', projected_yearly_growth: 0, color: '#14b8a6' })
  const first = await create(request, 'assets', { name: collisionName, category_id: category.id, person_id: person.id, projected_yearly_growth: null })
  const second = await create(request, 'assets', { name: `Other source ${suffix}`, category_id: category.id, person_id: otherPerson.id, projected_yearly_growth: null })
  const third = await create(request, 'assets', { name: `Owner other source ${suffix}`, category_id: category.id, person_id: person.id, projected_yearly_growth: null })
  await create(request, 'data-points/batch', { items: [
    { asset_id: first.id, year_month: monthFromNow(-1), value: 10 },
    { asset_id: second.id, year_month: monthFromNow(0), value: 20 },
    { asset_id: third.id, year_month: monthFromNow(0), value: 30 },
  ] })
  await page.goto('/insights')
  const source = (name: string) => page.getByRole('button', { name: startsWith(name) })
  await expect(source(otherPerson.name)).toContainText('20,00')
  await expect(source(person.name)).toContainText('40,00')
  expect(await shownMonths(page)).toEqual([told(-1, 10), told(0, 50)])
  await source(otherPerson.name).click()
  await groupBy(page, 'Source')
  await expect(source(first.name)).toContainText('10,00')
  await expect(source(third.name)).toContainText('30,00')
  expect(await shownMonths(page)).toEqual([told(-1, 10), told(0, 30)])
  await source(third.name).click()
  await expect(page.locator('.wealth-line')).toHaveText(/1 of 2 months recorded$/)
  expect(await shownMonths(page)).toEqual([told(-1, 10), told(0, 'No data')])
})

test('the Overview starts with a recorded zero debt and lists an asset from its first balance on, also with zero', async ({ page, request }) => {
  const suffix = Date.now()
  const person = await create(request, 'persons', { name: `Trend zero ${suffix}` })
  const wealth = await create(request, 'categories', { name: `Trend empty wealth ${suffix}`, type: 'asset', projected_yearly_growth: 0, color: '#14b8a6' })
  const empty = await create(request, 'assets', { name: `Trend empty asset ${suffix}`, category_id: wealth.id, person_id: person.id, projected_yearly_growth: null })
  const debt = await create(request, 'categories', { name: `Trend zero debt ${suffix}`, type: 'liability', projected_yearly_growth: 0, color: '#f43f5e' })
  const loan = await create(request, 'assets', { name: `Trend zero loan ${suffix}`, category_id: debt.id, person_id: person.id, projected_yearly_growth: null })
  await create(request, 'data-points', { asset_id: loan.id, year_month: monthFromNow(0), value: 0 })
  await page.goto('/analytics')
  await choose(page.getByRole('combobox', { name: 'Filter by person' }), person.name)
  await expect(page.locator('.wealth-amount')).toHaveText(['0,00 €'])
  expect((await wideValues(page)).map(text => text.replace(/\s/g, ' '))).toEqual([formatMonth(monthFromNow(0)) + ' 0,00 €'])
  await expect(page.locator('.rows .line')).toHaveCount(0)
  await create(request, 'data-points', { asset_id: empty.id, year_month: monthFromNow(0), value: 0 })
  await page.reload()
  await expect(page.locator('.rows .line')).toHaveCount(1)
  await page.locator('.rows .line').click()
  await expect(page.locator('.rows .item')).toHaveText([/^Trend empty asset \d+\s*0,00\s€$/])
  await page.goto('/projections')
  await expect(page.locator('.wealth-amount')).toHaveText('0 €')
  await expect(page.locator('.own-row')).toHaveCount(0)
})

test('a month in the income chart names what each person earned and stays on the page', async ({ page, request }) => {
  const category = await create(request, 'categories', { name: 'Monthly pay', type: 'cash-inflow', projected_yearly_growth: 0, color: '#14b8a6' })
  for (const [name, value] of [['Alex', 900], ['Sam', 1500]] as const) {
    const person = await create(request, 'persons', { name })
    const source = await create(request, 'assets', { name: name + ' pay', category_id: category.id, person_id: person.id, projected_yearly_growth: null })
    await create(request, 'data-points/batch', { items: [-2, -1, 0].map(offset => ({ asset_id: source.id, year_month: monthFromNow(offset), value: value + offset })) })
  }
  const box = page.locator('.chart-label')
  for (const size of [{ width: 1280, height: 800 }, { width: 393, height: 852 }]) {
    await page.setViewportSize(size)
    await page.goto('/insights')
    await page.locator('.wide-plot').hover()
    await expect(box).toHaveText(new RegExp(formatMonth(monthFromNow(-1)) + '\\s*2.398,00\\s€\\s*Sam\\s*1.499,00\\s€\\s*Alex\\s*899,00\\s€$'))
    await expect(page).toHaveURL('/insights')
    const { x, width } = (await box.boundingBox())!
    expect(x).toBeGreaterThanOrEqual(0)
    expect(x + width).toBeLessThanOrEqual(size.width)
    await page.getByRole('button', { name: /^Alex/ }).click()
    await expect(box).toHaveCount(0)
    await page.locator('.wide-plot').hover()
    await expect(box).toHaveText(new RegExp(formatMonth(monthFromNow(-1)) + '\\s*1.499,00\\s€$'))
    await box.click()
    await expect(page).toHaveURL('/budget?month=' + monthFromNow(-1))
    await expect(page.getByRole('heading', { name: 'Income', exact: true })).toBeFocused()
  }
})

test('the Budget name and views stay in place on Insights', async ({ page }) => {
  for (const width of [393, 800, 1280, 1920]) {
    await page.setViewportSize({ width, height: 850 })
    const places: unknown[] = []
    for (const path of ['/budget', '/insights']) {
      await page.goto(path)
      const tabs = page.locator('.wt-section-tabs')
      await expect(tabs.getByRole('link', { name: 'Insights' })).toBeVisible()
      const at = async (part: typeof tabs) => { const { x, y } = (await part.boundingBox())!; return [Math.round(x), Math.round(y)] }
      places.push([await at(tabs), width > 767 && await at(page.locator('.wt-page-title'))])
    }
    expect(places[1]).toEqual(places[0])
  }
})
