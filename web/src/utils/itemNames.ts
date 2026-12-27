import { sharesName } from '../../../server/src/shared/household.ts'
import type { Asset, HouseholdMonth } from '../types'

export function itemNames({ assets, persons }: Pick<HouseholdMonth, 'assets' | 'persons'>) {
  const people = new Map(persons.map(person => [person.id, person.name]))
  return (item: Asset) => sharesName(assets, item) ? `${item.name} · ${people.get(item.person_id)}` : item.name
}
