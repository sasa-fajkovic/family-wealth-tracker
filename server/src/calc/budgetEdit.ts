import { randomUUID } from 'node:crypto'
import type {
  CostChange, CostEdit, CostLine, CostRepeat, IncomeEdit, IncomeRepeat, MonthEdit, MovementInput, PocketEdit, PocketLine, RepeatEdit, Repeats, WealthEdit, WealthLine,
} from '../../../contracts/budget.js'
import type { Asset, Database, DataPoint } from '../models/index.js'
import { costsOf, emptyBudget, type Budget, type Pocket } from '../models/budget.js'
import { acceptsMonthlyEntry, isActiveInMonth } from '../shared/household.js'
import { toSlug } from '../shared/slug.js'
import { budgetData, entriesOf, readBudget, type BudgetData } from './budgetData.js'
import { dropEmptyMonths, filledMonths } from './budgetState.js'
import { findCategory, uniqueId } from './categories.js'
import { checkPocketOpen, checkPockets, fillPockets, hasAutoPocket, isAutoFilled, withoutIdleLines } from './pockets.js'
import { carriedMonth, closedCosts, endsRun, hasBegun, isAwaited, isDue, nextDue, openCosts, type ScheduledLine } from './repeats.js'
import { adjacentMonth, currentMonth } from './utils.js'

export interface Household {
  db: Database
  points: DataPoint[]
}
interface Draft extends Household {
  budget: Budget
  repeats: Repeats
  month: string
  later: string[]
  filled: string[]
  current: string
}

export function withBudget(db: Database, change: (budget: Budget) => Partial<Budget>, current = currentMonth()): Database {
  const budget = db.budget ?? emptyBudget()
  const { repeats, changes, ...rest } = { ...budget, ...change(budget) }
  const next: Budget = {
    ...rest, months: dropEmptyMonths(withoutIdleLines(rest.months, rest.pockets)), ...(repeats && (repeats.costs.length || repeats.income.length) && { repeats }), ...(changes?.length && { changes }),
  }
  const filled = hasAutoPocket(next) ? fillPockets(budgetData(db, next, [], current)) : next
  checkPockets(filled)
  return { ...db, budget: filled }
}

function kindOf(db: Database, asset?: Asset) {
  return db.categories.find(c => c.id === asset?.category_id)?.type
}

function checkWealth(db: Database, id: string, month: string) {
  const asset = db.assets.find(a => a.id === id)
  const kind = kindOf(db, asset)
  if (!asset || (kind !== 'asset' && kind !== 'liability')) throw new RangeError('Choose an asset or a debt.')
  checkOpen(asset, month)
}

function checkOpen(asset: Asset, month: string) {
  if (!isActiveInMonth(asset, month)) {
    throw new RangeError(`"${asset.name}" was closed in ${asset.closed_at}. Reopen it before adding later amounts.`)
  }
}

export function newPocket(pockets: Pocket[], fields: Omit<Pocket, 'id'>): Pocket {
  return { id: uniqueId(toSlug(fields.name) || 'pocket', new Set(pockets.map(p => p.id))), ...fields }
}

function findPocket(pockets: Pocket[], id?: string, name?: string) {
  const pocket = pockets.find(p => id ? p.id === id : p.name.toLowerCase() === name?.toLowerCase())
  if (!pocket) throw new RangeError(id || !name ? 'Choose a pocket.' : `There is no pocket "${name}". Add the pocket first.`)
  return pocket
}

function change<T extends object>(target: T, values: { [K in keyof T]?: T[K] | null }): T {
  for (const key of Object.keys(values) as (keyof T)[]) {
    const value = values[key]
    if (value === null || value === '') delete target[key]
    else if (value !== undefined) target[key] = value as T[keyof T]
  }
  return target
}

function remove<T>(rows: T[], row: T | undefined) {
  if (row) rows.splice(rows.indexOf(row), 1)
}

function put<T>(rows: T[], current: T | undefined, next: T) {
  if (current) rows[rows.indexOf(current)] = next
  else rows.push(next)
}

function entriesIn({ months }: Budget, month: string) {
  return months[month] ??= { costs: [], pockets: [], wealth: [] }
}

function draftData({ db, points, budget, current }: Draft): BudgetData {
  return { ...readBudget(db, points, current), budget, filled: filledMonths(budget.months) }
}

function changeFrom(draft: Draft, id: string, amount_cents: number | null) {
  const { budget, month } = draft
  const others = (budget.changes ?? []).filter(change => change.id !== id || change.from !== month)
  const data = { ...draftData(draft), budget: { ...budget, changes: others } }
  if (!isAwaited(data, month)) return false
  const line = costsOf(carriedMonth(data, month).entries).find(row => row.id === id && row.every === undefined)
  if (!line) return false
  budget.changes = others
  if (line.amount_cents !== amount_cents) planChange(budget, { id, from: month, amount_cents })
  return true
}

function planChange(budget: Budget, change: CostChange) {
  const others = (budget.changes ?? []).filter(({ id, from }) => id !== change.id || from !== change.from)
  budget.changes = [...others, change].sort((a, b) => a.from.localeCompare(b.from))
}

function skipCost(draft: Draft, id: string, skip: boolean) {
  const { budget, month } = draft
  const entries = entriesIn(budget, month)
  const { costs, skipped = [] } = entries
  const data = draftData(draft)
  const find = (rows: CostLine[]) => rows.find(row => row.id === id)
  const expected = () => isAwaited(data, month) ? find(carriedMonth(data, month).entries.costs) : undefined
  const line = skip ? find(costs) ?? expected() : find(skipped)
  if (!line) throw new RangeError(skip ? 'Choose a cost of this month to skip.' : 'This cost is not skipped in this month.')
  entries.costs = costs.filter(row => row !== line)
  entries.skipped = skip ? [...skipped, line] : skipped.filter(row => row !== line)
  if (!skip && !expected()) entries.costs.push(line)
}

function reopenCost(draft: Draft, id: string) {
  const { budget, repeats, month, filled } = draft
  const closed = closedCosts(draftData(draft), month).find(({ line }) => line.id === id)
  if (!closed) throw new RangeError('Choose a cost that was closed in this month.')
  const { last, regular } = closed
  budget.changes = budget.changes?.filter(({ id, amount_cents, from }) => id !== closed.line.id || amount_cents !== null || from <= last.month || from > month)
  if (!regular) return
  const { every } = regular.line
  const ended = endsRun(draft, last.line, last.month)
  if (ended) change(last.line, { every: every ?? null })
  const line = { ...closed.line, amount_cents: (ended ? last : regular).line.amount_cents }
  const first = every ? nextDue({ every, first: regular.month }, month, []) : undefined
  if (every && first) {
    const { length } = Object.keys(budget.months).filter(key => key < month && costsOf(budget.months[key]).some(row => row.id === id && row.every === undefined))
    repeats.costs.push({ ...line, every, first, ...(length && { since: month }) })
  }
  const due = every ? first === month : ended || last.line.every === undefined
  if (due && filled.includes(month)) entriesIn(budget, month).costs.push(line)
}

function checkFirst({ every, first }: RepeatEdit, month: string) {
  const last = adjacentMonth(month, every - 1) ?? '9999-12'
  if (every > 1 && (!first || first < month || first > last)) throw new RangeError(`Choose the next due month from ${month} to ${last}.`)
}

function newPoint(asset_id: string, year_month: string, amount_cents: number): DataPoint {
  const now = new Date().toISOString()
  return { id: randomUUID(), asset_id, year_month, value: amount_cents / 100, created_at: now, updated_at: now }
}

function centsOf(point: DataPoint | undefined) {
  return point && Math.round(point.value * 100)
}

function isSameSchedule(repeat: { every: number; first?: string } | undefined, { every, first = '' }: RepeatEdit) {
  return every > 1 && repeat?.every === every && isDue(repeat, first)
}

function sinceMonth(repeat: { since?: string } | undefined, month: string, monthlyBefore: boolean) {
  if (!repeat) return monthlyBefore ? month : undefined
  return repeat.since && [repeat.since, month].sort()[0]
}

function editIncome(draft: Draft, { asset_id, amount_cents, day, note, repeat: schedule, later: stop }: IncomeEdit) {
  const { db, budget, repeats, month, later, current } = draft
  const source = db.assets.find(a => a.id === asset_id)
  if (!source || kindOf(db, source) !== 'cash-inflow') throw new RangeError('Choose an income source.')
  const saved = repeats.income.find(row => row.asset_id === asset_id)
  const points = draft.points.filter(p => p.asset_id === asset_id)
  const recorded = points.map(p => p.year_month)
  const here = recorded.filter(key => key === month).length
  const repeat = saved && here && !hasBegun(saved, month) ? undefined : saved
  const since = sinceMonth(saved, month, recorded.some(key => key < month))
  const ahead = recorded.filter(key => key > month)
  const clear = (key: string) => {
    draft.points = draft.points.filter(p => p.asset_id !== asset_id || p.year_month !== key)
    delete budget.months[key]?.income_days?.[asset_id]
    delete budget.months[key]?.income_notes?.[asset_id]
  }
  if (amount_cents === null) {
    clear(month)
    if (!stop) return
    ahead.filter(key => key > current).forEach(clear)
    if (saved && draft.points.some(p => p.asset_id === asset_id)) put(repeats.income, saved, change<IncomeRepeat>({ asset_id, every: 0 }, { since }))
    else remove(repeats.income, saved)
    return
  }
  checkOpen(source, month)
  if (source.archived && !here) throw new RangeError('Restore this archived income source before adding entries.')
  if (here > 1) throw new RangeError('Two amounts exist for this income source and month. Delete one of them first.')
  const cents = amount_cents ?? centsOf(points.find(p => p.year_month === month))
  if (cents === undefined) throw new RangeError('Enter an amount for this income.')
  if (schedule) checkFirst(schedule, month)
  const usualDay = day === undefined ? repeat?.day ?? entriesIn(budget, month).income_days?.[asset_id] : day
  const record = (key: string) => {
    const known = recorded.includes(key)
    const point = newPoint(asset_id, key, cents)
    draft.points = known ? draft.points.map(p => p.asset_id === asset_id && p.year_month === key ? { ...p, value: point.value, updated_at: point.updated_at } : p)
      : [...draft.points, point]
    change(entriesIn(budget, key).income_days ??= {}, { [asset_id]: known ? day : usualDay })
    if (key === month) change(entriesIn(budget, key).income_notes ??= {}, { [asset_id]: note })
  }
  if (!schedule || (isSameSchedule(repeat, schedule) && (!here || schedule.first === month))) {
    const due = here || !repeat?.every || isDue(repeat, month)
    if (due) record(month)
    if (repeat?.every && !(due && ahead.length)) change(repeat, { amount_cents, day })
    return
  }
  const { every, first } = schedule
  if (every === 0 || every === 1) {
    record(month)
    if (stop) ahead.filter(key => key > current).forEach(clear)
    if (every) remove(repeats.income, saved)
    else put(repeats.income, saved, change<IncomeRepeat>({ asset_id, every: 0 }, { since }))
    return
  }
  const next = change<IncomeRepeat>({ asset_id, every, first, amount_cents: cents }, { since, day: usualDay })
  for (const key of new Set([month, ...later, ...ahead])) {
    if (!isDue(next, key)) {
      if (key === month || key > current) clear(key)
    } else if (key === month || (!recorded.includes(key) && acceptsMonthlyEntry(source, key))) record(key)
  }
  put(repeats.income, saved, next)
}

function editCost(draft: Draft, edit: CostEdit) {
  const { db, budget, repeats, month, later } = draft
  const { id, name, amount_cents, category, category_id, day, icon, person_id, property_id, payment, pocket_id, pocket, repeat: schedule, later: stop, skip, add, reopen } = edit
  if (id && skip !== undefined) {
    skipCost(draft, id, skip)
    return
  }
  if (id && reopen) {
    reopenCost(draft, id)
    return
  }
  const planned = !!id && !!stop && !schedule && amount_cents !== undefined && changeFrom(draft, id, amount_cents)
  if (planned && amount_cents !== null) return id
  const lineIn = (key: string) => budget.months[key]?.costs.find(line => line.id === id)
  const plannedIn = (key: string) => costsOf(entriesIn(budget, key)).find(line => line.id === id)
  const drop = (key: string) => {
    const entries = entriesIn(budget, key)
    entries.costs = entries.costs.filter(row => row.id !== id)
    entries.skipped = entries.skipped?.filter(row => row.id !== id)
  }
  const dropChanges = () => { budget.changes = budget.changes?.filter(change => change.id !== id || change.from < month) }
  const line = lineIn(month)
  const saved = repeats.costs.find(row => row.id === id)
  const repeat = saved && line && !hasBegun(saved, month) ? undefined : saved
  if (amount_cents === null) {
    if (!id) throw new RangeError('Choose the cost to remove.')
    if (stop) {
      const from = planned ? later : Object.keys(budget.months).filter(key => key >= month)
      from.forEach(drop)
      remove(repeats.costs, saved)
      if (!planned) dropChanges()
    } else remove(entriesIn(budget, month).costs, line)
    const before = Object.keys(budget.months).filter(key => key < month && plannedIn(key)).sort().at(-1)
    if (!planned && (stop || !saved) && before && (!line || plannedIn(before)!.every !== undefined)) planChange(budget, { id, from: month, amount_cents })
    return
  }
  budget.changes = budget.changes?.filter(change => change.id !== id || change.from !== month || change.amount_cents !== null)
  const open = add && !line ? openCosts(draftData(draft), month).find(row => row.id === id) : undefined
  if (add && !line && !open) throw new RangeError('This cost is not in the list of this month. Add it with a name, a category and an amount.')
  if (!line && !open && !repeat && (!name || amount_cents === undefined || !(category_id ?? category))) {
    throw new RangeError('Enter a name, a category and an amount for a new cost.')
  }
  const group = category_id ?? (category && findCategory(db.categories, 'expense', category)?.id)
  if (category && !group) throw new RangeError(`There is no cost category "${category}". Add the category first.`)
  const from = pocket_id || (pocket && pocket_id !== null) ? findPocket(budget.pockets, pocket_id ?? undefined, pocket) : undefined
  const values = { name, category_id: group, amount_cents, day, icon, person_id, property_id, payment, pocket_id: from?.id ?? pocket_id }
  if (open) {
    entriesIn(budget, month).costs.push(change<CostLine>({ ...open, ...(open.every && { every: 0 }) }, values))
    return id
  }
  const created = { id: id ?? randomUUID(), name: name!, category_id: group!, amount_cents: amount_cents! }
  const continued = later.some(plannedIn)
  const adding = !stop && !saved && !plannedIn(month)
  const kept = later.filter(key => {
    const current = plannedIn(key)
    return current && !stop && (adding || (current.every === 0 && !endsRun(draft, current, key)))
  })
  const returns = !line && schedule?.first === month && !isAwaited(draft, month)
  if (schedule) checkFirst(schedule, month)
  if (line) change<CostLine>(line, values)
  if (!schedule || (isSameSchedule(repeat, schedule) && (line ? schedule.first === month : continued || !returns))) {
    if (!line && (!repeat || returns)) {
      drop(month)
      entriesIn(budget, month).costs.push(change<ScheduledLine>({ ...repeat ?? created }, { ...values, first: null, since: null }))
    }
    if (repeat && line?.every !== 0 && !(continued && (line || returns))) change<CostLine>(repeat, values)
    return created.id
  }
  const { every, first } = schedule
  const latest = continued ? repeat ?? line : line ?? repeat
  const next = change<ScheduledLine>({ ...latest ?? created }, { ...values, every: every === 1 ? null : every, note: null, first: null, since: null })
  const expected = every > 1 && !!repeat && isAwaited(draft, month)
  for (const key of [month, ...later].filter(key => !kept.includes(key))) {
    const current = plannedIn(key)
    if (!(every > 1 ? isDue(schedule, key) : key === month || (every && current))) drop(key)
    else if (current) change(current, { every: next.every ?? null })
    else if (key !== month || !expected) entriesIn(budget, key).costs.push({ ...next })
  }
  if (every && every !== 1) {
    const monthlyBefore = Object.keys(budget.months).some(key => key < month && costsOf(budget.months[key]).some(row => row.id === id && row.every === undefined))
    put(repeats.costs, saved, change<CostRepeat>({ ...next, every, first: first! }, { since: sinceMonth(saved, month, monthlyBefore) }))
  } else remove(repeats.costs, saved)
  if (every !== 1 && !(adding && continued)) dropChanges()
  const after = adjacentMonth(month, 1)
  if (stop && line && after && !endsRun(draft, line, month)) planChange(budget, { id: line.id, from: after, amount_cents: null })
  return created.id
}

function checkFree(pocket: Pocket, { month, current }: Draft) {
  if (isAutoFilled(pocket, month, current)) throw new RangeError(`The pocket "${pocket.name}" gets its amount from the app. Turn off "For recurring costs" first.`)
}

function addShare(draft: Draft, id: string | undefined, share: number) {
  const { budget, repeats, month } = draft
  const repeat = repeats.costs.find(row => row.id === id)
  const { costs, pockets } = entriesIn(budget, month)
  const { pocket_id, amount_cents } = costs.find(row => row.id === id) ?? repeat ?? {}
  if (!repeat || !pocket_id) throw new RangeError('A monthly share needs a pocket and a repeat of 2 months or more.')
  checkFree(findPocket(budget.pockets, pocket_id), draft)
  change(repeat, { pocket_id, amount_cents })
  const line = pockets.find(row => row.pocket_id === pocket_id)
  if (line) line.amount_cents += share
  else pockets.push({ pocket_id, amount_cents: share })
}

function editPocket(draft: Draft, { pocket_id, pocket, amount_cents, day, note }: PocketEdit) {
  const { budget, month } = draft
  const lines = entriesIn(budget, month).pockets
  const chosen = findPocket(budget.pockets, pocket_id, pocket)
  const { id } = chosen
  const current = lines.find(line => line.pocket_id === id)
  if (amount_cents !== undefined) checkFree(chosen, draft)
  if (amount_cents === null) return remove(lines, current)
  if (!current && amount_cents === undefined && !isAutoFilled(chosen, month, draft.current)) throw new RangeError('Enter an amount for this pocket.')
  checkPocketOpen(chosen, month)
  const line: PocketLine = current ?? { pocket_id: id, amount_cents: amount_cents ?? 0 }
  if (!current) lines.push(line)
  change(line, { amount_cents, day, note })
}

function editWealth({ db, budget, month }: Draft, { asset_id, amount_cents, day, note }: WealthEdit) {
  const lines = entriesIn(budget, month).wealth
  const current = lines.find(line => line.asset_id === asset_id)
  if (amount_cents === null) return remove(lines, current)
  if (!current || amount_cents !== undefined) checkWealth(db, asset_id, month)
  if (!current && amount_cents === undefined) throw new RangeError('Enter an amount for this asset or debt.')
  const line: WealthLine = current ?? { asset_id, amount_cents: amount_cents! }
  if (!current) lines.push(line)
  change(line, { amount_cents, day, note })
}

function missingIncome(points: DataPoint[], month: string, income: ReadonlyMap<string, number>) {
  const recorded = new Set(points.filter(p => p.year_month === month).map(p => p.asset_id))
  return [...income].filter(([id]) => !recorded.has(id)).map(([id, amount]) => newPoint(id, month, amount))
}

function addDueItems(draft: Draft, data: BudgetData, edit: Required<Pick<MonthEdit, 'income' | 'costs'>>) {
  const { budget, month } = draft
  const { entries, income } = carriedMonth({ ...data, budget }, month, '')
  const here = entriesIn(budget, month)
  const known = new Set([...here.costs, ...edit.costs.filter(row => row.amount_cents === null)].map(row => row.id))
  const removed = new Set(edit.income.filter(row => row.amount_cents === null).map(row => row.asset_id))
  here.costs.push(...entries.costs.filter(line => !known.has(line.id)))
  const added = missingIncome(draft.points, month, income).filter(point => !removed.has(point.asset_id))
  if (!added.length) return
  draft.points = [...draft.points, ...added]
  change(here.income_days ??= {}, Object.fromEntries(added.map(({ asset_id }) => [asset_id, entries.income_days?.[asset_id]])))
}

export function patchMonth(
  { db, points }: Household, month: string, { income = [], costs = [], pockets = [], wealth = [] }: MonthEdit,
  current = currentMonth(),
): Household {
  const { repeats = { costs: [], income: [] }, ...saved } = structuredClone(db.budget ?? emptyBudget())
  const budget: Budget = { ...saved, repeats }
  const filled = filledMonths(budget.months)
  const draft: Draft = { db: { ...db, categories: [...db.categories] }, points, budget, repeats, month, filled, later: filled.filter(key => key > month), current }
  for (const edit of income) editIncome(draft, edit)
  const ids = costs.map(edit => editCost(draft, edit))
  for (const edit of pockets) editPocket(draft, edit)
  for (const [i, { share_cents }] of costs.entries()) if (share_cents) addShare(draft, ids[i], share_cents)
  for (const edit of wealth) editWealth(draft, edit)
  if (isAwaited(draft, month) && filledMonths(budget.months).includes(month)) addDueItems(draft, readBudget(db, points, current), { income, costs })
  for (const [i, { note }] of costs.entries()) {
    const line = budget.months[month]?.costs.find(row => row.id === ids[i])
    if (line) change(line, { note })
  }
  return { db: withBudget(draft.db, () => budget, current), points: draft.points }
}

export function copyMonth({ db, points }: Household, month: string, from: string, current = currentMonth()): Household {
  if (from === month) throw new RangeError('Choose another month to copy.')
  const data = readBudget(db, points, current)
  if (!data.filled.includes(from)) throw new RangeError('This month has no entries to copy. Choose another month.')
  const { entries, income } = structuredClone(carriedMonth(data, month, from))
  const { income_days, income_notes } = entriesOf(data, month)
  entries.income_days = { ...income_days, ...entries.income_days }
  entries.income_notes = income_notes
  return {
    db: withBudget(db, ({ months }) => ({ months: { ...months, [month]: { copied_from: from, ...entries } } }), current),
    points: [...points, ...missingIncome(points, month, income)],
  }
}

export function clearMonth(db: Database, month: string): Database {
  return withBudget(db, ({ months }) => ({ months: { ...months, [month]: { costs: [], skipped: months[month]?.skipped, pockets: [], wealth: [] } } }))
}

export function checkMove(db: Database, { date, from, to }: MovementInput) {
  for (const end of [from, to]) if (end.kind === 'wealth' && end.id) checkWealth(db, end.id, date.slice(0, 7))
}
