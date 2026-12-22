import type { BudgetMonth, LedgerEnd, MoveFrom, MoveTo } from '../types/budget'
import { tr } from '../i18n.ts'

type End = Pick<LedgerEnd, 'kind' | 'id'>
export interface MoveSketch {
  month: string
  from: string
  to: string
  amount: number
}

export function endKey({ kind, id }: End) {
  return kind === 'pocket' || kind === 'wealth' ? `${kind}:${id}` : kind
}

function owned(key: string) {
  const [kind, id] = key.split(':')
  if (id && (kind === 'pocket' || kind === 'wealth')) return { kind, id } as const
}

export function moveFrom(key: string): MoveFrom {
  return owned(key) ?? { kind: key === 'existing' ? 'existing' : 'available' }
}

export function moveTo(key: string, category_id: string): MoveTo {
  return owned(key) ?? (key === 'spent' ? { kind: 'spent', ...(category_id && { category_id }) } : { kind: 'available' })
}

export function endLabel({ kind, label, owner, category }: LedgerEnd) {
  if (kind === 'available') return tr('toAllocate')
  if (kind === 'existing') return tr('moneyYouAlreadyHad')
  if (kind === 'spent') return category ? `${tr('spent')} · ${category}` : tr('spent')
  return [label, owner].filter(Boolean).join(' · ')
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

export function balancePreview(data: BudgetMonth, move: MoveSketch) {
  return [move.from, move.to].flatMap(key => {
    const pocket = data.pockets.find(row => endKey({ kind: 'pocket', id: row.id }) === key)
    if (!pocket && key !== 'available') return []
    const before = pocket ? pocket.balance_cents : data.totals.left_cents
    return [{ key, name: pocket?.name ?? tr('leftToAllocate'), before, after: before + effect(move, key, data.month) }]
  })
}
