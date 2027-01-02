import { expect, test } from '@playwright/test'

test('page headings and the first card on Home stay aligned across navigation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const nav = page.getByRole('navigation', { name: 'Primary', exact: true })
  const title = page.locator('main h1')
  await page.goto('/admin?view=assets')
  for (const [width, height] of [[1440, 810], [1440, 900], [820, 1180], [480, 800], [390, 844]]) {
    await page.setViewportSize({ width, height })
    await expect(title).toHaveText('Assets & debts')
    await page.evaluate(() => document.fonts.ready)
    const start = await title.boundingBox()
    for (const [link, heading] of [['Budget', 'Budget'], ['Wealth', 'Wealth'], ['Home', 'Home'], ['Household', 'Assets & debts']]) {
      await (link === 'Household' ? page.locator('.house-nav') : nav).getByRole('link', { name: link, exact: true }).click()
      await expect(title).toHaveText(heading)
      if (width < 768 && link === 'Budget') continue
      if (link === 'Home') {
        expect((await page.locator('.family-panel').first().boundingBox())!.x, 'card at ' + width).toBeCloseTo(start!.x, 1)
        continue
      }
      const box = (await title.boundingBox())!
      expect(box.x, heading + ' at ' + width).toBeCloseTo(start!.x, 1)
      expect(box.y, heading + ' at ' + width).toBe(start!.y)
    }
  }
})

test('hover preserves the selected page text and icon in both themes', async ({ page }) => {
  await page.goto('/monthly-update?month=2027-01')
  const current = page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Wealth' })
  await expect(current).toHaveAttribute('aria-current', 'page')
  const colors = () => current.evaluate(async link => {
    await Promise.all(link.getAnimations().map(animation => animation.finished))
    const { color, backgroundColor } = getComputedStyle(link)
    return { color, backgroundColor, stroke: getComputedStyle(link.querySelector('svg')!).stroke }
  })
  for (const dark of [false, true]) {
    if (dark) await page.getByRole('button', { name: 'Switch to dark mode' }).click()
    await page.mouse.move(0, 0)
    const selected = await colors()
    expect(selected.color).not.toBe(selected.backgroundColor)
    expect(selected.stroke).toBe(selected.color)
    await current.hover()
    expect(await colors()).toEqual(selected)
  }
})

test('Quick add opens directly on its actions and leaves people in Household', async ({ page }) => {
  await page.goto('/?month=2027-01')
  await page.getByRole('button', { name: 'Quick add' }).focus()
  await page.keyboard.press('Control+k')
  const dialog = page.getByRole('dialog', { name: 'Quick add' })
  await expect(dialog.getByRole('button', { name: 'Income', exact: true })).toBeFocused()
  await expect(dialog.locator('input')).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: /person/i })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await page.goto('/admin?view=people')
  await expect(page.getByRole('button', { name: 'Add person', exact: true }).first()).toBeVisible()
})

for (const [start, name] of [['/budget?month=2031-01', 'the first page'], ['/?month=2031-01', 'the next page']]) {
  for (const key of [false, true]) {
    test(`Quick add ${key ? 'by keyboard' : 'by click'} waits for ${name} and stays open`, async ({ page }) => {
      let release = () => {}
      const gate = new Promise<void>(resolve => { release = resolve })
      const held = page.waitForRequest(/BudgetPage-.*\.js/)
      await page.route('**/assets/BudgetPage-*.js', async route => {
        await gate
        await route.continue()
      })
      await page.goto(start, { waitUntil: 'commit' })
      if (name === 'the next page') {
        await expect(page.locator('main h1')).toHaveText('Home')
        await page.locator('.house-nav').getByRole('link', { name: 'Budget', exact: true }).click()
      }
      await held
      const add = page.getByRole('button', { name: 'Quick add' })
      await add.waitFor()
      if (key) await page.keyboard.press('Control+k')
      else await add.click()
      const chooser = page.getByRole('dialog', { name: 'Quick add' })
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => setTimeout(done))))
      await expect(chooser).toHaveCount(0)
      release()
      await expect(page.locator('main h1')).toHaveText(['Budget'])
      await expect(chooser.getByRole('button', { name: 'Income', exact: true })).toBeFocused()
      await chooser.getByRole('button', { name: 'Cost', exact: true }).click()
      await expect(page.getByRole('dialog', { name: 'Add cost' })).toContainText('This only changes January 2031.')
    })
  }
}

test('Quick add opens although the page could not be loaded', async ({ page }) => {
  await page.route('**/assets/BudgetPage-*.js', route => route.abort())
  await page.goto('/budget?month=2031-01')
  await expect(page.getByRole('link', { name: 'Reload and try again' })).toBeVisible()
  await page.getByRole('button', { name: 'Quick add' }).click()
  await expect(page.getByRole('dialog', { name: 'Quick add' })).toBeVisible()
})

for (const updated of [true, false]) {
  test(updated ? 'an update opens Calendar in the selected month' : 'an interrupted Calendar download offers a manual retry', async ({ page }) => {
    const missing = { status: 200, contentType: 'text/html', body: '<!doctype html>' }
    let replaced = false
    await page.route('**/assets/PaymentCalendarPage-*.js', route => replaced ? route.continue() : route.fulfill(missing))
    await page.goto('/budget?month=2026-12')
    const tabs = page.getByRole('navigation', { name: 'Budget views' })
    await expect(tabs.getByRole('link', { name: 'Plan' })).toHaveAttribute('aria-current', 'page')
    const entry = await page.locator('script[type="module"][src]').evaluate((script: HTMLScriptElement) => script.src)
    await page.route(entry, async route => {
      if (updated && route.request().method() === 'HEAD') {
        replaced = true
        await route.fulfill(missing)
      } else await route.continue()
    })
    await tabs.getByRole('link', { name: 'Calendar' }).click()
    if (!updated) {
      const retry = page.getByRole('link', { name: 'Reload and try again' })
      await expect(retry).toHaveAttribute('href', '/calendar?month=2026-12')
      await expect(page).toHaveURL(/\/budget\?month=2026-12$/)
      replaced = true
      await retry.click()
    }
    await expect(page).toHaveURL(/\/calendar\?month=2026-12$/)
    await expect(tabs.getByRole('link', { name: 'Calendar' })).toHaveAttribute('aria-current', 'page')
    await expect(page.getByRole('button', { name: 'Budget month: December 2026' })).toBeVisible()
    await tabs.getByRole('link', { name: 'Plan' }).click()
    await expect(page).toHaveURL(/\/budget\?month=2026-12$/)
  })
}

for (const updated of [true, false]) {
  test(updated ? 'an update reloads a page that can no longer open its forms' : 'an interrupted form download offers a manual retry', async ({ page }) => {
    const missing = { status: 200, contentType: 'text/html', body: '<!doctype html>' }
    let replaced = false
    await page.route('**/assets/{BudgetActionDialog,CreateItemDialog}-*.js', route => replaced ? route.continue() : route.fulfill(missing))
    await page.goto('/budget?month=2026-12')
    const add = page.getByRole('button', { name: 'Quick add' })
    const entry = await page.locator('script[type="module"][src]').evaluate((script: HTMLScriptElement) => script.src)
    await page.route(entry, async route => {
      if (updated && route.request().method() === 'HEAD') {
        replaced = true
        await route.fulfill(missing)
      } else await route.continue()
    })
    const openForm = async (name: string) => {
      await add.click()
      await page.getByRole('dialog', { name: 'Quick add' }).getByRole('button', { name, exact: true }).click()
    }
    const reloaded = page.waitForEvent('load')
    await openForm('Cost')
    if (updated) await reloaded
    else {
      const retry = page.getByRole('link', { name: 'Reload and try again' })
      await expect(retry).toHaveAttribute('href', '/budget?month=2026-12')
      await openForm('Asset')
      await expect(retry).toBeVisible()
      await expect(page.getByRole('dialog')).toHaveCount(0)
      replaced = true
      await retry.click()
      await reloaded
    }
    await expect(page).toHaveURL(/\/budget\?month=2026-12$/)
    await openForm('Cost')
    await expect(page.getByRole('dialog', { name: 'Add cost' })).toBeVisible()
  })
}

for (const installed of [true, false]) {
  test(`the ${installed ? 'installed app uses the whole screen' : 'browser page keeps its margins'} and the bar above takes the page color`, async ({ page }) => {
    if (installed) await page.addInitScript(() => {
      const media = window.matchMedia.bind(window)
      window.matchMedia = query => query === '(display-mode: standalone)' ? { ...media(query), matches: true } : media(query)
    })
    await page.goto('/')
    await expect(page.locator('meta[name=viewport]')).toHaveAttribute('content', 'width=device-width, initial-scale=1.0' + (installed ? ', viewport-fit=cover' : ''))
    const bar = page.locator('meta[name=theme-color]')
    await expect(bar).toHaveAttribute('content', '#f5f6ef')
    await expect(page.locator('.house-nav')).toHaveCSS('background-color', 'rgb(245, 246, 239)')
    await page.getByRole('button', { name: 'Switch to dark mode' }).click()
    await expect(bar).toHaveAttribute('content', '#15161a')
    await expect(page.locator('.house-nav')).toHaveCSS('background-color', 'rgb(21, 22, 26)')
  })
}
