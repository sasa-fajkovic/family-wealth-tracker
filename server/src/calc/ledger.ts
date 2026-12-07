import { digest } from '../util/digest.js'
import { budgetMonth } from './budget.js'
import { emptyBudget } from '../models/budget.js'
import type { Budget } from '../models/budget.js'
import type { Database } from '../models/index.js'
import type { Change, Decision, Ledger, Match, Source, Target } from '../models/review.js'

export function allocations(source: Source) {
  const d = source.decision
  if (d.kind === 'split') return d.parts
  if (d.kind === 'occurrence' || d.kind === 'manual_item' || d.kind === 'expense' || d.kind === 'income') {
    return [{ amount_cents: Math.abs(source.amount_cents ?? 0), target: d }]
  }
  return []
}

function matchPlan(plan: Budget, target: Extract<Target, { kind: 'occurrence' }>): Match {
  const row = budgetMonth(plan, target.plan_month).occurrences.find(row => row.id === target.occurrence_id)
  if (!row) throw new RangeError('Planned occurrence is absent from the selected month')
  return { occurrence_id: row.id, plan_month: row.month, label: row.label, category: row.category, bucket: row.bucket }
}

export function assignDecision(ledger: Ledger, source: Source, decision: Decision, plan: Budget) {
  const previous = source.decision
  const priorParts = allocations(source)
  const nextParts = allocations({ ...source, decision })
  for (const related of ledger.sources) {
    const refund = related.decision
    if (refund.kind !== 'refund' || refund.original_id !== source.id) continue
    const index = refund.part ?? 0
    if (priorParts[index] && digest(priorParts[index].target) !== digest(nextParts[index]?.target ?? null)) {
      throw new RangeError('Unlink the refund before changing its original allocation')
    }
  }
  if (previous.kind === 'transfer') {
    const other = ledger.sources.find(s => s.id === previous.counterpart_id)
    if (other?.decision.kind === 'transfer' && other.decision.counterpart_id === source.id) other.decision = { kind: 'unreviewed' }
  }
  source.decision = decision
  source.matches = allocations(source).flatMap(({ target }) => target.kind === 'occurrence' ? [matchPlan(plan, target)] : [])
  if (decision.kind === 'transfer') {
    const other = ledger.sources.find(s => s.id === decision.counterpart_id)
    if (!other || (other.decision.kind !== 'unreviewed' && !(other.decision.kind === 'transfer' && other.decision.counterpart_id === source.id))) {
      throw new RangeError('Transfer counterpart must be available for matching')
    }
    other.decision = { kind: 'transfer', counterpart_id: source.id }
  }
}

export function editLedger(ledger: Ledger, change: Change, db: Database) {
  const plan = db.budget ?? emptyBudget()
  if (change.kind === 'classify') {
    const source = ledger.sources.find(s => s.id === change.source_id)
    if (!source) throw new RangeError('Unknown source')
    assignDecision(ledger, source, change.decision, plan)
    return
  }
  if (change.kind === 'category') {
    if (change.mode === 'total' && change.total_cents === null) throw new RangeError('Enter an amount for total mode')
    const { kind: _kind, ...record } = change
    const index = ledger.categories.findIndex(c => c.month === change.month && c.category === change.category)
    const previous = ledger.categories[index]?.covered_occurrence_ids ?? []
    const eligible = budgetMonth(plan, change.month).occurrences.filter(row => row.bucket === 'flexible' && row.category === change.category)
    if (record.covered_occurrence_ids?.some(id => !previous.includes(id) && !eligible.some(row => row.id === id))) {
      throw new RangeError('Choose covered occurrences from this flexible category and month')
    }
    if (index < 0) ledger.categories.push(record)
    else ledger.categories[index] = record
    return
  }
  const id = 'occurrence_id' in change ? change.occurrence_id : change.id
  for (const source of ledger.sources) {
    const linked = allocations(source).some(({ target }) => (target.kind === 'manual_item' && target.item_id === id) ||
      (target.kind === 'occurrence' && target.occurrence_id === id))
    if (!linked) continue
    if (source.decision.kind === 'split') throw new RangeError('Edit the split allocations to change this source match')
    assignDecision(ledger, source, { kind: 'unreviewed' }, plan)
  }
  const index = ledger.manual.findIndex(m => m.id === id)
  if (change.kind === 'undo_occurrence' || change.kind === 'undo_item') {
    if (index >= 0) ledger.manual.splice(index, 1)
    return
  }
  const record = change.kind === 'occurrence'
    ? { id, ...matchPlan(plan, change), date: change.date, amount_cents: change.amount_cents }
    : { id, label: change.label, category: change.category, bucket: change.bucket, date: change.date, amount_cents: change.amount_cents }
  if (index < 0) ledger.manual.push(record)
  else ledger.manual[index] = record
}

export function parts(source: Source, ledger: Ledger) {
  return allocations(source).map(({ amount_cents, target }, index) => {
    const match = target.kind === 'occurrence' ? source.matches.find(m => m.occurrence_id === target.occurrence_id) : null
    if (target.kind === 'occurrence' && !match) throw new RangeError('Missing confirmed occurrence snapshot')
    const item = target.kind === 'manual_item' ? ledger.manual.find(m => m.id === target.item_id && !m.occurrence_id) : null
    if (target.kind === 'manual_item' && !item) throw new RangeError('Unknown manual item')
    const terms = match ?? item
    const category = terms?.category ?? ('category' in target ? target.category : '')
    const bucket = terms?.bucket ?? (target.kind === 'income' ? 'income' : target.kind === 'expense' && target.bucket === 'fixed' ? 'fixed' : 'flexible')
    return { id: source.id + ':' + index, label: terms?.label ?? source.label, date: source.date!, category, bucket, manual_id: item?.id ?? null,
      occurrence_id: match?.occurrence_id ?? null, amount_cents, source_id: source.id, refund_of: null as string | null }
  })
}

function unique(values: string[], label: string) {
  if (new Set(values).size !== values.length) throw new RangeError('Duplicate ' + label)
}

export function validateLedger(ledger: Ledger, people: { id: string }[]) {
  unique(ledger.manual.map(m => m.id), 'manual payment')
  unique(ledger.categories.map(c => JSON.stringify([c.month, c.category])), 'category total')
  unique(ledger.sources.map(s => s.id), 'source')
  unique(ledger.sources.map(s => JSON.stringify([s.identity, s.ordinal])), 'source identity')
  unique(ledger.sources.flatMap(s => s.matches.map(m => m.occurrence_id)), 'confirmed source for occurrence')
  unique(ledger.sources.flatMap(s => allocations(s).flatMap(p => p.target.kind === 'manual_item' ? [p.target.item_id] : [])), 'confirmed source for manual item')
  unique(ledger.imports.map(b => b.id), 'import')
  const sources = new Map(ledger.sources.map(s => [s.id, s]))
  const owners = new Map<string, string>()
  const personIds = new Set(people.map(person => person.id))
  const refunds = new Map<string, number>()
  for (const record of [...ledger.sources, ...ledger.imports]) {
    const binding = record.provider + ':' + record.owner_id
    if (!personIds.has(record.owner_id) || (owners.has(record.account_id) && owners.get(record.account_id) !== binding)) {
      throw new RangeError('Account must have one provider and an existing owner')
    }
    owners.set(record.account_id, binding)
  }
  const referenced = new Set<string>()
  for (const batch of ledger.imports) {
    unique(batch.rows.map(r => String(r.row)), 'statement row')
    if (batch.row_count < batch.rows.length) throw new RangeError('Statement row count is inconsistent')
    for (const row of batch.rows) {
      if (sources.get(row.source_id)?.account_id !== batch.account_id) throw new RangeError('Import references an unknown or different account source')
      referenced.add(row.source_id)
    }
  }
  for (const source of ledger.sources) {
    if (source.id !== digest([source.identity, source.ordinal]) || !referenced.has(source.id)) throw new RangeError('Invalid source identity or missing import provenance')
    if (source.provider === 'tr' && source.transaction_id &&
      (source.identity !== digest(['tr', source.account_id, source.transaction_id]) || source.ordinal !== 1)) throw new RangeError('Invalid transaction id binding')
    const d = source.decision
    const entries = allocations(source)
    const targets = entries.flatMap(p => p.target.kind === 'occurrence' ? [p.target] : [])
    if (source.matches.length !== targets.length || targets.some(t => !source.matches.some(m => m.occurrence_id === t.occurrence_id && m.plan_month === t.plan_month))) {
      throw new RangeError('Source allocations and occurrence snapshots disagree')
    }
    if (d.kind === 'excluded' || d.kind === 'unreviewed') continue
    const amount = source.amount_cents
    if (source.issue || amount === null || !source.date || source.currency !== 'EUR') throw new RangeError('Unsupported source requires review')
    if (source.activity === 'investment' || (source.activity === 'funding' && d.kind !== 'transfer') ||
      (source.activity === 'refund' && d.kind !== 'refund')) throw new RangeError('Review investment, funding and refund rows separately')
    if (d.kind === 'transfer') {
      const other = sources.get(d.counterpart_id)
      if (!other || other.account_id === source.account_id || !amount || other.amount_cents !== -amount ||
        other.decision.kind !== 'transfer' || other.decision.counterpart_id !== source.id) {
        throw new RangeError('Transfer requires opposite equal EUR amounts on two distinct accounts and a reciprocal link')
      }
    } else if (d.kind === 'refund') {
      const original = sources.get(d.original_id)
      const entries = original && parts(original, ledger)
      if (amount <= 0 || !original || !entries?.length || (entries.length > 1 && d.part === undefined)) throw new RangeError('Refund needs a specific confirmed expense')
      const part = entries[d.part ?? 0]
      if (!part || part.bucket === 'income' || original.amount_cents! >= 0 || !original.date || original.date > source.date) {
        throw new RangeError('Refund must reference an expense booked on or before the credit')
      }
      const total = (refunds.get(part.id) ?? 0) + amount
      if (total > part.amount_cents) throw new RangeError('Refunds exceed the original expense')
      refunds.set(part.id, total)
    } else {
      if (entries.reduce((sum, p) => sum + p.amount_cents, 0) !== Math.abs(amount)) throw new RangeError('Allocations must equal the booked amount')
      for (const part of parts(source, ledger)) {
        if ((part.bucket === 'income' && amount < 0) || (part.bucket !== 'income' && amount > 0)) throw new RangeError('Allocation direction disagrees with source amount')
      }
    }
  }
  const gross = ledger.manual.reduce((sum, m) => sum + m.amount_cents, 0) +
    ledger.sources.reduce((sum, s) => sum + Math.abs(s.amount_cents ?? 0), 0) +
    ledger.categories.reduce((sum, c) => sum + (c.total_cents ?? 0), 0)
  if (!Number.isSafeInteger(gross)) throw new RangeError('Combined ledger amounts exceed safe integer cents')
}

export function payments(ledger: Ledger) {
  const imported = ledger.sources.flatMap(s => parts(s, ledger))
  const matched = new Set(imported.map(p => p.occurrence_id ?? p.manual_id))
  const sources = new Map(ledger.sources.map(s => [s.id, s]))
  for (const s of ledger.sources) {
    const d = s.decision
    if (d.kind !== 'refund') continue
    const original = parts(sources.get(d.original_id)!, ledger)[d.part ?? 0]
    imported.push({ ...original, id: s.id + ':0', source_id: s.id, date: s.date!, label: s.label,
      amount_cents: -s.amount_cents!, occurrence_id: null, refund_of: original.id })
  }
  return [...imported, ...ledger.manual.filter(m => !matched.has(m.id)).map(m => ({
    id: 'manual:' + m.id, label: m.label, category: m.category, bucket: m.bucket, occurrence_id: m.occurrence_id ?? null,
    date: m.date, amount_cents: m.amount_cents, source_id: null, manual_id: m.id, refund_of: null,
  }))]
}
