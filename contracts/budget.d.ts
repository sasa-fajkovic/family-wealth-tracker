import type { IconId } from '../server/src/shared/icons.js'

export type Every = 2 | 3 | 6 | 12 | 24
export type Payment = 'direct-debit' | 'manual'

export interface CostLine {
  id: string
  name: string
  category_id: string
  amount_cents: number
  day?: number
  icon?: IconId
  person_id?: string
  property_id?: string
  payment?: Payment
  every?: 0 | Every
  pocket_id?: string
  note?: string
}
export interface CostRepeat extends Omit<CostLine, 'note'> {
  every: Every
  first: string
  since?: string
}
export interface IncomeRepeat {
  asset_id: string
  every: 0 | Every
  first?: string
  since?: string
  amount_cents?: number
  day?: number
}
export interface Repeats {
  costs: CostRepeat[]
  income: IncomeRepeat[]
}
export interface CostChange {
  id: string
  from: string
  amount_cents: number | null
}
export interface PocketLine {
  pocket_id: string
  amount_cents: number
  day?: number
  note?: string
}
export interface WealthLine {
  asset_id: string
  amount_cents: number
  day?: number
  note?: string
}
export interface MonthEntries {
  copied_from?: string
  costs: CostLine[]
  skipped?: CostLine[]
  pockets: PocketLine[]
  wealth: WealthLine[]
  income_days?: Record<string, number>
  income_notes?: Record<string, string>
}
export interface Pocket {
  id: string
  name: string
  description?: string
  icon?: IconId
  icon_color?: string
  person_id?: string
  pays_bills?: true
  open_from: string
  closed_at?: string
}
export type MoveFrom =
  | { kind: 'available' | 'existing' }
  | { kind: 'pocket' | 'wealth'; id: string }
export type MoveTo =
  | { kind: 'available' }
  | { kind: 'pocket'; id: string }
  | { kind: 'wealth'; id?: string }
  | { kind: 'spent'; category_id?: string }
export interface MovementInput {
  date: string
  from: MoveFrom
  to: MoveTo
  amount_cents: number
  note?: string
}
export interface Movement extends MovementInput {
  id: string
  note: string
  booked_at?: string
}
export interface Budget {
  version: 2
  months: Record<string, MonthEntries>
  pockets: Pocket[]
  movements: Movement[]
  repeats?: Repeats
  changes?: CostChange[]
}
export interface BudgetState {
  revision: string
  budget: Budget
}

interface Dated {
  day?: number
  date: string | null
  note?: string
}
interface Compared {
  amount_cents: number
  previous_cents: number | null
}
export interface IncomeRow extends Dated, Compared {
  asset_id: string
  name: string
  owner_id: string
  owner: string
  category_id: string
  category: string
  color: string
  icon?: IconId
  icon_color?: string
  every?: 0 | Every
  continued?: true
  earlier?: string
  closed?: true
}
export interface CostRow extends CostLine, Dated, Compared {
  owner?: string
  category: string
  color: string
  category_icon?: IconId
  pocket?: string
  ended?: true
  continued?: true
  earlier?: string
  next_change?: Omit<CostChange, 'id'>
}
export interface RepeatRow {
  id: string
  name: string
  every: Every
  next: string
  change_in: string
  continued?: true
  day?: number
  amount_cents: number
  category_id: string
  category: string
  color: string
  icon?: IconId
  category_icon?: IconId
  icon_color?: string
  person_id?: string
  owner?: string
  property_id?: string
  payment?: Payment
  pocket_id?: string
  pocket?: string
}
export interface PocketBill {
  id: string
  name: string
  owner?: string
  amount_cents: number
  every: 1 | Every
  next: string
  day?: number
  share_cents: number
}
export interface PocketRow extends Pocket, Dated, Compared {
  owner?: string
  opening_cents: number
  in_cents: number
  out_cents: number
  balance_cents: number
  bills?: PocketBill[]
  needed_cents?: number
  short?: { month: string; amount_cents: number }
  auto?: true
  expected_cents?: number
}
export interface PocketPayment {
  id: string
  date: string
  pocket_id: string
  pocket: string
  amount_cents: number
  note: string
}
export interface WealthRow extends Dated, Compared {
  asset_id: string
  name: string
  owner: string
  kind: 'asset' | 'liability'
  color: string
  icon?: IconId
  icon_color?: string
  paid?: PocketPayment[]
  closed?: true
}
export interface LedgerEnd {
  kind: 'income' | 'available' | 'existing' | 'pocket' | 'wealth' | 'cost' | 'spent'
  id?: string
  label?: string
  owner?: string
  category?: string
}
export interface LedgerLine {
  id: string
  source: 'plan' | 'move'
  date: string | null
  from: LedgerEnd
  to: LedgerEnd
  amount_cents: number
  note: string
  booked?: true
}
export type BudgetTotals = Record<
  'income_cents' | 'costs_cents' | 'from_pockets_cents' | 'pockets_cents' | 'wealth_cents' | 'moved_in_cents' | 'moved_out_cents'
  | 'left_cents' | 'spent_cents' | 'kept_cents', number>
export interface BudgetMonth {
  revision: string
  month: string
  filled: boolean
  copied_from?: string
  uncopied_moves_cents?: number
  copy_from?: string
  filled_months: string[]
  unbalanced_months: { month: string; left_cents: number }[]
  totals: BudgetTotals
  income: IncomeRow[]
  costs: CostRow[]
  open_costs?: CostRow[]
  skipped?: CostRow[]
  pockets: PocketRow[]
  wealth: WealthRow[]
  open_debts?: WealthRow[]
  paid_items?: WealthRow[]
  ledger: LedgerLine[]
  later: { costs: RepeatRow[]; income: RepeatRow[] }
  monthly_income: string[]
  expected?: Pick<BudgetMonth, 'income' | 'costs' | 'wealth'>
  closed?: Partial<Pick<BudgetMonth, 'income' | 'costs' | 'wealth'>>
}

export interface RepeatEdit {
  every: 0 | 1 | Every
  first?: string
}
export interface IncomeEdit {
  asset_id: string
  amount_cents?: number | null
  day?: number | null
  note?: string | null
  repeat?: RepeatEdit
  later?: true
}
export interface CostEdit {
  id?: string
  name?: string
  category_id?: string
  category?: string
  amount_cents?: number | null
  day?: number | null
  note?: string | null
  icon?: IconId | null
  person_id?: string | null
  property_id?: string | null
  payment?: Payment | null
  repeat?: RepeatEdit
  pocket_id?: string | null
  pocket?: string
  share_cents?: number
  later?: true
  skip?: boolean
  add?: true
  reopen?: true
}
export interface PocketEdit {
  pocket_id?: string
  pocket?: string
  amount_cents?: number | null
  day?: number | null
  note?: string | null
}
export interface WealthEdit {
  asset_id: string
  amount_cents?: number | null
  day?: number | null
  note?: string | null
}
export interface MonthEdit {
  revision?: string
  income?: IncomeEdit[]
  costs?: CostEdit[]
  pockets?: PocketEdit[]
  wealth?: WealthEdit[]
}
export interface MonthCopy {
  revision: string
  from: string
}
export interface PocketInput {
  name: string
  description?: string
  icon?: IconId
  icon_color?: string
  person_id?: string
  pays_bills?: true
  open_from?: string
  starting?: { date: string; amount_cents: number }
}
export interface PocketPatch {
  name?: string
  description?: string | null
  icon?: IconId | null
  icon_color?: string | null
  person_id?: string | null
  pays_bills?: true | null
  open_from?: string
  closed_at?: string | null
}
export interface PocketHistory {
  pocket: Pocket & { owner?: string }
  lines: (LedgerLine & { month: string; delta_cents: number; balance_cents: number })[]
}
export interface MonthSummary {
  month: string
  filled: boolean
  totals: BudgetTotals
  categories: { category_id: string; category: string; color: string; icon?: IconId; amount_cents: number }[]
}
export interface BudgetOverview {
  month: BudgetMonth
  history: MonthSummary[]
}
