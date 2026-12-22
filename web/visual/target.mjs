import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '../..')

export const fixedDate = '2024-02-15T10:00:00Z'
export const household = resolve(process.env.VISUAL_HOUSEHOLD ?? root + '/docs/demo/fictional-fixture/data')
export const storageState = root + '/web/.visual/storage-state.json'
