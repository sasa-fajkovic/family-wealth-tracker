export interface ReceiptFields {
  merchant: string | null
  date: string | null
  amount_cents: number | null
  currency: string | null
  category: string | null
  kind: 'purchase' | 'refund' | 'unknown'
}
export interface MovementRef { kind: 'manual' | 'statement'; id: string }
export interface Movement {
  ref: MovementRef
  label: string
  date: string
  amount_cents: number
  account: string | null
  category: string
  kind: 'purchase' | 'refund'
}
export interface Receipt {
  id: string
  created_at: string
  filename: string
  media_type: string
  bytes: number
  reviewed: boolean
  fields: ReceiptFields
  link: Movement | null
  extraction: { method: 'manual' | 'pdf-text' | 'image-ocr' | 'pdf-ocr'; excerpt: string; fields: ReceiptFields; notes: string[] }
}
export interface ReceiptRule { merchant: string; category: string }
export interface ReceiptState { revision: string; receipts: Receipt[]; rules: ReceiptRule[] }
export interface ReceiptPreview {
  movements: (Movement & { reasons: string[]; other_receipt_count: number })[]
  near_duplicates: { id: string; label: string; date: string | null; reasons: string[] }[]
  category_rule: ReceiptRule | null
  linked_current: Movement | null
  link_changed: boolean
}
export interface ReceiptEdit { revision: string; fields: ReceiptFields; link: MovementRef | null; rule: 'keep' | 'remember' | 'forget'; confirm_difference: boolean }
