import type { CostRow, IncomeRow, MonthEdit, PocketRow, WealthRow } from '../types/budget'
import type { IconId } from '../types'
import { tr } from '../i18n'
import { budgetMoney } from '../utils/budget'
import { lineKey, type LineKey, type LineKind } from '../utils/budgetAmounts'

export const planParts = ['income', 'costs', 'pockets', 'wealth'] as const
export type PlanPart = typeof planParts[number]

export interface PlanLine {
  key: LineKey
  kind: LineKind
  id: string
  name: string
  detail?: string
  type: 'income' | 'costs' | 'pocket' | 'asset' | 'liability'
  icon?: IconId
  color: string
  itemColor?: string
  date: string | null
  cents: number
  previous: number | null
  was?: 'lastSetAside'
  restore: MonthEdit
}

export function incomeLine(row: IncomeRow): PlanLine {
  const { asset_id, name, owner, icon, color, icon_color, date, day, amount_cents, previous_cents } = row
  return {
    key: lineKey('income', asset_id), kind: 'income', id: asset_id, name, detail: owner, type: 'income', icon, color, itemColor: icon_color, date,
    cents: amount_cents, previous: previous_cents, restore: { income: [{ asset_id, amount_cents, day }] },
  }
}

export function costLine(row: CostRow): PlanLine {
  const { id, name, category_id, icon, category_icon, color, date, day, property_id, amount_cents, previous_cents } = row
  return {
    key: lineKey('cost', id), kind: 'cost', id, name, type: 'costs', icon: icon ?? category_icon, color, date,
    cents: amount_cents, previous: previous_cents, restore: { costs: [{ id, name, category_id, amount_cents, day, icon, property_id }] },
  }
}

export function pocketLine(row: PocketRow, color: string): PlanLine {
  const { id, name, icon, icon_color, amount_cents, previous_cents, balance_cents } = row
  return {
    key: lineKey('pocket', id), kind: 'pocket', id, name, detail: tr('balanceIs', { amount: budgetMoney(balance_cents) }), type: 'pocket', icon, color, itemColor: icon_color, date: null,
    cents: amount_cents, previous: previous_cents, was: 'lastSetAside', restore: { pockets: [{ pocket_id: id, amount_cents }] },
  }
}

export function wealthLine(row: WealthRow): PlanLine {
  const { asset_id, name, owner, kind, icon, color, icon_color, date, day, amount_cents, previous_cents } = row
  return {
    key: lineKey('wealth', asset_id), kind: 'wealth', id: asset_id, name, detail: owner, type: kind, icon, color, itemColor: icon_color, date,
    cents: amount_cents, previous: previous_cents, restore: { wealth: [{ asset_id, amount_cents, day }] },
  }
}
