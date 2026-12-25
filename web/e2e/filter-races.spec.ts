import { choose } from './choose'
import { create, monthFromNow } from './budget-household'
import { expect, test } from './household-fixture'
import { wideValues } from './wide-chart'

test('home ignores an older summary returned after changing month twice', async ({ page }) => {
  let release = () => {}
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/v1/summary?*', async route => {
    const response = await route.fetch()
    if (route.request().url().includes('as_of=2024-02')) await gate
    await route.fulfill({ response })
  })
  await page.goto('/?month=2024-03')
  await expect(page.locator('.worth-change')).toContainText('March 2024')
  const earlier = page.waitForRequest(/summary\?.*as_of=2024-02/)
  const previous = page.getByRole('button', { name: 'Previous month' })
  await previous.click()
  await earlier
  const delayed = page.waitForResponse(/summary\?.*as_of=2024-02/)
  try {
    await previous.click()
    await expect(page.locator('.worth-change')).toContainText('January 2024')
  } finally {
    release()
  }
  await delayed
  await page.waitForLoadState('networkidle')
  await expect(page.locator('.worth-change')).toContainText('January 2024')
})

test('latest range response wins on Income', async ({ page, request }) => {
  const person = await (await request.post('/api/v1/persons', { data: { name: `Race person ${Date.now()}` } })).json()
  const category = await (await request.post('/api/v1/categories', { data: { name: `Race category ${Date.now()}`, type: 'cash-inflow', projected_yearly_growth: 0, color: '#14b8a6' } })).json()
  const asset = await (await request.post('/api/v1/assets', { data: { name: `Race asset ${Date.now()}`, person_id: person.id, category_id: category.id, projected_yearly_growth: null } })).json()
  const month = monthFromNow(0)
  await expect(await request.post('/api/v1/data-points', { data: { asset_id: asset.id, year_month: month, value: 100 } })).toBeOK()
  for (const offset of [-50, -20]) await expect(await request.post('/api/v1/data-points', { data: { asset_id: asset.id, year_month: monthFromNow(offset), value: 80 } })).toBeOK()
  await page.goto('/income')
  const chart = page.getByRole('slider', { name: 'Monthly income' })
  await expect(chart).toHaveAttribute('aria-valuemax', '1')
  let release: (() => void) | undefined
  const gate = new Promise<void>(resolve => { release = resolve })
  let seen: (() => void) | undefined
  const started = new Promise<void>(resolve => { seen = resolve })
  await page.route('**/api/v1/summary?*', async route => {
    const range = new URL(route.request().url()).searchParams.get('range')
    const response = await route.fetch()
    const json = await response.json()
    if (range === '5y') { seen?.(); await gate }
    await route.fulfill({ response, json })
  })
  await page.getByRole('button', { name: '5Y', exact: true }).click()
  await started
  const latest = page.waitForResponse(response => response.url().includes('/summary?range=3y'))
  await page.getByRole('button', { name: '3Y', exact: true }).click()
  await latest
  const earlier = page.waitForResponse(response => response.url().includes('/summary?range=5y'))
  release?.()
  await earlier
  await page.waitForLoadState('networkidle')
  await expect(chart).toHaveAttribute('aria-valuemax', '21')
})

test('latest person wins on the Overview, whose filters stay in place meanwhile', async ({ page, request }) => {
  const category = await (await request.post('/api/v1/categories', { data: { name: 'Savings', type: 'asset', projected_yearly_growth: 0, color: '#14b8a6' } })).json()
  const people: string[] = []
  for (const [name, value] of [['Alex', 100], ['Sam', 250]] as const) {
    const person = await (await request.post('/api/v1/persons', { data: { name } })).json()
    const asset = await (await request.post('/api/v1/assets', { data: { name: name + ' savings', person_id: person.id, category_id: category.id, projected_yearly_growth: null } })).json()
    await expect(await request.post('/api/v1/data-points', { data: { asset_id: asset.id, year_month: monthFromNow(0), value } })).toBeOK()
    people.push(person.id)
  }
  const amount = page.locator('.wealth-amount')
  await page.goto('/analytics')
  await expect(amount).toHaveText('350,00 €')
  let release: (() => void) | undefined
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route(url => url.searchParams.get('person_id') === people[0], async route => {
    const response = await route.fetch()
    await gate
    await route.fulfill({ response })
  })
  const filter = page.getByRole('combobox', { name: 'Filter by person' })
  await choose(filter, 'Alex')
  await expect(amount).toHaveText('—')
  await expect(filter).toBeFocused()
  await choose(filter, 'Sam')
  await expect(amount).toHaveText('250,00 €')
  const earlier = page.waitForResponse(response => response.url().includes('person_id=' + people[0]))
  release?.()
  await earlier
  await page.waitForLoadState('networkidle')
  await expect(amount).toHaveText('250,00 €')
})

test('latest projection response wins after rapid horizon changes', async ({ page, request }) => {
  const person = await create(request, 'persons', { name: 'Horizon person' })
  const category = await create(request, 'categories', { name: 'Horizon category', type: 'asset', projected_yearly_growth: 0, color: '#6366f1' })
  const asset = await create(request, 'assets', { name: 'Horizon asset', person_id: person.id, category_id: category.id, projected_yearly_growth: null })
  await create(request, 'data-points', { asset_id: asset.id, year_month: monthFromNow(0), value: 100 })
  let release: (() => void) | undefined
  const gate = new Promise<void>(resolve => { release = resolve })
  let seen: (() => void) | undefined
  const started = new Promise<void>(resolve => { seen = resolve })
  await page.route('**/api/v1/projections?*', async route => {
    const years = new URL(route.request().url()).searchParams.get('years')
    const response = await route.fetch()
    if (years === '5') { seen?.(); await gate }
    await route.fulfill({ response })
  })
  await page.goto('/projections')
  await choose(page.getByRole('combobox', { name: 'Years ahead' }), '5 years')
  await started
  const latest = page.waitForResponse(response => response.url().includes('years=20'))
  await choose(page.getByRole('combobox', { name: 'Years ahead' }), '20 years')
  await latest
  const earlier = page.waitForResponse(response => response.url().includes('years=5'))
  release?.()
  await earlier
  await page.waitForLoadState('networkidle')
  await expect(page.getByRole('group', { name: 'Pick a year' }).getByRole('button').last()).toHaveText(monthFromNow(240).slice(0, 4))
})

for (const firstClick of ['after the page loads', 'while the page is still loading'] as const) {
  test(`latest selected month wins when earlier month loads slowly, first click ${firstClick}`, async ({ page, request }) => {
    const person = await (await request.post('/api/v1/persons', { data: { name: `Month race person ${Date.now()}` } })).json()
    const category = await (await request.post('/api/v1/categories', { data: { name: `Month race category ${Date.now()}`, type: 'asset', projected_yearly_growth: 0, color: '#6366f1' } })).json()
    const asset = await (await request.post('/api/v1/assets', { data: { name: `Month race asset ${Date.now()}`, person_id: person.id, category_id: category.id, projected_yearly_growth: null } })).json()
    for (const [year_month, value] of [['2026-04', 111], ['2026-05', 222]] as const) {
      await request.post('/api/v1/data-points', { data: { asset_id: asset.id, year_month, value } })
    }
    let release: (() => void) | undefined
    const gate = new Promise<void>(resolve => { release = resolve })
    let seen: (() => void) | undefined
    const started = new Promise<void>(resolve => { seen = resolve })
    let releaseMarch: (() => void) | undefined
    const marchGate = new Promise<void>(resolve => { releaseMarch = resolve })
    let marchSeen: (() => void) | undefined
    const marchStarted = new Promise<void>(resolve => { marchSeen = resolve })
    if (firstClick === 'while the page is still loading') {
      await page.route('**/api/v1/data-points/months/2026-03', async route => { marchSeen?.(); await marchGate; await route.continue() })
    }
    await page.route('**/api/v1/data-points/months/2026-04', async route => { seen?.(); await gate; await route.continue() })
    await page.goto('/monthly-update?month=2026-03')
    await expect(page.getByRole('button', { name: 'Month: March 2026', exact: true })).toBeVisible()
    if (firstClick === 'after the page loads') {
      await expect(page.getByRole('textbox', { name: asset.name + ' amount', exact: true })).toBeVisible()
    } else {
      await marchStarted
    }
    await page.getByRole('button', { name: 'Next month', exact: true }).click()
    releaseMarch?.()
    await started
    await page.getByRole('button', { name: 'Next month', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Month: May 2026', exact: true })).toBeVisible()
    await expect(page.getByRole('textbox', { name: asset.name + ' amount', exact: true })).toHaveValue('222')
    const earlier = page.waitForResponse(response => response.url().includes('/data-points/months/2026-04'))
    release?.()
    await earlier
    await expect(page.getByRole('textbox', { name: asset.name + ' amount', exact: true })).toHaveValue('222')
  })
}

test('missing months and explicitly observed zero remain distinct in chart data', async ({ page, request }) => {
  const person = await (await request.post('/api/v1/persons', { data: { name: `Zero person ${Date.now()}` } })).json()
  const category = await (await request.post('/api/v1/categories', { data: { name: `Zero category ${Date.now()}`, type: 'asset', projected_yearly_growth: 0, color: '#6366f1' } })).json()
  const asset = await (await request.post('/api/v1/assets', { data: { name: `Zero asset ${Date.now()}`, person_id: person.id, category_id: category.id, projected_yearly_growth: null } })).json()
  await request.post('/api/v1/data-points', { data: { asset_id: asset.id, year_month: monthFromNow(-4), value: 0 } })
  await page.route('**/api/v1/summary?*', async route => {
    const response = await route.fetch()
    const json = await response.json()
    for (const series of json.asset_series) {
      series.observation_status = json.months.map((_: string, i: number) => i === 2 ? 'missing' : 'observed')
    }
    await route.fulfill({ response, json })
  })
  await page.goto('/analytics')
  await expect(page.locator('.wealth-amount')).toHaveText('0,00 €')
  expect((await wideValues(page)).map(text => text.replace(/^\w+ \d{4} /, '').replace(/\s/g, ' '))).toEqual(['0,00 €', '0,00 €', 'No data', '0,00 €', '0,00 €'])
  await page.unrouteAll({ behavior: 'wait' })
})
