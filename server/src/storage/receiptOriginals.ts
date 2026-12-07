import { createHash, randomUUID } from 'node:crypto'
import { dirname, join } from 'node:path'
import { constants } from 'node:fs'
import { lstat, mkdir, open, rename, rm } from 'node:fs/promises'
import { HTTPException } from 'hono/http-exception'
import { hash } from '../models/review.js'
import { DB_PATH } from './index.js'
import { maxReceiptBytes } from '../models/receipts.js'

const directory = join(dirname(DB_PATH), 'receipt-originals')
export const receiptHash = (data: Buffer) => createHash('sha256').update(data).digest('hex')
const filename = (id: string) => join(directory, hash.parse(id))

export async function storeOriginal(id: string, data: Buffer) {
  await mkdir(directory, { mode: 0o700, recursive: true })
  if (!(await lstat(directory)).isDirectory()) throw new HTTPException(500, { message: 'Receipt storage is unavailable' })
  const temp = join(directory, '.' + randomUUID())
  const file = await open(temp, 'wx', 0o600)
  try {
    try { await file.writeFile(data); await file.sync() } finally { await file.close() }
    await rename(temp, filename(id))
  } finally { await rm(temp, { force: true }) }
  const folder = await open(directory, 'r')
  try { await folder.sync() } finally { await folder.close() }
}

export async function getOriginal(id: string, expectedBytes: number) {
  const missing = () => new HTTPException(410, { message: 'Original unavailable. Restore the complete data backup or upload these same bytes again.' })
  try {
    if (!(await lstat(directory)).isDirectory()) throw missing()
    const file = await open(filename(id), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      const meta = await file.stat()
      if (meta.isFile() && meta.size === expectedBytes && meta.size <= maxReceiptBytes) {
        const data = await file.readFile()
        if (receiptHash(data) === id) return data
      }
    } finally { await file.close() }
  } catch { throw missing() }
  throw missing()
}
