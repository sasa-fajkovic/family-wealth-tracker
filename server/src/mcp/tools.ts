import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/server'
import type { ApiKeyGroup } from '../auth/credentials.js'
import { monthTotals } from '../calc/budget.js'
import { readBudget } from '../calc/budgetData.js'
import { currentMonth } from '../calc/utils.js'
import { movementInput, type Budget } from '../models/budget.js'
import { balanceValue, categoryTypeSchema, colorSchema, growthSchema, idSchema, monthSchema, revisionSchema } from '../models/fields.js'
import type { Asset, Category, Database, DataPoint, Person } from '../models/index.js'
import { changeSchema, type Source } from '../models/review.js'
import { monthCopy, monthEdit, pocketInput, pocketPatch } from '../routes/budget.js'
import { summarize } from '../routes/summary.js'
import { isActiveInMonth } from '../shared/household.js'
import { scenarioRates } from '../shared/scenarios.js'
import { readBalances } from '../storage/balances.js'
import { readDb } from '../storage/index.js'
import { ApiCallError, callApi, query } from './call.js'
import { balanceChecklist, describeCategory, listAssets, listBalances } from './data.js'

type Json = Record<string, unknown>
type ToolResult = { content: { type: 'text'; text: string }[]; structuredContent?: Json; isError?: boolean }
export type RateLimiter = (key: string) => number

export class ToolError extends Error {}

const month = monthSchema.describe('Month as YYYY-MM')
const id = idSchema
const pointId = z.string().min(1).describe('Balance id from list_balances, get_balance_checklist or record_balances')
const revision = revisionSchema
const categoryType = categoryTypeSchema
const growth = growthSchema.describe('Yearly growth as a decimal, e.g. 0.05 for 5%')
const color = colorSchema.describe('Hex color for charts, e.g. #6366f1')
const noInput = z.object({})
const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
const CREATE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
const CHANGE = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false }
const UPSERT = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false }
const DELETE = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false }
const DEFAULT_COLORS: Record<Category['type'], string> = { expense: '#7583df', asset: '#6366f1', liability: '#ef4444', 'cash-inflow': '#22c55e' }
const MISSING_BALANCE = 'Balance not found. Find its id with list_balances.'
const STALE_BUDGET = 'The budget changed since you read it. Call get_budget_month again and reapply the change.'

const GUIDE = [
  'WealthTrack holds one household\'s balances, monthly budget and reviewed actual spending.',
  'Months are YYYY-MM and "current month" is the server\'s month. Person, category and asset ids are lowercase slugs derived from names; they never change, even after a rename. Balance ids are opaque.',
  'Balances are EUR decimals recorded per asset and month. Liabilities are zero or negative. An asset or liability balance carries forward until the next recorded month; an income (cash-inflow) month without a record counts as no income, not as a carried value. Recorded income is also the income of that month\'s budget.',
  'Budget and review amounts are integer euro cents.',
  'Start with get_overview.',
]

type WriteGroup = Exclude<ApiKeyGroup, 'read'>

const AREAS: Record<WriteGroup, string> = {
  balances: 'balances',
  setup: 'people, categories and assets',
  budget: 'the budget',
  review: 'the month review',
}

const REVISIONED: [string, WriteGroup][] = [['copy_budget_month', 'budget'], ['clear_budget_month', 'budget'], ['edit_review', 'review']]

function list(items: string[]): string {
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`
}

export function instructions(groups: readonly ApiKeyGroup[]): string {
  const writable = (Object.keys(AREAS) as WriteGroup[]).filter(group => groups.includes(group))
  if (!writable.length) return [...GUIDE, 'This connection is read-only: no tool here changes data. To make changes, the owner has to connect again and allow them, or give you an API key that can.'].join('\n')
  const lines: string[] = []
  const missing = (Object.keys(AREAS) as WriteGroup[]).filter(group => !groups.includes(group))
  if (missing.length) {
    lines.push(`This connection can change ${list(writable.map(group => AREAS[group]))} only. Ask the owner for more access to change ${list(missing.map(group => AREAS[group]))}.`)
  }
  if (groups.includes('balances')) lines.push('To update balances, call get_balance_checklist for the month, then record_balances.')
  const revisioned = REVISIONED.filter(([, group]) => groups.includes(group)).map(([name]) => name)
  if (revisioned.length === 1) lines.push(`${revisioned[0]} needs the revision from the matching get tool. If it reports that the data changed, read it again and reapply the change.`)
  if (revisioned.length > 1) lines.push(`${list(revisioned)} need the revision from the matching get tool. If one reports that the data changed, read it again and reapply the change.`)
  return [...GUIDE, ...lines].join('\n')
}

function result(data: Json): ToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data }
}

function failure(message: string): ToolResult {
  return { content: [{ type: 'text', text: message }], isError: true }
}

function strip(record: Json, keys: string[]): Json {
  return Object.fromEntries(Object.entries(record).filter(([key]) => !keys.includes(key)))
}

function stripColors(rows: unknown): unknown {
  return Array.isArray(rows) ? rows.map(row => strip(row as Json, ['color', 'asset_icon_color'])) : rows
}

function usedBy({ data_point_count }: Json) {
  return data_point_count ? `The asset has ${data_point_count} recorded balance(s)` : 'The income source has a repeating amount'
}

function defined<T extends Json>(record: T): Partial<T> {
  return Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined)) as Partial<T>
}

async function onConflict<T>(call: Promise<T>, hint: (body: Json) => string | undefined): Promise<T> {
  try {
    return await call
  } catch (error) {
    if (error instanceof ApiCallError && error.status === 409 && error.body && typeof error.body === 'object') {
      const message = hint(error.body as Json)
      if (message) throw new ToolError(message)
    }
    throw error
  }
}

async function onMissingBalance<T>(balanceId: string, request: (path: string) => Promise<T>): Promise<T> {
  if (balanceId === '.' || balanceId === '..') throw new ToolError(MISSING_BALANCE)
  try {
    return await request(`/api/v1/data-points/${encodeURIComponent(balanceId)}`)
  } catch (error) {
    if (error instanceof ApiCallError && error.status === 404) {
      throw new ToolError(MISSING_BALANCE)
    }
    throw error
  }
}

function closingConflicts(db: Database, items: { asset_id: string; month: string; value: number }[]) {
  return items.flatMap(item => {
    const asset = db.assets.find(row => row.id === item.asset_id)
    if (!asset?.closed_at || item.value === 0 || item.month < asset.closed_at) return []
    const income = db.categories.find(category => category.id === asset.category_id)?.type === 'cash-inflow'
    if (item.month === asset.closed_at && income) return []
    const error = item.month === asset.closed_at
      ? `The closing month ${asset.closed_at} must stay zero while the item is closed`
      : `Nonzero balance after closing month ${asset.closed_at}; reopen the item first`
    return [{ asset_id: item.asset_id, month: item.month, error }]
  })
}

function withNotes(asset: Asset) {
  return { ...asset, notes: asset.notes ?? null }
}

function source(row: Source) {
  return {
    id: row.id, account_id: row.account_id, owner_id: row.owner_id, provider: row.provider, date: row.date,
    amount_cents: row.amount_cents, currency: row.currency, label: row.label, counterparty: row.counterparty, reference: row.reference,
    activity: row.activity, issue: row.issue, decision: row.decision, matches: row.matches,
  }
}

type Handler<S extends z.ZodObject> = (args: z.infer<S>) => Promise<ToolResult>
type Config<S extends z.ZodObject> = { title: string; description: string; inputSchema: S; annotations: Record<string, boolean> }

export interface ToolContext {
  groups: readonly ApiKeyGroup[]
  keyId: string
  limit: RateLimiter
}

function registrar(server: McpServer, context: ToolContext) {
  return (group: ApiKeyGroup) => <S extends z.ZodObject>(name: string, config: Config<S>, handler: Handler<S>) => {
    if (!context.groups.includes(group)) return
    const callback = async (args: z.infer<S>): Promise<ToolResult> => {
      const wait = context.limit(context.keyId)
      if (wait > 0) return failure(`Rate limit exceeded. Retry in ${Math.ceil(wait / 1000)} seconds.`)
      try {
        return await handler(args)
      } catch (error) {
        if (error instanceof ApiCallError || error instanceof ToolError || error instanceof RangeError) return failure(error.message)
        console.error(`MCP tool ${name} failed: ${(error as Error).stack ?? error}`)
        return failure('Internal server error')
      }
    }
    server.registerTool(name, config, callback as never)
  }
}

type Tool = ReturnType<ReturnType<typeof registrar>>
type Has = (name: ApiKeyGroup) => boolean

function registerReadTools(tool: Tool, has: Has) {
  tool('get_overview', {
    title: 'Household overview',
    description: 'People, categories, asset counts, current net worth with its change since last month (null when last month has no balance) and since period_start_month (the first recorded month in the last 12), this month\'s balance coverage and budget totals. Net worth counts the money in budget pockets, as one category. Call this first.',
    inputSchema: noInput,
    annotations: READ,
  }, async () => {
    const { db, dataPoints } = await readBalances()
    const now = currentMonth()
    const summary = summarize(db, dataPoints, { range: '1y' })
    const closed = db.assets.filter(asset => !isActiveInMonth(asset, now)).length
    return result({
      current_month: now,
      persons: db.persons.map(person => ({ id: person.id, name: person.name })),
      categories: db.categories.map(describeCategory),
      assets: { open: db.assets.length - closed, closed, total: db.assets.length },
      balance_records: dataPoints.length,
      net_worth: {
        currency: 'EUR',
        total: summary.current_total,
        gross_assets: summary.gross_assets,
        liabilities: summary.total_liabilities,
        change_vs_previous_month: summary.monthly_delta_abs,
        period_start_month: summary.period_start_month,
        change_over_period: summary.period_delta_available ? summary.period_delta_abs : null,
        change_over_period_pct: summary.period_delta_pct_available ? summary.period_delta_pct : null,
      },
      this_month_balances: {
        recorded: summary.monthly_coverage.observed,
        carried: summary.monthly_coverage.carried,
        missing: summary.monthly_coverage.missing,
        total: summary.monthly_coverage.total,
      },
      this_month_budget_cents: monthTotals(readBudget(db, dataPoints), now),
    })
  })

  tool('list_assets', {
    title: 'List assets',
    description: 'Assets, liabilities and income sources with owner, category, effective growth and inclusion settings, the latest balance recorded up to the current month and the next planned balance.',
    inputSchema: z.object({
      person_id: id.optional(),
      category_id: id.optional(),
      category_type: categoryType.optional(),
      include_closed: z.boolean().default(false).describe('Include archived income sources and items closed before the current month'),
    }),
    annotations: READ,
  }, async filter => {
    const { db, dataPoints } = await readBalances()
    const now = currentMonth()
    return result({ current_month: now, assets: listAssets(db, dataPoints, now, filter) })
  })

  tool('get_balance_checklist', {
    title: 'Balance checklist for a month',
    description: `Every asset and liability that is open and shown in the month, from the month of its first balance (one without any balance is in every month), with its recorded balance or the balance carried from an earlier month, and status recorded, carried or missing. Income is part of the budget month.${has('balances') ? ' Use before record_balances.' : ''}`,
    inputSchema: z.object({
      month: month.optional().describe('Defaults to the current month'),
      person_id: id.optional(),
      category_type: z.enum(['asset', 'liability']).optional(),
    }),
    annotations: READ,
  }, async ({ month: selected, ...filter }) => {
    const { db, dataPoints } = await readBalances()
    return result(balanceChecklist(db, dataPoints, selected ?? currentMonth(), filter))
  })

  tool('list_balances', {
    title: 'List recorded balances',
    description: 'Recorded balances with their ids, filtered by asset, owner, category and month range. Newest month first by default; page with offset.',
    inputSchema: z.object({
      asset_id: id.optional(),
      person_id: id.optional(),
      category_id: id.optional(),
      from: month.optional().describe('First month, inclusive'),
      to: month.optional().describe('Last month, inclusive'),
      sort: z.enum(['year_month', 'value', 'updated_at']).default('year_month'),
      order: z.enum(['asc', 'desc']).default('desc'),
      limit: z.int().min(1).max(200).default(100),
      offset: z.int().min(0).default(0),
    }),
    annotations: READ,
  }, async filter => {
    const { db, dataPoints } = await readBalances()
    return result(listBalances(db, dataPoints, filter))
  })

  tool('get_financial_history', {
    title: 'Net worth or income history',
    description: 'Monthly totals over a period. view "wealth" covers assets and liabilities included in net worth and the money in budget pockets (category "budget:pockets"; with person_id only the pockets of this person), with the current total and its change since last month (null when last month has no balance or is before the range, as in January with ytd) and since period_start_month. view "income" sums income sources per month, with period_total for the whole range. detail adds per-category or per-asset series.',
    inputSchema: z.object({
      range: z.enum(['ytd', '6m', '1y', '2y', '3y', '5y', '10y', 'max']).default('1y'),
      person_id: id.optional(),
      view: z.enum(['wealth', 'income']).default('wealth'),
      include_planned: z.boolean().default(false).describe('Extend the series to the last planned future balance'),
      detail: z.enum(['totals', 'categories', 'assets']).default('totals'),
    }),
    annotations: READ,
  }, async ({ range, person_id, view, include_planned, detail }) => {
    const { db, dataPoints } = await readBalances()
    const summary = summarize(db, dataPoints, { range, person: person_id, tracking: view === 'income', planned: include_planned })
    const out: Json = {
      view,
      current_month: summary.current_month,
      period_start_month: summary.period_start_month,
      months: summary.months,
      totals: summary.totals,
      ...(view === 'income' ? { period_total: summary.current_total } : {
        current_total: summary.current_total,
        gross_assets: summary.gross_assets,
        total_liabilities: summary.total_liabilities,
        change_vs_previous_month: summary.monthly_delta_abs,
        change_over_period: summary.period_delta_available ? summary.period_delta_abs : null,
        change_over_period_pct: summary.period_delta_pct_available ? summary.period_delta_pct : null,
      }),
      coverage: summary.coverage,
    }
    if (detail !== 'totals') {
      out.categories = stripColors(summary.series)
      out.category_breakdown = stripColors(summary.category_breakdown)
    }
    if (detail === 'assets') {
      out.assets = summary.asset_series.map(row => ({
        asset_id: row.asset_id, asset_name: row.asset_name, category_id: row.category_id, person_id: row.person_id,
        closed_at: row.closed_at, values: row.values, observation_status: row.observation_status,
      }))
      out.asset_breakdown = stripColors(summary.asset_breakdown)
    }
    return result(out)
  })

  tool('get_projection', {
    title: 'Net worth projection',
    description: `Compound-growth projection of net worth from the latest balances, using planned future balances where recorded; a debt with an expected end falls in a straight line to zero in that month. Scenarios scale every growth rate: conservative ${scenarioRates.conservative}x, base ${scenarioRates.base}x, aggressive ${scenarioRates.aggressive}x. baseline is this month's net worth with each balance carried forward from its last recorded month. A null value means no forecast is available for that month.`,
    inputSchema: z.object({
      years: z.int().min(1).max(30).default(10),
      scenario: z.enum(['conservative', 'base', 'aggressive']).default('base'),
      granularity: z.enum(['year', 'month']).default('year').describe('year returns every twelfth month and the final month'),
    }),
    annotations: READ,
  }, async ({ years, scenario, granularity }) => {
    const data = await callApi<{ historical: Json; projection: Json }>('GET', `/api/v1/projections${query({ years, scenario })}`)
    const projection = data.projection
    const months = projection.months as string[]
    const keep = months.map((_, index) => granularity === 'month' || (index + 1) % 12 === 0 || index === months.length - 1)
    const pick = <T>(values: T[]) => values.filter((_, index) => keep[index])
    const history = data.historical as { months: string[]; totals: number[]; asset_series: { observation_status: string[] }[] }
    const last = history.months.length - 1
    const lastRecorded = history.months.filter((_, index) => history.asset_series.some(series => series.observation_status[index] === 'observed')).at(-1)
    const known = (values: number[], available: boolean[]) => pick(values.map((value, index) => available[index] ? value : null))
    return result({
      scenario,
      as_of: projection.asOf,
      method: projection.method,
      baseline: last >= 0 && lastRecorded ? { month: history.months[last], total: history.totals[last], last_recorded_month: lastRecorded } : null,
      months: pick(months),
      totals: known(projection.totals as number[], projection.available as boolean[]),
      categories: (projection.series as Json[]).map(series => ({
        category_id: series.category_id,
        category_name: series.category_name,
        values: known(series.values as number[], series.available as boolean[]),
      })),
    })
  })

  tool('get_budget_month', {
    title: 'Budget for a month',
    description: `One month of the budget in cents with its revision: income, costs, pocket lines, wealth lines (money to invest or to pay off debts), pocket balances, totals and the ledger. totals.left_cents is income without a purpose yet and should be 0; kept_cents is income minus spending. previous_cents is the same line in the last filled month, for a wealth line with what pockets paid then. When filled is false the month has no planned lines yet and copy_from names the month to start from; expected then holds the income, costs and wealth lines a copy would bring. open_costs lists the other costs that began by this month and were not stopped or removed, with amount_cents 0: repeating ones that are not due, just once ones of earlier months and monthly ones that are missing in between. They are in no total. open_debts lists the debts that are open in this month and have no wealth line in it, with amount_cents 0. closed lists the costs that were stopped from this month on, and the income sources and assets with this month as their closing month and no amount in it, with amount_cents 0. They are in no total and gone from the next month on. closed on an income or wealth row with an amount marks the closing month too, and a pocket has it in closed_at. paid on a wealth line lists what pockets paid for that item in this month, on top of its amount_cents, which is planned from income and the only part that counts in totals.wealth_cents. paid_items lists the other items that only pockets paid for. skipped lists the costs left out of this month only; they are in no total, and the next month has them again. every is the number of months between two payments (absent: every month, 0: just once), monthly_income lists the income sources that every copy brings along, later lists the repeating items that are due in another month, with change_in as the month to edit them in, and a cost with pocket_id is paid from that pocket and counts in from_pockets_cents instead of costs_cents. ended marks a cost that no longer repeats, continued marks a cost or income that a later filled month has too, and earlier names an earlier month that is not filled yet and follows a change of the repeat. next_change on a monthly cost names the later month from which it has another amount_cents, or null when it ends there. person_id and owner on a cost or a pocket name the person it belongs to; without them the whole household shares it. payment on a cost is direct-debit or manual, a payment the household starts itself; without it nothing is known or it is neither. note is the free note of a line in this month only. short on a pocket names the first month its bills would take it below zero and the amount that, added once by then, covers the next 24 months. A pocket with pays_bills is for recurring costs: in months with auto: true the app fills its line, and expected_cents is the amount it will get while the month is not filled. Income amounts are the recorded balances of income sources in that month. Wealth lines and money moves never change a recorded balance.${has('budget') ? ' Change lines with update_budget_month.' : ''}`,
    inputSchema: z.object({ month: month.optional().describe('Defaults to the current month') }),
    annotations: READ,
  }, async ({ month: selected }) => result(await callApi<Json>('GET', `/api/v1/budget/months/${selected ?? currentMonth()}`)))

  tool('get_budget_plan', {
    title: 'Whole budget',
    description: 'Every filled month with its cost, pocket and wealth lines, the pockets and all money moves with their ids, and the revision. Limit the months and moves with from and to. The same cost id in two months is the same cost. repeats holds the costs and income that are not due every month, and changes the new amounts of monthly costs from a later month on, null for an end or for a cost that was removed from that month on. Income amounts are in get_budget_month.',
    inputSchema: z.object({
      from: month.optional().describe('First month, inclusive'),
      to: month.optional().describe('Last month, inclusive'),
    }),
    annotations: READ,
  }, async ({ from = '0000-01', to = '9999-12' }) => {
    const { revision: current, budget } = await callApi<{ revision: string; budget: Budget }>('GET', '/api/v1/budget')
    const within = (key: string) => key >= from && key <= to
    return result({
      revision: current,
      budget: {
        ...budget, months: Object.fromEntries(Object.entries(budget.months).filter(([key]) => within(key))),
        movements: budget.movements.filter(move => within(move.date.slice(0, 7))),
      },
    })
  })

  tool('get_month_review', {
    title: 'Planned vs actual for a month',
    description: `Budget review of a month: totals, unresolved counts, planned occurrences with confirmed actuals and flexible category totals. detail "full" adds the month's actual payments and statement bookings. Includes the revision${has('review') ? ' for edit_review' : ''}.`,
    inputSchema: z.object({
      month: month.optional().describe('Defaults to the current month'),
      detail: z.enum(['summary', 'full']).default('summary'),
    }),
    annotations: READ,
  }, async ({ month: selected, detail }) => {
    const review = await callApi<Json & { sources: Source[] }>('GET', `/api/v1/review/months/${selected ?? currentMonth()}`)
    if (detail === 'full') return result({ ...review, sources: review.sources.map(source) })
    return result(strip(review, ['actuals', 'sources']))
  })

  tool('find_review_sources', {
    title: 'Find statement bookings',
    description: 'Search imported statement bookings across months, for example the original purchase of a refund or the other leg of a transfer. Newest first.',
    inputSchema: z.object({
      from: month.optional(),
      to: month.optional(),
      text: z.string().trim().min(1).optional().describe('Case-insensitive match on label, counterparty or reference'),
      amount_cents: z.int().optional().describe('Booked amount; matches either sign'),
      account_id: id.optional(),
      decision: z.enum(['unreviewed', 'excluded', 'occurrence', 'manual_item', 'income', 'expense', 'split', 'transfer', 'refund']).optional(),
      limit: z.int().min(1).max(100).default(20),
      offset: z.int().min(0).default(0).describe('Skip this many matches to read the next ones'),
    }),
    annotations: READ,
  }, async ({ from, to, text, amount_cents, account_id, decision, limit, offset }) => {
    const { ledger } = await callApi<{ ledger: { sources: Source[] } }>('GET', '/api/v1/review')
    const needle = text?.toLowerCase()
    const matches = ledger.sources.filter(row => {
      const rowMonth = row.date?.slice(0, 7)
      if ((from || to) && !rowMonth) return false
      if (from && rowMonth! < from) return false
      if (to && rowMonth! > to) return false
      if (account_id && row.account_id !== account_id) return false
      if (decision && row.decision.kind !== decision) return false
      if (amount_cents !== undefined && Math.abs(row.amount_cents ?? NaN) !== Math.abs(amount_cents)) return false
      return !needle || [row.label, row.counterparty, row.reference].some(value => value.toLowerCase().includes(needle))
    }).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))
    return result({ total: matches.length, items: matches.slice(offset, offset + limit).map(source) })
  })
}

const assetFields = {
  projected_yearly_growth: growth.nullable().optional().describe('Yearly growth as a decimal; null inherits the category rate'),
  notes: z.string().nullable().optional().describe('null clears'),
  include_in_current_wealth: z.boolean().nullable().optional().describe('null inherits the category setting'),
  include_in_projections: z.boolean().nullable().optional().describe('null inherits the category setting'),
  closed_at: month.nullable().optional().describe('Closing month. Assets and liabilities need a recorded zero balance in that month; income sources do not. null reopens'),
  expected_end: month.nullable().optional().describe('Month a debt is expected to be paid off; projections let it fall to zero by then. Only for liabilities; null clears'),
  show_from: month.nullable().optional().describe('Not shown in monthly updates before this month; null clears'),
  show_until: month.nullable().optional().describe('Last month shown in monthly updates; null clears'),
}

function registerWriteTools(group: (name: ApiKeyGroup) => Tool, has: Has) {
  const balances = group('balances')
  const setup = group('setup')
  const budget = group('budget')
  const review = group('review')

  balances('record_balances', {
    title: 'Record balances',
    description: 'Create or overwrite balances for asset and month pairs in one batch of at most 500. An existing balance for the same asset and month is replaced, keeping its notes unless notes are given. Rows with an unknown asset or a positive liability value are listed in failures while the others are saved (status partial); retry only those rows. Duplicate asset and month pairs, or a row that would break an item\'s closing (a nonzero balance in or after its closing month), reject the whole batch: status rejected and nothing is saved. saved lists the id of every balance written.',
    inputSchema: z.object({
      items: z.array(z.object({
        asset_id: id,
        month,
        value: balanceValue.describe('EUR; liabilities must be zero or negative'),
        notes: z.string().optional(),
      })).min(1).max(500),
    }),
    annotations: UPSERT,
  }, async ({ items }) => {
    const rejected = (failures: { asset_id: string; month: string; error: string }[], error: string) => ({
      ...result({ status: 'rejected', created: 0, updated: 0, failed: items.length, saved: [], failures, error }),
      isError: true,
    })
    const closing = closingConflicts(await readDb(), items)
    if (closing.length) return rejected(closing, `Nothing was saved: some rows break an item's closing. ${has('setup') ? 'Reopen the item with update_asset (closed_at: null)' : 'Ask the owner to reopen the item'} or drop those rows.`)
    let outcome: { created: number; updated: number; failed: number; errors: { asset_id: string; year_month: string; error: string }[]; saved: { id: string; asset_id: string; year_month: string }[] }
    try {
      outcome = await callApi('POST', '/api/v1/data-points/batch',
        { items: items.map(item => defined({ asset_id: item.asset_id, year_month: item.month, value: item.value, notes: item.notes })) })
    } catch (error) {
      if (error instanceof ApiCallError && (error.status === 400 || error.status === 409)) return rejected([], `Nothing was saved: ${error.message}`)
      throw error
    }
    const status = outcome.failed === 0 ? 'saved' : outcome.failed === items.length ? 'failed' : 'partial'
    const saved = outcome.saved.map(row => ({ asset_id: row.asset_id, month: row.year_month, id: row.id }))
    return {
      ...result({
        status, created: outcome.created, updated: outcome.updated, failed: outcome.failed, saved,
        failures: outcome.errors.map(error => ({ asset_id: error.asset_id, month: error.year_month, error: error.error })),
      }),
      ...(status === 'failed' ? { isError: true } : {}),
    }
  })

  balances('update_balance', {
    title: 'Update a balance',
    description: 'Change the month, value or notes of one recorded balance by id. Omitted fields stay unchanged; an empty string clears the notes.',
    inputSchema: z.object({ id: pointId, month: month.optional(), value: balanceValue.optional(), notes: z.string().optional() }),
    annotations: CHANGE,
  }, async ({ id: balanceId, month: newMonth, value, notes }) => {
    const updated = await onMissingBalance(balanceId, path => callApi<DataPoint>('PATCH', path, defined({ year_month: newMonth, value, notes })))
    return result({ balance: updated })
  })

  balances('delete_balance', {
    title: 'Delete a balance',
    description: 'Delete one recorded balance by id.',
    inputSchema: z.object({ id: pointId }),
    annotations: DELETE,
  }, async ({ id: balanceId }) => {
    await onMissingBalance(balanceId, path => callApi('DELETE', path))
    return result({ deleted: balanceId })
  })

  setup('create_person', {
    title: 'Add a person',
    description: 'Add a household member. The id is derived from the name.',
    inputSchema: z.object({ name: z.string().trim().min(1) }),
    annotations: CREATE,
  }, async ({ name }) => result({ person: await callApi<Person>('POST', '/api/v1/persons', { name }) }))

  setup('rename_person', {
    title: 'Rename a person',
    description: 'Change a person\'s display name. The id stays the same.',
    inputSchema: z.object({ id, name: z.string().trim().min(1) }),
    annotations: CHANGE,
  }, async ({ id: personId, name }) => result({ person: await callApi<Person>('PATCH', `/api/v1/persons/${personId}`, { name }) }))

  setup('delete_person', {
    title: 'Delete a person',
    description: 'Delete a person. If they own assets or if costs or pockets belong to them, pass reassign_to with another person\'s id to move those to them first.',
    inputSchema: z.object({ id, reassign_to: id.optional() }),
    annotations: DELETE,
  }, async ({ id: personId, reassign_to }) => {
    await onConflict(callApi('DELETE', `/api/v1/persons/${personId}${query({ reassign_to })}`), body => body.needs_reassign
      ? `${(body.assets as unknown[]).length} item(s) belong to this person. Call again with reassign_to set to another person id.` : undefined)
    return result({ deleted: personId, reassigned_to: reassign_to ?? null })
  })

  setup('create_category', {
    title: 'Add a category',
    description: 'Add an asset, liability, income (cash-inflow) or expense category. The id is derived from the name. Liability growth must be zero or negative.',
    inputSchema: z.object({
      name: z.string().trim().min(1),
      type: categoryType,
      projected_yearly_growth: growth,
      color: color.optional(),
      include_in_current_wealth: z.boolean().optional(),
      include_in_projections: z.boolean().optional(),
    }),
    annotations: CREATE,
  }, async input => result({ category: await callApi<Category>('POST', '/api/v1/categories', defined({ ...input, color: input.color ?? DEFAULT_COLORS[input.type] })) }))

  setup('update_category', {
    title: 'Update a category',
    description: 'Change some fields of a category; omitted fields keep their current values. The id stays the same.',
    inputSchema: z.object({
      id,
      name: z.string().trim().min(1).optional(),
      type: categoryType.optional(),
      projected_yearly_growth: growth.optional(),
      color: color.optional(),
      include_in_current_wealth: z.boolean().optional(),
      include_in_projections: z.boolean().optional(),
    }),
    annotations: CHANGE,
  }, async ({ id: categoryId, ...patch }) => result({ category: await callApi<Category>('PATCH', `/api/v1/categories/${categoryId}`, defined(patch)) }))

  setup('delete_category', {
    title: 'Delete a category',
    description: 'Delete a category. If assets, costs or money moves use it, pass reassign_to with another category id to move them first.',
    inputSchema: z.object({ id, reassign_to: id.optional() }),
    annotations: DELETE,
  }, async ({ id: categoryId, reassign_to }) => {
    await onConflict(callApi('DELETE', `/api/v1/categories/${categoryId}${query({ reassign_to })}`), body => body.needs_reassign
      ? `${(body.assets as unknown[]).length} item(s) use this category. Call again with reassign_to set to another category id.` : undefined)
    return result({ deleted: categoryId, reassigned_to: reassign_to ?? null })
  })

  setup('create_asset', {
    title: 'Add an asset',
    description: `Add an asset, liability or income source owned by a person. The id is derived from the name.${has('balances') ? ' Record its balances with record_balances.' : ''}`,
    inputSchema: z.object({ name: z.string().trim().min(1), category_id: id, person_id: id, ...assetFields }),
    annotations: CREATE,
  }, async ({ notes, ...input }) => result({ asset: withNotes(await callApi<Asset>('POST', '/api/v1/assets', defined({ ...input, notes: notes ?? undefined, projected_yearly_growth: input.projected_yearly_growth ?? null }))) }))

  setup('update_asset', {
    title: 'Update an asset',
    description: `Change some fields of an asset; omitted fields keep their current values and null clears an optional field. To close an asset or liability, ${has('balances') ? 'record a zero balance for the closing month' : 'its balance for the closing month must be zero (recording balances needs the Balances permission)'}, then set closed_at. The id stays the same.`,
    inputSchema: z.object({ id, name: z.string().trim().min(1).optional(), category_id: id.optional(), person_id: id.optional(), ...assetFields }),
    annotations: CHANGE,
  }, async ({ id: assetId, ...patch }) => result({ asset: withNotes(await callApi<Asset>('PATCH', `/api/v1/assets/${assetId}`, defined(patch))) }))

  if (has('balances')) {
    setup('delete_asset', {
      title: 'Delete an asset',
      description: 'Delete an asset. If it has recorded balances the call fails unless delete_balances is true, which deletes them with it. Prefer closing it with update_asset to keep its history.',
      inputSchema: z.object({ id, delete_balances: z.boolean().default(false) }),
      annotations: DELETE,
    }, async ({ id: assetId, delete_balances }) => {
      await onConflict(callApi('DELETE', `/api/v1/assets/${assetId}${query({ force: delete_balances ? 'true' : undefined })}`), body => body.needs_confirm
        ? `${usedBy(body)}. Call again with delete_balances: true to delete the asset with its history, or close the asset with update_asset instead.` : undefined)
      return result({ deleted: assetId })
    })
  } else {
    setup('delete_asset', {
      title: 'Delete an asset',
      description: 'Delete an asset that has no recorded balances. Deleting an asset with balances needs the Balances permission; close it with update_asset instead to keep its history.',
      inputSchema: z.object({ id }),
      annotations: DELETE,
    }, async ({ id: assetId }) => {
      await onConflict(callApi('DELETE', `/api/v1/assets/${assetId}`), body => body.needs_confirm
        ? `${usedBy(body)}, and deleting it needs the Balances permission. Close the asset with update_asset instead.` : undefined)
      return result({ deleted: assetId })
    })
  }

  budget('update_budget_month', {
    title: 'Change a budget month',
    description: 'Add, change or remove single lines of one month; all other lines stay. Amounts are nonnegative cents and amount_cents: null removes the line. income sets the recorded income of an income source; one that has an amount in the month needs only the changed fields. A cost with an id from get_budget_month changes only the given fields; a new cost needs name, amount_cents and category_id or category (the name of an existing cost category). With the id of a cost that only other months have, such a new cost becomes one more month of that cost and leaves its other months alone; send repeat every 0 when it is paid just once in this month. id, amount_cents and add: true give a cost from open_costs its line in this month only; its repeat and its other months stay. amount_cents: null on a just once cost or on one from open_costs also takes it off the list of this and the later months without a line, except for a repeating cost, which later: true stops. pockets sets the amount put into a pocket this month. A pocket with auto: true gets its amount from the app, so amount_cents for it and share_cents for its costs are refused; day and note can be set. wealth sets the amount for an asset or a debt. A pocket or wealth line that exists needs only the changed fields. day is the payment day 1 to 31; null clears it. person_id on a cost is the person it belongs to; null means the whole household shares it. payment on a cost is direct-debit or manual, for a payment the household starts itself; null clears it. note is a free note on the line in this month; it never changes other months, and null clears it. A cost or income repeats every month unless repeat sets every to 2, 3, 6, 12 or 24 months with first as its next due month, or to 0 for just once; its other due months then follow by themselves when a month is copied. pocket_id or pocket (the name of an existing pocket) pays a cost from that pocket; for such a cost that repeats every 2 months or more, share_cents adds a monthly share to the pocket in this month; copies of this month keep it and months that are already filled do not change. The first line added to a month that is not filled yet also brings the repeating items due there. later: true with amount_cents: null also stops the repeating and removes the line from later months. later: true with repeat every 0 keeps the line in this month, stops the repeating and removes it from later months. For a monthly cost in expected of a month that is not filled yet, send only id, amount_cents and later: true: a new amount counts from that month on, null ends the cost there, and the amount it had before takes the change back; the month stays unfilled and earlier months keep their amounts. id with skip: true and nothing else leaves a cost out of this month only, also in a month that is not filled yet; the next copy brings it again, and skip: false brings it back to this month. id with reopen: true and nothing else opens a cost from closed again: a repeating one goes on with its rhythm, a monthly one gets its last amount, in a filled month only for this month. Send revision to refuse the change when the budget changed meanwhile.',
    inputSchema: monthEdit.extend({ month }),
    annotations: UPSERT,
  }, async ({ month: selected, ...edit }) =>
    result(await onConflict(callApi<Json>('PATCH', `/api/v1/budget/months/${selected}`, edit), () => STALE_BUDGET)))

  budget('copy_budget_month', {
    title: 'Copy a budget month',
    description: 'Fill a month from another filled month: replaces its costs, pocket lines and wealth lines. Monthly lines are copied, repeating items are added only when they are due and just once is left out. Income recorded in the month stays; missing income is added with the amount of the source month. A cost that is skipped in the month stays out, and one that is skipped only in the source month comes back. Closed or archived items and pockets that are not open in the month are left out, and notes and money moves are not copied. Needs the revision from get_budget_month.',
    inputSchema: monthCopy.extend({ month, from: month.describe('The filled month to copy') }),
    annotations: CHANGE,
  }, async ({ month: selected, ...body }) =>
    result(await onConflict(callApi<Json>('POST', `/api/v1/budget/months/${selected}/copy`, body), () => STALE_BUDGET)))

  budget('clear_budget_month', {
    title: 'Clear a budget month',
    description: 'Remove all costs, pocket lines, wealth lines, payment days and notes of a month. Income, money moves and the marks of skipped costs stay. From the current month on, expected then shows the monthly and repeating items again; stop an item with later: true to end it. Needs the revision from get_budget_month.',
    inputSchema: z.object({ month, revision }),
    annotations: DELETE,
  }, async ({ month: selected, revision: expected }) =>
    result(await onConflict(callApi<Json>('POST', `/api/v1/budget/months/${selected}/clear`, { revision: expected }), () => STALE_BUDGET)))

  budget('add_money_move', {
    title: 'Move money',
    description: 'Record one dated move of money in cents. from is available (income of the month that has no purpose yet), existing (money you already had), a pocket or a wealth item; to is available, a pocket, a wealth item or spent, optionally with an expense category_id. Pocket ends and a wealth item in from need an id; to wealth without an id is money for investing or loans in general. A wealth end with an id changes the value of that item in the month of the move and in later months, on top of the balances recorded before the move; a balance recorded afterwards replaces it. Do not also record the new balance.',
    inputSchema: movementInput,
    annotations: CREATE,
  }, async body => result({ move: await callApi<Json>('POST', '/api/v1/budget/movements', body) }))

  budget('update_money_move', {
    title: 'Change a money move',
    description: 'Replace one money move by its id from get_budget_plan or the month\'s ledger. Send every field again. The value of a wealth item follows the change unless its move has no booked_at.',
    inputSchema: movementInput.safeExtend({ id }),
    annotations: CHANGE,
  }, async ({ id: moveId, ...body }) => result({ move: await callApi<Json>('PUT', `/api/v1/budget/movements/${moveId}`, body) }))

  budget('delete_money_move', {
    title: 'Delete a money move',
    description: 'Delete one money move by its id from get_budget_plan or the month\'s ledger.',
    inputSchema: z.object({ id }),
    annotations: DELETE,
  }, async ({ id: moveId }) => {
    await callApi('DELETE', `/api/v1/budget/movements/${moveId}`)
    return result({ deleted: moveId })
  })

  budget('save_pocket', {
    title: 'Add or change a pocket',
    description: 'Without id: add a pocket with a unique name; starting records money that is already in it. With id: change only the given fields; person_id is the person the pocket belongs to; without it the whole household shares it. description is optional text about the pocket, for all its months. pays_bills: true makes it a pocket for recurring costs: from the current month on the app fills its line in every filled month, after every change, with the monthly shares of the recurring costs paid from it, each rounded up to a whole euro, or with more when the pocket would fall below zero. null turns that off; the amounts stay and can be changed again. null clears description, icon, icon_color, person_id and pays_bills. A pocket is shown in every month from open_from to closed_at, both included, and takes amounts, moves and costs only in these months. open_from is the current month for a new pocket unless given, and never later than the first month with money. closed_at closes it: it needs a zero balance at the end of that month, nothing after it and no repeating cost paid from it. null opens it again.',
    inputSchema: pocketPatch.extend({ id: id.optional(), starting: pocketInput.shape.starting }),
    annotations: UPSERT,
  }, async ({ id: pocketId, starting, ...fields }) => {
    if (!pocketId) return result({ pocket: await callApi<Json>('POST', '/api/v1/budget/pockets', { ...fields, starting }) })
    if (starting) throw new ToolError('starting is only for a new pocket. Use add_money_move from existing to this pocket.')
    return result({ pocket: await callApi<Json>('PATCH', `/api/v1/budget/pockets/${pocketId}`, fields) })
  })

  budget('delete_pocket', {
    title: 'Delete a pocket',
    description: 'Delete a pocket that never had money. A pocket with budget history can only be closed: save_pocket with closed_at.',
    inputSchema: z.object({ id }),
    annotations: DELETE,
  }, async ({ id: pocketId }) => {
    await callApi('DELETE', `/api/v1/budget/pockets/${pocketId}`)
    return result({ deleted: pocketId })
  })

  review('edit_review', {
    title: 'Edit the month review',
    description: 'Apply one change to the actuals ledger with the revision from get_month_review: confirm a planned occurrence (occurrence), undo it (undo_occurrence), record or undo an unplanned payment (item, undo_item), set a flexible category total (category) or classify a statement booking (classify). To confirm, pass the occurrence id and its plan_month from get_month_review. The ids are income:<asset id>:<month>, cost:<cost id>:<month> and wealth:<asset id>:<month>. The revision covers the budget and all recorded income too, so a change there also makes it stale. Dates are YYYY-MM-DD; amounts are nonnegative cents.',
    inputSchema: z.object({ revision, change: changeSchema }),
    annotations: CHANGE,
  }, async body => {
    const saved = await onConflict(callApi<{ revision: string }>('PATCH', '/api/v1/review', body),
      () => 'The budget or the review changed since you read it. Call get_month_review again and reapply the change.')
    return result({ revision: saved.revision, applied: body.change })
  })
}

export function registerTools(server: McpServer, context: ToolContext) {
  const group = registrar(server, context)
  const has: Has = name => context.groups.includes(name)
  registerReadTools(group('read'), has)
  registerWriteTools(group, has)
}
