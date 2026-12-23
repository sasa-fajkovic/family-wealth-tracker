import { expect, test } from './household-fixture'
import { choose } from './choose'

test('required controls retain their selected option when clicked again', async ({ page, request }) => {
  const personResponse = await request.post('/api/v1/persons', { data: { name: `Selection person ${Date.now()}` } })
  expect(personResponse.ok()).toBeTruthy()
  const person = await personResponse.json()
  const categoryResponse = await request.post('/api/v1/categories', { data: { name: `Selection category ${Date.now()}`, type: 'asset', projected_yearly_growth: 0, color: '#14b8a6' } })
  expect(categoryResponse.ok()).toBeTruthy()
  const category = await categoryResponse.json()
  const assetResponse = await request.post('/api/v1/assets', { data: { name: `Selection asset ${Date.now()}`, person_id: person.id, category_id: category.id, projected_yearly_growth: null } })
  expect(assetResponse.ok()).toBeTruthy()
  const asset = await assetResponse.json()
  const current = new Date()
  const month = `${current.getFullYear()}-${String(current.getMonth() + 1).padStart(2, '0')}`
  expect((await request.post('/api/v1/data-points', { data: { asset_id: asset.id, year_month: month, value: 100 } })).ok()).toBeTruthy()
  const invalid: string[] = []
  page.on('request', req => {
    const url = new URL(req.url())
    if (url.pathname.startsWith('/api/') && [...url.searchParams.values()].some(value => value === 'null')) invalid.push(url.toString())
  })
  async function repeat(group: string, name: string) {
    const button = page.getByLabel(group).getByRole('button', { name, exact: true })
    await button.click()
    await expect(button).toHaveAttribute('aria-pressed', 'true')
    await button.click()
    await expect(button).toHaveAttribute('aria-pressed', 'true')
  }
  async function repeatSelection(name: string, value: string | RegExp) {
    const field = page.getByRole('combobox', { name, exact: true })
    for (let i = 0; i < 2; i++) {
      await choose(field, value)
      await expect(field).toHaveText(value === 'All' ? 'Everyone' : value)
    }
  }
  for (const path of ['/analytics', '/income']) {
    await page.goto(path)
    await repeat('Chart time range', '1Y')
    await repeat('Chart time range', '3Y')
    await repeatSelection('Filter by person', person.name)
    await repeatSelection('Filter by person', 'All')
    await expect(page.getByText(/Could not load data/)).toHaveCount(0)
  }
  await page.goto('/analytics')
  await repeat('Group by', 'Categories')
  await repeat('Show balances for', 'Assets')
  await page.goto('/projections')
  await repeatSelection('Years ahead', '10 years')
  await repeatSelection('Growth rates', /^1 × rates/)
  await expect(page.getByText(/Could not load data/)).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem('wealthtrack-range'))).toBe('3y')
  expect(invalid).toEqual([])
})
