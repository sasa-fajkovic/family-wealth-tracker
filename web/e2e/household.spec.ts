import type { APIRequestContext } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { formatEur, formatMonth } from '../src/utils/format'
import { addPocket, editMonth, getMonth, monthFromNow, openPlan, willowHousehold, willowMonth } from './budget-household'
import { expect, test } from './household-fixture'

async function create(request: APIRequestContext, path: string, data: unknown) {
  const response = await request.post('/api/v1/' + path, { data })
  expect(response.ok()).toBe(true)
  return response.json()
}

test.describe('Willow', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/?month=2027-01')
    await expect(page.locator('html')).toHaveAttribute('data-family', 'willow')
  })

  test('dark mode carries through navigation, controls and reloads', async ({ page }) => {
    const body = page.locator('body')
    const add = page.getByRole('button', { name: 'Quick add' })
    const initial = await body.evaluate(el => getComputedStyle(el).backgroundColor)
    await page.getByRole('button', { name: 'Switch to dark mode' }).click()
    await expect(body).toHaveCSS('background-color', 'rgb(21, 22, 26)')
    await expect(page.locator('.family-panel.overview')).toHaveCSS('background-color', 'rgb(33, 35, 41)')
    await expect(add).toHaveCSS('background-color', 'rgb(242, 194, 48)')
    await add.hover()
    await expect(add).toHaveCSS('background-color', 'rgb(255, 215, 92)')
    await page.goto('/admin?view=assets&add=1')
    const dialog = page.getByRole('dialog')
    await expect(dialog).toHaveCSS('background-color', 'rgb(33, 35, 41)')
    await expect(dialog.getByRole('radio').first()).toHaveCSS('accent-color', 'rgb(242, 194, 48)')
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await page.reload()
    await expect(body).toHaveCSS('background-color', 'rgb(21, 22, 26)')
    await page.getByRole('button', { name: 'Switch to light mode' }).click()
    await expect(body).toHaveCSS('background-color', initial)
  })

  test('add an item with a new owner and category, then correct its balance on mobile', async ({ page, request }) => {
    const id = Date.now()
    const item = 'Wallet ' + id
    const person = 'Rowan ' + id
    await create(request, 'persons', { name: person })
    await page.reload()
    const category = 'Cash ' + id
    const dialog = page.getByRole('dialog')
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await page.setViewportSize({ width: 375, height: 812 })
    await page.getByRole('link', { name: 'Household', exact: true }).click()
    await expect(page.getByRole('button', { name: /month/i })).toHaveCount(0)
    await button('Quick add').click()
    await dialog.getByRole('button', { name: 'Asset', exact: true }).click()
    await expect(dialog.getByLabel('Month', { exact: true })).toHaveValue(monthFromNow(0))
    await page.locator('#asset-name').fill(item)
    for (const [type, name] of [['category', category]]) {
      await button('New ' + type).click()
      await page.getByLabel('New ' + type + ' name').fill(name)
      await button('Create ' + type).click()
      await expect(dialog.getByText(name, { exact: true })).toBeVisible()
    }
    await expect(button('New person')).toHaveCount(0)
    await page.getByRole('combobox', { name: 'Person' }).click()
    await page.getByRole('option', { name: person, exact: true }).click()
    await page.getByPlaceholder('0,00', { exact: true }).fill('523,45')
    await button('Save').click()
    const amount = page.getByRole('article').filter({ hasText: item }).locator('.inventory-value')
    await expect(amount).toContainText('523,45')
    await amount.click()
    await expect(page.getByRole('heading', { name: item })).toBeVisible()
    await button('Add value').click()
    await expect(dialog.getByLabel('Month')).toHaveValue(monthFromNow(0))
    await dialog.getByLabel('Amount').fill('119.09')
    await button('Save').click()
    await expect(page.locator('.figures')).toContainText('119,09')
    await page.goBack()
    await expect(amount).toContainText('119,09')
    await page.reload()
    await expect(amount).toContainText('119,09')
    await page.locator('.house-manage').getByText('People', { exact: true }).click()
    await expect(page.locator('.member-card:visible').filter({ hasText: person })).toContainText(item)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  })

  test('a phone previews a single household file, identifies a rename and cancels without changes', async ({ page, request }) => {
    await create(request, 'persons', { name: 'Aster Willow' })
    await page.setViewportSize({ width: 360, height: 740 })
    await page.goto('/admin?view=account')
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download backup' }).click(),
    ])
    const raw = await readFile(await download.path(), 'utf8')
    const archive = JSON.parse(raw)
    expect(archive.format).toBe('wealthtrack-household')
    const original = archive.database.persons[0].name
    archive.database.persons[0].name = original + ' edited'
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: 'Restore', exact: true }).click(),
    ])
    await chooser.setFiles({ name: 'household.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(archive)) })
    const preview = page.getByRole('dialog', { name: 'Review backup' })
    await expect(preview.getByRole('row', { name: /People.*1 edited/ })).toBeVisible()
    await expect(preview.getByRole('button', { name: 'Restore household' })).toBeEnabled()
    await preview.getByRole('button', { name: 'Cancel' }).click()
    await expect(preview).toBeHidden()
    const saved = await (await request.get('/api/v1/export/household')).json()
    expect(saved.database.persons[0].name).toBe(original)
    expect(saved.data_points).toEqual(archive.data_points)
  })

  test('moving to Category while the cost editor opens keeps typing in Category', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 })
    await page.addStyleTag({ content: '.wt-sheet.p-dialog-enter-active { transition: opacity 1s linear !important; }' })
    await page.getByRole('button', { name: 'Quick add' }).click()
    await page.getByRole('dialog', { name: 'Quick add' }).getByRole('button', { name: 'Cost', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Add cost' })
    const name = dialog.getByLabel('Name', { exact: true })
    const category = dialog.getByLabel('Category', { exact: true })
    await expect(name).toBeFocused()
    await name.fill('Lunch')
    await category.focus()
    await expect(dialog).not.toHaveClass(/p-dialog-enter-active/)
    await page.keyboard.type('School')
    await expect(category).toHaveValue('School')
    await expect(name).toHaveValue('Lunch')
  })

  test('debts are editable through their closing month and grouped separately after it', async ({ page, request }) => {
    const id = Date.now()
    const owner = await create(request, 'persons', { name: 'Jo ' + id })
    const category = await create(request, 'categories', {
      name: 'Loans ' + id, type: 'liability', color: '#3475ed', projected_yearly_growth: 0,
    })
    const debt = async (name: string, amounts: [number, number][], closed_at: string | null = null) => {
      const loan = await create(request, 'assets', { name: name + ' ' + id, category_id: category.id, person_id: owner.id, projected_yearly_growth: null })
      await create(request, 'data-points/batch', { items: amounts.map(([month, value]) => ({ asset_id: loan.id, year_month: monthFromNow(month), value })) })
      await expect(await request.patch('/api/v1/assets/' + loan.id, { data: { closed_at } })).toBeOK()
      return loan.name as string
    }
    const car = await debt('Car', [[-2, -600], [-1, -1402841.31]])
    const bike = await debt('Bike', [[-2, -50], [-1, 0]], monthFromNow(-1))
    const sofa = await debt('Sofa', [[-2, -90], [0, 0]], monthFromNow(0))
    await page.goto('/admin?view=debts')
    const active = page.getByRole('region', { name: 'Active debts' })
    const closed = page.getByRole('region', { name: 'Closed debts' })
    const carCard = active.getByRole('article').filter({ hasText: car })
    const value = carCard.locator('.inventory-value b')
    await expect(value).toHaveText('1.402.841,31 €')
    for (const width of [320, 1536]) {
      await page.setViewportSize({ width, height: 768 })
      expect(await value.evaluate(el => el.offsetHeight <= Math.ceil(parseFloat(getComputedStyle(el).lineHeight)))).toBe(true)
    }
    await expect(carCard.locator('.house-spark')).toHaveCSS('color', 'rgb(52, 117, 237)')
    await expect(active).not.toContainText(bike)
    await expect(closed.getByRole('article').filter({ hasText: bike })).toContainText('Closed ' + formatMonth(monthFromNow(-1), 'short'))
    await expect(active.getByRole('article').filter({ hasText: sofa })).toContainText('Closes after ' + formatMonth(monthFromNow(0), 'short'))
    await expect(closed).not.toContainText(sofa)
    const dialog = page.getByRole('dialog')
    await value.click()
    await page.getByRole('button', { name: 'Add value' }).click()
    await dialog.getByLabel('Amount owed').fill('1300')
    await dialog.getByRole('button', { name: 'Save' }).click()
    await expect(dialog).toHaveCount(0)
    await page.goBack()
    await expect(value).toHaveText('1.300,00 €')
    const points = await (await request.get('/api/v1/data-points?person_id=' + owner.id)).json()
    expect(points).toContainEqual(expect.objectContaining({ year_month: monthFromNow(0), value: -1300 }))
  })

  test('Wealth uses the latest balance in every grouping and leaves income out', async ({ page, request }) => {
    const id = Date.now()
    const person = 'Sam ' + id
    const owner = await create(request, 'persons', { name: person })
    const summary = await request.get('/api/v1/summary?range=1y')
    expect(summary.ok()).toBe(true)
    const months = ((await summary.json()).months as string[]).slice(-2)
    const examples = [
      { type: 'asset', category: 'Savings ' + id, item: 'Reserve ' + id },
      { type: 'cash-inflow', category: 'Pay ' + id, item: 'Studio ' + id },
    ]
    for (const { type, category, item } of examples) {
      const group = await create(request, 'categories', { name: category, type, color: '#07846c', projected_yearly_growth: 0 })
      const asset = await create(request, 'assets', {
        name: item, category_id: group.id, person_id: owner.id, projected_yearly_growth: null,
      })
      await create(request, 'data-points/batch', { items: [
        { asset_id: asset.id, year_month: months[0], value: 100.50 },
        { asset_id: asset.id, year_month: months[1], value: 420.25 },
      ] })
    }
    await page.goto('/analytics')
    await page.getByRole('combobox', { name: 'Filter by person' }).click()
    await page.getByRole('option', { name: person, exact: true }).click()
    await page.getByRole('button', { name: 'Explain monthly change' }).press('Enter')
    const changes = page.getByRole('region', { name: 'What changed' })
    const more = changes.getByRole('button', { name: /Show all/ })
    if (await more.isVisible()) await more.click()
    const reserve = changes.locator('details').filter({ hasText: examples[0].category })
    await expect(reserve.locator('summary')).toContainText('+319,75')
    await reserve.locator('summary').press('Enter')
    await expect(reserve.getByRole('link')).toContainText(examples[0].item)
    await expect(changes).not.toContainText(examples[1].item)
    await page.getByRole('button', { name: 'Show net worth trend' }).click()
    await expect(page.getByLabel('Net worth trend chart')).toBeVisible()
    const panel = page.getByRole('region', { name: 'Explore balances' })
    const button = (name: string) => panel.getByRole('button', { name, exact: true })
    await expect(button('Income')).toHaveCount(0)
    await button('Assets').click()
    for (const [mode, label] of [['Categories', examples[0].category], ['Items', examples[0].item], ['People', person]]) {
      await button(mode).click()
      await panel.getByRole('button').filter({ hasText: label }).click()
      await expect(panel.getByRole('heading', { name: label, exact: true })).toBeVisible()
      await expect(panel.locator('.explorer-total b')).toContainText('420,25')
      await expect(panel.getByRole('link').filter({ hasText: examples[0].item })).toContainText('420,25')
      await expect(panel).not.toContainText(examples[1].item)
    }
  })

  test('household charts, people and missing balances show the current month', async ({ page, request }) => {
    const id = Date.now()
    const person = await create(request, 'persons', { name: 'Louise ' + id })
    const group = await create(request, 'categories', {
      name: 'Family savings ' + id, type: 'asset', color: '#3475ed', projected_yearly_growth: 0,
    })
    const base = { category_id: group.id, person_id: person.id, projected_yearly_growth: null }
    const bank = await create(request, 'assets', { ...base, name: 'Account ' + id })
    const jar = await create(request, 'assets', { ...base, name: 'Coins ' + id })
    await create(request, 'assets', { ...base, name: 'Later ' + id, show_from: monthFromNow(1) })
    await create(request, 'data-points/batch', { items: [
      { asset_id: bank.id, year_month: monthFromNow(-2), value: 95 },
      { asset_id: bank.id, year_month: monthFromNow(0), value: 0 },
    ] })
    const requests: string[] = []
    page.on('request', req => {
      const url = new URL(req.url())
      if (url.pathname.startsWith('/api/v1/')) requests.push(url.pathname + url.search)
    })
    const reading = (month: number, text: string) => formatMonth(monthFromNow(month), 'short') + ', ' + text
    await page.goto('/admin?view=assets&month=2018-01&person=' + person.id)
    const trace = page.getByRole('slider', { name: 'Recorded balances for ' + bank.name })
    await trace.press('End')
    await expect(trace).toHaveAttribute('aria-valuetext', reading(0, formatEur(0)))
    await trace.press('ArrowLeft')
    await expect(trace).toHaveAttribute('aria-valuetext', reading(-1, 'No entry'))
    await trace.press('ArrowLeft')
    await expect(trace).toHaveAttribute('aria-valuetext', reading(-2, formatEur(95)))
    await page.getByRole('navigation', { name: 'Household management' }).getByText('People').click()
    const personCard = page.getByRole('article').filter({ hasText: person.name })
    const progress = personCard.locator('.member-progress')
    await expect(progress).toContainText('1 of 2 entered')
    expect(requests).toEqual(['/api/v1/data-points/months/' + monthFromNow(0) + '?include=household'])
    await page.setViewportSize({ width: 320, height: 760 })
    await expect(progress).toContainText('1 missing')
    await progress.click()
    await expect(page.getByLabel('Missing only', { exact: true })).toBeChecked()
    await expect(page.getByLabel(jar.name + ' amount', { exact: true })).toBeVisible()
    await expect(page.locator('.entry-row')).toHaveCount(1)
  })

  test('balances keep zero separate from missing and let a family correct an older month', async ({ page, request }) => {
    const name = 'Pocket cash ' + Date.now()
    const person = await create(request, 'persons', { name: name + ' owner' })
    const category = await create(request, 'categories', { name: name + ' category', type: 'asset', color: '#14b8a6', projected_yearly_growth: 0 })
    const item = await create(request, 'assets', { name, category_id: category.id, person_id: person.id, projected_yearly_growth: null })
    await create(request, 'data-points/batch', { items: [
      { asset_id: item.id, year_month: '2026-10', value: 42 },
      { asset_id: item.id, year_month: '2026-12', value: 0 },
    ] })
    const reads: string[] = []
    page.on('request', req => {
      const path = new URL(req.url()).pathname
      if (path.startsWith('/api/v1/data-points')) reads.push(path)
    })
    await page.goto('/monthly-update?month=2027-01&asset=' + item.id)
    const field = page.getByLabel(name + ' amount', { exact: true })
    await expect(field).toHaveValue('')
    expect(reads).toEqual(['/api/v1/data-points/months/2027-01'])
    const slider = page.getByRole('slider', { name: 'Recorded balances for ' + name })
    await slider.press('End')
    await expect(slider).toHaveAttribute('aria-valuetext', /Jan 2027, 0/)
    await slider.press('ArrowLeft')
    await expect(slider).toHaveAttribute('aria-valuetext', /Dec 2026, 0/)
    await slider.press('ArrowLeft')
    await expect(slider).toHaveAttribute('aria-valuetext', 'Nov 2026, No entry')
    await page.getByRole('button', { name: 'Copy previous amount for ' + name }).click()
    await expect(field).toHaveValue('0')
    await expect(page.locator('.entry-row .balance-amount')).toHaveText('0,00')
    await page.getByRole('button', { name: 'Undo ' + name }).click()
    await page.getByRole('link', { name: 'History for ' + name }).click()
    await page.setViewportSize({ width: 320, height: 760 })
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
    await expect(page.locator('[data-month]')).toHaveCount(2)
    await page.getByRole('button', { name: 'Edit amount for ' + name + ', October 2026' }).click()
    const dialog = page.getByRole('dialog', { name })
    await expect(dialog.getByLabel('Amount · October 2026')).toHaveValue('42')
    await dialog.getByLabel('Amount · October 2026').fill('45')
    await dialog.getByRole('button', { name: 'Save' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(page.locator('[data-month="2026-10"]')).toContainText('45,00')
  })

  for (const screen of ['budget', 'calendar']) {
    test(screen + ' shows the last requested month without waiting for an earlier one, and offers a retry', async ({ page, request }) => {
      const february = '**/budget/months/2018-02'
      let resume!: () => void
      const hold = new Promise<void>(resolve => { resume = resolve })
      for (const month of ['01', '02', '03', '04']) {
        await editMonth(request, '2018-' + month, { costs: [{ name: 'Cinema ' + month, category: 'Cinema ' + month, amount_cents: 500, day: 1 }] })
      }
      await page.goto('/' + screen + '?month=2018-01')
      const body = page.locator('.month-body')
      const months = page.getByRole('navigation', { name: 'Budget months' }).getByRole('button')
      const next = page.getByRole('button', { name: 'Next month', exact: true })
      await expect(body).toContainText('Cinema 01')
      const height = await body.evaluate(node => node.offsetHeight)
      await page.route(february, async route => {
        await hold
        await route.continue()
      }, { times: 1 })
      const pending = page.waitForRequest(february)
      await next.click()
      await pending
      await expect(months.nth(3)).toHaveAttribute('aria-label', /^February 2018/)
      await expect(months.nth(3)).toHaveAttribute('aria-current', 'date')
      await expect(body).toHaveJSProperty('inert', true)
      await expect(page.locator('.budget-tools')).toHaveJSProperty('inert', true)
      expect(await body.evaluate(node => node.offsetHeight)).toBe(height)
      const cancelled = page.waitForEvent('requestfailed', failed => failed.url().endsWith('/budget/months/2018-02'))
      await next.click()
      await cancelled
      await expect(body).toContainText('Cinema 03')
      resume()
      await expect(body).toHaveJSProperty('inert', false)
      await expect(months.nth(3)).toHaveAttribute('aria-label', /^March 2018/)
      await expect(body).toContainText('Cinema 03')
      await page.route('**/budget/months/2018-04', route =>
        route.fulfill({ status: 503, json: { error: 'Could not load April.' } }), { times: 1 })
      await next.click()
      await expect(body.getByRole('alert')).toBeVisible()
      await expect(body).not.toContainText('Cinema 03')
      await expect(months.nth(3)).toHaveAttribute('aria-label', 'April 2018')
      await body.getByRole('button', { name: 'Retry' }).click()
      await expect(body).toContainText('Cinema 04')
    })
  }

  test('Willow creates an income source with its own icon and an inline category icon on mobile', async ({ page, request }) => {
    await create(request, 'persons', { name: 'Studio owner' })
    await page.setViewportSize({ width: 360, height: 740 })
    await page.goto('/admin?view=income&add=1')
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const picker = page.getByRole('dialog', { name: 'Choose an icon' })
    await page.locator('#asset-name').fill('Studio contracts')
    await button('Change item icon, Automatic').click()
    await picker.getByRole('button', { name: 'Computer', exact: true }).click()
    await button('New category').click()
    await page.getByLabel('New category name').fill('Design projects')
    await button('Change category icon, Automatic').click()
    await expect(picker.getByRole('group', { name: 'Icon color' })).toHaveCount(0)
    await picker.getByRole('button', { name: 'Savings', exact: true }).click()
    await button('Create category').click()
    await expect(page.getByRole('dialog')).toContainText('Design projects')
    await page.getByRole('combobox', { name: 'Person' }).click()
    await page.getByRole('option', { name: 'Studio owner', exact: true }).click()
    await expect(page.getByRole('dialog')).toContainText('Studio owner')
    await button('Save').click()
    const source = page.getByRole('link', { name: 'Studio contracts', exact: true })
    await expect(source.locator('.lucide-laptop')).toBeVisible()
    await page.reload()
    await expect(source.locator('.lucide-laptop')).toBeVisible()
    await button('Edit income source Studio contracts').click()
    await expect(page.getByRole('checkbox', { name: 'Closed' })).toBeVisible()
    await button('Change item icon, Computer').click()
    await picker.getByRole('button', { name: 'Automatic' }).click()
    await button('Save').click()
    await expect(source.locator('.lucide-piggy-bank')).toBeVisible()
    await page.reload()
    await expect(source.locator('.lucide-piggy-bank')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
  })

  test('Willow gives an income source its own icon color, which its dot and chart follow', async ({ page, request }) => {
    const owner = await create(request, 'persons', { name: 'Color owner' })
    const category = await create(request, 'categories', { name: 'Color jobs', color: '#10b981', type: 'cash-inflow', projected_yearly_growth: 0 })
    const job = await create(request, 'assets', { name: 'Birch Labs', person_id: owner.id, category_id: category.id, projected_yearly_growth: null })
    for (const month of [-1, 0]) await create(request, 'data-points', { asset_id: job.id, year_month: monthFromNow(month), value: 100 })
    const saved = async () => (await (await request.get('/api/v1/assets')).json()).find((item: { id: string }) => item.id === job.id)
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const picker = page.getByRole('dialog', { name: 'Choose an icon' })
    const colors = picker.getByRole('group', { name: 'Icon color' })
    const color = (name: string) => colors.getByRole('button', { name, exact: true })
    const card = page.getByRole('article').filter({ hasText: 'Birch Labs' })
    const tile = card.locator('.house-glyph')
    const save = async () => {
      await button('Save').click()
      await expect(page.getByRole('dialog')).toHaveCount(0)
    }
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/admin?view=income')
    const plain = await tile.evaluate(el => getComputedStyle(el).backgroundColor)
    const chart = await card.locator('.house-spark').evaluate(el => getComputedStyle(el).color)

    await button('Edit income source Birch Labs').click()
    await button('Change item icon, Automatic').click()
    await expect(color('Category color')).toHaveAttribute('aria-pressed', 'true')
    await color('Red').click()
    await expect(color('Red')).toHaveAttribute('aria-pressed', 'true')
    await expect(color('Category color')).toHaveAttribute('aria-pressed', 'false')
    await expect(picker.locator('.house-glyph').first()).toHaveCSS('background-color', 'rgb(239, 68, 68)')
    await button('Done').click()
    await expect(picker).toHaveCount(0)
    await save()
    await page.reload()
    await expect(tile).toHaveCSS('background-color', 'rgb(239, 68, 68)')
    await expect(tile.locator('.lucide-tag, .lucide-banknote, .lucide-briefcase-business')).toBeVisible()
    await expect(card.locator('.inventory-group i')).toHaveCSS('background-color', 'rgb(239, 68, 68)')
    await expect(card.locator('.house-spark')).toHaveCSS('color', 'rgb(239, 68, 68)')

    await button('Edit income source Birch Labs').click()
    await button('Change item icon, Automatic').click()
    await color('Yellow').click()
    await picker.getByRole('button', { name: 'Computer', exact: true }).click()
    await expect(picker).toHaveCount(0)
    await save()
    await expect(tile.locator('.lucide-laptop')).toBeVisible()
    await expect(tile).toHaveCSS('background-color', 'rgb(251, 191, 36)')
    await expect(tile).toHaveCSS('color', 'rgb(17, 24, 39)')
    expect(await saved()).toMatchObject({ icon: 'laptop', icon_color: '#fbbf24' })

    await button('Edit income source Birch Labs').click()
    await button('Change item icon, Computer').click()
    await picker.getByRole('button', { name: 'Savings', exact: true }).click()
    await button('Change item icon, Savings').click()
    await expect(color('Yellow')).toHaveAttribute('aria-pressed', 'true')
    await colors.getByRole('textbox', { name: 'Custom color', exact: true }).click()
    await page.locator('.p-colorpicker-color-background').click({ position: { x: 100, y: 100 } })
    await expect(colors.getByRole('textbox', { name: /^Custom color #[0-9a-f]{6}$/ })).toBeVisible()
    await expect(color('Yellow')).toHaveAttribute('aria-pressed', 'false')
    await page.keyboard.press('Escape')
    await expect(page.locator('.p-colorpicker-panel')).toHaveCount(0)
    await expect(picker).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(picker).toHaveCount(0)
    await save()
    const custom = await saved()
    expect(custom.icon).toBe('savings')
    expect(custom.icon_color).toMatch(/^#[0-9a-f]{6}$/)
    expect(custom.icon_color).not.toBe('#fbbf24')

    await page.goto('/budget?month=' + monthFromNow(0))
    await expect(page.locator(`[data-line="income:${job.id}"] .house-glyph`)).toHaveAttribute('style', new RegExp(custom.icon_color))

    await page.goto('/admin?view=income')
    await button('Edit income source Birch Labs').click()
    await button('Change item icon, Savings').click()
    await color('Category color').click()
    await button('Done').click()
    await save()
    await expect(tile).toHaveCSS('background-color', plain)
    await expect(card.locator('.house-spark')).toHaveCSS('color', chart)
    expect(await saved()).toMatchObject({ icon: 'savings', icon_color: null })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  })

  test('Willow counts only open debts, including the closing month, whatever month the address names', async ({ page, request }) => {
    const owner = await create(request, 'persons', { name: 'Debt owner' })
    const category = await create(request, 'categories', { name: 'Payment plans', color: '#333333', type: 'liability', projected_yearly_growth: 0 })
    const loan = { person_id: owner.id, category_id: category.id, projected_yearly_growth: null }
    await create(request, 'assets', { ...loan, name: 'Active loan' })
    for (const [name, closed_at] of [['Paid loan', monthFromNow(-1)], ['Last instalment', monthFromNow(0)]]) {
      const account = await create(request, 'assets', { ...loan, name })
      await create(request, 'data-points', { asset_id: account.id, year_month: closed_at, value: 0 })
      const closed = await request.patch('/api/v1/assets/' + account.id, { data: { closed_at } })
      expect(closed.ok()).toBe(true)
    }
    for (const month of [monthFromNow(2), '2018-01']) {
      await page.goto('/admin?view=debts&month=' + month)
      const active = page.getByRole('region', { name: 'Active debts' })
      const closed = page.getByRole('region', { name: 'Closed debts' })
      await expect(active).toContainText('Active loan')
      await expect(closed).toContainText('Paid loan')
      await expect(active).toContainText('Last instalment')
      const count = await active.locator('.inventory-name').count()
      await expect(page.locator('.house-manage a[aria-current="page"] b')).toHaveText(String(count))
    }
  })

  test('Willow preserves archived earnings and requires two confirmations before deleting all months', async ({ page, request }) => {
    const owner = await create(request, 'persons', { name: 'Income owner' })
    const group = await create(request, 'categories', { name: 'Consulting', type: 'cash-inflow', color: '#607ba1', projected_yearly_growth: 0 })
    const name = 'Previous employer'
    const source = await create(request, 'assets', { name, category_id: group.id, person_id: owner.id, projected_yearly_growth: null })
    const values = () => request.get('/api/v1/data-points?asset_id=' + source.id).then(response => response.json())
    for (const month of [-1, 0]) await create(request, 'data-points', { asset_id: source.id, year_month: monthFromNow(month), value: 4290 })
    const before = await values()
    const url = '/admin?view=income'
    const button = (label: string) => page.getByRole('button', { name: label, exact: true })
    const remove = button('Delete income source ' + name)
    const deleted: string[] = []
    page.on('request', req => { if (req.method() === 'DELETE') deleted.push(req.url()) })
    await page.goto(url)
    await button('Archive ' + name).click()
    await expect(button('Restore ' + name)).toBeVisible()
    await page.reload()
    await expect(page.getByRole('region', { name: 'Archived income sources' })).toContainText(name)
    await page.getByRole('link', { name, exact: true }).click()
    await expect(page).toHaveURL('/data-points?asset=' + source.id)
    await expect(page.getByRole('main')).toContainText('Archived')
    await page.goto('/income')
    await page.getByRole('group', { name: 'Group income by' }).getByRole('button', { name: 'Source' }).click()
    await expect(page.getByRole('main')).toContainText(name)
    expect(await values()).toEqual(before)
    await page.goto(url)
    await button('Restore ' + name).click()
    await expect(page.getByRole('region', { name: 'Archived income sources' })).toHaveCount(0)
    await button('Archive ' + name).click()
    await expect(button('Restore ' + name)).toBeVisible()
    await page.setViewportSize({ width: 320, height: 640 })
    const confirm = page.locator('.danger-confirm')
    await remove.click()
    await expect(confirm).toContainText('2 recorded entries')
    await expect(button('Cancel')).toBeFocused()
    await button('Continue').press('Enter')
    await expect(confirm).toContainText('across all months')
    await expect(button('Cancel')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(confirm).toHaveCount(0)
    await remove.click()
    await button('Continue').dblclick()
    if (await confirm.count()) await page.keyboard.press('Escape')
    await expect(confirm).toHaveCount(0)
    await remove.click()
    await button('Continue').click()
    await expect(confirm).toContainText('Final confirmation')
    await page.keyboard.press('Escape')
    await expect(confirm).toHaveCount(0)
    expect(deleted).toEqual([])
    expect(await values()).toEqual(before)
    await remove.click()
    await button('Continue').click()
    await button('Delete permanently').click()
    await expect(remove).toHaveCount(0)
    expect(deleted).toHaveLength(1)
    expect(await values()).toEqual([])
    await page.reload()
    await expect(page.locator('.house-manage')).toBeVisible()
    await expect(page.getByRole('link', { name, exact: true })).toHaveCount(0)
  })

  test('Willow confirms deleting empty people and categories twice and reassigns linked items only on final approval', async ({ page, request }) => {
    const person = await create(request, 'persons', { name: 'Original owner' })
    const target = await create(request, 'persons', { name: 'New owner' })
    const category = await create(request, 'categories', { name: 'Accounts to move', color: '#408282', type: 'asset', projected_yearly_growth: 0 })
    const destination = await create(request, 'categories', { name: 'Other accounts', color: '#3254bc', type: 'asset', projected_yearly_growth: 0 })
    const item = await create(request, 'assets', { name: 'Checking account', category_id: category.id, person_id: person.id, projected_yearly_growth: null })
    await create(request, 'data-points', { asset_id: item.id, year_month: '2027-01', value: 82 })
    const deletes: string[] = []
    page.on('request', req => { if (req.method() === 'DELETE') deletes.push(req.url()) })
    const final = page.locator('.danger-confirm')
    for (const [view, noun, source, replacement] of [['people', 'person', person.name, target.name], ['categories', 'category', category.name, destination.name]]) {
      const empty = 'Unused ' + noun
      await create(request, view === 'people' ? 'persons' : view, noun === 'person' ? { name: empty } : { name: empty, color: '#765432', type: 'asset', projected_yearly_growth: 0 })
      await page.goto('/admin?view=' + view)
      const button = (name: string) => page.getByRole('button', { name, exact: true })
      const remove = button('Delete ' + noun + ' ' + source)
      const removeEmpty = button('Delete ' + noun + ' ' + empty)
      const start = deletes.length
      await removeEmpty.click()
      await button('Continue').click()
      await expect(final).toContainText(empty)
      await final.getByRole('button', { name: 'Cancel' }).click()
      await expect(button('Continue')).toBeVisible()
      expect(deletes).toHaveLength(start)
      await button('Continue').click()
      await button('Delete permanently').click()
      await expect(removeEmpty).toHaveCount(0)
      await remove.click()
      await expect(button('Continue')).toBeDisabled()
      await page.getByRole('combobox', { name: 'Move to ' + noun }).click()
      await page.getByRole('option', { name: replacement, exact: true }).click()
      await button('Continue').click()
      await expect(final).toContainText(replacement)
      expect(deletes).toHaveLength(start + 1)
      await button('Delete & reassign').click()
      await expect(remove).toHaveCount(0)
      expect(deletes).toHaveLength(start + 2)
    }
    const items = await (await request.get('/api/v1/assets')).json()
    expect(items).toContainEqual(expect.objectContaining({ id: item.id, person_id: target.id, category_id: destination.id }))
    expect(await (await request.get('/api/v1/data-points?asset_id=' + item.id)).json()).toMatchObject([{ value: 82 }])
  })

  test('Willow saves cost and category icons independently', async ({ page, request }) => {
    const { housing } = await willowHousehold(request)
    const costs = [{ id: 'radio', name: 'Broadcasting fee', category_id: housing, amount_cents: 1836 }]
    for (const month of ['2027-01', '2027-02']) await editMonth(request, month, { costs })
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const picker = page.getByRole('dialog', { name: 'Choose an icon' })
    const icon = page.locator('[data-line="cost:radio"] .house-glyph')
    await openPlan(page, '2027-01')
    await button('More options for Broadcasting fee').click()
    await page.getByRole('menuitem', { name: 'Edit', exact: true }).click()
    await button('Change item icon, Automatic').click()
    await expect(picker.getByRole('group', { name: 'Icon color' })).toHaveCount(0)
    await picker.getByLabel('Search icons').fill('GEZ')
    await picker.getByRole('button', { name: 'Radio', exact: true }).click()
    await button('Save').click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(icon.locator('.lucide-radio')).toBeVisible()
    await page.goto('/admin?view=categories')
    await button('Edit category Housing').click()
    await button('Change category icon, Automatic').click()
    await picker.getByLabel('Search icons').fill('heat')
    await picker.getByRole('button', { name: 'Heating', exact: true }).click()
    await button('Save').click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await openPlan(page, '2027-01')
    await expect(icon.locator('.lucide-radio')).toBeVisible()
    await openPlan(page, '2027-02')
    await expect(icon.locator('.lucide-flame')).toBeVisible()
    await page.goto('/?month=2027-02')
    await expect(page.locator('.envelopes.costs').getByRole('link', { name: /Housing/ }).locator('.lucide-flame')).toBeVisible()
    expect((await getMonth(request, '2027-01')).costs).toMatchObject([{ id: 'radio', icon: 'radio', amount_cents: 1836 }])
  })

  test('Willow lets a phone user preview and cancel icon changes without losing the item draft', async ({ page, request }) => {
    const { housing } = await willowHousehold(request)
    const before = await editMonth(request, '2027-01', { costs: [{ name: 'License fee', category_id: housing, amount_cents: 1836 }] })
    await page.setViewportSize({ width: 360, height: 740 })
    await openPlan(page, '2027-01')
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await button('More options for License fee').click()
    await page.getByRole('menuitem', { name: 'Edit', exact: true }).click()
    const name = page.getByLabel('Name', { exact: true })
    await name.fill('Broadcast fee')
    const change = button('Change item icon, Automatic')
    await change.click()
    await page.getByLabel('Search icons').fill('Rundfunk')
    await page.keyboard.press('Escape')
    await expect(name).toHaveValue('Broadcast fee')
    await change.click()
    await button('TV').click()
    await expect(button('Change item icon, TV')).toBeVisible()
    await button('Cancel').click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    expect(await getMonth(request, '2027-01')).toEqual(before)
  })

  async function addItems(request: APIRequestContext, types: string[], months: string[] = []) {
    const id = Date.now()
    const owner = await create(request, 'persons', { name: 'Lou ' + id })
    for (const type of types) {
      const group = await create(request, 'categories', {
        name: type + ' ' + id, type, color: '#3475ed', projected_yearly_growth: 0,
      })
      const item = await create(request, 'assets', {
        name: 'Item ' + type + ' ' + id, category_id: group.id, person_id: owner.id, projected_yearly_growth: null,
      })
      if (months.length) {
        await create(request, 'data-points/batch', {
          items: months.map(year_month => ({ asset_id: item.id, year_month, value: 500 })),
        })
      }
    }
  }

  test('Willow fits the same number of cards across all five Household tabs', async ({ page, request }) => {
    await addItems(request, ['asset', 'liability', 'cash-inflow'])
    for (const view of ['assets', 'debts', 'income', 'categories', 'people']) {
      await page.goto('/admin?view=' + view)
      const grid = page.locator('.house-admin :is(.inventory-list,.house-members)').first()
      await expect(grid.locator('article').first()).toBeVisible()
      for (const [width, columns] of [[1280, 4], [1152, 4], [768, 2], [390, 1]]) {
        await page.setViewportSize({ width, height: 800 })
        await expect.poll(() => grid.evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length)).toBe(columns)
        expect(await grid.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
      }
    }
  })

  test('Willow opens the selected month even when the click misses the trend line', async ({ page, request }) => {
    const summary = await request.get('/api/v1/summary?range=1y')
    expect(summary.ok()).toBe(true)
    const { months } = await summary.json() as { months: string[] }
    await addItems(request, ['asset', 'cash-inflow'], months)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize({ width: 1280, height: 800 })
    for (const path of ['/analytics', '/income']) {
      await page.goto(path)
      const chart = page.getByLabel(path === '/analytics' ? 'Net worth trend chart' : 'Line chart of income by month')
      await expect(chart).toBeVisible()
      const position = await chart.evaluate(el => ({ x: el.clientWidth * .57, y: el.clientHeight * .15 }))
      await chart.click({ position })
      const target = path === '/analytics' ? '/monthly-update' : '/budget'
      await expect(page).toHaveURL(url => url.pathname === target && url.searchParams.get('month') === months[Math.floor(months.length / 2)])
    }
  })

  test('Willow uses flat time range buttons for both Wealth and Income', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    for (const path of ['/analytics', '/income']) {
      await page.goto(path)
      const range = page.locator('.wt-range-select')
      for (const name of ['6M', '2Y']) {
        const button = range.getByRole('button', { name, exact: true })
        await button.click()
        await expect(button).toHaveAttribute('aria-pressed', 'true')
        await expect(range.locator('[aria-pressed=true]')).toHaveCount(1)
        const surface = button.locator('.p-togglebutton-content')
        await expect(surface).toHaveCSS('box-shadow', 'none')
        await expect(surface).toHaveCSS('border-bottom-width', '0px')
        await expect(surface).toHaveCSS('transition-duration', '0s')
      }
    }
  })

  test('Home shows the month at a glance and an empty month starts from the last filled one', async ({ page, request }) => {
    const ids = await willowHousehold(request)
    const holidays = await addPocket(request, { name: 'Holidays' })
    await editMonth(request, '2027-03', willowMonth(ids, holidays.id))
    const { costs, ledger, totals } = await getMonth(request, '2027-03')
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto('/?month=2027-03')
    const lines = page.locator('.money-lines')
    const envelopes = (part: string) => page.locator('.envelopes.' + part)
    await expect(page.locator('.money-summary')).toContainText('87%')
    await expect(lines.getByRole('link')).toHaveText([
      /Income\s*3.000,00/, /Costs\s*1.700,00/, /Pockets\s*400,00/, /Investing & loans\s*500,00/, /Income left\s*400,00/,
    ])
    await expect(envelopes('costs').locator('.envelope-rows a')).toHaveText([/Housing\s*1.100,00/, /Food\s*600,00/])
    await expect(envelopes('pockets').locator('.envelope-rows a')).toHaveText([/Holidays\s*400,00/])
    await expect(page.locator('html')).toHaveJSProperty('scrollWidth', 375)
    await envelopes('costs').getByRole('link', { name: /Food/ }).click()
    await expect(page).toHaveURL('/budget?month=2027-03')
    await expect(page.locator(`[data-group="${ids.food}"]`)).toBeInViewport({ ratio: 1 })
    await page.goto('/?month=2027-05')
    await expect(page.getByRole('heading', { name: 'Start a budget' })).toBeVisible()
    await expect(envelopes('costs')).toHaveCount(0)
    await page.getByRole('link', { name: 'Copy March 2027' }).click()
    const dialog = page.getByRole('dialog', { name: 'Copy into May 2027' })
    await dialog.getByRole('button', { name: 'Copy', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(page).toHaveURL('/?month=2027-05')
    await expect(envelopes('costs').locator('.envelope-rows a')).toHaveText([/Housing\s*1.100,00/, /Food\s*600,00/])
    expect((await getMonth(request, '2027-05')).totals).toEqual(totals)
    expect((await getMonth(request, '2027-04')).filled).toBe(false)
    expect(await getMonth(request, '2027-03')).toMatchObject({ costs, ledger, totals })
    await lines.getByRole('link', { name: /Costs/ }).click()
    await expect(page.getByRole('heading', { name: 'Costs', exact: true })).toBeFocused()
  })

  test('a single navigation keeps the active section across subpages', async ({ page }) => {
    const main = page.getByRole('navigation', { name: 'Primary', exact: true })
    await expect(main.getByRole('link')).toHaveText(['Home', 'Budget', 'Wealth', 'Household'])
    await page.goto('/calendar?month=2027-04')
    await expect(main.locator('[aria-current]')).toHaveText('Budget')
    const views = page.getByRole('navigation', { name: 'Budget views' })
    await views.getByRole('link', { name: 'Income' }).click()
    await expect(page).toHaveURL('/income')
    await expect(main.locator('[aria-current]')).toHaveText('Budget')
    await expect(page.getByRole('group', { name: 'Chart style' })).toHaveCount(0)
    await page.goto('/calendar?month=2027-04')
    await main.getByRole('link', { name: 'Household', exact: true }).click()
    await expect(page).toHaveURL(/month=2027-04/)
    await page.locator('.house-manage').getByText('Categories', { exact: true }).click()
    await expect(page).toHaveURL('/admin?view=categories')
    await main.getByRole('link', { name: 'Wealth' }).click()
    const tabs = page.getByRole('navigation', { name: 'Wealth views' })
    await expect(tabs.getByRole('link')).toHaveText(['Overview', 'Update balances', 'History', 'Projections'])
    await tabs.getByRole('link', { name: 'Projections' }).click()
    await expect(page).toHaveURL(/projections\?month=2027-04/)
    await page.goto('/projections?month=2027-04&view=goal')
    const choices = page.getByRole('navigation', { name: 'Projection views' })
    await expect(choices.getByRole('link')).toHaveText(['By year', 'Asset mix'])
    await expect(choices.locator('[aria-current]')).toHaveText('By year')
    await choices.getByRole('link', { name: 'Asset mix' }).click()
    await expect(choices.locator('[aria-current]')).toHaveText('Asset mix')
    await page.reload()
    await expect(choices.locator('[aria-current]')).toHaveText('Asset mix')
    await expect(main.locator('[aria-current]')).toHaveText('Wealth')
    await expect(main.getByRole('link', { name: 'Budget' })).toHaveAttribute('href', '/budget?month=2027-04')
    await tabs.getByRole('link', { name: 'History' }).click()
    await expect(page).toHaveURL(/data-points\?month=2027-04/)
    await page.reload()
    await expect(tabs.getByRole('link', { name: 'Update balances' })).toHaveAttribute('href', '/monthly-update?month=2027-04')
  })

  test('the two projection views share settings, respect the time window and leave balances alone', async ({ page, request }) => {
    const id = Date.now()
    const person = await create(request, 'persons', { name: 'Lou ' + id })
    const group = await create(request, 'categories', {
      name: 'Invested ' + id, type: 'asset', color: '#3475ed', projected_yearly_growth: 0.04,
    })
    const asset = await create(request, 'assets', {
      name: 'Fund ' + id, category_id: group.id, person_id: person.id, projected_yearly_growth: null,
    })
    const summary = await request.get('/api/v1/summary?range=1y')
    const month = (await summary.json()).months.slice(-1)[0]
    await create(request, 'data-points/batch', { items: [{ asset_id: asset.id, year_month: month, value: 10200 }] })
    const saved = await (await request.get('/api/v1/projections?years=1')).json()
    await page.goto('/projections')
    const nav = page.getByRole('navigation', { name: 'Projection views' })
    const view = (name: string) => nav.getByRole('link', { name, exact: true })
    await expect(page.getByRole('heading', { name: 'Year by year' })).toBeVisible()
    await page.getByRole('combobox', { name: 'Years ahead' }).click()
    await page.getByRole('option', { name: '1 year', exact: true }).click()
    await expect(page.locator('.fc-years button')).toHaveCount(1)
    await page.setViewportSize({ width: 320, height: 780 })
    await view('Asset mix').click()
    await expect(page.getByRole('heading', { name: group.name })).toBeVisible()
    await page.getByRole('slider', { name: 'Asset mix month' }).press('Home')
    await expect(page.locator('.fc-tile').filter({ hasText: group.name })).toContainText('10.200,00')
    await expect(page.locator('html')).toHaveJSProperty('scrollWidth', 320)
    await view('By year').click()
    await expect(page.locator('.fc-years button')).toHaveCount(1)
    expect(await (await request.get('/api/v1/projections?years=1')).json()).toEqual(saved)
  })

  test('the top navigation becomes a bottom bar on phones and keeps the selected month', async ({ page }) => {
    const nav = page.getByRole('navigation', { name: 'Primary', exact: true })
    await page.setViewportSize({ width: 1366, height: 768 })
    await expect(nav.getByRole('link', { name: 'Household' })).toBeVisible()
    await nav.getByRole('link', { name: 'Budget', exact: true }).click()
    await page.setViewportSize({ width: 950, height: 720 })
    const tabs = page.locator('.budget-toolbar .wt-section-tabs')
    await expect(tabs).toBeVisible()
    expect(await tabs.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await page.setViewportSize({ width: 360, height: 800 })
    await expect(nav).toHaveClass(/house-dock/)
    await expect(nav.getByRole('link', { name: 'Household' })).toHaveAttribute('href', '/admin?month=2027-01')
    await page.reload()
    await expect(nav.locator('[aria-current]')).toHaveText('Budget')
    await expect(page.locator('html')).toHaveJSProperty('scrollWidth', 360)
    const bar = (await nav.boundingBox())!
    expect(bar.x).toBeGreaterThan(8)
    expect(bar.x + bar.width).toBeLessThan(352)
    expect(bar.y + bar.height).toBeLessThan(792)
    const icon = nav.locator('[aria-current] svg')
    await expect(icon).toHaveCSS('background-color', 'rgb(196, 51, 29)')
    expect((await icon.boundingBox())!.y).toBeLessThan(bar.y)
  })

  test('quick taps do not zoom the page on a phone and the page stops at its ends', async ({ page }) => {
    await page.setViewportSize({ width: 402, height: 760 })
    for (const path of ['/pockets', '/admin?view=categories', '/monthly-update']) {
      await page.goto(path)
      await expect(page.locator('h1').first()).toBeAttached()
      await expect(page.locator('html')).toHaveCSS('touch-action', 'manipulation')
      await expect(page.locator('html')).toHaveCSS('overscroll-behavior-y', 'none')
      const sizes = await page.locator('input:visible:not([type=checkbox], [type=radio], [type=range]), textarea:visible, select:visible')
        .evaluateAll(fields => fields.map(field => parseFloat(getComputedStyle(field).fontSize)))
      expect(Math.min(16, ...sizes)).toBe(16)
    }
  })

  test('Home follows past balances and keeps future budgets apart from recorded net worth', async ({ page, request }) => {
    const id = Date.now()
    const person = await create(request, 'persons', { name: 'Noa ' + id })
    const group = await create(request, 'categories', {
      name: 'Savings ' + id, type: 'asset', color: '#3475ed', projected_yearly_growth: 0,
    })
    const asset = await create(request, 'assets', {
      name: 'Family ' + id, category_id: group.id, person_id: person.id, projected_yearly_growth: null,
    })
    for (const [year_month, value] of [['2018-02', 200], ['2018-03', 350], ['2098-01', 9000]]) {
      await create(request, 'data-points', { asset_id: asset.id, year_month, value })
    }
    const money = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' })
    async function worth(date = '') {
      const response = await request.get('/api/v1/summary?range=1y' + (date && '&as_of=' + date))
      return money.format((await response.json()).current_total)
    }
    await page.goto('/?month=2018-02')
    const value = page.getByTestId('home-net-worth')
    const february = await worth('2018-02')
    const march = await worth('2018-03')
    expect(february).not.toEqual(march)
    await expect(value).toHaveText(february)
    await page.getByRole('button', { name: 'Next month' }).click()
    await expect(value).toHaveText(march)
    await expect(page.locator('.worth-change')).toContainText('March 2018')
    await page.goto('/?month=2098-01')
    await expect(value).toHaveText(await worth())
  })
})
