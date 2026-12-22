import { choose } from './choose'
import { expect, test } from './household-fixture'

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

for (const path of ['/analytics', '/income']) {
  test(`latest range response wins on ${path}`, async ({ page, request }) => {
    const type = path === '/income' ? 'cash-inflow' : 'asset'
      const person = await (await request.post('/api/v1/persons', { data: { name: `Race person ${Date.now()}` } })).json()
      const category = await (await request.post('/api/v1/categories', { data: { name: `Race category ${Date.now()}`, type, projected_yearly_growth: 0, color: '#14b8a6' } })).json()
    const asset = await (await request.post('/api/v1/assets', { data: { name: `Race asset ${Date.now()}`, person_id: person.id, category_id: category.id, projected_yearly_growth: null } })).json()
    const today = new Date()
    const month = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`
    await expect(await request.post('/api/v1/data-points', { data: { asset_id: asset.id, year_month: month, value: 100 } })).toBeOK()
    await page.goto(path)
    const tableSummary = page.getByText(path === '/analytics' ? 'View monthly data' : 'View chart data', { exact: true })
    await expect(tableSummary).toBeVisible()
    let release: (() => void) | undefined
    const gate = new Promise<void>(resolve => { release = resolve })
    let seen: (() => void) | undefined
    const started = new Promise<void>(resolve => { seen = resolve })
    await page.route('**/api/v1/summary?*', async route => {
      const range = new URL(route.request().url()).searchParams.get('range')
      const response = await route.fetch()
      const json = await response.json()
      if (range === '2y') { seen?.(); await gate }
      await route.fulfill({ response, json })
    })
    await page.getByRole('button', { name: '2Y', exact: true }).click()
    await started
    const latest = page.waitForResponse(response => response.url().includes('/summary?range=6m'))
    await page.getByRole('button', { name: '6M', exact: true }).click()
    await latest
    const earlier = page.waitForResponse(response => response.url().includes('/summary?range=2y'))
    release?.()
    await earlier
    await tableSummary.click()
    await expect(page.getByRole('table').first().locator('tbody tr')).toHaveCount(6)
  })
}

test('latest projection response wins after rapid horizon changes', async ({ page }) => {
  let release: (() => void) | undefined
  const gate = new Promise<void>(resolve => { release = resolve })
  let seen: (() => void) | undefined
  const started = new Promise<void>(resolve => { seen = resolve })
  await page.route('**/api/v1/projections?*', async route => {
    const years = new URL(route.request().url()).searchParams.get('years')
    const response = await route.fetch()
    const json = await response.json()
    if (years === '5') { json.projection.asOf = '1111-01'; seen?.(); await gate }
    if (years === '20') json.projection.asOf = '2222-01'
    await route.fulfill({ response, json })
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
  await page.getByText('How this works').click()
  await expect(page.getByText(/^Balances through January 2222/)).toBeVisible()
  await expect(page.getByText(/Balances through January 1111/)).toHaveCount(0)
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

test('projection breakdown includes starting and projected values and follows category visibility', async ({ page, request }) => {
  const person = await (await request.post('/api/v1/persons', { data: { name: `Projection table person ${Date.now()}` } })).json()
  const category = await (await request.post('/api/v1/categories', { data: { name: `Projection table category ${Date.now()}`, type: 'asset', projected_yearly_growth: 0.05, color: '#6366f1' } })).json()
  const asset = await (await request.post('/api/v1/assets', { data: { name: `Projection table asset ${Date.now()}`, person_id: person.id, category_id: category.id, projected_yearly_growth: null } })).json()
  const today = new Date()
  await request.post('/api/v1/data-points', { data: { asset_id: asset.id, year_month: `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`, value: 1000 } })
  await page.goto('/projections')
  const row = page.locator('.fc-year-row').filter({ hasText: category.name })
  await expect(row).toContainText(/1\.000,00.*→.*1\.050,00/)
  await page.getByRole('button', { name: 'All categories' }).click()
  const toggle = page.getByRole('button', { name: category.name, exact: true })
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await expect(row).toHaveCount(0)
  await toggle.click()
  await expect(row).toBeVisible()
})

test('missing months and explicitly observed zero remain distinct in chart data', async ({ page, request }) => {
  const person = await (await request.post('/api/v1/persons', { data: { name: `Zero person ${Date.now()}` } })).json()
  const category = await (await request.post('/api/v1/categories', { data: { name: `Zero category ${Date.now()}`, type: 'asset', projected_yearly_growth: 0, color: '#6366f1' } })).json()
  const asset = await (await request.post('/api/v1/assets', { data: { name: `Zero asset ${Date.now()}`, person_id: person.id, category_id: category.id, projected_yearly_growth: null } })).json()
  await request.post('/api/v1/data-points', { data: { asset_id: asset.id, year_month: '2026-03', value: 0 } })
  await page.route('**/api/v1/summary?*', async route => {
    const response = await route.fetch()
    const json = await response.json()
    for (const series of json.asset_series) {
      series.observation_status = json.months.map((_: string, i: number) => i === 0 ? 'missing' : 'observed')
    }
    json.totals[0] = 0
    json.totals[1] = 0
    await route.fulfill({ response, json })
  })
  await page.goto('/analytics')
  await page.getByText('View monthly data').click()
  const table = page.getByRole('table', { name: 'monthly values by month' })
  const rows = table.locator('tbody tr')
  await expect(rows.nth(0).locator('td').nth(1)).toHaveText('—')
  await expect(rows.nth(1).locator('td').nth(1)).toContainText('0,00')
})
