import type { BudgetAction, BudgetForm } from '../composables/useActionDialog'
import type { HouseholdMonth } from '../types'
import type { BudgetMonth, LedgerEnd, LedgerLine, MoveFrom, MoveTo } from '../types/budget'
import { tr } from '../i18n.ts'
import { isActiveItem } from './household.ts'
import { itemNames } from './itemNames.ts'

type End = Pick<LedgerEnd, 'kind' | 'id'>
export interface MoveSketch {
  month: string
  from: string
  to: string
  amount: number
}

export function endKey({ kind, id }: End) {
  return id && (kind === 'pocket' || kind === 'wealth') ? `${kind}:${id}` : kind
}

function owned(key: string) {
  const [kind, id] = key.split(':')
  if (id && (kind === 'pocket' || kind === 'wealth')) return { kind, id } as const
}

export function moveFrom(key: string): MoveFrom {
  return owned(key) ?? { kind: key === 'existing' ? 'existing' : 'available' }
}

export function moveTo(key: string, category_id: string): MoveTo {
  if (key === 'spent') return { kind: 'spent', ...(category_id && { category_id }) }
  return owned(key) ?? { kind: key === 'wealth' ? 'wealth' : 'available' }
}

export function endLabel({ kind, label, owner, category }: LedgerEnd) {
  if (kind === 'available') return tr('incomeLeft')
  if (kind === 'existing') return tr('moneyYouAlreadyHad')
  if (kind === 'spent') return category ? `${tr('spent')} · ${category}` : tr('spent')
  if (kind === 'wealth' && !label) return tr('investingAndLoans')
  return [label, owner].filter(Boolean).join(' · ')
}

export function monthMoves({ ledger, costs }: Pick<BudgetMonth, 'ledger' | 'costs'>) {
  const amounts = new Map(costs.map(({ id, amount_cents }) => [id, amount_cents]))
  return ledger.filter(({ source, from }) => source === 'move' || from.kind === 'pocket').sort((a, b) => b.amount_cents - a.amount_cents)
    .map(line => line.to.kind === 'cost' ? { ...line, amount_cents: amounts.get(line.to.id!) ?? line.amount_cents } : line)
}

export function lineForm({ id, source }: Pick<LedgerLine, 'id' | 'source'>): Pick<BudgetAction, 'form' | 'id'> {
  if (source === 'move') return { form: 'move', id }
  const [form, item] = id.split(':')
  return { form: form as BudgetForm, id: item }
}

function effect(move: MoveSketch | undefined, key: string, month: string) {
  if (!move || (key === 'available' ? move.month !== month : move.month > month)) return 0
  return (move.to === key ? move.amount : 0) - (move.from === key ? move.amount : 0)
}

export function withoutMove(data: BudgetMonth, move?: MoveSketch): BudgetMonth {
  return {
    ...data,
    pockets: data.pockets.map(row => ({ ...row, balance_cents: row.balance_cents - effect(move, 'pocket:' + row.id, data.month) })),
    totals: { ...data.totals, left_cents: data.totals.left_cents - effect(move, 'available', data.month) },
  }
}

export interface ItemPlace {
  value: string
  name: string
  cents: number
  debt: boolean
}

export function itemPlaces({ assets, categories, persons, balances, month }: HouseholdMonth): ItemPlace[] {
  const debts = new Map(categories.filter(({ type }) => type === 'asset' || type === 'liability').map(({ id, type }) => [id, type === 'liability']))
  const values = new Map(balances.map(row => [row.asset_id, row.value ?? row.previous?.value ?? 0]))
  const name = itemNames({ assets, persons })
  return assets.filter(asset => debts.has(asset.category_id) && isActiveItem(asset, month)).map(asset => {
    const debt = debts.get(asset.category_id)!
    const cents = Math.round((values.get(asset.id) ?? 0) * 100)
    return { value: endKey({ kind: 'wealth', id: asset.id }), name: name(asset), cents: debt ? Math.max(0, -cents) : cents, debt }
  })
}

function itemPreview({ value, name, cents, debt }: ItemPlace, { to, amount }: MoveSketch) {
  const change = (value === to) === debt ? -amount : amount
  return { key: value, name, before: cents, after: debt ? Math.max(0, cents + change) : cents + change }
}

export function balancePreview(data: BudgetMonth, move: MoveSketch, items: ItemPlace[] = []) {
  return [move.from, move.to].flatMap(key => {
    const item = items.find(({ value }) => value === key)
    if (item) return [itemPreview(item, move)]
    const pocket = data.pockets.find(row => endKey({ kind: 'pocket', id: row.id }) === key)
    if (!pocket && key !== 'available') return []
    const before = pocket ? pocket.balance_cents : data.totals.left_cents
    return [{ key, name: pocket?.name ?? tr('incomeLeft'), before, after: before + effect(move, key, data.month) }]
  })
}
