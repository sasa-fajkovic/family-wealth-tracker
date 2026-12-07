import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { join } from 'node:path'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { date } from '../models/review.js'
import { emptyFields } from '../models/receipts.js'
import type { Receipt } from '../models/receipts.js'

const runFile = promisify(execFile)
const maxPixels = 20_000_000
function dimensions(width: number, height: number) {
  if (!width || !height || width * height > maxPixels) throw new RangeError('Receipt images must fit within 20 megapixels')
}
export function identifyFile(data: Buffer): Receipt['media_type'] {
  if (data.subarray(0, 5).toString() === '%PDF-' && data.subarray(-2048).includes('%%EOF')) return 'application/pdf'
  if (data.length >= 33 && data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) && data.subarray(12, 16).toString() === 'IHDR') {
    dimensions(data.readUInt32BE(16), data.readUInt32BE(20))
    return 'image/png'
  }
  if (data[0] === 255 && data[1] === 216) {
    let i = 2
    while (i + 8 < data.length && data[i] === 255) {
      while (data[i] === 255) i++
      const marker = data[i++]
      if (marker === 0xda || marker === 0xd9 || i + 2 > data.length) break
      const length = data.readUInt16BE(i)
      if (length < 2 || i + length > data.length) break
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker) && length >= 8) {
        dimensions(data.readUInt16BE(i + 5), data.readUInt16BE(i + 3))
        return 'image/jpeg'
      }
      i += length
    }
  }
  throw new RangeError('Choose a PDF, PNG or JPEG with a valid file signature')
}

function unique<T>(values: T[]) {
  const set = [...new Set(values)]
  return set.length === 1 ? set[0] : null
}
function parseAmount(raw: string) {
  if (/['’\u00a0\u202f]/.test(raw) && !/^[+-]?\d{1,3}(?:['’\u00a0\u202f]\d{3})+(?:[.,]\d{2})?$/.test(raw)) return null
  const s = raw.replace(/['’\u00a0\u202f]/g, '')
  if (!/^[+-]?(?:\d+|\d{1,3}(?:[.,]\d{3})+)(?:[.,]\d{2})?$/.test(s)) return null
  if (/^[+-]?\d+[.,]\d{3}$/.test(s)) return null
  const decimal = /[.,](\d{2})$/.exec(s)
  const whole = (decimal ? s.slice(0, -3) : s).replace(/[.,+-]/g, '')
  const cents = Number(whole + (decimal?.[1] ?? '00'))
  return Number.isSafeInteger(cents) ? cents : null
}
export function extractFields(text: string): Pick<Receipt['extraction'], 'fields' | 'notes'> {
  const fields = emptyFields()
  const notes: string[] = []
  const lines = text.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
  const named = lines.flatMap(l => /^(?:merchant|händler|vendor)\s*[:=]\s*(.+)$/i.exec(l)?.slice(1) ?? [])
  fields.merchant = unique(named) ?? (!named.length ? lines.slice(0, 3).find(l => l.length <= 160 && /[a-zA-ZÀ-ſ]/.test(l) &&
    !/\d|receipt|quittung|rechnung|invoice|total|betrag|refund|gutschrift/i.test(l)) ?? null : null)
  if (fields.merchant && fields.merchant.length > 160) fields.merchant = null
  const dates = Array.from(text.matchAll(/\b(\d{4}-\d\d-\d\d|\d{1,2}\.\d{1,2}\.\d{4})\b/g), m => {
    const v = m[0].split('.')
    return v.length === 3 ? v[2] + '-' + v[1].padStart(2, '0') + '-' + v[0].padStart(2, '0') : m[0]
  }).filter(d => date.safeParse(d).success)
  fields.date = unique(dates)
  const currencies = Array.from(text.matchAll(/\b(?:EUR|USD|GBP|CHF|CAD|AUD|JPY|KWD)\b|[€£]/gi), m => m[0] === '€' ? 'EUR' : m[0] === '£' ? 'GBP' : m[0].toUpperCase())
  fields.currency = unique(currencies)
  const totalLabel = /^(?:grand total|total(?: amount(?: due)?| due| paid| refunded)?|gesamt(?:betrag|summe)?|summe|amount (?:paid|due|refunded)|balance due|endbetrag|zahlbetrag|zu zahlen|refund(?: amount)?|erstattungsbetrag)\b/i
  const currencyToken = '(?:EUR|USD|GBP|CHF|CAD|AUD|JPY|KWD|[€£$])'
  const totalValue = new RegExp('^(?:' + currencyToken + '\\s*)?([+-]?\\d[\\d.,\'’\\u00a0\\u202f]*)\\s*(?:' + currencyToken + ')?$', 'i')
  const totals = lines.flatMap((line, i) => {
    const label = totalLabel.exec(line)
    if (!label) return []
    let value = line.slice(label[0].length).replace(/^\s*[:=]?\s*/, '')
    if (!value || new RegExp('^' + currencyToken + '$', 'i').test(value)) value += ' ' + (lines[i + 1] ?? '')
    const match = totalValue.exec(value.trim())
    if (!match) return []
    const cents = parseAmount(match[1].replace(/’/g, "'"))
    return cents !== null ? [{ cents, refund: match[1].startsWith('-') || /refund|erstattung/i.test(label[0]) }] : []
  })
  fields.amount_cents = unique(totals.map(t => t.cents))
  const refundTitle = lines.some(l => /^(?:refund(?: receipt| confirmation)?|return receipt|credit note|erstattung|rückerstattung|gutschrift)\s*[:.]?$/i.test(l))
  fields.kind = refundTitle || totals.some(t => t.refund) ? 'refund' : fields.amount_cents !== null ? 'purchase' : 'unknown'
  if (!fields.merchant) notes.push('Merchant needs review.')
  if (!fields.date) notes.push('No single supported receipt date was found.')
  if (fields.amount_cents === null) notes.push('No single labeled total was found.')
  if (!fields.currency) notes.push('Currency is missing or ambiguous.')
  return { fields, notes }
}

async function command(program: string, args: string[], cwd: string) {
  const limits = 'ulimit -t 12 && ulimit -v 786432 && ulimit -f 24576 && exec "$@"'
  const executable = process.platform === 'linux' ? '/bin/sh' : program
  const argv = process.platform === 'linux' ? ['-c', limits, 'extract', program, ...args] : args
  const { stdout } = await runFile(executable, argv, {
    cwd, timeout: 15000, killSignal: 'SIGKILL', maxBuffer: 128 * 1024, encoding: 'utf8',
    env: { PATH: process.env.PATH, LANG: 'C.UTF-8', TMPDIR: cwd, OMP_THREAD_LIMIT: '1' },
  })
  return stdout
}
export async function extractReceipt(data: Buffer, media: Receipt['media_type']): Promise<Receipt['extraction']> {
  const dir = await mkdtemp(join(tmpdir(), 'wealth-receipt-'))
  let method: Receipt['extraction']['method'] = 'manual'
  let text = ''
  const notes: string[] = []
  try {
    const input = join(dir, 'input')
    await writeFile(input, data, { mode: 0o600 })
    let image = input
    if (media === 'application/pdf') {
      text = await command('pdftotext', ['-f', '1', '-l', '3', '-layout', input, '-'], dir)
      if (text.trim()) { method = 'pdf-text'; notes.push('Read the text layer of the first three pages at most.') }
      else {
        const raster = join(dir, 'page')
        await command('pdftoppm', ['-f', '1', '-l', '1', '-singlefile', '-scale-to', '1800', '-png', input, raster], dir)
        image = raster + '.png'
      }
    }
    if (!text.trim()) {
      text = await command('tesseract', [image, 'stdout', '-l', 'eng+deu', '--psm', '6'], dir)
      if (text.trim()) method = media === 'application/pdf' ? 'pdf-ocr' : 'image-ocr'
      notes.push(media === 'application/pdf' ? 'OCR covers the first scanned page.' : 'OCR suggestions may need correction.')
    }
  } catch { notes.push('Local extraction was unavailable or exceeded its limits. Enter the receipt details manually.') }
  finally { await rm(dir, { recursive: true, force: true }) }
  const clean = Array.from(text, c => c.charCodeAt(0) < 32 && c !== '\n' && c !== '\t' ? ' ' : c).join('').trim()
  const result = extractFields(clean)
  return { method, fields: result.fields, notes: [...notes, ...result.notes], excerpt: clean.slice(0, 2500) }
}
