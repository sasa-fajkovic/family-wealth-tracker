import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

const root = join(import.meta.dirname, '../..')

test('the Docker image gets every public file', () => {
  const allowed = readFileSync(join(root, '.dockerignore'), 'utf8').split('\n').flatMap(line => /^!web\/public\/(.+)$/.exec(line)?.[1] ?? [])
  assert.deepEqual(allowed.sort(), readdirSync(join(root, 'web/public')).filter(name => !name.startsWith('.')).sort())
})
