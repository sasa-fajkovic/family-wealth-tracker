import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { choose } from '../e2e/choose'
import { fixedDate, household } from './target.mjs'

type Open = (page: Page) => Promise<unknown>
type View = [path: string, open?: Open]

const click = (selector: string): Open => async page => {
  await page.locator(selector).first().waitFor()
  await page.locator(selector).evaluateAll(matches => matches.forEach(match => (match as HTMLElement).click()))
}
const button = (name: string | RegExp): Open => page => page.getByRole('button', { name }).first().click()
const type = (amounts: Record<string, string>): Open => async page => { for (const [name, value] of Object.entries(amounts)) await page.getByRole('textbox', { name: name + ' (€)', exact: true }).fill(value) }
const inTurn = (...steps: Open[]): Open => async page => { for (const step of steps) await step(page) }
const menu = (name: string, action: string) => inTurn(button('More options for ' + name), page => page.getByRole('menuitem', { name: action }).click())

const changed = inTurn(click('.plan-all'), type({ Rent: '1300', Groceries: '580,5', Holiday: '250' }))

const pages: Record<string, View> = {
  home: ['/'],
  plan: ['/budget'],
  'plan-open': ['/budget', click('.plan-all')],
  'plan-changed': ['/budget', changed],
  'plan-changes': ['/budget', inTurn(changed, click('.bar-changes'))],
  'plan-invalid': ['/budget', inTurn(changed, type({ Rent: '1,234' }))],
  'plan-empty': ['/budget?month=2024-03'],
  'plan-ahead': ['/budget?month=2024-04'],
  'plan-income-only': ['/budget?month=2023-07'],
  ...Object.fromEntries(['income', 'costs', 'pockets', 'wealth', 'moves'].map((card): [string, View] => ['full-' + card, ['/budget?card=' + card]])),
  'full-changed': ['/budget?card=costs', type({ Rent: '1300', Groceries: '580,5' })],
  'full-insights': ['/insights?card=costs'],
  'full-insights-person': ['/insights?card=costs', button('Person')],
  'full-overview': ['/analytics?card=own'],
  'full-projections': ['/projections?card=own'],
  pockets: ['/pockets'],
  'pockets-open': ['/pockets', click('[data-pocket=holiday] .pocket-open')],
  ledger: ['/ledger'],
  'ledger-costs': ['/ledger?show=costs'],
  calendar: ['/calendar'],
  'calendar-expected': ['/calendar?month=2024-03'],
  income: ['/income'],
  'insights-year': ['/insights?year=2023'],
  wealth: ['/analytics'],
  balances: ['/monthly-update'],
  'wealth-year': ['/analytics?year=2023'],
  'wealth-month': ['/analytics?year=2023', click('[data-month="2023-12"] .month-line')],
  ...Object.fromEntries(['aster-holdings', 'briar-studio', 'briar-loan', 'lantern'].map((item): [string, View] => ['item-' + item, ['/data-points?asset=' + item]])),
  cost: ['/costs?item=studio-upkeep'],
  projections: ['/projections'],
  'projections-open': ['/projections', click('.own-row')],
  ...Object.fromEntries(['assets', 'income', 'categories', 'people', 'account'].map((view): [string, View] => ['household-' + view, ['/admin?view=' + view]])),
}

const dialogs: Record<string, View> = {
  'add-income': ['/budget?add=income'],
  'edit-income': ['/budget?item=income:lantern'],
  'add-cost': ['/budget?add=cost'],
  'earlier-costs': ['/budget?month=2023-07&add=cost', async page => {
    await page.getByRole('combobox', { name: 'Name', exact: true }).fill('s')
    await page.getByRole('option').nth(1).hover()
  }],
  'edit-cost': ['/budget?item=cost:studio-upkeep'],
  'stop-cost': ['/budget?item=cost:studio-upkeep', click('.form-remove')],
  note: ['/budget', inTurn(click('.plan-all'), menu('Rent', 'Add note'))],
  'add-pocket': ['/budget?add=pocket'],
  'edit-pocket': ['/budget?item=pocket:holiday'],
  'add-wealth': ['/budget?add=wealth'],
  'edit-wealth': ['/budget?item=wealth:aster-holdings'],
  move: ['/budget?add=move'],
  'move-target': ['/budget?add=move', page => page.getByRole('combobox', { name: 'To', exact: true }).click()],
  'pay-from-pocket': ['/budget', menu('Willow Studio mortgage balance', 'Pay from pocket')],
  copy: ['/budget?copy=1'],
  'unsaved-changes': ['/budget', inTurn(changed, click('.wt-section-tabs a[href^="/calendar"]'))],
  'clear-month': ['/budget', button('Clear month')],
  'choose-month': ['/budget', click('[data-month-trigger]')],
  'remove-income': ['/budget', menu('Lantern Works', 'Remove')],
  'quick-add': ['/', button('Quick add')],
  'ledger-filter': ['/ledger?show=costs', async page => {
    const filter = page.locator('.ledger-filter')
    if (await filter.count()) await filter.click()
  }],
  asset: ['/admin?view=assets&add=1'],
  'edit-asset': ['/data-points?asset=aster-holdings', button('Edit')],
  'edit-debt': ['/data-points?asset=briar-loan', button('Edit')],
  'edit-balance': ['/data-points?asset=aster-holdings', click('[data-month="2024-01"] .month-line')],
  'add-value': ['/data-points?asset=aster-holdings', inTurn(button('Add value'), page => page.locator('#amount-form [type=month]').fill('2024-01'), page => page.locator('#item-amount').fill('9500'))],
  category: ['/admin?view=categories&add=1'],
  person: ['/admin?view=people&add=1'],
}

const withRepeats: Record<string, View> = {
  'cost-repeating': ['/costs?item=broadcast-fee'],
  'pockets-bills': ['/pockets', click('[data-pocket=bills] .pocket-open')],
}

const repeating: Record<string, View> = {
  'edit-repeating-cost': ['/budget?item=cost:broadcast-fee'],
  'edit-cost-from-pocket': ['/budget?item=cost:dishwasher'],
  'edit-repeating-income': ['/budget?item=income:lantern-bonus'],
  'stop-repeating': ['/budget?month=2024-04&item=cost:inspection', click('.form-remove')],
}

async function fillBill(page: Page) {
  const form = page.getByRole('dialog', { name: 'Add cost' })
  await form.getByLabel('Name', { exact: true }).fill('Garden club')
  await form.getByLabel('Amount (€)').fill('60')
  await choose(form.getByRole('combobox', { name: 'Repeats' }), 'Every 6 months')
  await choose(form.getByRole('combobox', { name: 'Paid from' }), 'Bills')
}

const { plan, 'plan-open': planOpen, 'plan-changed': planChanged, cost, calendar, 'calendar-expected': expected, 'wealth-year': wealthYear, 'item-briar-loan': loan, 'projections-open': projections } = pages

async function settleCharts(page: Page) {
  const { width, height } = page.viewportSize()!
  for (const size of [width + 1, width]) {
    await page.setViewportSize({ width: size, height })
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  }
}

async function show(page: Page, theme: string, [path, open]: View, language = 'en') {
  await page.clock.install({ time: new Date(fixedDate) })
  await page.addInitScript(([theme, language]) => {
    localStorage.setItem('wealthtrack-theme', theme)
    localStorage.setItem('willow-language', language)
    Math.random = () => .5
  }, [theme, language])
  await page.goto(path)
  await page.waitForLoadState('networkidle')
  await settleCharts(page)
  await open?.(page)
  await page.waitForLoadState('networkidle')
}

function shoot(views: Record<string, View>, options: { fullPage?: boolean; language?: string; needsRepeats?: boolean } = {}) {
  const { fullPage, language, needsRepeats } = options
  for (const [name, view] of Object.entries(views)) {
    const title = language ? `${name}-${language}` : name
    test(title, async ({ page }, { project }) => {
      test.skip(!!needsRepeats && !readFileSync(household + '/database.yaml', 'utf8').includes('"repeats"'), 'This household has no repeating items.')
      await show(page, project.metadata.theme, view, language)
      await expect(page).toHaveScreenshot(title + '.png', { fullPage })
    })
  }
}

shoot(pages, { fullPage: true })
shoot(withRepeats, { fullPage: true, needsRepeats: true })
shoot(dialogs)
shoot({ ...repeating, 'add-bill': ['/budget?add=cost', fillBill] }, { needsRepeats: true })
for (const language of ['de', 'hr']) {
  shoot({ plan, 'plan-open': planOpen, 'plan-changed': planChanged, cost, calendar, 'calendar-expected': expected, 'wealth-year': wealthYear, 'item-briar-loan': loan, 'projections-open': projections }, { fullPage: true, language })
  shoot({ 'edit-cost': dialogs['edit-cost'], 'stop-cost': dialogs['stop-cost'], 'unsaved-changes': dialogs['unsaved-changes'] }, { language })
  shoot(repeating, { language, needsRepeats: true })
}

test.describe('signed out', () => {
  test.use({ storageState: { cookies: [], origins: [] } })
  shoot({ 'sign-in': ['/login'] })
})
