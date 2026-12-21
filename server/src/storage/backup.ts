import { readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve, basename } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { HTTPException } from 'hono/http-exception'

function buildBackupName(targetBasename: string): string {
  // Trusted name: derived from the target file we're replacing, not the upload.
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}_${pad(now.getMinutes())}_${pad(now.getSeconds())}`
  // Random suffix prevents any chance of collision (sub-second double-import).
  const suffix = randomUUID().slice(0, 8)
  return `backup_${stamp}_${suffix}_${targetBasename}`
}

export async function writeBackupAndVerify(targetPath: string, originalBytes: Buffer): Promise<{ path: string; hash: string }> {
  const backupName = buildBackupName(basename(targetPath))
  const backupPath = resolve(dirname(targetPath), backupName)

  // Use 'wx' so an exceedingly unlikely collision fails cleanly rather than overwriting an existing backup.
  await writeFile(backupPath, originalBytes, { flag: 'wx', mode: 0o600, flush: true })

  const verify = await readFile(backupPath)
  if (verify.length !== originalBytes.length) {
    throw new HTTPException(500, { message: `Backup verification failed: size mismatch (${verify.length} vs ${originalBytes.length})` })
  }
  const expected = createHash('sha256').update(originalBytes).digest('hex')
  const actual = createHash('sha256').update(verify).digest('hex')
  if (actual !== expected) {
    throw new HTTPException(500, { message: 'Backup verification failed: hash mismatch' })
  }
  return { path: backupPath, hash: expected }
}
