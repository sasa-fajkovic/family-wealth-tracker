import { basename, dirname, join } from 'node:path'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { HTTPException } from 'hono/http-exception'
import type { RestoreResult } from '../../../contracts/backup.js'
import type { Database, DataPoint } from '../models/index.js'
import { withoutLostRent } from '../models/planning.js'
import { writeBackupAndVerify } from '../storage/backup.js'
import { DB_PATH, mutateDbAndDataPoints, readDbAndDataPoints } from '../storage/index.js'
import {
  MAX_HOUSEHOLD_BYTES, checkedHousehold, contents, householdFile, parseHouseholdFile, previewRestore, restoreRevision,
} from '../storage/householdFile.js'

const router = new Hono()

const checkedCurrent = (db: Database, points: DataPoint[]) => checkedHousehold(withoutLostRent(db), points)

async function currentHousehold() {
  const { db, dataPoints } = await readDbAndDataPoints()
  return checkedCurrent(db, dataPoints)
}

router.get('/export/household', async c => {
  const now = new Date().toISOString()
  const file = householdFile(await currentHousehold(), now)
  c.header('Cache-Control', 'private, no-store')
  c.header('Content-Type', 'application/json; charset=utf-8')
  c.header('Content-Disposition', `attachment; filename="household-${now.slice(0, 10)}.json"`)
  return c.body(file)
})

const uploadLimit = bodyLimit({
  maxSize: MAX_HOUSEHOLD_BYTES,
  onError: c => c.json({ error: 'Choose a backup smaller than 64 MiB.' }, 413),
})

router.post('/import/household', uploadLimit, async c => {
  c.header('Cache-Control', 'private, no-store')
  const preview = c.req.query('preview') === 'true'
  const revision = c.req.header('If-Match')
  if (!preview && !revision) throw new HTTPException(428, { message: 'Preview the backup before restoring it.' })
  const raw = await c.req.text()
  const { household, created_at } = parseHouseholdFile(raw)
  if (preview) {
    const current = await currentHousehold()
    return c.json(previewRestore(current, household, raw, created_at))
  }

  let backup = ''
  await mutateDbAndDataPoints(
    () => household,
    { action: 'household.import', meta: () => ({ backup, ...contents(household) }) },
    async (db, points) => {
      const current = checkedCurrent(db, points)
      if (revision !== `"${restoreRevision(current, raw)}"`) {
        throw new HTTPException(412, { message: 'The household or backup changed. Review the latest preview before restoring.' })
      }
      const previous = householdFile(current, new Date().toISOString())
      const target = join(dirname(DB_PATH), 'household.json')
      backup = basename((await writeBackupAndVerify(target, Buffer.from(previous))).path)
    },
  )
  return c.json({ backup } satisfies RestoreResult)
})

export default router
