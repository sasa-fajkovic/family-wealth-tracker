export interface HouseholdContents {
  people: number
  categories: number
  accounts: number
  budget_items: number
  pockets: number
  movements: number
  entries: number
  first_month: string | null
  last_month: string | null
  has_scenario: boolean
}

export type RestoreGroup = 'people' | 'categories' | 'accounts' | 'budget_items' | 'pockets' | 'movements' | 'entries'

export interface RestoreChange {
  added: number
  removed: number
  updated: number
}

export interface RestorePreview {
  changes: Record<RestoreGroup, RestoreChange>
  other_changes: ('scenario' | 'activity')[]
  created_at: string
  current: HouseholdContents
  incoming: HouseholdContents
  identical: boolean
  revision: string
}

export interface RestoreResult {
  backup: string
}

export interface ImportSummary {
  ok: true
  backup: string
  bytes: number
  hash: string
  counts: Record<string, number>
}

export interface OrphanReport {
  needs_force: true
  message: string
  orphans: { kind: string; ids: string[] }[]
}
