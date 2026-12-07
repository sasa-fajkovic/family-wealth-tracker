import { budgetMonth } from './budget.js'
import { allocations, assignDecision, parts } from './ledger.js'
import { digest } from '../util/digest.js'
import { parseStatement } from './statements.js'
import { emptyBudget } from '../models/budget.js'
import type { Budget } from '../models/budget.js'
import type { Database } from '../models/index.js'
import type { Apply, Decision, Ledger, Source, Upload } from '../models/review.js'

function suggestions(source: Source, ledger: Ledger, plan: Budget, months: Map<string, ReturnType<typeof budgetMonth>>) {
  const result: Decision[] = []
  if (source.issue || source.amount_cents === null || !source.date) return result
  if (source.activity === 'investment') return [{ kind: 'excluded' } satisfies Decision]
  const amount = source.amount_cents
  const days = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400000
  for (const other of ledger.sources) {
    if (other.issue || !other.date || !amount) continue
    if (other.account_id !== source.account_id && other.amount_cents === -amount && other.decision.kind === 'unreviewed' && days(other.date, source.date) <= 7) {
      result.push({ kind: 'transfer', counterpart_id: other.id })
    }
    if (amount > 0 && other.account_id === source.account_id && other.amount_cents! < 0 && other.date <= source.date &&
      other.counterparty && other.counterparty === source.counterparty) {
      parts(other, ledger).forEach((part, i) => {
        const refunded = ledger.sources.reduce((sum, s) => s.decision.kind === 'refund' && s.decision.original_id === other.id &&
          (s.decision.part ?? 0) === i ? sum + (s.amount_cents ?? 0) : sum, 0)
        if (part.bucket !== 'income' && part.amount_cents - refunded >= amount) result.push({ kind: 'refund', original_id: other.id, part: i })
      })
    }
  }
  if (source.activity !== 'cash') return result
  const linkedItems = new Set(ledger.sources.flatMap(s => allocations(s).flatMap(p => p.target.kind === 'manual_item' ? [p.target.item_id] : [])))
  for (const item of ledger.manual) {
    if (!item.occurrence_id && !linkedItems.has(item.id) && item.amount_cents === Math.abs(amount) &&
      (item.bucket === 'income') === (amount >= 0) && days(item.date, source.date) <= 7) result.push({ kind: 'manual_item', item_id: item.id })
  }
  const month = source.date.slice(0, 7)
  const rows = months.get(month) ?? budgetMonth(plan, month)
  months.set(month, rows)
  const claimed = new Set(ledger.sources.flatMap(s => s.matches.map(m => m.occurrence_id)))
  for (const p of rows.occurrences) {
    if (p.amount_cents === Math.abs(amount) && (p.bucket === 'income') === (amount >= 0) && !claimed.has(p.id)) {
      result.push({ kind: 'occurrence', occurrence_id: p.id, plan_month: month })
    }
  }
  return result
}

export function previewStatement(input: Upload, db: Database, ledger: Ledger) {
  if (!db.persons.some(p => p.id === input.owner_id)) throw new RangeError('Select an existing owner')
  const existing = [...ledger.sources, ...ledger.imports].find(record => record.account_id === input.account_id)
  if (existing && (existing.provider !== input.provider || existing.owner_id !== input.owner_id)) {
    throw new RangeError('Account already belongs to another provider or owner')
  }
  const parsed = parseStatement(input)
  const batch = ledger.imports.find(b => b.id === parsed.fingerprint)
  const previous = new Map(ledger.sources.map(s => [s.id, s]))
  const seen = new Map<string, Source>()
  const monthCache = new Map<string, ReturnType<typeof budgetMonth>>()
  const plan = db.budget ?? emptyBudget()
  const savedRows = new Map(batch?.rows.map(r => [r.row, r.source_id]))
  const rows = parsed.rows.map(({ row, source }) => {
    const saved = previous.get(savedRows.get(row) ?? source.id)
    const other = saved ?? seen.get(source.id)
    let status: 'new' | 'duplicate' | 'conflict' | 'ambiguous' | 'unsupported' = 'new'
    if (batch) status = 'duplicate'
    else if (other) status = input.provider === 'n26' ? 'ambiguous' : other.payload_hash !== source.payload_hash ? 'conflict' : 'duplicate'
    else if (source.issue) status = 'unsupported'
    seen.set(source.id, source)
    return { ...source, row, id: savedRows.get(row) ?? source.id, status,
      proposals: status === 'duplicate' || status === 'ambiguous' ? [] : suggestions(source, ledger, plan, monthCache),
      existing: other ? { id: other.id, amount_cents: other.amount_cents, date: other.date, label: other.label, decision: other.decision } : null,
    }
  })
  return { fingerprint: parsed.fingerprint, coverage: input.provider === 'tr' ? 'partial' : 'activity-export',
    already_applied: !!batch, rows }
}

export function applyStatement(input: Apply, db: Database, ledger: Ledger, preview: ReturnType<typeof previewStatement>) {
  const choices = new Map(input.choices.map(c => [c.row, c]))
  if (choices.size !== input.choices.length || choices.size !== preview.rows.length) throw new RangeError('Choose an action for each displayed row')
  const maxOrdinal = new Map<string, number>()
  const sources = new Map(ledger.sources.map(s => [s.id, s]))
  for (const s of ledger.sources) maxOrdinal.set(s.identity, Math.max(maxOrdinal.get(s.identity) ?? 0, s.ordinal))
  const rows = []
  const decisions = new Map<string, Decision>()
  const transactionPayloads = new Map<string, string>()
  for (const entry of preview.rows) {
    const c = choices.get(entry.row)
    if (!c) throw new RangeError('Missing choice for row ' + entry.row)
    if (c.action === 'skip') {
      if (c.decision) throw new RangeError('Skipped row cannot carry a decision')
      continue
    }
    const { row, status, proposals: _proposals, existing: _existing, ...source } = entry
    if (source.provider === 'tr' && source.transaction_id) {
      const accepted = transactionPayloads.get(source.identity)
      if (accepted && accepted !== source.payload_hash) throw new RangeError('Choose a single payload for each conflicting transaction id')
      transactionPayloads.set(source.identity, source.payload_hash)
    }
    const prior = sources.get(source.id)
    if (status === 'conflict' && c.action !== 'replace') throw new RangeError('Explicitly replace or skip conflicting transaction on row ' + row)
    if (c.action === 'replace' && status !== 'conflict') throw new RangeError('Replace requires a conflicting transaction')
    if (c.action === 'additional' && status !== 'ambiguous') throw new RangeError('Additional requires an ambiguous overlap')
    if (prior && c.action === 'accept' && (status === 'duplicate' || status === 'ambiguous')) {
      if (c.decision && digest(c.decision) !== digest(decisions.get(prior.id) ?? prior.decision)) throw new RangeError('Correct an existing source separately')
      rows.push({ row, source_id: prior.id, payload_hash: source.payload_hash })
      continue
    }
    if (c.action === 'replace' && prior) {
      if (prior.decision.kind !== 'unreviewed' && !c.decision) throw new RangeError('Review the existing classification before replacing changed facts')
      source.decision = prior.decision
      source.matches = prior.matches
      ledger.sources[ledger.sources.indexOf(prior)] = source
    } else {
      if (sources.has(source.id)) {
        source.ordinal = (maxOrdinal.get(source.identity) ?? 0) + 1
        source.id = digest([source.identity, source.ordinal])
      }
      ledger.sources.push(source)
    }
    maxOrdinal.set(source.identity, Math.max(maxOrdinal.get(source.identity) ?? 0, source.ordinal))
    sources.set(source.id, source)
    rows.push({ row, source_id: source.id, payload_hash: source.payload_hash })
    if (c.decision) decisions.set(source.id, c.decision)
  }
  for (const [id, decision] of decisions) assignDecision(ledger, sources.get(id)!, decision, db.budget ?? emptyBudget())
  ledger.imports.push({ id: input.fingerprint, provider: input.provider, account_id: input.account_id, owner_id: input.owner_id,
    choices_hash: choicesHash(input), row_count: preview.rows.length, rows })
}

export function choicesHash(input: Apply) {
  return digest([...input.choices].sort((a, b) => a.row - b.row))
}
