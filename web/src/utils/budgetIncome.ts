import type { BalanceMonth } from '../types'

export interface IncomeChoice {
  id: string
  name: string
  person: string
  category: string
  color: string
  cents: number | null
}

export function incomeChoices({ entries, categories, persons }: BalanceMonth): IncomeChoice[] {
  const sources = new Map(categories.filter(c => c.type === 'cash-inflow').map(c => [c.id, c]))
  const people = new Map(persons.map(p => [p.id, p.name]))
  const choices: IncomeChoice[] = []
  for (const entry of entries) {
    const category = sources.get(entry.category_id)
    if (!category || entry.value === null) continue
    const cents = Math.round(entry.value * 100)
    choices.push({
      id: entry.asset_id,
      name: entry.name,
      category: category.name,
      color: category.color,
      person: people.get(entry.person_id) ?? entry.person_id,
      cents: Number.isSafeInteger(cents) ? cents : null,
    })
  }
  return choices.sort((a, b) => a.person.localeCompare(b.person) || a.name.localeCompare(b.name))
}

export type IncomeDraft = { cents: number; label: string; category: string }

export function chosenIncome(choices: IncomeChoice[], selected: Set<string>): IncomeDraft | null {
  const rows = choices.filter(row => selected.has(row.id))
  if (!rows.length || rows.length !== selected.size) return null
  let cents = 0
  for (const row of rows) {
    if (row.cents === null) return null
    cents += row.cents
    if (!Number.isSafeInteger(cents)) return null
  }
  if (cents < 0) return null
  return {
    cents,
    label: rows.every(row => row.name === rows[0].name) ? rows[0].name : '',
    category: rows.every(row => row.category === rows[0].category) ? rows[0].category : '',
  }
}
