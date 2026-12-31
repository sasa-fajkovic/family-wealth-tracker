import type { Locator } from '@playwright/test'
import { addPocket, create, monthFromNow, willowHousehold } from './budget-household'
import { choose } from './choose'
import { expect, test } from './household-fixture'

const box = async (item: Locator) => (await item.boundingBox())!

for (const [width, height] of [[320, 640], [393, 852], [1485, 812]]) {
  test(`lists in the forms show an icon for every entry and can be searched by name at ${width} px`, async ({ page, request }) => {
    const ids = await willowHousehold(request)
    const month = monthFromNow(0)
    const trips = await addPocket(request, { name: 'Trips', icon: 'plane', starting: { date: `${month}-01`, amount_cents: 123400 } })
    await addPocket(request, { name: 'New bike' })
    const homes = (await create(request, 'categories', { name: 'Homes', type: 'asset', icon: 'house', color: '#c2410c', projected_yearly_growth: 0 })).id
    for (const name of ['Lake house', 'Čedo flat', 'Old town flat with a rather long name for a phone', 'Boat']) {
      await create(request, 'assets', { name, category_id: homes, person_id: ids.aster, projected_yearly_growth: null })
    }
    await page.setViewportSize({ width, height })
    await page.goto(`/pocket?item=${trips.id}&month=${month}`)
    await page.locator('.item-actions').getByRole('button', { name: 'Move money' }).click()
    const form = page.getByRole('dialog', { name: 'Move money' })
    const from = form.getByRole('combobox', { name: 'From' }), to = form.getByRole('combobox', { name: 'To' })
    const list = page.locator('.p-select-overlay'), options = list.locator('.p-select-option'), search = list.getByRole('searchbox')

    await from.click()
    await expect(options.filter({ hasText: 'Trips' })).toHaveText(/^\s*Trips\s*1\.234,00\s€\s*$/)
    await expect(options.locator('.house-glyph')).toHaveCount(await options.count())
    await expect(search).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(list).toHaveCount(0)
    await choose(from, 'New bike · 0,00\u00a0€')
    await expect(from.locator('.house-glyph')).toBeVisible()

    await to.click()
    await expect(search).toBeFocused()
    await expect(options.locator('.house-glyph')).toHaveCount(await options.count())
    await expect(list.locator('.p-select-option-group')).toHaveText(['Budget', 'Pockets', 'Assets', 'Debts'])
    const field = await box(form.locator('.p-select').nth(1))
    await expect.poll(async () => Math.abs((await box(list)).width - field.width)).toBeLessThan(3)
    await expect(search).toBeInViewport({ ratio: 1 })
    const opened = await box(list), typing = await box(search)
    expect(opened.y).toBeGreaterThanOrEqual(-2)
    expect(opened.y + opened.height).toBeLessThanOrEqual(height)
    expect(opened.y + opened.height <= field.y + 4 || opened.y >= field.y + field.height - 4).toBe(true)

    await search.fill('cedo')
    await expect(options).toHaveText([/Čedo flat/])
    expect(Math.abs((await box(search)).y - typing.y)).toBeLessThan(4)
    await search.fill('zebra')
    await expect(list.locator('.p-select-empty-message')).toHaveText('No matches')
    await page.keyboard.press('Escape')
    await expect(list).toHaveCount(0)
    await expect(form).toBeVisible()

    await to.click()
    await search.fill('boat')
    await expect(options).toHaveText([/Boat/])
    await expect(form.locator('.p-select').nth(1)).not.toHaveClass(/p-focus/)
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await expect(list).toHaveCount(0)
    await expect(to).toContainText('Boat')
  })
}
