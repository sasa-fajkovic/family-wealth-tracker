import assert from 'node:assert/strict'
import test from 'node:test'
import { changedMonths, dueMonths, everyLabel, everyText, intervals, repeatEdit, repeatMonth } from '../src/utils/repeats.ts'

const data = { month: '2026-12', filled_months: ['2026-11', '2026-12'] }
const quarterly = { every: 3, next: '2027-01' }

test('every interval has a name that also reads well inside a sentence', () => {
  assert.deepEqual(intervals.map(everyLabel), ['Every month', 'Every 2 months', 'Every 3 months', 'Every 6 months', 'Every year', 'Every 2 years', 'Just once'])
  assert.equal(everyText(12), 'every year')
})

test('the next due month is within one period, and a later one that is already planned stays available', () => {
  assert.deepEqual(dueMonths('2026-12', 3), ['2026-12', '2027-01', '2027-02'])
  assert.equal(dueMonths('2026-12', 24).at(-1), '2028-11')
  assert.deepEqual(dueMonths('2026-12', 1), [])
  assert.deepEqual(dueMonths('2026-12', 0), [])
  assert.deepEqual(dueMonths('2026-12', 2, { every: 2, next: '2027-05' }), ['2026-12', '2027-01', '2027-05'])
  assert.deepEqual(dueMonths('2026-12', 3, { every: 2, next: '2027-05' }), ['2026-12', '2027-01', '2027-02'])
})

test('a schedule is only sent when it is new or changed', () => {
  assert.deepEqual(repeatEdit(quarterly), { every: 3, first: '2027-01' })
  assert.deepEqual(repeatEdit({ every: 1, next: '2026-12' }), { every: 1 })
  assert.equal(repeatEdit(quarterly, quarterly), undefined)
  assert.equal(repeatEdit({ every: 0, next: '2026-12' }, { every: 0, next: '2027-02' }), undefined)
  assert.deepEqual(repeatEdit({ every: 3, next: '2027-02' }, quarterly), { every: 3, first: '2027-02' })
  assert.deepEqual(repeatEdit({ every: 0, next: '2027-01' }, quarterly), { every: 0 })
})

test('a later item opens in its own month once that month is filled', () => {
  assert.equal(repeatMonth(data, '2027-01'), '2026-12')
  assert.equal(repeatMonth({ ...data, filled_months: [...data.filled_months, '2027-01'] }, '2027-01'), '2027-01')
})

test('the hint names the months that change', () => {
  const later = { ...data, filled_months: [...data.filled_months, '2027-01', '2027-03'] }
  const monthly = { every: 1, next: '2026-12' }
  const due = { every: 3, next: '2026-12' }
  assert.equal(changedMonths(data, monthly, monthly), 'This only changes December 2026.')
  assert.equal(changedMonths(data, quarterly), 'Planned for January 2027 and then every 3 months.')
  assert.equal(changedMonths(later, quarterly), 'Planned for January 2027 and then every 3 months, also in months that are already filled.')
  assert.equal(changedMonths(data, { every: 0, next: '2026-12' }, due), 'This keeps it in December 2026 and removes it from later months.')
  assert.equal(changedMonths(data, due, due), 'This changes December 2026 and later months that are not filled yet.')
  assert.equal(changedMonths(later, due, due), 'This only changes December 2026.')
  assert.equal(changedMonths(data, quarterly, quarterly), 'This changes January 2027 and later months that are not filled yet.')
})
