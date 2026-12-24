import { expect, test } from './household-fixture'
import { i18n } from '../src/i18n'
import en from '../src/locales/en.json' with { type: 'json' }
import de from '../src/locales/de.json' with { type: 'json' }
import hr from '../src/locales/hr.json' with { type: 'json' }

test('translations preserve the English keys and placeholders', () => {
  const tokens = (s: string) => (s.match(/{\w+}/g) ?? []).sort().join()
  for (const messages of [de, hr]) {
    expect(Object.keys(messages).sort()).toEqual(Object.keys(en).sort())
    for (const key of Object.keys(en) as Array<keyof typeof en>) {
      const expected = tokens(en[key].split('|')[0])
      for (const form of messages[key].split('|')) {
        if (!form.trim() || tokens(form) !== expected) throw new Error(key)
      }
    }
  }
})

test('Croatian uses singular, few and other forms for counts', () => {
  const values = [0, 1, 2, 5, 12, 21, 24].map(count => i18n.global.t('keysCount', { count }, { locale: 'hr', plural: count }))
  expect(values).toEqual(['0 ključeva', '1 ključ', '2 ključa', '5 ključeva', '12 ključeva', '21 ključ', '24 ključa'])
})

test.describe('interface language', () => {
  test.use({ locale: 'de-DE' })

  test('uses the saved preference across pages independently of browser language', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', e => errors.push(e.message))
    page.on('console', e => { if (/Message compilation error|intlify/.test(e.text())) errors.push(e.text()) })
    for (const [language, messages] of [['en', en], ['de', de], ['hr', hr]] as const) {
      await page.goto('/admin?view=account')
      const select = page.locator('.house-preferences select')
      if (language !== 'en') {
        await Promise.all([page.waitForEvent('load'), select.selectOption(language)])
      }
      await expect(select).toHaveValue(language)
      await expect(page.locator('html')).toHaveAttribute('lang', language)
      await page.goto('/admin?view=categories')
      await page.getByRole('button', { name: messages.addCategoryLabel, exact: true }).click()
      await expect(page.getByRole('dialog')).toHaveAccessibleName(messages.addCategoryLabel)
      for (const name of [messages.assets, messages.debts, messages.income, messages.costs]) {
        await expect(page.getByRole('radio', { name, exact: true })).toHaveCount(1)
      }
      await page.goto('/calendar?month=2026-12')
      await expect(page.getByRole('link', { name: messages.calendar, exact: true }).first()).toBeVisible()
      await page.goto('/analytics?month=2026-12')
      await expect(page.locator('.wealth-title h1')).toHaveText(messages.wealth)
      await expect(page.locator('.wt-section-tabs [aria-current="page"]')).toHaveText(messages.overview)
    }
    expect(errors).toEqual([])
  })
})

test('server messages and the key help follow the language', async ({ page, request }) => {
  const create = async (path: string, data: object) => {
    const response = await request.post('/api/v1/' + path, { data })
    await expect(response).toBeOK()
    return response.json()
  }
  const alex = await create('persons', { name: 'Alex' })
  const item = async (type: string, name: string) => {
    const group = await create('categories', { name: name + ' group', type, color: '#0b8f8f', projected_yearly_growth: 0 })
    return create('assets', { name, category_id: group.id, person_id: alex.id, projected_yearly_growth: null })
  }
  await create('categories', { name: 'Groceries', type: 'expense', color: '#0b8f8f', projected_yearly_growth: 0 })
  const loan = await item('liability', 'Violin loan')
  const account = await item('asset', 'Harbour account')
  await create('data-points/batch', { items: [
    { asset_id: loan.id, year_month: '2026-03', value: 0 }, { asset_id: loan.id, year_month: '2026-05', value: -50 }] })
  await page.addInitScript(() => localStorage.setItem('willow-language', 'de'))

  await page.goto('/admin?view=account')
  await page.getByRole('button', { name: de.changePassword }).click()
  await page.getByLabel(de.currentPassword).fill('abcd')
  await page.getByLabel(de.newPassword, { exact: true }).fill('abc')
  await page.getByLabel(de.repeatNewPassword).fill('abc')
  await page.getByRole('button', { name: de.savePassword }).click()
  await expect(page.getByRole('alert')).toHaveText(de.errorShortPassword)
  await page.getByRole('button', { name: de.manageKeys }).click()
  await page.getByText(de.howKeysAndPermissionsWork).click()
  await expect(page.getByText(de.readOnlyKeysCanOnlyRead)).toBeVisible()
  for (const [file, text] of [['Hello', de.errorBackupFile], ['{}', de.errorBackupVersion]]) {
    await page.getByLabel(de.chooseHouseholdBackup).setInputFiles({ name: 'household.json', mimeType: 'application/json', buffer: Buffer.from(file) })
    const preview = page.getByRole('dialog', { name: de.reviewBackup })
    await expect(preview.getByText(text)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(preview).toHaveCount(0)
  }

  await page.goto('/data-points?asset=' + loan.id)
  await page.getByRole('button', { name: de.edit, exact: true }).click()
  await page.getByRole('checkbox', { name: de.closed, exact: true }).check()
  await page.getByLabel(de.closingMonth).fill('2026-03')
  await page.getByRole('button', { name: de.save, exact: true }).click()
  await expect(page.getByRole('dialog')).toContainText(de.errorAmountAfterClosing.replace('{month1}', 'März 2026'))

  await page.goto('/budget?add=cost')
  await expect(page.getByRole('button', { name: de.showAllCategories })).toBeVisible()

  await page.goto('/data-points?asset=' + account.id)
  await page.getByRole('button', { name: de.addValue }).click()
  await page.getByLabel(de.amountLabel).fill('900')
  const monthly = await page.context().newPage()
  await monthly.addInitScript(() => localStorage.setItem('willow-language', 'de'))
  await monthly.goto('/monthly-update')
  await monthly.getByRole('textbox', { name: 'Harbour account' }).fill('900')
  await expect(await request.put('/api/v1/assets/' + account.id, { data: {
    name: account.name, category_id: loan.category_id, person_id: alex.id, projected_yearly_growth: null } })).toBeOK()
  await page.getByRole('dialog').getByRole('button', { name: de.save, exact: true }).click()
  await expect(page.getByRole('dialog').getByRole('alert')).toHaveText(de.errorNegativeDebt)
  await monthly.getByRole('button', { name: de.saveAll }).click()
  await expect(monthly.getByRole('article').getByRole('alert')).toHaveText(de.errorNegativeDebt)
})

test('wealth tabs stay in place when switching pages', async ({ page }) => {
  for (const width of [1366, 820, 390, 320]) {
    await page.setViewportSize({ width, height: 800 })
    if (width === 320) await page.addInitScript(() => localStorage.setItem('willow-language', 'de'))
    await page.goto('/analytics?month=2026-12')
    const tabs = page.locator('.wt-section-tabs a')
    await expect(tabs).toHaveCount(4)
    await page.evaluate(() => document.fonts.ready)
    const strip = page.locator('.wt-section-tabs')
    const positions = () => strip.evaluate(nav => [nav, ...nav.scrollWidth > nav.clientWidth ? [] : nav.children].flatMap(box => {
      const { x, y, width } = box.getBoundingClientRect()
      return [x, y, width]
    }))
    const title = await page.locator('main h1').boundingBox()
    const nav = await strip.boundingBox()
    if (!title || !nav) throw new Error('Missing Wealth header')
    if (width >= 960) {
      expect(nav.x).toBeGreaterThan(title.x + title.width)
      expect(nav.x - title.x - title.width).toBeLessThanOrEqual(20)
    } else {
      expect(nav.x).toBeCloseTo(title.x, 0)
    }
    const initial = await positions()
    for (const index of [1, 2, 3, 0]) {
      await tabs.nth(index).click()
      await expect(tabs.nth(index)).toHaveAttribute('aria-current', 'page')
      await expect(tabs.nth(index)).toBeInViewport({ ratio: 1 })
      const moved = (await positions()).map((value, at) => Math.abs(value - initial[at]))
      expect(Math.max(...moved), String(width)).toBeLessThan(1)
    }
  }
})

test('member cards open the private editor and retain account identifiers', async ({ request, page }) => {
  const result = await request.post('/api/v1/persons', { data: { name: 'Test member' } })
  await expect(result).toBeOK()
  const { id } = await result.json()
  await page.goto('/admin?view=people')
  const card = page.locator('.person-card').filter({ hasText: 'Test member' })
  const dialog = page.getByRole('dialog')
  for (const target of ['h2', '.member-list', '.member-face']) {
    await card.locator(target).click()
    await expect(dialog).toHaveAccessibleName('Edit person')
    await expect(dialog.getByRole('button', { name: 'Add account' })).toBeVisible()
    if (target !== '.member-face') await dialog.getByRole('button', { name: 'Cancel' }).click()
  }
  const numbers = ['DE89 3704 0044 0532 0130 00', '00-TR-1', '000123']
  for (const [i, kind] of ['iban', 'trading', 'depot'].entries()) {
    await dialog.getByRole('button', { name: 'Add account' }).click()
    await dialog.getByLabel('Account type').nth(i).selectOption(kind)
    await dialog.getByLabel('Account number').nth(i).fill(numbers[i])
  }
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  await page.reload()
  await card.locator('h2').click()
  for (const [i, number] of numbers.entries()) await expect(dialog.getByLabel('Account number').nth(i)).toHaveValue(number.replaceAll(' ', ''))
  expect(await (await request.get('/api/v1/persons')).text()).not.toContain('accounts')
  const detail = await request.get('/api/v1/persons/' + id)
  expect(detail.headers()['cache-control']).toContain('no-store')
  expect((await detail.json()).accounts).toHaveLength(3)
})
