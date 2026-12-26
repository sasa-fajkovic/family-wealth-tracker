import assert from 'node:assert/strict'
import test from 'node:test'
import { changedMonths, dueMonths, everyLabel, everyText, intervals, isRunning, nextDue, planEnd, plannedPrice, removeLabel, repeatEdit, repeatText } from '../src/utils/repeats.ts'

const data = { month: '2026-12', filled: true, filled_months: ['2026-11', '2026-12'] }
const quarterly = { every: 3, next: '2027-01' }

test('just once comes first, and every interval has a name that also reads well inside a sentence', () => {
  assert.deepEqual(intervals.map(everyLabel), ['Just once', 'Every month', 'Every 2 months', 'Every 3 months', 'Every 6 months', 'Every year', 'Every 2 years'])
  assert.equal(everyText(12), 'every year')
})

test('the month after a payment is found from any month of the schedule', () => {
  const due = after => nextDue({ every: 3, first: '2026-11' }, after)
  assert.deepEqual(['2026-05', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02'].map(due), ['2026-11', '2026-11', '2027-02', '2027-02', '2027-02', '2027-05'])
  assert.equal(nextDue({ every: 12, first: '2026-01' }, '2026-01'), '2027-01')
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

test('the hint names the months that change', () => {
  const later = { ...data, filled_months: [...data.filled_months, '2027-01', '2027-03'] }
  const monthly = { every: 1, next: '2026-12' }
  const once = { every: 0, next: '2026-12' }
  const due = { every: 3, next: '2026-12' }
  assert.equal(changedMonths(data, once), 'This only changes December 2026.')
  assert.equal(changedMonths(data, once, once), 'This only changes December 2026.')
  assert.equal(changedMonths(data, monthly), 'This changes December 2026 and later months that are not filled yet.')
  assert.equal(changedMonths(data, monthly, monthly), 'This changes December 2026 and later months that are not filled yet.')
  assert.equal(changedMonths(later, monthly, monthly), 'This only changes December 2026.')
  assert.equal(changedMonths(data, quarterly), 'Planned for January 2027 and then every 3 months.')
  assert.equal(changedMonths(later, quarterly), 'Planned for January 2027 and then every 3 months, also in months that are already filled.')
  assert.equal(changedMonths(later, { every: 3, next: '2027-02' }), 'Planned for February 2027 and then every 3 months.')
  assert.equal(changedMonths(later, { every: 2, next: '2027-05' }, due), 'Planned for May 2027 and then every 2 months.')
  assert.equal(changedMonths(data, once, due), 'This keeps it in December 2026 and removes it from later months.')
  assert.equal(changedMonths(data, due, due), 'This changes December 2026 and later months that are not filled yet.')
  assert.equal(changedMonths(later, due, due), 'This changes December 2026 and later months that are not filled yet.')
  assert.equal(changedMonths(later, due, due, { continued: true }), 'This only changes December 2026.')
  assert.equal(changedMonths(data, quarterly, quarterly), 'This changes January 2027 and later months that are not filled yet.')
})

test('the hint says when a repeating item becomes monthly in one filled month only', () => {
  const monthly = { every: 1, next: '2026-12' }
  const yearly = { every: 12, next: '2026-12' }
  const later = { ...data, filled_months: [...data.filled_months, '2027-03'] }
  const unfilled = { ...data, filled: false }
  const keeps = 'This keeps it in December 2026, but it no longer comes every year. Months that are already filled do not change.'
  assert.equal(changedMonths(later, monthly, yearly), keeps)
  assert.equal(changedMonths(later, monthly, yearly, undefined, { income: true }), keeps)
  assert.equal(changedMonths(unfilled, monthly, yearly, undefined, { income: true }), keeps)
  assert.equal(changedMonths(data, monthly, yearly), 'This changes December 2026 and later months that are not filled yet.')
})

test('the hint for a monthly item stops at the next filled month', () => {
  const monthly = { every: 1, next: '2026-12' }
  const later = { ...data, filled_months: [...data.filled_months, '2027-03'] }
  assert.equal(changedMonths(later, monthly, monthly), 'This changes December 2026 and later months before March 2027 that have no amount yet.')
  assert.equal(changedMonths(data, monthly, monthly, undefined, { income: true }), 'This changes December 2026 and later months that have no amount yet.')
  assert.equal(changedMonths({ ...data, filled: false }, monthly, monthly, undefined, { income: true }), 'This only changes December 2026.')
})

test('a monthly item runs once another month has it, and ends with its last month', () => {
  const alone = { previous_cents: null }
  assert.deepEqual([alone, { previous_cents: 900 }, { ...alone, continued: true }, { ...alone, every: 3 }, { ...alone, every: 0 }, { previous_cents: 900, every: 0, ended: true }].map(isRunning), [false, true, true, true, false, true])
  const monthly = { every: 1, next: '2026-12' }
  const last = { every: 0, next: '2026-12' }
  assert.equal(changedMonths(data, last, monthly, undefined, { running: true }), 'December 2026 is the last month. Earlier months keep it.')
  assert.equal(changedMonths(data, last, monthly), 'This keeps it in December 2026 and removes it from later months.')
  assert.deepEqual([{}, { every: 0 }, { every: 0, ended: true }, { every: 3, ended: true }].map(row => repeatText(row, '2026-12')), [undefined, 'just once', 'ends after December 2026', 'every 3 months'])
  assert.deepEqual([removeLabel(monthly), removeLabel(monthly, true), removeLabel(last, true), removeLabel(quarterly)], ['Remove', 'Stop or remove…', 'Remove', 'Stop or remove…'])
})

test('a planned price or end of a monthly item is told with its month', () => {
  const dearer = { next_change: { from: '2027-08', amount_cents: 5000 } }
  const ends = { next_change: { from: '2027-01', amount_cents: null } }
  assert.deepEqual([dearer, ends].map(row => repeatText(row, '2026-12')), ['50,00\u00a0€ from August 2027', 'ends after December 2026'])
  assert.deepEqual([dearer, ends, {}].map(planEnd), [undefined, '2026-12', undefined])
  assert.deepEqual([dearer, ends, {}].map(plannedPrice), ['50,00\u00a0€ from August 2027', undefined, undefined])
})

test('the hint names an earlier month that is not filled when it changes too', () => {
  const due = { every: 3, next: '2027-04' }
  const april = { month: '2027-04', filled: true, filled_months: ['2026-12', '2027-04'] }
  const earlier = { earlier: '2027-01' }
  const also = ' This also changes earlier months that are not filled yet, starting with January 2027.'
  assert.equal(changedMonths(april, due, due, earlier), 'This changes April 2027 and later months that are not filled yet.' + also)
  assert.equal(changedMonths(april, { every: 0, next: '2027-04' }, due, earlier), 'This keeps it in April 2027 and removes it from later months.' + also)
  assert.equal(changedMonths(april, due, due, { ...earlier, continued: true }), 'This only changes April 2027.')
  assert.equal(changedMonths(april, { every: 6, next: '2027-04' }, due, { ...earlier, continued: true }), 'Planned for April 2027 and then every 6 months.' + also)
})
