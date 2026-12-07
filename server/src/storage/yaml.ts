import { HTTPException } from 'hono/http-exception'
import { stringify } from 'yaml'
import type { Database } from '../models/index.js'

export const MAX_YAML_BYTES = 5 * 1024 * 1024

export function encodeDatabase(db: Database) {
  const raw = stringify(db, { lineWidth: 0 })
  if ((db.budget || db.review || db.planning || db.receipts) && Buffer.byteLength(raw) > MAX_YAML_BYTES) {
    throw new HTTPException(413, { message: 'Database exceeds the 5 MiB YAML import limit' })
  }
  return raw
}
