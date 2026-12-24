// Import routes — replace database.yaml or datapoints.csv with an uploaded file.
//
// Safety pipeline (executed under dbMutex so no other request can race):
//  1. Read uploaded body, enforce a size cap.
//  2. Validate parseability + minimal schema. On failure: 400, no side-effects.
//  3. Validate referential integrity against the LIVE state. If broken, return
//     409 with a conflict report unless ?force=true was passed (matches the
//     existing delete-asset / delete-category force pattern in this codebase).
//  4. Snapshot the live file's bytes and write a backup with a deterministic
//     name derived from the target identity (NOT the uploaded filename) plus a
//     seconds-resolution timestamp + UUID suffix to avoid collisions and
//     filename-injection.
//  5. Read the backup back and verify byte-length + SHA-256 against the
//     in-memory snapshot. Refuse to overwrite the live file if verification
//     fails.
//  6. writeFileAtomic the new content over the live file.
//  7. Audit-log success only after step 6 returns.

import type { ImportSummary, OrphanReport } from '../../../contracts/backup.js'
import { validateRentSource } from '../models/planning.js'
import { flagSchema } from '../models/fields.js'
import { validationException } from '../util/validationException.js'
import { zodErrorHook as hook } from '../util/zodHook.js'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { Hono } from 'hono'
import type { Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { HTTPException } from 'hono/http-exception'
import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { writeBackupAndVerify } from '../storage/backup.js'
import { parse } from 'yaml'
import { encodeDatabase, MAX_YAML_BYTES } from '../storage/yaml.js'
import writeFileAtomic from 'write-file-atomic'
import { DB_PATH, CSV_PATH, readOptional, applyPendingTransaction, saveDataPoints } from '../storage/index.js'
import { dbMutex } from '../storage/mutex.js'
import { decodeDataPoints, MAX_CSV_BYTES } from '../storage/csv.js'
import { hasOldBudget, upgradeHousehold } from '../storage/upgradeBudget.js'
import { currentMonth } from '../calc/utils.js'
import { auditLog } from '../audit/index.js'
import { validateDatabase as validateDatabaseShape, validatePoints, duplicateKeys } from '../models/validation.js'
import type { Database, DataPoint } from '../models/index.js'

const router = new Hono()
const flags = zValidator('query', z.object({ force: flagSchema, preview: flagSchema }).strict(), hook)

function tooLarge(maxBytes: number): never {
  throw new HTTPException(413, { message: `File exceeds ${maxBytes} bytes` })
}

const uploadLimit = (maxBytes: number) => bodyLimit({ maxSize: maxBytes + 64 * 1024, onError: () => tooLarge(maxBytes) })

async function readUpload(c: Context, maxBytes: number): Promise<{ buf: Buffer; filename: string | null }> {
  // Hono's parseBody handles multipart automatically; for raw body we use req.arrayBuffer.
  const ct = c.req.header('content-type') ?? ''
  let filename: string | null = null
  let data: ArrayBuffer
  if (ct.includes('multipart/form-data')) {
    const body = await c.req.parseBody()
    const file = body['file']
    if (!(file instanceof File)) {
      throw new HTTPException(400, { message: 'Missing "file" field in multipart body' })
    }
    filename = file.name || null
    data = await file.arrayBuffer()
  } else {
    // Fallback: raw body upload
    data = await c.req.arrayBuffer()
  }
  if (data.byteLength > maxBytes) tooLarge(maxBytes)
  return { buf: Buffer.from(data), filename }
}

function checkExtension(filename: string | null, allowed: string[]): void {
  if (!filename) return  // Raw body upload — no name to check
  const lower = filename.toLowerCase()
  if (!allowed.some(ext => lower.endsWith(ext))) {
    throw new HTTPException(400, { message: `Unsupported file extension. Expected ${allowed.join(' or ')}` })
  }
}

async function readOriginal(targetPath: string): Promise<Buffer> {
  try {
    return await readFile(targetPath)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return Buffer.alloc(0)
    throw err
  }
}

async function backUp(targetPath: string) {
  const original = await readOriginal(targetPath)
  const backup = original.length > 0 ? await writeBackupAndVerify(targetPath, original) : null
  return {
    backup: backup ? basename(backup.path) : '(no prior file — no backup taken)',
    bytes: original.length,
    hash: backup ? backup.hash : '',
  }
}

// ── Database (YAML) import ───────────────────────────────────────────────────

function validateDatabase(raw: string): Database {
  let parsed: unknown
  try {
    parsed = parse(raw)
  } catch (err) {
    throw validationException(err, 'Invalid YAML')
  }
  if (hasOldBudget(parsed)) {
    throw new HTTPException(400, { message: 'This file has a budget from an older version. Restore a full household backup instead.' })
  }
  try {
    const db = validateDatabaseShape(upgradeHousehold(parsed, [], currentMonth()).db)
    if (db.planning) validateRentSource(db.planning, db)
    return db
  } catch (error) {
    throw validationException(error, 'Invalid database')
  }
}

function replacementCounts(current: { id: string }[], incoming: { id: string }[]) {
  const existing = new Set(current.map(record => record.id))
  const next = new Set(incoming.map(record => record.id))
  return {
    added: incoming.filter(record => !existing.has(record.id)).length,
    replaced: incoming.filter(record => existing.has(record.id)).length,
    removed: current.filter(record => !next.has(record.id)).length,
  }
}

function databaseCollections(db: Database) {
  return {
    categories: db.categories, assets: db.assets, persons: db.persons,
    projection_scenarios: db.planning ? [{ id: 'planning' }] : [],
    manual_actuals: db.review?.manual ?? [], category_actuals: (db.review?.categories ?? []).map(c => ({ id: JSON.stringify([c.month, c.category]) })),
    statement_sources: db.review?.sources ?? [], statement_imports: db.review?.imports ?? [],
    budget_months: Object.keys(db.budget?.months ?? {}).map(id => ({ id })),
    budget_pockets: db.budget?.pockets ?? [], budget_moves: db.budget?.movements ?? [],
  }
}

function findOrphanedDataPoints(db: Database, points: DataPoint[]): string[] {
  const assetIds = new Set(db.assets.map(a => a.id))
  const orphans = new Set<string>()
  for (const dp of points) {
    if (!assetIds.has(dp.asset_id)) orphans.add(dp.asset_id)
  }
  return [...orphans].sort()
}

router.post('/database', uploadLimit(MAX_YAML_BYTES), flags, async (c) => {
  const { force, preview } = c.req.valid('query')
  const { buf, filename } = await readUpload(c, MAX_YAML_BYTES)
  checkExtension(filename, ['.yaml', '.yml'])

  const text = buf.toString('utf8')
  const newDb = validateDatabase(text)
  const canonical = encodeDatabase(newDb)
  const incoming = databaseCollections(newDb)
  const counts = Object.fromEntries(Object.entries(incoming).map(([name, records]) => [name, records.length]))

  return dbMutex.runExclusive(async () => {
    await applyPendingTransaction()
    // Referential integrity: imported assets must cover existing data points (else orphan).
    const currentPoints = decodeDataPoints((await readOptional(CSV_PATH)) ?? '')
    try { validatePoints(currentPoints, newDb, true) } catch (error) {
      throw validationException(error, 'Database conflicts with existing data points')
    }
    const orphans = findOrphanedDataPoints(newDb, currentPoints)
    if (preview) {
      const current = databaseCollections(validateDatabaseShape(parse((await readOriginal(DB_PATH)).toString('utf8'))))
      const changes = Object.fromEntries((Object.keys(incoming) as (keyof typeof incoming)[]).map(name =>
        [name, replacementCounts(current[name], incoming[name])]))
      return c.json({ preview: true,
        counts, changes,
        conflicts: [], orphans: orphans.length ? [{ kind: 'asset_id', ids: orphans }] : [], needs_force: orphans.length > 0,
      })
    }
    if (orphans.length > 0 && !force) {
      const report: OrphanReport = {
        needs_force: true,
        error: `Importing this database would orphan data points referencing ${orphans.length} asset(s) no longer in the file. Pass ?force=true to proceed (existing data points will be kept but won't show up in the UI until matching assets are restored).`,
        orphans: [{ kind: 'asset_id', ids: orphans }],
      }
      return c.json(report, 409)
    }

    // Snapshot current live file, write+verify backup, then atomically replace.
    const backup = await backUp(DB_PATH)

    // Re-stringify through `yaml` so we always write canonical formatting (instead of the raw upload bytes).
    await writeFileAtomic(DB_PATH, canonical)

    const summary: ImportSummary = { ok: true, ...backup, counts }
    await auditLog('database.import', {
      backup: summary.backup,
      original_bytes: summary.bytes,
      ...summary.counts,
      forced: force,
      orphan_count: orphans.length,
    })
    return c.json(summary)
  })
})

// ── Datapoints (CSV) import ──────────────────────────────────────────────────

function readablePoints(text: string): DataPoint[] {
  try {
    return decodeDataPoints(text)
  } catch {
    return []
  }
}

router.post('/datapoints', uploadLimit(MAX_CSV_BYTES), flags, async (c) => {
  const { force, preview } = c.req.valid('query')
  const { buf, filename } = await readUpload(c, MAX_CSV_BYTES)
  checkExtension(filename, ['.csv'])

  const text = buf.toString('utf8')
  let parsed: DataPoint[]
  try {
    parsed = decodeDataPoints(text)
  } catch (err) {
    throw validationException(err, 'Invalid CSV')
  }

  return dbMutex.runExclusive(async () => {
    await applyPendingTransaction()
    // Referential integrity: imported data points must reference assets that exist NOW.
    const currentDbRaw = await readFile(DB_PATH, 'utf8')
    const currentDb = validateDatabaseShape(parse(currentDbRaw))
    try {
      validatePoints(parsed, currentDb, true)
    } catch (error) {
      throw validationException(error, 'Invalid CSV')
    }
    const live = readablePoints((await readOptional(CSV_PATH)) ?? '')
    const unknownIds = findOrphanedDataPoints(currentDb, parsed)
    const duplicates = duplicateKeys(parsed)
    const conflicts = duplicates.length ? [{ kind: 'duplicate_asset_month', ids: duplicates }] : []
    const orphans = unknownIds.length ? [{ kind: 'asset_id', ids: unknownIds }] : []
    if (preview) {
      return c.json({ preview: true, counts: { data_points: parsed.length },
        changes: { data_points: replacementCounts(live, parsed) }, conflicts, orphans, needs_force: unknownIds.length > 0 })
    }
    if (duplicates.length) throw new HTTPException(400, { message: 'Duplicate asset/month keys in CSV; repair explicitly before importing' })
    if (unknownIds.length > 0 && !force) {
      const report: OrphanReport = {
        needs_force: true,
        error: `CSV references ${unknownIds.length} asset_id(s) not present in the current database.yaml. Either import a matching database.yaml first, or pass ?force=true.`,
        orphans,
      }
      return c.json(report, 409)
    }

    const backup = await backUp(CSV_PATH)

    await saveDataPoints(currentDb, parsed, live)

    const summary: ImportSummary = { ok: true, ...backup, counts: { data_points: parsed.length } }
    await auditLog('datapoints.import', {
      backup: summary.backup,
      original_bytes: summary.bytes,
      data_points: parsed.length,
      forced: force,
      unknown_asset_count: unknownIds.length,
    })
    return c.json(summary)
  })
})

export default router
