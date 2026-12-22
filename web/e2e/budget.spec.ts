import { choose } from './choose'
import { expect, test } from './household-fixture'
import type { Page } from '@playwright/test'
import type { BudgetMonth, BudgetState } from '../src/types/budget'

async function categoryAction(page: Page, name: string, action: 'Rename category' | 'Remove category', section?: 'Income' | 'Expenses') {
  const area = section ? page.getByRole('region', { name: section, exact: true }) : page
  await area.getByRole('button', { name: 'More options for ' + name, exact: true }).click()
  await page.getByRole('menuitem', { name: action }).click()
}

async function removeItem(page: Page, name: string) {
  await page.getByRole('button', { name: 'More options for ' + name, exact: true }).click()
  await page.getByRole('menuitem', { name: 'Remove item' }).click()
}

test('monthly rules prefill new months and isolate overrides, one-offs and later changes', async ({ page, request }) => {
  const name = `Fictional subscription ${Date.now()}`
  const monthTotal = async (month: string) => {
    const response = await request.get(`/api/v1/budget/months/2040-${month}`)
    expect(response.ok()).toBe(true)
    return ((await response.json()) as BudgetMonth).totals.remaining_cents
  }
  const starting = await Promise.all(['01', '02', '03'].map(monthTotal))
  await page.goto('/budget?month=2040-01')
  await page.getByRole('button', { name: 'Add expense', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name', { exact: true }).fill(name)
  await dialog.getByLabel('Category', { exact: true }).fill('Fictional fixed costs')
  await dialog.getByLabel('Amount (€)').fill('10.10')
  await dialog.getByRole('button', { name: 'Add a payment day' }).click()
  await expect(dialog.getByLabel('Timing')).toHaveText('Exact')
  await dialog.getByLabel('Day', { exact: true }).fill('31')
  const save = async () => {
    await dialog.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'One-off item' })).toBeVisible()
  }
  await save()
  await page.getByRole('button', { name: 'Add income', exact: true }).click()
  const salary = `Fictional salary ${Date.now()}`
  await dialog.getByLabel('Name', { exact: true }).fill(salary)
  await dialog.getByLabel('Category', { exact: true }).fill('Fictional earnings')
  await dialog.getByLabel('Amount (€)').fill('800')
  await save()
  await page.getByRole('button', { name: 'Next month' }).click()
  await expect(page.getByRole('button', { name: `Edit ${salary}` })).toBeVisible()
  const row = page.locator('[data-occurrence-id]').filter({ hasText: name })
  await expect(row).toContainText('29 Feb')
  await row.getByRole('button', { name: /^Edit / }).click()
  await expect(dialog.getByLabel('Applies to')).toHaveText('This month and future months')
  await expect(dialog.getByLabel('Day', { exact: true })).toHaveValue('31')
  await choose(dialog.getByLabel('Applies to'), 'This month only')
  const category = dialog.getByLabel('Category', { exact: true })
  await expect(category).toHaveValue('Fictional fixed costs')
  await dialog.getByRole('button', { name: 'Show all categories' }).click()
  await expect(page.getByRole('option', { name: 'Fictional earnings', exact: true })).toHaveCount(0)
  await category.fill('Fictional special costs')
  await category.press('Tab')
  await expect(category).toHaveValue('Fictional special costs')
  await dialog.getByLabel('Day', { exact: true }).fill('27')
  await save()
  await expect(row).toContainText('Fictional special costs')
  await expect((await (await request.get('/api/v1/budget/months/2040-02')).json() as BudgetMonth).occurrences.find(item => item.label === name)?.source).toBe('override')
  await row.getByRole('button', { name: /^Edit / }).click()
  await expect(dialog.getByLabel('Applies to')).toHaveText('This month only')
  await category.click()
  await page.getByRole('option', { name: 'Fictional fixed costs', exact: true }).click()
  await dialog.getByLabel('Day', { exact: true }).fill('29')
  await save()
  await expect(row).toContainText('29 Feb')
  await row.getByRole('button', { name: /^Edit / }).click()
  await choose(dialog.getByLabel('Applies to'), 'This month only')
  await dialog.getByLabel('Amount (€)').fill('0')
  await choose(dialog.getByLabel('Applies to'), 'This month and future months')
  await expect(dialog.getByLabel('Amount (€)')).toHaveValue('0')
  await dialog.getByLabel('Amount (€)').fill('18.40')
  await choose(dialog.getByLabel('Applies to'), 'This month only')
  await expect(dialog.getByLabel('Amount (€)')).toHaveValue('0')
  await choose(dialog.getByLabel('Applies to'), 'This month and future months')
  await expect(dialog.getByLabel('Amount (€)')).toHaveValue('18.40')
  await choose(dialog.getByLabel('Applies to'), 'This month only')
  await save()
  await expect((await (await request.get('/api/v1/budget/months/2040-02')).json() as BudgetMonth).occurrences.find(item => item.label === name)?.source).toBe('override')
  await page.getByRole('button', { name: 'One-off item' }).click()
  await dialog.getByLabel('Name', { exact: true }).fill('Fictional single ticket')
  await category.click()
  await expect(page.getByRole('option', { name: 'Fictional fixed costs', exact: true })).toBeVisible()
  await dialog.getByLabel('Category', { exact: true }).fill('Fictional travel')
  await choose(dialog.getByLabel('Payment kind'), 'Flexible plan')
  await dialog.getByLabel('Amount (€)').fill('4,25')
  await save()
  await row.getByRole('button', { name: /^Edit / }).click()
  await choose(dialog.getByLabel('Applies to'), 'This month and future months')
  await dialog.getByLabel('Amount (€)').fill('12.20')
  await dialog.getByLabel('Starts in').fill('2040-03')
  await save()
  expect(await Promise.all(['01', '02', '03'].map(monthTotal))).toEqual([
    starting[0] + 80000 - 1010, starting[1] + 80000 - 425, starting[2] + 80000 - 1220,
  ])
  await row.getByRole('button', { name: /^Edit / }).click()
  await choose(dialog.getByLabel('Applies to'), 'Skip this occurrence')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('button', { name: 'Confirm skip' }).click()
  await expect(dialog).toHaveCount(0)
  await page.getByRole('button', { name: `Restore ${name}` }).click()
  await save()
  await expect(row).toContainText('29 Feb')
  expect(await monthTotal('02')).toBe(starting[1] + 80000 - 1010 - 425)
})

test('out-of-order month loads and stale edits stay isolated', async ({ page, request }) => {
  let release = () => {}
  let ready = () => {}
  const held = new Promise<void>(resolve => { release = resolve })
  const requested = new Promise<void>(resolve => { ready = resolve })
  await page.route('**/budget/months/2031-02?include=state', async route => {
    const response = await route.fetch()
    ready()
    await held
    await route.fulfill({ response })
  })
  await page.goto('/budget?month=2031-02')
  await requested
  await page.getByRole('button', { name: 'Next month' }).click()
  await expect(page.getByRole('button', { name: 'Budget month: March 2031', exact: true })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Show budget items' })).toBeVisible()
  release()
  await page.getByRole('button', { name: 'One-off item' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name', { exact: true }).fill('Fictional stale draft')
  await dialog.getByLabel('Category', { exact: true }).fill('Fictional household')
  await dialog.getByLabel('Amount (€)').fill('1')
  const response = await request.get('/api/v1/budget')
  const latest: BudgetState = await response.json()
  const id = `fictional-concurrent-${Date.now()}`
  latest.budget.one_offs.push({
    id, category: 'Fictional household', label: id, amount_cents: 2, bucket: 'flexible', timing: { month: '2031-03' },
  })
  expect((await request.put('/api/v1/budget', { data: latest })).ok()).toBe(true)
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog.getByRole('alert')).toContainText('Reload the latest plan')
  await dialog.getByRole('button', { name: 'Reload budget' }).click()
  await expect(page.getByRole('button', { name: `Edit ${id}` })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Edit Fictional stale draft' })).toHaveCount(0)
})

test('finishing a save keeps a later month and its open draft', async ({ page }) => {
  let release = () => {}
  let ready = () => {}
  const held = new Promise<void>(resolve => { release = resolve })
  const requested = new Promise<void>(resolve => { ready = resolve })
  await page.route('**/api/v1/budget', async route => {
    if (route.request().method() !== 'PUT') return route.continue()
    const response = await route.fetch()
    ready()
    await held
    await route.fulfill({ response })
  })
  await page.goto('/budget?month=2032-03')
  await page.getByRole('button', { name: 'One-off item' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name', { exact: true }).fill('Fictional March purchase')
  await dialog.getByLabel('Category', { exact: true }).fill('Fictional household')
  await dialog.getByLabel('Amount (€)').fill('3')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await requested
  await page.evaluate(() => {
    window.history.pushState({}, '', '/budget?month=2032-04')
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
  await page.getByRole('button', { name: 'One-off item' }).click()
  const field = dialog.getByLabel('Name', { exact: true })
  await field.fill('Fictional April draft')
  const finished = page.waitForResponse(response => response.request().method() === 'PUT')
  release()
  await finished
  await expect(field).toHaveValue('Fictional April draft')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('button', { name: 'Budget month: April 2032', exact: true })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Show budget items' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Edit Fictional March purchase' })).toHaveCount(0)
})

test('selected month stays legible on hover in both themes', async ({ page }) => {
  await page.goto('/budget?month=2027-06')
  const strip = page.getByRole('navigation', { name: 'Budget months' })
  const picker = page.getByRole('dialog', { name: 'Choose budget month' })
  await expect(strip).toBeVisible()
  for (const theme of ['dark', 'light']) {
    const toggle = page.getByRole('button', { name: `Switch to ${theme} mode` })
    if (await toggle.isVisible()) await toggle.click()
    for (const control of [strip, picker]) {
      if (control === picker) await page.getByRole('button', { name: 'Budget month: June 2027' }).click()
      const selected = control.getByRole('button', { name: /^Jun/ })
      await expect(selected).toHaveAttribute('aria-current', control === strip ? 'date' : 'true')
      await control.getByRole('button', { name: /^May/ }).hover()
      const colors = () => selected.evaluate(el => [getComputedStyle(el).color, getComputedStyle(el).backgroundColor])
      const luminance = (color: string) => {
        const [r, g, b] = color.match(/\d+/g)!.map(channel => {
          const c = Number(channel) / 255
          return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
        })
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
      }
      const contrast = (pair: string[]) => {
        const [a, b] = pair.map(luminance)
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
      }
      const resting = await colors()
      expect(contrast(resting)).toBeGreaterThanOrEqual(4.5)
      await selected.hover()
      const hovered = await colors()
      expect(hovered[0]).toBe(resting[0])
      expect(contrast(hovered)).toBeGreaterThanOrEqual(4.5)
      if (control === picker) await page.keyboard.press('Escape')
    }
  }
})

test('budget editor fits a small screen and returns keyboard focus', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/budget?month=2038-10')
  const add = page.getByRole('button', { name: 'Add expense', exact: true })
  for (let theme = 0; theme < 2; theme++) {
    await add.focus()
    await page.keyboard.press('Enter')
    const dialog = page.getByRole('dialog', { name: 'Add expense' })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByLabel('Name', { exact: true })).toBeEditable()
    const save = dialog.getByRole('button', { name: 'Save', exact: true })
    await expect(save).toBeInViewport()
    await expect(dialog.locator('select, datalist')).toHaveCount(0)
    await dialog.getByRole('button', { name: 'Add a payment day' }).click()
    const certainty = dialog.getByRole('combobox', { name: 'Timing' })
    await certainty.click()
    const options = page.getByRole('listbox')
    await expect(options.getByRole('option')).toHaveText(['No date', 'Exact', 'Estimated'])
    await expect(options).toBeInViewport({ ratio: 1 })
    await page.keyboard.press('Escape')
    await expect(options).toBeHidden()
    await expect(certainty).toBeFocused()
    await certainty.press('Enter')
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await expect(certainty).toHaveText('Estimated')
    await expect(options).toBeHidden()
    await page.keyboard.press('Tab')
    await expect(dialog.getByLabel('Day', { exact: true })).toBeFocused()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
    await page.keyboard.press('Escape')
    await expect(add).toBeFocused()
    await page.getByRole('button', { name: /Switch to (dark|light) mode/ }).click()
  }
})

test('Plan and Calendar keep the same navigation positions and selected month', async ({ page }) => {
  const positions = () => page.locator('.budget-toolbar a, .budget-toolbar [data-month-trigger], .months [aria-current]').evaluateAll(
    controls => controls.map(control => {
      const { x, y, width, height } = control.getBoundingClientRect()
      return control.closest('.months') ? { x, width, height } : { x, y, width, height }
    }),
  )
  for (const width of [320, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/budget?month=2027-01')
    await expect(page.getByRole('searchbox', { name: 'Find an item or category' })).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    const plan = await positions()
    expect(plan).toHaveLength(4)
    await page.getByRole('link', { name: 'Calendar', exact: true }).click()
    await expect(page.getByRole('region', { name: 'Expected payments for January 2027' })).toBeAttached()
    expect(await positions()).toEqual(plan)
    const strip = page.getByRole('navigation', { name: 'Budget months' })
    await strip.getByRole('button', { name: 'Feb' }).click()
    await page.getByRole('link', { name: 'Plan', exact: true }).click()
    await expect(page).toHaveURL(/\/budget\?month=2027-02$/)
    await expect(strip.getByRole('button', { name: 'Feb' })).toHaveAttribute('aria-current', 'date')
  }
})

test('calendar and budget edit the same expected payments across a leap month', async ({ page, request }) => {
  const prefix = 'fictional-calendar-' + Date.now()
  const plan: BudgetState = await (await request.get('/api/v1/budget')).json()
  for (const [label, bucket, amount_cents, day] of [
    ['Salary', 'income', 400000, 1], ['Rent', 'fixed', 110000, 1],
    ['Subscription', 'fixed', 1499, 31], ['Gym', 'fixed', 3600, 1],
  ] as const) {
    plan.budget.rules.push({
      id: prefix + '-' + label.toLowerCase(), frequency: 'monthly', exceptions: [],
      revisions: [{ effective_from: '2047-12', label: `${label} ${prefix}`, category: 'Fictional household', bucket, amount_cents,
        due: { day, confidence: label === 'Salary' ? 'estimated' : 'known' } }],
    })
  }
  plan.budget.one_offs.push({
    id: prefix + '-ticket', label: `Ticket ${prefix}`, category: 'Fictional travel',
    bucket: 'flexible', amount_cents: 1500, timing: { month: '2048-02', due: { day: 1, confidence: 'known' } },
  })
  plan.budget.one_offs.push({
    id: prefix + '-undated', label: `Undated ${prefix}`, category: 'Fictional travel',
    bucket: 'flexible', amount_cents: 5000, timing: { month: '2048-02' },
  })
  expect((await request.put('/api/v1/budget', { data: plan })).ok()).toBe(true)
  await page.goto('/calendar?month=2047-12')
  await page.getByRole('button', { name: 'Next month' }).click()
  await expect(page.getByRole('region', { name: 'Expected payments for January 2048', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Next month' }).click()
  await expect(page.getByRole('region', { name: 'Expected payments for February 2048', exact: true })).toBeVisible()
  const dayOne = page.locator('[data-date="2048-02-01"]')
  const more = dayOne.getByRole('button', { name: /^\+\d+ more payments on/ })
  if (await more.isVisible()) await more.click()
  await expect(dayOne.getByRole('button', { name: new RegExp(prefix) })).toHaveCount(4)
  const salary = dayOne.getByRole('button', { name: new RegExp(`^Salary ${prefix} Sat 1 Feb.*income`) })
  const rent = dayOne.getByRole('button', { name: new RegExp(`^Rent ${prefix} Sat 1 Feb.*expense`) })
  await expect(salary).toHaveText('Salary ' + prefix)
  await expect(rent).toHaveText('Rent ' + prefix)
  const dot = (item: typeof salary) => item.evaluate(el => getComputedStyle(el, '::before').backgroundColor)
  expect(await dot(salary)).not.toBe(await dot(rent))
  await expect(page.getByRole('region', { name: 'Unscheduled payments' })).toContainText('Undated ' + prefix)
  const id = `rule:${prefix}-subscription:2048-02`
  const occurrence = page.locator(`[data-occurrence-id="${id}"]`)
  await expect(page.locator('[data-date="2048-02-29"]')).toContainText('Subscription ' + prefix)
  const headers = page.locator('.weekday-labels')
  await expect(headers).toBeVisible()
  if (!(await occurrence.isVisible())) await page.locator('[data-date="2048-02-29"]').getByRole('button', { name: /more payments on/ }).click()
  await occurrence.click()
  const dialog = page.getByRole('dialog')
  await choose(dialog.getByLabel('Applies to'), 'This month only')
  await dialog.getByLabel('Amount (€)').fill('19.99')
  await dialog.getByLabel('Month', { exact: true }).fill('2048-03')
  await dialog.getByLabel('Day', { exact: true }).fill('2')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Expected payments for February 2048', exact: true })).toBeVisible()
  await expect(occurrence).toHaveCount(0)
  await page.getByRole('button', { name: 'Next month' }).click()
  await expect(occurrence).toHaveCount(1)
  await expect(page.locator('[data-date="2048-03-02"]').locator(`[data-occurrence-id="${id}"]`)).toHaveText('Subscription ' + prefix)
  await page.getByRole('link', { name: 'Budget', exact: true }).click()
  await expect(page).toHaveURL(/\/budget\?month=2048-03$/)
  await page.getByRole('searchbox').fill('Subscription ' + prefix)
  await expect(occurrence.getByRole('textbox')).toHaveValue('19,99')
  await occurrence.getByRole('button', { name: /^Edit / }).click()
  await choose(dialog.getByLabel('Timing'), 'No date')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await page.getByRole('link', { name: 'Calendar', exact: true }).click()
  await expect(page).toHaveURL(/\/calendar\?month=2048-03$/)
  await expect(page.getByRole('region', { name: 'Unscheduled payments' }).locator(`[data-occurrence-id="${id}"]`)).toHaveCount(1)
  for (const width of [320, 375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 800 })
    await expect(headers).toBeVisible({ visible: width >= 768 })
    await expect(occurrence).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    const box = await occurrence.boundingBox()
    expect(box!.height).toBeGreaterThanOrEqual(width >= 768 ? 24 : 44)
    expect(box!.width).toBeGreaterThanOrEqual(44)
  }
})

test('a busy six-week calendar fits a laptop and keeps every payment accessible', async ({ page }) => {
  const month = '2027-05'
  const occurrences: BudgetMonth['occurrences'] = []
  for (const day of ['01', '03', '10', '17', '24', '31', null]) {
    for (let i = 1; i <= 5; i++) {
      occurrences.push({
        id: `one-off:calendar-${day}-${i}`, source: 'one-off', month, scheduled_month: month,
        label: `Payment ${i} with a long household subscription name`, category: 'Fictional',
        bucket: 'fixed', amount_cents: 1234567, date: day && `${month}-${day}`, confidence: day ? 'estimated' : null,
      })
    }
  }
  await page.route('**/budget/months/' + month + '?include=state', async route => {
    const response = await route.fetch()
    const snapshot = await response.json()
    await route.fulfill({ response, json: { ...snapshot, month: { ...snapshot.month, occurrences } } })
  })
  await page.goto('/calendar?month=' + month)
  const last = page.locator('[data-date="2027-05-31"]')
  const undated = page.getByRole('region', { name: 'Unscheduled payments' })
  const payments = (region: typeof last) => region.getByRole('button', { name: /^Payment / })
  await expect(last).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  for (const [width, height, count] of [[1280, 600, 1], [1366, 668, 1], [1440, 800, 1], [1920, 1080, 3]]) {
    await page.setViewportSize({ width, height })
    await expect(payments(last)).toHaveCount(count)
    await expect(last.getByRole('button', { name: /^\+\d+ more/ })).toContainText(`+${5 - count} more`)
    await expect(last).toBeInViewport({ ratio: 1 })
    await expect(undated).toBeInViewport({ ratio: 1 })
    expect(await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight])).toEqual([width, height])
  }
  await expect(payments(undated)).toHaveCount(3)
  for (const region of [last, undated]) {
    await region.getByRole('button', { name: /^\+\d+ more/ }).click()
    await expect(payments(region)).toHaveCount(5)
    await region.getByRole('button', { name: /^Show fewer/ }).click()
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(payments(last)).toHaveCount(5)
  await expect(payments(undated)).toHaveCount(5)
  for (const region of [last, undated]) {
    await expect(payments(region).first()).toHaveText('Payment 1 with a long household subscription name')
  }
})

test('calendar retries load failures and discards late responses after month changes', async ({ page }) => {
  let release = () => {}
  let ready = () => {}
  const held = new Promise<void>(resolve => { release = resolve })
  const requested = new Promise<void>(resolve => { ready = resolve })
  await page.route('**/budget/months/2034-11?include=state', async route => {
    const response = await route.fetch()
    ready()
    await held
    await route.fulfill({ response })
  })
  await page.route('**/budget/months/2034-12?include=state', route => route.fulfill({ status: 503, json: { error: 'Calendar temporarily unavailable' } }), { times: 1 })
  await page.goto('/calendar?month=2034-11')
  await requested
  await page.getByRole('button', { name: 'Next month' }).click()
  await expect(page.getByRole('alert')).toContainText('Calendar temporarily unavailable')
  const finished = page.waitForResponse('**/budget/months/2034-11?include=state')
  release()
  await finished
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(page.getByRole('region', { name: 'Expected payments for December 2034', exact: true })).toBeVisible()
  await expect(page.locator('[data-date="2034-11-01"]')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Plan December 2034' })).toHaveCount(0)
})

test('old review links open Plan and keep the month across both budget views', async ({ page }) => {
  const requests: string[] = []
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/api/v1/review')) requests.push(request.url())
  })
  await page.goto('/review?month=2027-01')
  const views = page.getByRole('navigation', { name: 'Budget views' })
  const plan = views.getByRole('link', { name: 'Plan' })
  const calendar = views.getByRole('link', { name: 'Calendar' })
  await expect(page).toHaveURL('/budget?month=2027-01')
  await expect(page.getByRole('group', { name: 'Show budget items' })).toBeVisible()
  await expect(views.getByRole('link')).toHaveText(['Plan', 'Calendar'])
  await expect(plan).toHaveAttribute('aria-current', 'page')
  await calendar.click()
  await expect(page).toHaveURL('/calendar?month=2027-01')
  await expect(page.getByRole('region', { name: 'Expected payments for January 2027', exact: true })).toBeVisible()
  await expect(views.getByRole('link')).toHaveText(['Plan', 'Calendar'])
  await expect(calendar).toHaveAttribute('aria-current', 'page')
  await plan.click()
  await expect(page).toHaveURL('/budget?month=2027-01')
  await expect(page.getByRole('group', { name: 'Show budget items' })).toBeVisible()
  await page.getByRole('link', { name: 'Home', exact: true }).click()
  await expect(page.getByRole('link', { name: 'Open budget' })).toHaveAttribute('href', '/budget?month=2027-01')
  expect(requests).toEqual([])
})

test('payday allocates a one-month income change, keeps usual targets and carries only recorded deposits', async ({ page, request }) => {
  const month = '2027-01'
  const state: BudgetState = await (await request.get('/api/v1/budget')).json()
  const suffix = Date.now()
  const pocket = 'Fictional travel ' + suffix
  const salary = 'sheet-pay-' + suffix
  for (const [label, bucket, amount_cents] of [[salary, 'income', 100000], ['sheet-food-' + suffix, 'flexible', 40000]] as const) {
    state.budget.rules.push({
      id: label, frequency: 'monthly', exceptions: [], end_from: '2027-03',
      revisions: [{ effective_from: month, label, category: 'Fictional', bucket, amount_cents }],
    })
  }
  expect((await request.put('/api/v1/budget', { data: state })).ok()).toBe(true)
  await page.goto('/budget?month=' + month)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog')
  await button('New pocket').click()
  await dialog.getByLabel('Pocket name').fill(pocket)
  await dialog.getByLabel('Monthly amount (€)').fill('300')
  await button('Save pocket').click()
  const left = page.getByTestId('budget-remaining')
  await expect(left).toContainText('300,00')
  const pay = page.getByLabel(salary + ' (€)')
  await pay.fill('1010,01')
  await expect(button('One-off item')).toBeDisabled()
  const scope = (label: string) => page.getByRole('group', { name: 'Apply amount for ' + label }).getByRole('button', { name: 'This month only' })
  await scope(salary).click()
  await expect(scope(salary)).toHaveAttribute('aria-pressed', 'true')
  const food = page.getByLabel('sheet-food-' + suffix + ' (€)')
  await food.fill('420,001')
  await expect(button('Save changes')).toBeDisabled()
  await food.fill('420,01')
  await scope('sheet-food-' + suffix).click()
  await expect(left).toContainText('290,00')
  await button('Allocate rest to ' + pocket).click()
  await expect(scope(pocket)).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('Fully allocated')).toBeVisible()
  await button('Save changes').click()
  const manage = button('Manage ' + pocket)
  await expect(manage).toBeEnabled()
  await expect(button('One-off item')).toBeEnabled()
  await expect(page.getByLabel(pocket + ' (€)')).toHaveValue('590,00')
  await expect(pay).toHaveValue('1010,01')
  await manage.click()
  await dialog.getByLabel('Amount (€)').fill('125')
  await button('Record movement').click()
  await expect(page.getByText(/Deposited 125,00/)).toBeVisible()
  await button('February 2027').click()
  await expect(left).toContainText('300,00')
  await expect(pay).toHaveValue('1000,00')
  await expect(food).toHaveValue('400,00')
  await expect(page.getByLabel(pocket + ' (€)')).toHaveValue('300,00')
  await expect(page.getByRole('region', { name: 'Pockets', exact: true })).toContainText('125,00')
  await page.setViewportSize({ width: 320, height: 640 })
  await manage.click()
  await expect(dialog).toContainText('Opening 125,00')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
})

test('January sheet edits carry forward across income, costs and pockets until scheduled changes', async ({ page, request }) => {
  const suffix = Date.now()
  const meals = 'meals-' + suffix
  const salary = 'salary-' + suffix
  const pocket = 'trip-' + suffix
  const ticket = 'ticket-' + suffix
  const state: BudgetState = await (await request.get('/api/v1/budget')).json()
  const month = async (value: string): Promise<BudgetMonth> => (await request.get('/api/v1/budget/months/' + value)).json()
  const cost = { label: meals, bucket: 'flexible', category: 'School', due: { day: 31, confidence: 'estimated' } } as const
  state.budget.rules.push({
    id: meals, frequency: 'monthly', end_from: '2027-06', exceptions: [{ month: '2027-05', skip: true }],
    revisions: [{ ...cost, effective_from: '2026-12', amount_cents: 1700 }, { ...cost, effective_from: '2027-04', amount_cents: 3000 }],
  }, {
    id: salary, frequency: 'monthly', end_from: '2027-06', exceptions: [{ month: '2027-03', amount_cents: 90000 }],
    revisions: [{ label: salary, category: 'Pay', bucket: 'income', effective_from: '2026-12', amount_cents: 100000 }],
  })
  state.budget.one_offs.push({ id: ticket, label: ticket, category: 'School', bucket: 'fixed', amount_cents: 1000, timing: { month: '2027-01' } })
  const pockets = state.budget.pockets ??= []
  pockets.push({ id: pocket, name: pocket, targets: [{ month: '2026-12', amount_cents: 5000 }, { month: '2027-04', amount_cents: 0 }],
    overrides: [{ month: '2027-01', amount_cents: 2500 }], movements: [{ id: 'first', date: '2026-12-01', amount_cents: 2000, note: '' }] })
  expect((await request.put('/api/v1/budget', { data: state })).ok()).toBe(true)
  const december = await month('2026-12')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const amount = (name: string) => page.getByLabel(name + ' (€)', { exact: true })
  const scope = (name: string) => page.getByRole('group', { name: 'Apply amount for ' + name })
  await page.goto('/budget?month=2027-01')
  await page.getByRole('button', { name: 'School, 2 items' }).click()
  await expect(amount(meals)).toHaveValue('17,00')
  await amount(meals).fill('917.00')
  await scope(meals).getByRole('button', { name: 'This month only' }).click()
  await amount(meals).fill('17')
  await amount(meals).blur()
  await expect(button('Save changes')).toHaveCount(0)
  await amount(meals).fill('917.00')
  await expect(scope(meals).getByRole('button', { name: 'Carry forward' })).toHaveAttribute('aria-pressed', 'true')
  await scope(meals).getByRole('button', { name: 'This month only' }).click()
  await button('Discard').click()
  await expect(amount(meals)).toHaveValue('17,00')
  for (const [name, value] of [[meals, '917.00'], [salary, '1250']]) {
    await amount(name).fill(value)
    await expect(scope(name).getByRole('button', { name: 'Carry forward' })).toHaveAttribute('aria-pressed', 'true')
  }
  await amount(pocket).fill('65,05')
  await expect(scope(pocket).getByRole('button', { name: 'This month only' })).toHaveAttribute('aria-pressed', 'true')
  await scope(pocket).getByRole('button', { name: 'Carry forward' }).click()
  await amount(ticket).fill('15')
  await expect(scope(ticket)).toHaveCount(0)
  await page.setViewportSize({ width: 320, height: 640 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await button('Save changes').click()
  await expect(button('Edit ' + meals)).toBeEnabled()
  await page.reload()
  await page.getByRole('button', { name: 'School, 2 items' }).click()
  await expect(amount(meals)).toHaveValue('917,00')
  await expect(amount(ticket)).toHaveValue('15,00')
  await button('February 2027').click()
  await expect(amount(meals)).toHaveValue('917,00')
  await expect(amount(salary)).toHaveValue('1250,00')
  await expect(amount(pocket)).toHaveValue('65,05')
  await expect(amount(ticket)).toHaveCount(0)
  await expect(page.locator(`[data-occurrence-id="rule:${meals}:2027-02"]`)).toContainText('28 Feb')
  await amount(meals).fill('19')
  await scope(meals).getByRole('button', { name: 'This month only' }).click()
  await button('Save changes').click()
  await expect(amount(meals)).toHaveValue('19,00')
  await amount(meals).fill('20')
  await expect(scope(meals).getByRole('button', { name: 'This month only' })).toHaveAttribute('aria-pressed', 'true')
  await button('Save changes').click()
  await expect(amount(meals)).toHaveValue('20,00')
  await button('March 2027').click()
  await expect(amount(meals)).toHaveValue('917,00')
  await expect(amount(salary)).toHaveValue('900,00')
  await expect(page.locator(`[data-occurrence-id="rule:${meals}:2027-03"]`)).toContainText('31 Mar')
  expect(await month('2026-12')).toEqual(december)
  const april = await month('2027-04')
  expect(april.occurrences.find(o => o.label === meals)?.amount_cents).toBe(3000)
  expect(april.occurrences.find(o => o.label === salary)?.amount_cents).toBe(125000)
  expect(april.pockets.find(p => p.id === pocket)).toMatchObject({ target_cents: 0, balance_cents: 2000 })
  expect((await month('2027-05')).occurrences.some(o => o.label === meals)).toBe(false)
})

test('saving only the scope keeps a month independent until rule defaults are restored', async ({ page, request }) => {
  const label = 'monthly-income-' + Date.now()
  const plan: BudgetState = await (await request.get('/api/v1/budget')).json()
  plan.budget.rules.push({
    id: label, frequency: 'monthly', end_from: '2027-04', exceptions: [],
    revisions: [{ effective_from: '2026-12', amount_cents: 1700, label, category: 'Pay', bucket: 'income' }],
  })
  expect((await request.put('/api/v1/budget', { data: plan })).ok()).toBe(true)
  await page.goto('/budget?month=2027-01')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog')
  const scope = dialog.getByLabel('Applies to')
  const edit = button('Edit ' + label)
  const cell = page.getByLabel(label + ' (€)', { exact: true })
  const save = async () => {
    await button('Save').click()
    await expect(dialog).toHaveCount(0)
    await expect(edit).toBeEnabled()
  }
  await edit.click()
  await choose(scope, 'This month only')
  await save()
  await page.reload()
  await edit.click()
  await expect(scope).toHaveText('This month only')
  await dialog.getByLabel('Amount (€)').fill('917.00')
  await save()
  await expect(cell).toHaveValue('917,00')
  await button('February 2027').click()
  await expect(cell).toHaveValue('17,00')
  await button('January 2027').click()
  await cell.fill('17')
  await expect(page.getByRole('group', { name: 'Apply amount for ' + label }).getByRole('button', { name: 'This month only' })).toHaveAttribute('aria-pressed', 'true')
  await button('Save changes').click()
  await expect(cell).toHaveValue('17,00')
  await button('Previous month').click()
  await cell.fill('20')
  await button('Save changes').click()
  await expect(cell).toHaveValue('20,00')
  await button('Next month').click()
  await expect(cell).toHaveValue('17,00')
  await edit.click()
  await expect(scope).toHaveText('This month only')
  await choose(scope, 'Restore rule defaults')
  await save()
  await expect(cell).toHaveValue('20,00')
  await edit.click()
  await expect(scope).toHaveText('This month and future months')
})

test('pencil reopens on the saved recurring plan and can turn one exception into the new amount', async ({ page, request }) => {
  const label = 'monthly-fee-' + Date.now()
  const plan: BudgetState = await (await request.get('/api/v1/budget')).json()
  plan.budget.rules.push({
    id: label, frequency: 'monthly', end_from: '2027-04', exceptions: [],
    revisions: [{ effective_from: '2026-12', amount_cents: 1700, label, category: 'School', bucket: 'fixed', due: { day: 31, confidence: 'known' } }],
  })
  expect((await request.put('/api/v1/budget', { data: plan })).ok()).toBe(true)
  await page.goto('/budget?month=2027-01')
  const dialog = page.getByRole('dialog')
  const scope = dialog.getByLabel('Applies to')
  const amount = dialog.getByLabel('Amount (€)')
  const edit = page.getByRole('button', { name: 'Edit ' + label })
  const save = async () => {
    await dialog.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(edit).toBeEnabled()
  }
  await edit.click()
  await expect(scope).toHaveText('This month and future months')
  await expect(dialog.getByLabel('Starts in')).toHaveValue('2027-01')
  await amount.fill('917')
  await save()
  await edit.click()
  await expect(scope).toHaveText('This month and future months')
  await expect(amount).toHaveValue('917.00')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('button', { name: 'February 2027', exact: true }).click()
  await edit.click()
  await expect(amount).toHaveValue('917.00')
  await save()
  const unchanged: BudgetState = await (await request.get('/api/v1/budget')).json()
  expect(unchanged.budget.rules.find(r => r.id === label)?.revisions).toHaveLength(2)
  await edit.click()
  await amount.fill('35.50')
  await choose(scope, 'This month only')
  await expect(amount).toHaveValue('35.50')
  await save()
  await edit.click()
  await expect(scope).toHaveText('This month only')
  await choose(scope, 'This month and future months')
  await expect(amount).toHaveValue('35.50')
  await expect(dialog.getByLabel('Day', { exact: true })).toHaveValue('31')
  await save()
  await edit.click()
  await expect(scope).toHaveText('This month and future months')
  await expect(amount).toHaveValue('35.50')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('button', { name: 'March 2027', exact: true }).click()
  await expect(page.getByLabel(label + ' (€)')).toHaveValue('35,50')
  await expect(page.locator(`[data-occurrence-id="rule:${label}:2027-03"]`)).toContainText('31 Mar')
})

test('archive and restore a pocket from a selected month without losing activity or earlier allocations', async ({ page, request }) => {
  const id = 'school-' + Date.now()
  const name = 'School ' + id
  const state: BudgetState = await (await request.get('/api/v1/budget')).json()
  const month = async (value: string): Promise<BudgetMonth> => (await request.get('/api/v1/budget/months/' + value)).json()
  const baseline = await month('2041-12')
  const pockets = state.budget.pockets ??= []
  pockets.push({
    id, name, targets: [{ month: '2041-11', amount_cents: 5000 }, { month: '2042-01', amount_cents: 7000 }],
    overrides: [{ month: '2041-12', amount_cents: 3500 }],
    movements: [
      { id: 'in', date: '2041-11-11', amount_cents: 4000, note: 'Deposit' },
      { id: 'out', date: '2042-01-03', amount_cents: -4000, note: 'Supplies' },
    ],
  })
  expect((await request.put('/api/v1/budget', { data: state })).ok()).toBe(true)
  await page.goto('/budget?month=2041-12')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog')
  const archived = button('Manage archived ' + name)
  const amount = page.getByLabel(name + ' (€)')
  await expect(amount).toHaveValue('35,00')
  await button('Manage ' + name).click()
  await button('Remove').click()
  await expect(dialog).toContainText('Archive from December 2041')
  await expect(dialog.getByText(/Delete permanently/)).toHaveCount(0)
  await button('Archive pocket').click()
  await expect(dialog).toHaveCount(0)
  await page.getByText(/^Archived pockets/).click()
  await expect(archived).toBeVisible()
  await expect(amount).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Pockets', exact: true })).toContainText('40,00 € balance')
  expect((await month('2041-11')).pockets.find(p => p.id === id)?.target_cents).toBe(5000)
  expect((await month('2041-12')).unallocated_cents).toBe(baseline.unallocated_cents)
  await button('Next month').click()
  await page.getByText(/^Archived pockets/).click()
  await archived.click()
  await expect(dialog).toContainText('Restore from January 2042')
  await expect(dialog).toContainText('70,00')
  await expect(dialog).toContainText('even when its balance is zero')
  await expect(dialog.getByText(/Delete permanently/)).toHaveCount(0)
  await button('Movements').click()
  await expect(dialog).toContainText('Balance 0,00')
  await expect(dialog).toContainText('Supplies')
  await button('Restore').click()
  await button('Restore pocket').click()
  await expect(amount).toHaveValue('70,00')
  expect((await month('2041-12')).archived_pockets.find(p => p.id === id)?.balance_cents).toBe(4000)
  const saved: BudgetState = await (await request.get('/api/v1/budget')).json()
  expect(saved.budget.pockets?.find(p => p.id === id)).toEqual({
    ...pockets.find(p => p.id === id), archives: [{ from: '2041-12', until: '2042-01' }],
  })
})

test('permanently deleting an unused pocket requires confirmation and removes all its targets', async ({ page, request }) => {
  const id = 'unused-' + Date.now()
  const name = 'Trial ' + id
  const state: BudgetState = await (await request.get('/api/v1/budget')).json()
  const pockets = state.budget.pockets ??= []
  pockets.push({ id, name, targets: [{ month: '2042-01', amount_cents: 7000 }], overrides: [], movements: [] })
  expect((await request.put('/api/v1/budget', { data: state })).ok()).toBe(true)
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/budget?month=2042-02')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog')
  const manage = button('Manage ' + name)
  const remove = async () => {
    await manage.click()
    await button('Remove').click()
    await dialog.getByRole('button', { name: /Delete permanently/ }).click()
    await expect(button('Cancel')).toBeFocused()
    await expect(dialog).toContainText(name)
    await expect(dialog).toContainText('including past budgets')
    expect(await dialog.evaluate(el => el.scrollWidth)).toBeLessThanOrEqual(320)
  }
  await remove()
  await page.keyboard.press('Enter')
  await expect(dialog).toHaveCount(0)
  await page.reload()
  await remove()
  await button('Delete pocket').click()
  await page.getByRole('button', { name: 'Delete permanently', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(button('New pocket')).toBeVisible()
  await expect(manage).toHaveCount(0)
  await page.goto('/budget?month=2042-01')
  await expect(button('New pocket')).toBeVisible()
  await expect(manage).toHaveCount(0)
  const saved: BudgetState = await (await request.get('/api/v1/budget')).json()
  expect(saved.budget.pockets).toEqual(pockets.filter(p => p.id !== id))
})

test('plan shortcuts add monthly income and costs from the chosen month and reveal the new category row', async ({ page, request }) => {
  const key = Date.now()
  const state: BudgetState = await (await request.get('/api/v1/budget')).json()
  const category = 'Subscriptions ' + key
  const label = 'Netflix ' + key
  const income = 'Salary ' + key
  for (let i = 0; i < 11; i++) {
    state.budget.rules.push({
      id: 'plan-' + key + '-' + i, frequency: 'monthly', exceptions: [],
      revisions: [{ effective_from: '2027-01', label: 'Test ' + i, category: i ? 'Bills' : category, bucket: 'fixed', amount_cents: 500 }],
    })
  }
  expect((await request.put('/api/v1/budget', { data: state })).ok()).toBe(true)
  await page.goto('/budget?month=2027-01')
  const dialog = page.getByRole('dialog')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const save = async (name: string, amount: string) => {
    await dialog.getByLabel('Name', { exact: true }).fill(name)
    await dialog.getByLabel('Amount (€)').fill(amount)
    await button('Save').click()
    await expect(dialog).toHaveCount(0)
    await expect(button('Edit ' + name)).toBeVisible()
  }
  await expect(button('Edit Test 0')).toBeVisible()
  await button('Add expense to ' + category).click()
  await expect(dialog.getByLabel('Category', { exact: true })).toHaveValue(category)
  await expect(dialog.getByLabel('Payment kind')).toHaveText('Fixed expenses')
  await expect(dialog.getByLabel('Frequency')).toHaveText('Monthly')
  await expect(dialog.getByLabel('Starts in')).toHaveValue('2027-01')
  await dialog.getByLabel('Starts in').fill('2027-02')
  await save(label, '15.99')
  await expect(page).toHaveURL(/month=2027-02/)
  await button('Add income').click()
  await dialog.getByLabel('Category', { exact: true }).fill('Work')
  await save(income, '2200')
  await button('Add expense').click()
  await dialog.getByLabel('Category', { exact: true }).fill('New category')
  await choose(dialog.getByLabel('Payment kind'), 'Flexible plan')
  await save('Test cost ' + key, '7')
  for (const month of ['2027-01', '2027-02', '2027-03']) {
    const data: BudgetMonth = await (await request.get('/api/v1/budget/months/' + month)).json()
    const rows = data.occurrences.filter(row => row.label.endsWith(String(key)))
    if (month === '2027-01') expect(rows).toHaveLength(0)
    else expect(rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ label, category, amount_cents: 1599, bucket: 'fixed' }),
      expect.objectContaining({ label: income, amount_cents: 220000, bucket: 'income' }),
      expect.objectContaining({ label: 'Test cost ' + key, category: 'New category', bucket: 'flexible' }),
    ]))
  }
})

test('manage rules finds ended rules and confirms deletion across months, including from the editor', async ({ page, request }) => {
  const id = 'ended-' + Date.now()
  const label = 'N26 ' + id
  const read = async (): Promise<BudgetState> => (await request.get('/api/v1/budget')).json()
  const original = await read()
  const state = structuredClone(original)
  const terms = { label, category: 'Bank', bucket: 'fixed' as const, amount_cents: 500, effective_from: '2026-01' }
  state.budget.rules.push(
    { id, frequency: 'monthly', revisions: [terms], end_from: '2026-08', exceptions: [{ month: '2026-04', amount_cents: 1200 }] },
    { id: 'active-' + id, frequency: 'monthly', revisions: [{ ...terms, label: id, bucket: 'income' }], exceptions: [] },
  )
  expect((await request.put('/api/v1/budget', { data: state })).ok()).toBe(true)
  state.budget.rules.find(rule => rule.id === id)!.expense_id = id
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/budget?month=2027-01')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog')
  await button('Manage rules').click()
  await dialog.getByLabel('Search rules').fill(label)
  await expect(dialog).toContainText('Ended August 2026')
  await button('Delete ' + label).click()
  await expect(dialog).toContainText('all months')
  await expect(button('Cancel')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(dialog.getByLabel('Search rules')).toHaveValue(label)
  expect((await read()).budget).toEqual(state.budget)
  await button('Delete ' + label).click()
  await button('Delete permanently').click()
  await page.getByRole('button', { name: 'Confirm deletion', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect((await read()).budget.rules).toEqual(state.budget.rules.filter(r => r.id !== id))
  await button('Edit ' + id).click()
  await dialog.getByLabel('Amount (€)').fill('10')
  await button('Delete recurring rule').click()
  await expect(button('Cancel')).toBeFocused()
  await button('Cancel').click()
  await expect(dialog.getByLabel('Amount (€)')).toHaveValue('10')
  await button('Delete recurring rule').click()
  await button('Delete permanently').click()
  await page.getByRole('button', { name: 'Confirm deletion', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(button('New pocket')).toBeVisible()
  await expect(button('Edit ' + id)).toHaveCount(0)
  expect((await read()).budget).toEqual(original.budget)
})

test('cost categories can start empty, carry forward and accept the first cost in a later month', async ({ page, request }) => {
  const name = 'Streaming ' + Date.now()
  const item = 'Video ' + name
  const month = async (): Promise<BudgetMonth> => (await request.get('/api/v1/budget/months/2027-01')).json()
  const before = await month()
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const add = button('Add expense to ' + name)
  const dialog = page.getByRole('dialog')
  const create = button('Create category')
  const category = dialog.getByLabel('Category name')
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/budget?month=2027-01')
  await button('Add category').click()
  await expect(category).toBeFocused()
  await expect(dialog).toContainText('January 2027')
  await category.fill('   ')
  await expect(create).toBeDisabled()
  await category.fill(' ' + name + ' ')
  await category.press('Enter')
  await expect(add).toBeFocused()
  expect(await month()).toEqual(before)
  await page.reload()
  await expect(add).toBeVisible()
  await button('Add category').click()
  await category.fill(name.toLowerCase())
  await expect(dialog.getByRole('alert')).toContainText('already in Expenses')
  await expect(create).toBeDisabled()
  await button('Cancel').click()
  await button('Previous month').click()
  await expect(page).toHaveURL(/month=2026-12/)
  await expect(button('Add category')).toBeVisible()
  await expect(add).toHaveCount(0)
  await page.goto('/budget?month=2027-02')
  await add.click()
  await expect(dialog.getByLabel('Category', { exact: true })).toHaveValue(name)
  await expect(dialog.getByLabel('Payment kind')).toHaveText('Fixed expenses')
  await button('New category').click()
  await expect(dialog.getByLabel('New category', { exact: true })).toBeFocused()
  await button('Choose existing').click()
  await expect(dialog.getByLabel('Category', { exact: true })).toHaveValue(name)
  await dialog.getByLabel('Name', { exact: true }).fill(item)
  await dialog.getByLabel('Amount (€)').fill('7')
  await button('Save').click()
  await expect(button('Edit ' + item)).toBeVisible()
  await expect(add).toHaveCount(1)
  await button('Previous month').click()
  await categoryAction(page, name, 'Remove category')
  await button('Cancel').click()
  await categoryAction(page, name, 'Remove category')
  await button('Remove category').click()
  await page.getByRole('button', { name: 'Confirm removal', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(button('Add category')).toBeVisible()
  await expect(add).toHaveCount(0)
  expect(await month()).toEqual(before)
  await button('Next month').click()
  await expect(add).toBeVisible()
  const costs: BudgetMonth = await (await request.get('/api/v1/budget/months/2027-02')).json()
  expect(costs.occurrences).toContainEqual(expect.objectContaining({ label: item, category: name, amount_cents: 700 }))
})

test('new category is explicit while adding an item and available for reuse', async ({ page }) => {
  const name = 'Activity ' + Date.now()
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog')
  await page.goto('/budget?month=2027-01')
  await button('Add category').click()
  await dialog.getByLabel('Category name').fill('Example ' + name)
  await button('Create category').click()
  await expect(button('Add expense to Example ' + name)).toBeVisible()
  await button('Show all items').click()
  await button('Add expense').click()
  await dialog.getByLabel('Name', { exact: true }).fill(name)
  await dialog.getByLabel('Amount (€)').fill('120')
  await button('New category').click()
  await dialog.getByLabel('New category', { exact: true }).fill(name)
  await button('Save').click()
  await expect(button('Edit ' + name)).toBeVisible()
  await button('Add expense').click()
  await button('Show all categories').click()
  await page.getByRole('option', { name, exact: true }).click()
  await expect(dialog.getByLabel('Category', { exact: true })).toHaveValue(name)
})

test('category management works directly on income categories, recurring items and one-offs', async ({ page, request }) => {
  const name = 'Salary ' + Date.now()
  const renamed = 'Work ' + name
  const label = 'Job ' + name
  const bonus = 'Bonus ' + name
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog')
  const category = dialog.getByLabel('Category name')
  const itemName = dialog.getByLabel('Name', { exact: true })
  const month = async (value: string): Promise<BudgetMonth> => (await request.get('/api/v1/budget/months/' + value)).json()
  await page.goto('/budget?month=2051-01')
  await button('Add income category').click()
  await category.fill(name)
  await button('Create category').click()
  await expect(button('Add income to ' + name)).toBeFocused()
  await button('Next month').click()
  await expect(page).toHaveURL(/month=2051-02/)
  await categoryAction(page, name, 'Rename category', 'Income')
  await expect(category).toHaveValue(name)
  await category.fill(renamed)
  await button('Rename category').click()
  await button('Add income to ' + renamed).click()
  await expect(dialog.getByLabel('Category', { exact: true })).toHaveValue(renamed)
  await itemName.fill(label)
  await dialog.getByLabel('Amount (€)').fill('1000')
  await button('Save').click()
  await expect(button('Edit ' + label)).toBeVisible()
  await button('Add income to ' + renamed).click()
  await choose(dialog.getByLabel('Frequency'), 'One-off')
  await itemName.fill(bonus)
  await dialog.getByLabel('Amount (€)').fill('100')
  await button('Save').click()
  await button('Edit ' + bonus).click()
  await itemName.fill('New ' + bonus)
  await button('Save').click()
  await removeItem(page, 'New ' + bonus)
  await expect(dialog).toContainText('one-off')
  await button('Remove item').click()
  await page.getByRole('button', { name: 'Confirm removal', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(button('Edit New ' + bonus)).toHaveCount(0)
  await removeItem(page, renamed)
  await dialog.getByRole('radio', { name: /Skip this occurrence/ }).check()
  await button('Skip item').click()
  await page.getByRole('button', { name: 'Confirm skip', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(button('Add income to ' + renamed)).toBeVisible()
  expect((await month('2051-02')).occurrences.filter(row => row.label.endsWith(name))).toHaveLength(0)
  await button('Next month').click()
  await removeItem(page, renamed)
  await button('Delete recurring rule').click()
  await button('Cancel').click()
  await button('Delete recurring rule').click()
  await button('Delete permanently').click()
  await page.getByRole('button', { name: 'Confirm deletion', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await categoryAction(page, renamed, 'Remove category')
  await choose(dialog.getByLabel('Applies to'), 'All months, including past budgets')
  await button('Remove category').click()
  await page.getByRole('button', { name: 'Confirm removal', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await page.goto('/budget?month=2051-02')
  await expect(button('Add income')).toBeVisible()
  await expect(button('Add income to ' + renamed)).toHaveCount(0)
  await button('Previous month').click()
  await expect(button('Add income to ' + name)).toBeVisible()
  expect((await month('2051-03')).occurrences.filter(row => row.label.endsWith(name))).toHaveLength(0)
})

test('category management applies to the selected section and displayed months without changing amounts or dates', async ({ page, request }) => {
  const id = 'stream-' + Date.now()
  const name = 'Subscriptions ' + id
  const renamed = 'Streaming ' + id
  const destination = 'Services ' + id
  const state: BudgetState = await (await request.get('/api/v1/budget')).json()
  const terms = { label: id, category: name, bucket: 'fixed' as const, amount_cents: 500 }
  const first = { ...terms, effective_from: '2052-01' }
  state.budget.rules.push({
    id, frequency: 'monthly', revisions: [first, { ...first, effective_from: '2052-05', amount_cents: 650 }],
    exceptions: [
      { month: '2052-01', timing: { month: '2052-03' } },
      { month: '2052-03', timing: { month: '2052-01' } },
      { month: '2052-04', category: name, amount_cents: 99 },
      { month: '2052-06', skip: true },
    ],
  }, {
    id: 'income-' + id, frequency: 'monthly', revisions: [{ ...first, label: 'Income ' + id, bucket: 'income' }], exceptions: [],
  })
  state.budget.one_offs.push({ ...terms, id: 'fee-' + id, label: 'Fee ' + id, bucket: 'flexible', timing: { month: '2052-02' } })
  state.budget.cost_categories = [...state.budget.cost_categories ?? [], { name: destination, effective_from: '2052-01' }]
  expect((await request.put('/api/v1/budget', { data: state })).ok()).toBe(true)
  const months = ['2052-01', '2052-02', '2052-03', '2052-04', '2052-05', '2052-06']
  const read = () => Promise.all(months.map(async (m): Promise<BudgetMonth> => (await request.get('/api/v1/budget/months/' + m)).json()))
  const before = await read()
  async function check(category: string) {
    const expected = structuredClone(before)
    for (const month of expected.slice(1)) {
      for (const row of month.occurrences) {
        if (row.category === name && row.bucket !== 'income') row.category = category
      }
    }
    expect(await read()).toEqual(expected)
  }
  await page.goto('/budget?month=2052-02')
  const costs = page.getByRole('region', { name: 'Expenses', exact: true })
  const dialog = page.getByRole('dialog')
  const button = (name: string) => costs.getByRole('button', { name, exact: true })
  await categoryAction(page, name, 'Rename category', 'Expenses')
  await dialog.getByLabel('Category name').fill(destination.toUpperCase())
  await expect(dialog.getByRole('alert')).toContainText('already exists')
  await dialog.getByLabel('Category name').fill(renamed)
  await dialog.getByRole('button', { name: 'Rename category' }).click()
  await expect(button('Edit ' + id)).toBeVisible()
  await check(renamed)
  await categoryAction(page, renamed, 'Remove category', 'Expenses')
  await expect(dialog.getByLabel('Move items to', { exact: true })).toHaveValue('Uncategorized')
  await dialog.getByLabel('Move items to', { exact: true }).fill(destination)
  await dialog.getByRole('button', { name: 'Remove category' }).click()
  await page.getByRole('button', { name: 'Confirm removal', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(button('Edit ' + id)).toBeVisible()
  await expect(button('Add expense to ' + renamed)).toHaveCount(0)
  await check(destination)
  await categoryAction(page, destination, 'Remove category', 'Expenses')
  await choose(dialog.getByLabel('Applies to'), 'All months, including past budgets')
  await dialog.getByRole('button', { name: 'Remove category' }).click()
  await page.getByRole('button', { name: 'Confirm removal', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(button('Add expense to Uncategorized')).toBeVisible()
  await check('Uncategorized')
  const after: BudgetState = await (await request.get('/api/v1/budget')).json()
  expect(after.budget.cost_categories).not.toContainEqual(expect.objectContaining({ name: destination }))
})

test('category management keeps renamed and moved items through price changes and ends them from the chosen month', async ({ page, request }) => {
  const label = 'Video ' + Date.now()
  const renamed = 'Movies ' + label
  const category = 'Media ' + label
  const moved = 'Streaming ' + label
  const state: BudgetState = await (await request.get('/api/v1/budget')).json()
  const first = { label, category, bucket: 'fixed' as const, amount_cents: 500, effective_from: '2053-01' }
  state.budget.rules.push({
    id: 'video-' + Date.now(), frequency: 'monthly', exceptions: [],
    revisions: [first, { ...first, amount_cents: 800, effective_from: '2053-03' }],
  })
  expect((await request.put('/api/v1/budget', { data: state })).ok()).toBe(true)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog')
  await page.goto('/budget?month=2053-02')
  await expect(button('Add expense to ' + category)).toBeVisible()
  await button('Edit ' + label).click()
  await dialog.getByLabel('Name', { exact: true }).fill(renamed)
  await dialog.getByLabel('Category', { exact: true }).fill(moved)
  await button('Save').click()
  await expect(button('Edit ' + renamed)).toBeVisible()
  await expect(button('Add expense to ' + moved)).toBeVisible()
  await page.goto('/budget?month=2053-04')
  await removeItem(page, moved)
  await button('End rule').click()
  await page.getByRole('button', { name: 'Confirm end', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(button('Add expense')).toBeVisible()
  await expect(button('Edit ' + renamed)).toHaveCount(0)
  const read = async (m: string) => {
    const month: BudgetMonth = await (await request.get('/api/v1/budget/months/2053-' + m)).json()
    return month.occurrences.find(row => row.label.endsWith(label))
  }
  expect(await read('01')).toMatchObject({ label, category, amount_cents: 500 })
  expect(await read('02')).toMatchObject({ label: renamed, category: moved, amount_cents: 500 })
  expect(await read('03')).toMatchObject({ label: renamed, category: moved, amount_cents: 800 })
  expect(await read('04')).toBeUndefined()
  expect(await read('05')).toBeUndefined()
})
