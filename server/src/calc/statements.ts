import { digest } from '../util/digest.js'
import { parseCsvRows } from '../storage/csv.js'
import { dateSchema } from '../models/budget.js'
import type { Source, Upload } from '../models/review.js'

const headers = {
  n26: 'Booking Date,Value Date,Partner Name,Partner Iban,Type,Payment Reference,Account Name,Amount (EUR),Original Amount,Original Currency,Exchange Rate',
  tr: 'datetime,date,account_type,category,type,asset_class,name,symbol,shares,price,amount,fee,tax,currency,original_amount,original_currency,fx_rate,description,transaction_id,counterparty_name,counterparty_iban,payment_reference,mcc_code',
}

function money(raw: string): number | null {
  const match = /^([+-]?)(\d+)(?:\.(\d{1,2})0*)?$/.exec(raw)
  if (!match) return null
  const cents = Number(match[2]) * 100 + Number((match[3] ?? '').padEnd(2, '0'))
  return Number.isSafeInteger(cents) ? (match[1] === '-' ? -cents : cents) : null
}

function activity(provider: string, type: string, category: string, assetClass: string, symbol: string): Source['activity'] {
  const normalized = [type, category, assetClass].join(' ').toLowerCase().replace(/[_-]/g, ' ')
  if (provider === 'tr' && (symbol || /\b(buy|sell|trade|trading|securities|security|savings plan|purchase of shares|investment)\b/.test(normalized))) return 'investment'
  if (/\b(refund|reversal|chargeback)\b/.test(normalized)) return 'refund'
  if (/\b(deposit|withdrawal|funding|top up|pay in|pay out)\b/.test(normalized)) return 'funding'
  if (provider === 'n26' || /\b(card|payment|transfer|interest|dividend)\b/.test(normalized)) return 'cash'
  return 'unknown'
}

export function parseStatement(input: Upload) {
  const { provider, account_id, owner_id } = input
  const csv = input.csv.replace(/^\uFEFF/, '')
  if (Buffer.byteLength(csv) > 5 * 1024 * 1024) throw new RangeError('Statement exceeds 5 MiB')
  let recordsAndHeader: string[][]
  try { recordsAndHeader = parseCsvRows(csv) } catch (error) { throw new RangeError((error as Error).message, { cause: error }) }
  const [header, ...records] = recordsAndHeader
  const expected = headers[provider].split(',')
  if (!header || header.length !== expected.length || !expected.every((key, index) => header[index] === key)) {
    throw new RangeError('CSV header does not match the selected provider')
  }
  const occurrences = new Map<string, number>()
  const rows = records.flatMap((fields, i) => {
    if (fields.length === 1 && fields[0] === '') return []
    const values = fields.map(value => value.trim())
    const f = Object.fromEntries(header.map((key, index) => [key, values[index] ?? '']))
    const n26 = provider === 'n26'
    const rawDate = n26 ? f['Booking Date'] : f.date
    const rawAmount = n26 ? f['Amount (EUR)'] : f.amount
    const amount = money(rawAmount)
    const currency = n26 ? 'EUR' : f.currency
    const validDate = dateSchema.safeParse(rawDate).success
    const counterparty = n26 ? f['Partner Name'] : f.counterparty_name
    const reference = n26 ? f['Payment Reference'] : f.payment_reference
    const type = n26 ? f.Type : f.type
    const label = counterparty || f.name || reference || f.description || type || 'Unlabelled row'
    const transaction_id = n26 ? null : f.transaction_id || null
    const issues = []
    if (fields.length !== header.length) issues.push('Unexpected number of columns')
    if (!validDate) issues.push('Invalid booking date')
    if (n26 && f['Value Date'] && !dateSchema.safeParse(f['Value Date']).success) issues.push('Invalid value date')
    if (!n26 && (!/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?Z$/.test(f.datetime) || !dateSchema.safeParse(f.datetime.slice(0, 10)).success)) issues.push('Invalid UTC datetime')
    if (!n26 && !transaction_id) issues.push('Missing transaction id')
    if (amount === null) issues.push('Invalid cent amount')
    if (currency !== 'EUR') issues.push('Unsupported currency: ' + (currency || 'missing'))
    const canonical = [...values]
    if (amount !== null) canonical[n26 ? 7 : 10] = String(amount)
    const payload_hash = digest(canonical)
    const key = n26 ? [rawDate, f['Account Name'], counterparty, f['Partner Iban'], type, reference, amount ?? rawAmount] : transaction_id ?? payload_hash
    const identity = digest([provider, account_id, key])
    const ordinal = n26 || !transaction_id ? (occurrences.get(identity) ?? 0) + 1 : 1
    occurrences.set(identity, ordinal)
    const source: Source = {
      id: digest([identity, ordinal]), identity, payload_hash, ordinal, provider, account_id, owner_id, transaction_id,
      date: validDate ? rawDate : null, amount_cents: currency === 'EUR' ? amount : null, currency, amount_text: rawAmount, account_name: (n26 ? f['Account Name'] : f.account_type), label, type, reference, counterparty,
      booked_at: n26 ? null : f.datetime || null, value_date: n26 && dateSchema.safeParse(f['Value Date']).success ? f['Value Date'] : null,
      issue: issues.join('. ') || null, activity: activity(provider, type, f.category ?? '', f.asset_class ?? '', f.symbol ?? ''),
      decision: { kind: 'unreviewed' }, matches: [],
    }
    return [{ row: i + 2, source }]
  })
  if (!rows.length) throw new RangeError('Statement contains no activity rows')
  return { fingerprint: digest([provider, account_id, owner_id, rows.map(r => r.source.payload_hash)]), rows }
}
