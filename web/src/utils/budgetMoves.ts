import type { BudgetAction, BudgetForm } from '../composables/useActionDialog'
import type { BudgetMonth, LedgerEnd, LedgerLine, MoveFrom, MoveTo } from '../types/budget'
import { tr } from '../i18n.ts'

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

export function balancePreview(data: BudgetMonth, move: MoveSketch) {
  return [move.from, move.to].flatMap(key => {
    const pocket = data.pockets.find(row => endKey({ kind: 'pocket', id: row.id }) === key)
    if (!pocket && key !== 'available') return []
    const before = pocket ? pocket.balance_cents : data.totals.left_cents
    return [{ key, name: pocket?.name ?? tr('incomeLeft'), before, after: before + effect(move, key, data.month) }]
  })
}
