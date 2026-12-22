import type { APIRequestContext } from '@playwright/test'
import { choose } from './choose'
import { formatMonth } from '../src/utils/format'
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

for (const kind of ['closed debt', 'recorded zero'] as const) {
  test(`analytics trend cards retain ${kind} history independently of the current value`, async ({ page, request }) => {
    const suffix = `${kind} ${Date.now()}`
    const person = await create(request, 'persons', { name: `Trend history ${suffix}` })
    const category = await create(request, 'categories', {
      name: `History ${suffix}`, type: 'liability',
      projected_yearly_growth: 0, color: '#6366f1',
    })
    const asset = await create(request, 'assets', {
      name: `History item ${suffix}`, category_id: category.id, person_id: person.id, projected_yearly_growth: null,
    })
    await create(request, 'data-points/batch', { items: [
      { asset_id: asset.id, year_month: month(-2), value: -500 },
      { asset_id: asset.id, year_month: month(-1), value: 0 },
      ...(kind === 'recorded zero' ? [{ asset_id: asset.id, year_month: month(0), value: 0 }] : []),
    ] })
    if (kind === 'closed debt') {
      const response = await request.put(`/api/v1/assets/${asset.id}`, { data: {
        name: asset.name, category_id: category.id, person_id: person.id,
        projected_yearly_growth: null, closed_at: month(-1),
      } })
      expect(response.ok()).toBeTruthy()
    }
    await page.goto('/analytics')
    await choose(page.getByRole('combobox', { name: 'Filter by person' }), person.name)
    await page.getByRole('button', { name: '1Y', exact: true }).click()
    const card = page.getByTestId('trend-liabilities')
    await expect(card.locator('canvas')).toBeVisible()
    await expect(card.getByText('No data yet', { exact: true })).toHaveCount(0)
    await expect(card.locator('p.tabular-nums')).toHaveText(kind === 'recorded zero' ? '0,00 €' : '—')
    const tableKind = 'monthly'
    await page.getByText(`View ${tableKind} data`, { exact: true }).click()
    const table = page.getByRole('table', { name: `${tableKind} values by month`, exact: true })
    const historicRow = table.getByRole('row').filter({
      has: page.getByRole('rowheader', { name: formatMonth(month(-2), 'short'), exact: true }),
    })
    await expect(historicRow).toContainText('-500,00')
    const emptyCard = page.getByTestId('trend-assets')
    await expect(emptyCard.getByText('No data yet', { exact: true })).toBeVisible()
    await expect(emptyCard.locator('canvas')).toHaveCount(0)
  })
}
