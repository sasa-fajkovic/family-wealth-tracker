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
const inTurn = (...steps: Open[]): Open => async page => { for (const step of steps) await step(page) }
const menu = (name: string, action: string) => inTurn(button('More options for ' + name), page => page.getByRole('menuitem', { name: action }).click())

const pages: Record<string, View> = {
  home: ['/'],
  plan: ['/budget'],
  'plan-empty': ['/budget?month=2024-03'],
  'plan-ahead': ['/budget?month=2024-04'],
  'plan-income-only': ['/budget?month=2023-07'],
  pockets: ['/pockets'],
  'pockets-open': ['/pockets', click('[data-pocket=holiday] .pocket-open')],
  ledger: ['/ledger'],
  calendar: ['/calendar'],
  'calendar-expected': ['/calendar?month=2024-03'],
  income: ['/income'],
  wealth: ['/analytics'],
  balances: ['/monthly-update'],
  history: ['/data-points'],
  projections: ['/projections'],
  'asset-mix': ['/projections?view=mix'],
  'what-if': ['/projections?view=planning'],
  ...Object.fromEntries(['assets', 'debts', 'income', 'categories', 'people', 'account'].map((view): [string, View] => ['household-' + view, ['/admin?view=' + view]])),
}

const dialogs: Record<string, View> = {
  'add-income': ['/budget?add=income'],
  'edit-income': ['/budget?item=income:lantern'],
  'add-cost': ['/budget?add=cost'],
  'edit-cost': ['/budget?item=cost:studio-upkeep'],
  'add-pocket': ['/budget?add=pocket'],
  'edit-pocket': ['/budget?item=pocket:holiday'],
  'add-wealth': ['/budget?add=wealth'],
  'edit-wealth': ['/budget?item=wealth:aster-holdings'],
  move: ['/budget?add=move'],
  copy: ['/budget?copy=1'],
  'clear-month': ['/budget', menu('February 2024', 'Clear month')],
  'remove-income': ['/budget', menu('Lantern Works', 'Remove')],
  'quick-add': ['/', button('Quick add')],
  'choose-month': ['/budget', click('.months [aria-haspopup]')],
  asset: ['/admin?view=assets&add=1'],
  category: ['/admin?view=categories&add=1'],
  person: ['/admin?view=people&add=1'],
}

const withRepeats: Record<string, View> = {
  'plan-later': ['/budget', click('.later-list summary')],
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
  await form.getByRole('combobox', { name: 'Paid from' }).fill('Bills')
  await page.keyboard.press('Tab')
}

const { plan, calendar, 'calendar-expected': expected } = pages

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
  shoot({ plan, calendar, 'calendar-expected': expected }, { fullPage: true, language })
  shoot({ 'edit-cost': dialogs['edit-cost'] }, { language })
  shoot(repeating, { language, needsRepeats: true })
}

test.describe('signed out', () => {
  test.use({ storageState: { cookies: [], origins: [] } })
  shoot({ 'sign-in': ['/login'] })
})
