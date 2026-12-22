import { choose } from './choose'
import type { APIRequestContext } from '@playwright/test'
import { chartSeries } from './drawn-charts'
import { expect, test } from './household-fixture'

async function create(request: APIRequestContext, path: string, data: unknown) {
  const response = await request.post(`/api/v1/${path}`, { data })
  expect(response.ok()).toBeTruthy()
  return response.json()
}
function month(offset: number) {
  const now = new Date()
  const date = new Date(now.getFullYear(), now.getMonth() + offset, 1)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

test('bubble changes distinguish a missing prior observation from a recorded zero', async ({ page, request }) => {
  const suffix = Date.now()
  const missingName = `Bubble missing ${suffix}`
  const person = await create(request, 'persons', { name: missingName })
  const rows = []
  for (const [name, previous, current, type] of [
    [`Bubble zero ${suffix}`, 0, 100, 'asset'],
    [missingName, null, 200, 'asset'],
    [`Bubble growth ${suffix}`, 50, 70, 'asset'],
    [`Bubble debt ${suffix}`, -40, -25, 'liability'],
  ] as const) {
    const category = await create(request, 'categories', { name, type, projected_yearly_growth: 0, color: '#6366f1' })
    const asset = await create(request, 'assets', { name: `${name} item`, category_id: category.id, person_id: person.id, projected_yearly_growth: null })
    if (previous !== null) await create(request, 'data-points', { asset_id: asset.id, year_month: month(-1), value: previous })
    await create(request, 'data-points', { asset_id: asset.id, year_month: month(0), value: current })
    rows.push({ name, previous, current, category, asset })
  }
  const summary = await (await request.get(`/api/v1/summary?range=1y&person=${person.id}`)).json()
  const missing = summary.asset_series.find((series: { asset_id: string }) => series.asset_id === rows[1].asset.id)
  expect(missing.values.slice(-2)).toEqual([0, 200])
  expect(missing.observation_status.slice(-2)).toEqual(['missing', 'observed'])
  expect(rows[1].category.id).toBe(person.id)
  await page.goto('/analytics')
  await choose(page.getByRole('combobox', { name: 'Filter by person' }), person.name)
  await page.getByRole('button', { name: '1Y', exact: true }).click()
  await page.getByText('Explore more', { exact: true }).click()
  await page.getByRole('button', { name: 'Monthly change', exact: true }).click()
  const key = page.getByRole('group', { name: 'Highlight a category' })
  for (const [index, expected] of [[0, '+100,00'], [2, '+20,00'], [3, '+15,00']] as const) {
    await expect(key.getByRole('button', { name: rows[index].name })).toContainText(expected)
  }
  await expect(key.getByRole('button', { name: missingName })).toHaveCount(0)
  await expect.poll(async () => (await chartSeries(page, 'Portfolio bubble map chart'))?.series).toMatchObject([
    { label: rows[0].name, data: [{ x: 100, y: 100 }] },
    { label: rows[2].name, data: [{ x: 70, y: 20 }] },
    { label: rows[3].name, data: [{ x: 25, y: 15 }] },
  ])
})

test('bubble map explains unavailable monthly changes without inventing zeroes', async ({ page, request }) => {
  const suffix = Date.now()
  const person = await create(request, 'persons', { name: `New portfolio ${suffix}` })
  const names = [`First category ${suffix}`, `Second category ${suffix}`]
  for (const name of names) {
    const category = await create(request, 'categories', { name, type: 'asset', projected_yearly_growth: 0, color: '#6366f1' })
    const asset = await create(request, 'assets', { name: `${name} item`, category_id: category.id, person_id: person.id, projected_yearly_growth: null })
    await create(request, 'data-points', { asset_id: asset.id, year_month: month(0), value: 100 })
  }
  await page.goto('/analytics')
  await choose(page.getByRole('combobox', { name: 'Filter by person' }), person.name)
  await page.getByText('Explore more', { exact: true }).click()
  await expect(page.getByRole('group', { name: 'Compare finances' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Monthly change', exact: true })).toHaveCount(0)
  const explorer = page.getByRole('region', { name: 'Explore balances' })
  for (const name of names) {
    await explorer.getByRole('button', { name: new RegExp(name) }).click()
    await expect(explorer.getByRole('link', { name: new RegExp(name) })).toContainText('No comparison')
  }
})
