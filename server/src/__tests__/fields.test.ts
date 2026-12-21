import { test } from 'node:test'
import assert from 'node:assert/strict'
import { balanceValue, displayName, growthSchema } from '../models/fields.js'
import type { Category, Database } from '../models/index.js'
import { accountsSchema, validatePoints } from '../models/validation.js'

test('validates currency precision, rates and visible names', () => {
  for (const bad of [0.123, 123.0001, NaN, Infinity, -Infinity, 1e17, '', '12.3', null]) {
    assert.equal(balanceValue.safeParse(bad).success, false)
  }
  for (const good of [-1.12, -0.29, 0, 0.1, 1.15, 12345.67]) assert.equal(balanceValue.parse(good), good)
  for (const bad of [-1.01, 1.01, Infinity, NaN]) assert.equal(growthSchema.safeParse(bad).success, false)
  for (const bad of [' ', '\u200b', 'ab\u0000c', 'test\nname']) assert.equal(displayName.safeParse(bad).success, false)
  assert.equal(displayName.parse('  Željka  '), 'Željka')
})

test('normalizes and checks IBANs without converting account identifiers into numbers', () => {
  const account = { kind: 'iban', number: 'de89 3704 0044 0532 0130 00' }
  const normalized = { ...account, number: 'DE89370400440532013000' }
  const trading = { kind: 'trading', number: '0001-A' }
  assert.deepEqual(accountsSchema.parse([account, trading]), [normalized, trading])
  assert.equal(accountsSchema.safeParse([account, normalized]).success, false)
  assert.equal(accountsSchema.safeParse([{ ...account, number: 'DE00370400440532013000' }]).success, false)
  assert.equal(accountsSchema.safeParse([{ ...trading, number: '123<script>' }]).success, false)
})

test('validates totals, signed changes and cumulative income before saving them', () => {
  const created_at = '2026-01-01T00:00:00Z'
  const asset = { id: 'a', person_id: 'p', category_id: 'c', name: 'Account', projected_yearly_growth: null, created_at }
  const database = (type: Category['type']): Database => ({
    categories: [{ id: 'c', type, name: 'Group', color: '#123456', projected_yearly_growth: 0 }],
    persons: [{ id: 'p', name: 'Sam' }], assets: [asset, { ...asset, id: 'b' }],
  })
  const value = 30_000_000_000_000
  const opening = { id: 'p1', asset_id: 'a', value, year_month: '2026-01', created_at, updated_at: created_at }
  const next = { ...opening, id: 'p2', year_month: '2026-02' }
  assert.doesNotThrow(() => validatePoints([opening, next], database('asset')))
  assert.throws(() => validatePoints([opening, next], database('cash-inflow')), /exact cents/)
  assert.throws(() => validatePoints([opening, { ...next, asset_id: 'b' }], database('asset')), /exact cents/)
  assert.throws(() => validatePoints([opening, { ...next, value: -value }], database('asset')), /exact cents/)
})
