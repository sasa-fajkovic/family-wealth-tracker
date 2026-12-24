import type { APIRequestContext } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { monthFromNow } from './budget-household'
import { expect, test } from './household-fixture'

async function create(request: APIRequestContext, path: string, data: unknown) {
  const response = await request.post(`/api/v1/${path}`, { data })
  expect(response.ok()).toBeTruthy()
  return response.json()
}

test('long names and many categories fit every screen on the Overview and in Projections', async ({ page, request }) => {
  const person = await create(request, 'persons', { name: 'Robin' })
  const long = 'A very long investment account name with an identifier ABCDEFGHIJKLMNOPQRSTUVWXYZ0123'
  const items: { asset_id: string; year_month: string; value: number }[] = []
  for (let i = 0; i < 6; i++) {
    const category = await create(request, 'categories', { name: i ? `Category ${i}` : long, type: i === 5 ? 'liability' : 'asset', projected_yearly_growth: i === 5 ? 0 : 0.05, color: '#6366f1' })
    const asset = await create(request, 'assets', { name: `${long} ${i}`, person_id: person.id, category_id: category.id, projected_yearly_growth: null })
    items.push(...[-24, 0].map(offset => ({ asset_id: asset.id, year_month: monthFromNow(offset), value: (i === 5 ? -1 : 1) * (123456.78 + offset * 1000) })))
  }
  await create(request, 'data-points/batch', { items })
  for (const path of ['/analytics', '/projections']) {
    await page.goto(path)
    const rows = page.locator('.own-row')
    await expect(rows).toHaveCount(6)
    if (path === '/projections') await rows.filter({ hasText: long }).click()
    for (const width of [1440, 1024, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 900 })
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      expect(await page.locator('.own-list :is(a, summary) > *').evaluateAll(all => all.filter(part => part.scrollWidth > part.clientWidth + 1 && part.clientWidth).length)).toBe(0)
    }
  }
})

test('the net worth chart runs from one window edge to the other on Home and every Wealth tab', async ({ page, request }) => {
  const person = await create(request, 'persons', { name: `Wide person ${randomUUID()}` })
  const category = await create(request, 'categories', { name: `Wide category ${randomUUID()}`, type: 'asset', projected_yearly_growth: 0, color: '#6366f1' })
  const asset = await create(request, 'assets', { name: 'Wide asset', category_id: category.id, person_id: person.id, projected_yearly_growth: null })
  await create(request, 'data-points/batch', { items: [{ asset_id: asset.id, year_month: monthFromNow(-1), value: 1000 }, { asset_id: asset.id, year_month: monthFromNow(0), value: 1500 }] })
  for (const path of ['/', '/analytics', '/data-points', '/projections']) {
    await page.goto(path)
    for (const width of [1920, 1280, 390]) {
      await page.setViewportSize({ width, height: 900 })
      await expect.poll(async () => {
        const box = await page.locator('.house-trace').boundingBox()
        return box && [Math.round(box.x), Math.round(box.width)]
      }).toEqual([0, width])
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    }
  }
})
