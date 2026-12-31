import { z } from 'zod'
import type { Budget, MonthEntries, Movement, Pocket } from '../../../contracts/budget.js'
import type { Asset, Database, DataPoint } from '../models/index.js'
import { withBudget } from '../calc/budgetEdit.js'
import { dropEmptyMonths } from '../calc/budgetState.js'
import { pocketBalances, usedMonths, withoutIdleLines } from '../calc/pockets.js'
import { findOrAddCategory, uniqueId } from '../calc/categories.js'
import { adjacentMonth, monthIndex, monthRange } from '../calc/utils.js'
import { daysInMonth } from '../models/budget.js'
import { displayName, iconSchema, idSchema, monthSchema } from '../models/fields.js'
import { databaseSchema, ValidationError } from '../models/validation.js'
import { toSlug } from '../shared/slug.js'

const MAX_MONTHS = 600
const MAX_AHEAD = 120
const interval = { monthly: 1, quarterly: 3, yearly: 12 }

const money = z.int().nonnegative()
const due = z.object({ day: z.int().min(1).max(31) })
const timing = z.object({ month: monthSchema, due: due.optional() })
const terms = z.object({
  property_id: idSchema.nullable().optional(), label: displayName, category: displayName,
  bucket: z.enum(['income', 'fixed', 'flexible']), amount_cents: money,
})
const skip = z.object({ month: monthSchema, skip: z.literal(true) })
const ruleSchema = z.object({
  id: idSchema, expense_id: idSchema.optional(), asset_id: idSchema.optional(), icon: iconSchema.optional(),
  frequency: z.enum(['weekly', 'monthly', 'quarterly', 'yearly']), first_date: z.iso.date().optional(),
  pauses: z.array(z.object({ from: monthSchema, until: monthSchema })).optional(),
  revisions: z.array(terms.extend({ effective_from: monthSchema, due: due.optional() })).min(1),
  end_from: monthSchema.optional(),
  exceptions: z.array(z.union([skip, terms.partial().extend({ month: monthSchema, timing: timing.optional(), active: z.literal(true).optional() })])),
}).refine(rule => rule.frequency !== 'weekly' || rule.first_date, 'A weekly payment needs its first date')
const target = z.object({ month: monthSchema, amount_cents: money })
const pocketSchema = z.object({
  id: idSchema, name: displayName, targets: z.array(target).min(1),
  overrides: z.array(z.union([skip, target.extend({ active: z.literal(true).optional() })])),
  movements: z.array(z.object({ id: idSchema, date: z.iso.date(), amount_cents: z.int(), note: z.string() })),
  archives: z.array(z.object({ from: monthSchema, until: monthSchema.optional() })).optional(),
})
const budgetSchema = z.object({
  category_icons: z.array(z.object({ section: z.enum(['income', 'costs']), name: displayName, icon: iconSchema })).default([]),
  cost_categories: z.array(z.object({ name: displayName, end_from: monthSchema.optional() })).default([]),
  pockets: z.array(pocketSchema).default([]),
  rules: z.array(ruleSchema),
  one_offs: z.array(terms.extend({ id: idSchema, expense_id: idSchema.optional(), icon: iconSchema.optional(), timing })),
})
const planningSchema = z.object({
  budget_owners: z.array(z.object({ source: z.string(), owner_id: z.string().nullable() })),
  property: z.object({ owner_id: z.string().nullable().optional(), rent_rule_id: z.string().nullable().optional() }),
})
const allocation = z.looseObject({ kind: z.string(), category: z.string().optional(), occurrence_id: z.string().optional(), plan_month: monthSchema.optional() })
const reviewSchema = z.looseObject({
  manual: z.array(z.looseObject({ id: z.string(), category: z.string(), bucket: z.string(), occurrence_id: z.string().optional(), plan_month: monthSchema.optional() })),
  categories: z.array(z.looseObject({ month: monthSchema, category: z.string(), covered_occurrence_ids: z.array(z.string()).optional() })),
  sources: z.array(z.looseObject({
    decision: allocation.extend({ parts: z.array(z.looseObject({ target: allocation })).optional() }),
    matches: z.array(z.looseObject({ occurrence_id: z.string(), plan_month: monthSchema, category: z.string(), bucket: z.string() })),
  })),
})
const legacySchema = databaseSchema.omit({ budget: true, review: true }).extend({
  expenses: z.array(z.object({ id: idSchema, icon: iconSchema.nullable().optional() })).optional(),
  budget: budgetSchema.optional(), planning: planningSchema.optional(), review: reviewSchema.optional(),
})

type Rule = z.infer<typeof ruleSchema>
type LegacyBudget = z.infer<typeof budgetSchema>
type LegacyPocket = z.infer<typeof pocketSchema>
type LegacyDatabase = z.infer<typeof legacySchema>
type Review = z.infer<typeof reviewSchema>
interface Payment extends z.infer<typeof terms> {
  source: string
  id: string
  asset_id?: string
  icon?: Rule['icon']
  day?: number
  occurrences: string[]
}

function covers(period: { from: string; until?: string }, month: string) {
  return period.from <= month && (!period.until || month < period.until)
}

function runsIn(rule: Rule, month: string, forced: boolean) {
  const start = rule.revisions[0].effective_from
  const due = month >= start && (rule.frequency === 'weekly' || (monthIndex(month) - monthIndex(start)) % interval[rule.frequency] === 0)
  return due && (forced || ((!rule.end_from || month < rule.end_from) && !rule.pauses?.some(pause => covers(pause, month))))
}

function weeklyDates(firstDate: string, month: string) {
  const offset = (new Date(firstDate).getUTCDay() - new Date(month + '-01').getUTCDay() + 7) % 7
  const dates = []
  for (let day = firstDate.startsWith(month) ? Number(firstDate.slice(-2)) : 1 + offset; day <= daysInMonth(month); day += 7) {
    dates.push(month + '-' + String(day).padStart(2, '0'))
  }
  return dates
}

function rulePayments(rule: Rule, month: string): Payment[] {
  const moved = rule.exceptions.filter(edit => 'timing' in edit && edit.timing?.month === month && edit.month !== month)
  return [month, ...moved.map(edit => edit.month)].flatMap(origin => {
    const found = rule.exceptions.find(edit => edit.month === origin)
    if (found && 'skip' in found) return []
    const revision = rule.revisions.filter(r => r.effective_from <= origin).at(-1)
    if (!revision || !runsIn(rule, origin, !!found?.active)) return []
    const { label, category, bucket, amount_cents, property_id } = { ...revision, ...found }
    const source = 'rule:' + rule.id
    const payment = { source, id: rule.id, asset_id: rule.asset_id, icon: rule.icon, label, category, bucket, amount_cents, property_id }
    if (rule.frequency === 'weekly') {
      const dates = weeklyDates(rule.first_date!, month)
      return dates.length ? [{ ...payment, amount_cents: amount_cents * dates.length, occurrences: dates.map(date => source + ':' + date) }] : []
    }
    const planned = found?.timing ?? { month: origin, due: revision.due }
    return planned.month === month ? [{ ...payment, day: planned.due?.day, occurrences: [source + ':' + origin] }] : []
  })
}

function plannedMonths({ rules, one_offs, pockets }: LegacyBudget, currentMonth: string) {
  const edits = rules.flatMap(rule => rule.exceptions)
  const timings = [...edits.flatMap(edit => 'timing' in edit && edit.timing ? [edit.timing.month] : []), ...one_offs.map(item => item.timing.month)]
  const first = [...rules.map(rule => rule.revisions[0].effective_from), ...pockets.map(p => p.targets[0].month), ...timings].sort()[0]
  const named = new Set([
    currentMonth, ...timings, ...edits.map(edit => edit.month), ...rules.flatMap(rule => rule.revisions.map(r => r.effective_from)),
    ...pockets.flatMap(p => [...p.targets, ...p.overrides].map(t => t.month)),
  ])
  const last = [...named].sort().at(-1)!
  const center = first > currentMonth ? first : currentMonth
  const near = (month: string) => named.has(month) || monthIndex(month) - monthIndex(center) <= MAX_AHEAD
  if (monthIndex(last) - monthIndex(first) < MAX_MONTHS) return monthRange(first, last).filter(near)
  const end = [last, adjacentMonth(center, MAX_MONTHS / 2) ?? last].sort()[0]
  return monthRange([first, adjacentMonth(end, 1 - MAX_MONTHS) ?? first].sort().at(-1)!, end).filter(near)
}

function pocketTarget(pocket: LegacyPocket, month: string) {
  const usual = pocket.targets.filter(t => t.month <= month).at(-1)
  const edit = pocket.overrides.find(t => t.month === month)
  if (!usual || (edit && 'skip' in edit) || (!edit?.active && pocket.archives?.some(period => covers(period, month)))) return 0
  return (edit ?? usual).amount_cents
}

function upgradePocket(pocket: LegacyPocket, months: Map<string, MonthEntries>, currentMonth: string): Movement[] {
  const deposits = new Map<string, typeof pocket.movements>()
  for (const move of pocket.movements) {
    if (move.amount_cents > 0) deposits.set(move.date.slice(0, 7), [...deposits.get(move.date.slice(0, 7)) ?? [], move])
  }
  const planned = new Map<string, number>()
  for (const [month, entries] of months) {
    const usual = pocketTarget(pocket, month)
    const received = (deposits.get(month) ?? []).sort((a, b) => Number(!!a.note) - Number(!!b.note) || a.date.localeCompare(b.date))
    let open = Math.min(usual, received.reduce((sum, move) => sum + move.amount_cents, 0))
    const amount_cents = month < currentMonth ? open : usual
    if (amount_cents) entries.pockets.push({ pocket_id: pocket.id, amount_cents })
    for (const move of received) {
      const used = Math.min(open, move.amount_cents)
      planned.set(move.id, used)
      open -= used
    }
  }
  const place = { kind: 'pocket' as const, id: pocket.id }
  return pocket.movements.flatMap(({ id, date, amount_cents, note }): Movement[] => {
    if (amount_cents < 0) return [{ id, date, from: place, to: { kind: 'spent' }, amount_cents: -amount_cents, note }]
    const rest = amount_cents - (planned.get(id) ?? 0)
    return rest ? [{ id, date, from: { kind: 'existing' }, to: place, amount_cents: rest, note }] : []
  })
}

function incomeSources(db: LegacyDatabase, budget: LegacyBudget, first: string) {
  const linked = new Set(budget.rules.map(rule => rule.asset_id))
  const names = new Map(budget.rules.map(rule => ['rule:' + rule.id, rule.revisions.at(-1)!.label]))
  const { rent_rule_id, owner_id } = db.planning?.property ?? {}
  const owners = new Map([['rule:' + rent_rule_id, owner_id], ...db.planning?.budget_owners.map(row => [row.source, row.owner_id] as const) ?? []])
  const found = new Map<string, string>()
  return ({ source, asset_id, label, category, icon }: Payment) => {
    if (asset_id) return asset_id
    const known = found.get(source)
    if (known) return known
    const name = names.get(source) ?? label
    const person = db.persons.find(p => p.id === owners.get(source))
    if (!db.persons.length) db.persons.push({ id: 'household', name: 'Household' })
    const groups = new Set(db.categories.filter(c => c.type === 'cash-inflow').map(c => c.id))
    const same = db.assets.filter(asset => groups.has(asset.category_id) && !linked.has(asset.id) && !asset.archived && !asset.closed_at
      && asset.name.toLowerCase() === name.toLowerCase() && (!person || asset.person_id === person.id))
    let id = same[0]?.id
    if (same.length !== 1) {
      const section = budget.category_icons.find(row => row.section === 'income' && row.name.toLowerCase() === category.toLowerCase())
      const item: Asset = {
        id: uniqueId(toSlug(name) || 'income', new Set(db.assets.map(asset => asset.id))), name,
        category_id: findOrAddCategory(db.categories, 'cash-inflow', category, section?.icon).id, person_id: (person ?? db.persons[0]).id,
        ...(icon && { icon }), projected_yearly_growth: null, created_at: first + '-01T00:00:00.000Z',
      }
      db.assets.push(item)
      id = item.id
    }
    found.set(source, id)
    return id
  }
}

function upgradeBudget(db: LegacyDatabase, budget: LegacyBudget, points: DataPoint[], currentMonth: string) {
  const range = plannedMonths(budget, currentMonth)
  const incomeOf = incomeSources(db, budget, range[0])
  const icons = new Map(budget.category_icons.filter(row => row.section === 'costs').map(row => [row.name.toLowerCase(), row.icon]))
  const expenseIcons = new Map(db.expenses?.map(item => [item.id, item.icon]))
  for (const entry of [...budget.rules, ...budget.one_offs]) entry.icon ??= expenseIcons.get(entry.expense_id ?? '') ?? undefined
  const ruleIds = new Set(budget.rules.map(rule => rule.id))
  const recorded = new Set(points.map(p => p.asset_id + ':' + p.year_month))
  const occurrences = new Map<string, string>()
  const months = new Map<string, MonthEntries>(range.map(month => [month, { costs: [], pockets: [], wealth: [] }]))
  const created: DataPoint[] = []
  function categoryOf(name: string) {
    const icon = icons.get(name.toLowerCase())
    const category = findOrAddCategory(db.categories, 'expense', name, icon)
    if (icon && category.icon === undefined) category.icon = icon
    return category.id
  }

  for (const row of budget.cost_categories) if (!row.end_from) categoryOf(row.name)
  for (const [month, entries] of months) {
    const income = new Map<string, { amount: number; day?: number }>()
    const single = budget.one_offs.filter(item => item.timing.month === month).map(({ timing: { due }, ...item }): Payment => {
      const source = 'one-off:' + item.id
      return { ...item, source, id: uniqueId(item.id, ruleIds), day: due?.day, occurrences: [source] }
    })
    for (const payment of [...budget.rules.flatMap(rule => rulePayments(rule, month)), ...single]) {
      const { asset_id, label, bucket, amount_cents, day, icon, property_id } = payment
      let key
      if (bucket === 'income') {
        const id = incomeOf(payment)
        const row = income.get(id)
        income.set(id, { amount: (row?.amount ?? 0) + amount_cents, day: row?.day ?? day })
        key = 'income:' + id
      } else if (asset_id) {
        const row = entries.wealth.find(line => line.asset_id === asset_id)
        if (row) row.amount_cents += amount_cents
        else entries.wealth.push({ asset_id, amount_cents, ...(day && { day }) })
        key = 'wealth:' + asset_id
      } else {
        const id = uniqueId(payment.id, new Set(entries.costs.map(line => line.id)))
        entries.costs.push({
          id, name: label, category_id: categoryOf(payment.category), amount_cents,
          ...(day && { day }), ...(icon && { icon }), ...(property_id && { property_id }),
        })
        key = 'cost:' + id
      }
      for (const occurrence of payment.occurrences) occurrences.set(occurrence, key + ':' + month)
    }
    for (const [asset_id, { amount, day }] of income) {
      const closed = db.assets.find(asset => asset.id === asset_id)?.closed_at
      const known = recorded.has(asset_id + ':' + month)
      if (!known && (!amount || (closed && month > closed))) continue
      if (!known) {
        const time = month + '-01T00:00:00.000Z'
        created.push({ id: `income-${asset_id}-${month}`, asset_id, year_month: month, value: amount / 100, created_at: time, updated_at: time })
      }
      if (day) entries.income_days = { ...entries.income_days, [asset_id]: day }
    }
  }

  const movements: Movement[] = []
  const ids = new Set<string>()
  for (const pocket of budget.pockets) {
    for (const move of upgradePocket(pocket, months, currentMonth)) {
      const id = uniqueId(ids.has(move.id) ? pocket.id + '-' + move.id : move.id, ids)
      ids.add(id)
      movements.push({ ...move, id })
    }
  }
  const pockets = budget.pockets.map(({ id, name, archives }) => ({ id, name, archived: archives?.some(period => covers(period, currentMonth)) }))
  const next = addPocketMonths({ version: 2, months: Object.fromEntries(months), pockets, movements }, currentMonth)
  return { budget: next, points: [...points, ...created], occurrences }
}

type StoredPocket = Omit<Pocket, 'open_from'> & { open_from?: string; archived?: boolean }
type StoredBudget = Omit<Budget, 'pockets'> & { pockets: StoredPocket[] }

function addPocketMonths({ pockets: stored, ...budget }: StoredBudget, currentMonth: string): Budget {
  const balances = pocketBalances({ ...budget, pockets: stored })
  const pockets = stored.map(({ archived, ...pocket }): Pocket => {
    const { first = currentMonth, last = first } = usedMonths(budget, pocket.id)
    return { ...pocket, open_from: pocket.open_from ?? first, ...(archived && !balances.get(pocket.id) && { closed_at: last }) }
  })
  const closed = new Set(pockets.filter(pocket => pocket.closed_at).map(pocket => pocket.id))
  const costs = budget.repeats?.costs.map(({ pocket_id, ...line }) => ({ ...line, ...(pocket_id && !closed.has(pocket_id) && { pocket_id }) }))
  return { ...budget, pockets, months: dropEmptyMonths(withoutIdleLines(budget.months, pockets)), ...(costs && { repeats: { ...budget.repeats!, costs } }) }
}

function hasOldPockets(source: unknown): source is Omit<Database, 'budget'> & { budget: StoredBudget } {
  const { version, pockets, months, movements } = rawBudget(source) as Partial<StoredBudget> ?? {}
  return version === 2 && Array.isArray(pockets) && Array.isArray(movements) && !!months && pockets.some(pocket => !pocket.open_from)
}

function upgradeReview(review: Review, occurrences: ReadonlyMap<string, string>, groups: Database['categories']) {
  const items = new Set(review.manual.map(row => row.id))
  const recorded = new Set(review.manual.flatMap(row => row.occurrence_id ?? []))
  const owners = new Map<string, string>()
  const separate = new Map<string, string>()
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
  function nameOf(name: string, bucket: string) {
    return groups.find(c => c.type === (bucket === 'income' ? 'cash-inflow' : 'expense') && same(c.name, name))?.name ?? name
  }
  function planned(old: string, month: string, bucket: string) {
    return occurrences.get(old) ?? `${bucket === 'income' ? 'income' : 'cost'}:${old.split(':')[1]}:${month}`
  }
  function resolve(old: string, month: string, bucket: string) {
    const id = planned(old, month, bucket)
    if ((owners.get(id) ?? old) === old) {
      owners.set(id, old)
      return { id, plan_month: id.slice(-7) }
    }
    const item = separate.get(old) ?? uniqueId(old.replaceAll(':', '-'), items)
    separate.set(old, item)
    items.add(item)
    return { item }
  }
  const manual = review.manual.map(({ occurrence_id, plan_month, ...entry }) => {
    const row = { ...entry, category: nameOf(entry.category, entry.bucket) }
    if (!occurrence_id || !plan_month) return row
    const { id, item, plan_month: month } = resolve(occurrence_id, plan_month, row.bucket)
    return id ? { ...row, id, occurrence_id: id, plan_month: month } : { ...row, id: item }
  })
  const sources = review.sources.map(({ matches: before, decision, ...source }) => {
    const confirmed = before.map(row => ({ ...row, category: nameOf(row.category, row.bucket) }))
    const matches: typeof confirmed = []
    function retarget<T extends z.infer<typeof allocation>>(target: T) {
      const match = confirmed.find(row => row.occurrence_id === target.occurrence_id)
      if (target.category) return { ...target, category: nameOf(target.category, target.kind) }
      if (target.kind !== 'occurrence' || !match) return target
      const { id, item, plan_month } = resolve(match.occurrence_id, match.plan_month, match.bucket)
      if (id) {
        matches.push({ ...match, occurrence_id: id, plan_month })
        return { kind: 'occurrence', occurrence_id: id, plan_month }
      }
      if (recorded.has(match.occurrence_id)) return { kind: 'manual_item', item_id: item }
      return match.bucket === 'income' ? { kind: 'income', category: match.category } : { kind: 'expense', category: match.category, bucket: match.bucket }
    }
    const parts = decision.parts?.map(part => ({ ...part, target: retarget(part.target) }))
    return { ...source, decision: parts ? { ...decision, parts } : retarget(decision), matches }
  })
  const categories = review.categories.map(row => ({
    ...row, category: review.categories.some(other => other !== row && other.month === row.month && same(other.category, row.category)) ? row.category : nameOf(row.category, 'flexible'),
    ...(row.covered_occurrence_ids && { covered_occurrence_ids: [...new Set(row.covered_occurrence_ids.map(id => planned(id, row.month, 'flexible')))] }),
  }))
  return { ...review, manual, sources, categories }
}

type RawBudget = Partial<Record<'version' | 'rules' | 'one_offs' | 'pockets', unknown>>
type RawDatabase = { budget?: RawBudget; expenses?: unknown }

function rawBudget(db: unknown) {
  return (db as RawDatabase | null)?.budget
}

export function hasOldBudget(db: unknown) {
  const budget = rawBudget(db)
  return !!budget && budget.version !== 2 && [budget.rules, budget.one_offs, budget.pockets].some(rows => Array.isArray(rows) && rows.length > 0)
}

function isOld(db: unknown) {
  if (!db || typeof db !== 'object') return false
  const { budget } = db as RawDatabase
  return (!!budget && budget.version !== 2) || 'expenses' in db
}

type PlacedBudget = Omit<Budget, 'pockets'> & { pockets: (Budget['pockets'][number] & { kept_in?: string })[] }

function movePlacesToNotes(source: Database, currentMonth: string): Database {
  const { pockets, ...budget } = structuredClone(source.budget as PlacedBudget)
  for (const { id, kept_in } of pockets) {
    if (!kept_in) continue
    const lines = Object.keys(budget.months).sort().flatMap(month => budget.months[month].pockets.filter(line => line.pocket_id === id).map(line => ({ month, line })))
    const open = lines.filter(({ month }) => month >= currentMonth)
    for (const { line } of open.length ? open : lines.slice(-1)) line.note = [line.note, kept_in].filter(Boolean).join(', ')
  }
  return { ...source, budget: { ...budget, pockets: pockets.map(({ kept_in: _place, ...pocket }) => pocket) } }
}

function hasPlaces(source: unknown): source is Database {
  const budget = rawBudget(source) as Partial<PlacedBudget> | undefined
  return budget?.version === 2 && !!budget.months && Array.isArray(budget.pockets) && budget.pockets.some(pocket => 'kept_in' in pocket)
}

function withoutPlanning(source: unknown) {
  if (!source || typeof source !== 'object' || !('planning' in source)) return source
  const { planning: _planning, ...rest } = source
  return rest
}

const hasAccounts = (person: unknown): person is { accounts: unknown } => !!person && typeof person === 'object' && 'accounts' in person

function withoutAccounts(source: unknown) {
  if (!source || typeof source !== 'object' || !('persons' in source) || !Array.isArray(source.persons) || !source.persons.some(hasAccounts)) return source
  return { ...source, persons: source.persons.map((person: unknown) => {
    if (!hasAccounts(person)) return person
    const { accounts: _accounts, ...rest } = person
    return rest
  }) }
}

export function upgradeHousehold(stored: unknown, points: DataPoint[], currentMonth: string): { db: unknown; points: DataPoint[] } {
  const source = withoutAccounts(stored)
  if (!isOld(source)) {
    const current = withoutPlanning(source)
    const db = hasPlaces(current) ? movePlacesToNotes(current, currentMonth) : current
    return { db: hasOldPockets(db) ? { ...db, budget: addPocketMonths(db.budget, currentMonth) } : db, points }
  }
  const parsed = legacySchema.safeParse(source)
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues.map(issue => ({ field: issue.path.join('.') || 'database', message: issue.message })))
  }
  const legacy = parsed.data
  const upgraded = legacy.budget && hasOldBudget(source) ? upgradeBudget(legacy, legacy.budget, points, currentMonth) : undefined
  const { expenses: _expenses, budget: _budget, planning: _planning, review, ...rest } = legacy
  const db = {
    ...rest,
    ...(review && { review: upgradeReview(review, upgraded?.occurrences ?? new Map(), legacy.categories) }),
  }
  if (!upgraded) return { db, points }
  return { db: withBudget(db as unknown as Database, () => upgraded.budget), points: upgraded.points }
}
