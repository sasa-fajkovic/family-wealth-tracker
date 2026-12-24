import { readFile, mkdir, writeFile, readdir, unlink, open } from 'node:fs/promises'
import { dirname, join, basename, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { parse } from 'yaml'
import { encodeDatabase } from './yaml.js'
import writeFileAtomic from 'write-file-atomic'
import { validationException } from '../util/validationException.js'
import { dbMutex } from './mutex.js'
import type { Database, DataPoint } from '../models/index.js'
import { auditLog } from '../audit/index.js'
import { encodeDataPoints, decodeDataPoints } from './csv.js'
import { validateDatabase, validatePoints } from '../models/validation.js'
import { withRecordedDays } from '../calc/budgetState.js'
import { deriveMonthBounds } from '../util/monthBounds.js'
import { upgradeHousehold } from './upgradeBudget.js'

// STOR-04: configurable via DATA_FILE env var, default is /data/database.yaml
export const DB_PATH = process.env.DATA_FILE ?? '/data/database.yaml'
// CSV for data points — separate from config, survives container rebuilds alongside DB_PATH
export const CSV_PATH = process.env.DATA_POINTS_FILE ?? '/data/datapoints.csv'

// STOR-05: auto-snapshot before every mutation so unintended overwrites
// (e.g. accidental imports, bulk deletes) can be recovered from disk.
const SNAPSHOT_RETENTION = Number(process.env.SNAPSHOT_RETENTION ?? 1000)
const SNAPSHOTS_ENABLED = process.env.SNAPSHOTS_ENABLED !== 'false'

async function _snapshotPriorState(filePath: string): Promise<void> {
  if (!SNAPSHOTS_ENABLED) return
  let raw: string
  try {
    raw = await readFile(filePath, 'utf8')
  } catch (err) {
    // ENOENT just means there's nothing to snapshot yet (first write)
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return
    console.error(`snapshot read failed for ${filePath}: ${(err as Error).message}`)
    return
  }
  try {
    const snapDir = join(dirname(filePath), 'snapshots')
    await mkdir(snapDir, { recursive: true })
    const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 23)
    const hash = createHash('sha256').update(raw).digest('hex').slice(0, 8)
    const file = basename(filePath)
    await writeFile(join(snapDir, `${ts}_${hash}_${file}`), raw)
    await _pruneSnapshots(snapDir, file)
  } catch (err) {
    // never block a write because snapshotting failed
    console.error(`snapshot write failed for ${filePath}: ${(err as Error).message}`)
  }
}

async function _pruneSnapshots(dir: string, suffix: string): Promise<void> {
  try {
    const entries = await readdir(dir)
    const matching = entries.filter(e => e.endsWith('_' + suffix)).sort()
    while (matching.length > SNAPSHOT_RETENTION) {
      const oldest = matching.shift()
      if (oldest) await unlink(join(dir, oldest))
    }
  } catch {
    // best-effort
  }
}

// ── Private helpers (always called inside dbMutex.runExclusive) ────────────────

let lastParsed: { raw: string; db: Database } | undefined
let lastPoints: { raw: string; points: DataPoint[] } | undefined

export function parseDatabase(raw: string): Database {
  if (lastParsed?.raw !== raw) lastParsed = { raw, db: parse(raw) }
  return structuredClone(lastParsed.db)
}

async function _readYaml(): Promise<Database> {
  const raw = await readFile(DB_PATH, 'utf8')
  try {
    return parseDatabase(raw)
  } catch (err) {
    // STOR-01: parse-failure at request time (post-boot) shouldn't kill the
    // server — bootstrap.ts already validates the YAML on startup, so reaching
    // this branch means the file was corrupted while we were running. Throw so
    // the request fails with a 500 and the audit log captures it; let the
    // operator decide whether to restart.
    throw new Error(`Failed to parse database at ${DB_PATH}: ${(err as Error).message}`, { cause: err })
  }
}

function encodeAndCache(db: Database): string {
  const raw = encodeDatabase(db)
  lastParsed = { raw, db: JSON.parse(JSON.stringify(db)) }
  return raw
}

async function _writeYaml(db: Database): Promise<void> {
  const raw = encodeAndCache(db)
  await _snapshotPriorState(DB_PATH)
  await writeFileAtomic(DB_PATH, raw)
}

async function _readCsv(): Promise<DataPoint[]> {
  const raw = (await readOptional(CSV_PATH)) ?? ''
  try {
    if (lastPoints?.raw !== raw) lastPoints = { raw, points: decodeDataPoints(raw) }
    return lastPoints.points.map(point => ({ ...point }))
  } catch (err) {
    throw new Error(`Failed to parse data points at ${CSV_PATH}: ${(err as Error).message}`, { cause: err })
  }
}

async function _writeCsv(points: DataPoint[]): Promise<void> {
  await mkdir(dirname(CSV_PATH), { recursive: true })
  await _snapshotPriorState(CSV_PATH)
  await writeFileAtomic(CSV_PATH, encodeDataPoints(points))
}

// ── Public API ──────────────────────────────────────────────────────────────────

// Read YAML config under the mutex.
// If the file cannot be parsed (corrupt YAML), crash with a clear error (Decision D-01).
export async function readDb(): Promise<Database> {
  return dbMutex.runExclusive(async () => { await applyPendingTransaction(); return _readYaml() })
}

// Read both YAML config and CSV data points under a single mutex acquisition.
// Callers that need a consistent snapshot of both (summary, projections) should use this.
export async function readDbAndDataPoints(): Promise<{ db: Database; dataPoints: DataPoint[] }> {
  return dbMutex.runExclusive(async () => {
    await applyPendingTransaction()
    const db = await _readYaml()
    const dataPoints = await _readCsv()
    return { db, dataPoints }
  })
}

type Audit = { action: string; meta?: Record<string, unknown> | (() => Record<string, unknown>) }

// Apply a pure mutation to the YAML config under the mutex.
// fn receives the current Database, returns the updated Database.
// writeFileAtomic writes to a temp file then renames atomically (POSIX rename(2)) — STOR-03.
// runExclusive serialises all concurrent callers so reads never race with writes — STOR-02.
export async function mutateDb(
  fn: (db: Database, points: readonly DataPoint[]) => Database | undefined,
  audit?: Audit,
): Promise<void> {
  await dbMutex.runExclusive(async () => {
    await applyPendingTransaction()
    const db = await _readYaml()
    const points = await _readCsv()
    const updated = fn(db, points)
    if (!updated) return
    try {
      validateDatabase(updated)
      validatePoints(points, updated, true)
    } catch (error) { throw validationException(error, 'Invalid state') }
    await _writeYaml(updated)
    if (audit) await auditLog(audit.action, typeof audit.meta === 'function' ? audit.meta() : audit.meta)
  })
}

// Read data points from CSV under the mutex.
export async function readDataPoints(): Promise<DataPoint[]> {
  return dbMutex.runExclusive(async () => { await applyPendingTransaction(); return _readCsv() })
}

export async function saveDataPoints(db: Database, points: DataPoint[], previous?: DataPoint[]): Promise<void> {
  const budget = db.budget && withRecordedDays(db.budget, points, previous)
  if (budget === db.budget) return _writeCsv(points)
  await _writePair(validateDatabase({ ...db, budget }), points)
}

// Apply a pure mutation to the CSV data points under the mutex.
export async function mutateDataPoints(
  fn: (points: DataPoint[], db: Database) => DataPoint[],
  audit?: Audit,
): Promise<void> {
  await dbMutex.runExclusive(async () => {
    await applyPendingTransaction()
    const points = await _readCsv()
    const db = await _readYaml()
    const updated = fn(points, db)
    try { validatePoints(updated, db, true) }
    catch (error) { throw validationException(error, 'Invalid state') }
    await saveDataPoints(db, updated, points)
    if (audit) await auditLog(audit.action, typeof audit.meta === 'function' ? audit.meta() : audit.meta)
  })
}

// Atomically update both YAML config and CSV data points under a single lock.
// Required for operations that change both files (e.g. asset cascade delete).
export async function mutateDbAndDataPoints(
  fn: (db: Database, points: DataPoint[]) => { db: Database; points: DataPoint[] },
  audit?: Audit,
  beforeWrite?: (db: Database, points: DataPoint[]) => Promise<void>,
): Promise<{ db: Database; points: DataPoint[] }> {
  return dbMutex.runExclusive(async () => {
    await applyPendingTransaction()
    const db = await _readYaml()
    const points = await _readCsv()
    const result = fn(db, points)
    try {
      validateDatabase(result.db)
      validatePoints(result.points, result.db, true)
    } catch (error) { throw validationException(error, 'Invalid state') }
    if (beforeWrite) await beforeWrite(db, points)
    if (result.points === points) await _writeYaml(result.db)
    else await _writePair(result.db, result.points)
    if (audit) await auditLog(audit.action, typeof audit.meta === 'function' ? audit.meta() : audit.meta)
    return result
  })
}


export const TRANSACTION_PATH = DB_PATH + '.transaction.json'

type TransactionPayload = {
  version: 1
  targets: { yaml: string; csv: string }
  before: { yaml: string | null; csv: string | null }
  after: { yaml: string; csv: string }
}

async function syncDirectory(path: string): Promise<void> {
  const handle = await open(dirname(path), 'r')
  try { await handle.sync() } finally { await handle.close() }
}

export async function readOptional(path: string): Promise<string | null> {
  try { return await readFile(path, 'utf8') } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

function transactionHash(payload: TransactionPayload): string {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex')
}

export async function applyPendingTransaction(): Promise<void> {
  const raw = await readOptional(TRANSACTION_PATH)
  if (raw === null) return
  const transaction = JSON.parse(raw) as TransactionPayload & { hash: string }
  const { hash, ...payload } = transaction
  if (payload.version !== 1 || payload.targets?.yaml !== resolve(DB_PATH) || payload.targets?.csv !== resolve(CSV_PATH) ||
    typeof payload.after?.yaml !== 'string' || typeof payload.after?.csv !== 'string' ||
    !(payload.before?.yaml === null || typeof payload.before?.yaml === 'string') ||
    !(payload.before?.csv === null || typeof payload.before?.csv === 'string') || transactionHash(payload) !== hash) {
    throw new Error('Invalid pending database transaction; manual recovery required')
  }
  const pending = upgradeHousehold(parseDatabase(payload.after.yaml), decodeDataPoints(payload.after.csv), deriveMonthBounds([]).currentMonth)
  validatePoints(pending.points, validateDatabase(pending.db), true)
  const currentYaml = await readOptional(DB_PATH)
  const currentCsv = await readOptional(CSV_PATH)
  if (![payload.before.yaml, payload.after.yaml].includes(currentYaml) || ![payload.before.csv, payload.after.csv].includes(currentCsv)) {
    throw new Error('Live files conflict with pending database transaction; manual recovery required')
  }
  await mkdir(dirname(CSV_PATH), { recursive: true })
  await writeFileAtomic(DB_PATH, payload.after.yaml, { fsync: true })
  await syncDirectory(DB_PATH)
  await writeFileAtomic(CSV_PATH, payload.after.csv, { fsync: true })
  await syncDirectory(CSV_PATH)
  await unlink(TRANSACTION_PATH)
  await syncDirectory(TRANSACTION_PATH)
}

async function _writePair(db: Database, points: DataPoint[]): Promise<void> {
  const yaml = encodeAndCache(db)
  await _snapshotPriorState(DB_PATH)
  await _snapshotPriorState(CSV_PATH)
  const payload: TransactionPayload = {
    version: 1,
    targets: { yaml: resolve(DB_PATH), csv: resolve(CSV_PATH) },
    before: { yaml: await readOptional(DB_PATH), csv: await readOptional(CSV_PATH) },
    after: { yaml, csv: encodeDataPoints(points) },
  }
  await mkdir(dirname(DB_PATH), { recursive: true })
  await writeFileAtomic(TRANSACTION_PATH, JSON.stringify({ ...payload, hash: transactionHash(payload) }), { fsync: true, mode: 0o600 })
  await syncDirectory(TRANSACTION_PATH)
  await applyPendingTransaction()
}
