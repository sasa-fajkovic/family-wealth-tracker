import { isDeepStrictEqual } from 'node:util'
import { createHash } from 'node:crypto'
import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import type { HouseholdContents, RestoreChange, RestorePreview } from '../../../contracts/backup.js'
import type { DataPoint, Database } from '../models/index.js'
import { validateRentSource } from '../models/planning.js'
import { duplicateKeys, pointSchema, validateDatabase, validatePoints } from '../models/validation.js'
import { currentMonth } from '../calc/utils.js'
import { validationException } from '../util/validationException.js'
import { encodeDataPoints, MAX_CSV_BYTES } from './csv.js'
import { upgradeHousehold } from './upgradeBudget.js'
import { encodeDatabase, MAX_YAML_BYTES } from './yaml.js'

export const MAX_HOUSEHOLD_BYTES = 64 * 1024 * 1024

const format = 'wealthtrack-household'
const version = 1
const fileSchema = z.strictObject({
  format: z.literal(format),
  version: z.literal(version),
  created_at: z.iso.datetime(),
  database: z.unknown(),
  data_points: z.array(pointSchema),
})

export interface Household {
  db: Database
  points: DataPoint[]
}

export function checkedHousehold(database: unknown, recorded: DataPoint[]): Household {
  try {
    const { db: upgraded, points } = upgradeHousehold(database, recorded, currentMonth())
    const db = validateDatabase(upgraded)
    if (db.planning) validateRentSource(db.planning, db)
    validatePoints(points, db)
    if (duplicateKeys(points).length) throw new RangeError('Two entries refer to the same item and month.')
    if (Buffer.byteLength(encodeDatabase(db)) > MAX_YAML_BYTES || Buffer.byteLength(encodeDataPoints(points)) > MAX_CSV_BYTES) {
      throw new HTTPException(413, { message: 'Household exceeds the supported data limits.' })
    }
    return { db, points }
  } catch (error) {
    if (error instanceof HTTPException) throw error
    throw validationException(error, 'Cannot use this household')
  }
}

export function householdFile({ db, points }: Household, createdAt: string): string {
  const raw = JSON.stringify({ format, version, created_at: createdAt, database: db, data_points: points })
  if (Buffer.byteLength(raw) > MAX_HOUSEHOLD_BYTES) throw new HTTPException(413, { message: 'Backup exceeds 64 MiB.' })
  return raw
}

export function parseHouseholdFile(raw: string) {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new HTTPException(400, { message: 'Choose a JSON backup downloaded from Household settings.' })
  }
  const file = fileSchema.safeParse(parsed)
  if (!file.success) throw new HTTPException(400, { message: 'Invalid or unsupported household backup. Choose a version 1 backup.' })
  const { database, data_points, created_at } = file.data
  return { household: checkedHousehold(database, data_points), created_at }
}

export function contents({ db, points }: Household): HouseholdContents {
  const { lines, pockets, movements } = plans(db)
  let first = null
  let last = null
  for (const { year_month } of points) {
    if (!first || year_month < first) first = year_month
    if (!last || year_month > last) last = year_month
  }
  return {
    people: db.persons.length,
    categories: db.categories.length,
    accounts: db.assets.length,
    budget_items: lines.length,
    pockets: pockets.length,
    movements: movements.length,
    entries: points.length,
    first_month: first,
    last_month: last,
    has_scenario: Boolean(db.planning),
  }
}

function compare(current: { id: string }[], incoming: { id: string }[]): RestoreChange {
  const prior = new Map(current.map(item => [item.id, item]))
  let added = 0
  let updated = 0
  for (const item of incoming) {
    const original = prior.get(item.id)
    if (!original) added++
    else if (!isDeepStrictEqual(original, item)) updated++
    prior.delete(item.id)
  }
  return { added, updated, removed: prior.size }
}

function plans({ budget }: Database) {
  const months = Object.entries(budget?.months ?? {})
  const lines = months.flatMap(([month, { costs, skipped = [], pockets, wealth }]) => [
    ...costs.map(item => ({ id: `cost:${item.id}:${month}`, item })),
    ...skipped.map(item => ({ id: `skipped:${item.id}:${month}`, item })),
    ...pockets.map(item => ({ id: `pocket:${item.pocket_id}:${month}`, item })),
    ...wealth.map(item => ({ id: `wealth:${item.asset_id}:${month}`, item })),
  ])
  const { costs = [], income = [] } = budget?.repeats ?? {}
  const changes = (budget?.changes ?? []).map(item => ({ id: `change:${item.id}:${item.from}`, item }))
  const repeats = [...costs.map(item => ({ id: `repeat:cost:${item.id}`, item })), ...income.map(item => ({ id: `repeat:income:${item.asset_id}`, item }))]
  const days = months.flatMap(([month, { income_days, income_notes }]) => [
    ...Object.entries(income_days ?? {}).map(([id, item]) => ({ id: `day:${id}:${month}`, item })),
    ...Object.entries(income_notes ?? {}).map(([id, item]) => ({ id: `note:${id}:${month}`, item })),
  ])
  return { lines, details: [...days, ...repeats, ...changes], pockets: budget?.pockets ?? [], movements: budget?.movements ?? [] }
}

export function previewRestore(current: Household, incoming: Household, raw: string, created_at: string): RestorePreview {
  const before = plans(current.db)
  const after = plans(incoming.db)
  const other_changes: RestorePreview['other_changes'] = []
  if (!isDeepStrictEqual(current.db.planning, incoming.db.planning)) other_changes.push('scenario')
  if (!isDeepStrictEqual(current.db.review, incoming.db.review)) other_changes.push('activity')
  return {
    current: contents(current), incoming: contents(incoming), created_at,
    identical: isDeepStrictEqual(current, incoming),
    revision: restoreRevision(current, raw),
    changes: {
      people: compare(current.db.persons, incoming.db.persons),
      categories: compare(current.db.categories, incoming.db.categories),
      accounts: compare(current.db.assets, incoming.db.assets),
      entries: compare(current.points, incoming.points),
      budget_items: compare([...before.lines, ...before.details], [...after.lines, ...after.details]),
      pockets: compare(before.pockets, after.pockets),
      movements: compare(before.movements, after.movements),
    },
    other_changes,
  }
}

export function restoreRevision(current: Household, upload: string): string {
  return createHash('sha256').update(JSON.stringify(current)).update('\0').update(upload).digest('hex')
}
