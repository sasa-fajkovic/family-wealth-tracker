import type { BudgetOccurrence, BudgetRule, HouseholdLink } from '../../../contracts/budget.js'
import type { Database, DataPoint } from '../models/index.js'
import { indexObservations, type ObservationIndex } from './observations.js'

function toCents(value: number) {
  const cents = Math.round(value * 100)
  if (!Number.isSafeInteger(cents)) throw new RangeError('Household amount exceeds safe cent precision')
  return cents
}

export function budgetLinks(db: Database, points: readonly DataPoint[] | ObservationIndex) {
  const assets = new Map(db.assets.map(asset => [asset.id, asset]))
  const people = new Map(db.persons.map(person => [person.id, person.name]))
  let index: ObservationIndex | undefined

  return (rule: BudgetRule, row: BudgetOccurrence) => {
    if (!rule.asset_id) return row
    const asset = assets.get(rule.asset_id)
    if (!asset) throw new RangeError('Budget item references a missing household item')
    const { id: asset_id, name, person_id: owner_id } = asset
    const details = { asset_id, name, owner_id, owner: people.get(owner_id) ?? owner_id, ...(asset.closed_at && { closed_at: asset.closed_at }) }
    index ??= indexObservations(points)
    const point = index.latest(asset_id, row.month)
    let link: HouseholdLink
    if (row.bucket === 'income') {
      const current = point?.year_month === row.month ? point : undefined
      link = {
        ...details, kind: 'income', archived: !!asset.archived, expected_cents: row.amount_cents,
        received_cents: current ? toCents(current.value) : null,
        receipt: current ? { id: current.id, updated_at: current.updated_at } : null,
      }
      return { ...row, link, amount_cents: link.received_cents ?? link.expected_cents }
    }
    link = {
      ...details, kind: 'debt', balance_cents: point ? toCents(point.value) : null,
      balance_month: point?.year_month ?? null,
    }
    return { ...row, link }
  }
}

export type BudgetLinks = ReturnType<typeof budgetLinks>
