// Pure type definitions — no imports, no runtime code.
// These interfaces are the single source of truth for all data shapes.

import type { Planning } from './planning.js'
import type { ReceiptBook } from './receipts.js'
import type { Ledger } from './review.js'
import type { Budget } from './budget.js'

export interface Category {
  id: string                       // URL-safe slug, immutable after create (MODEL-01)
  name: string
  projected_yearly_growth: number  // decimal, e.g. 0.08 = 8% annual growth
  color: string                    // hex color, e.g. '#6366f1'
  type: 'asset' | 'cash-inflow' | 'liability'
  include_in_current_wealth?: boolean
  include_in_projections?: boolean
}

export interface Person {
  id: string    // URL-safe slug, immutable after create
  name: string
}

export interface Asset {
  id: string                               // URL-safe slug, immutable after create (MODEL-02)
  name: string
  category_id: string
  projected_yearly_growth: number | null   // null = inherit from parent Category; NOT optional (?)
  notes?: string
  include_in_current_wealth?: boolean | null
  include_in_projections?: boolean | null
  closed_at?: string | null
  person_id: string                        // required; every asset must belong to a person
  created_at: string                       // ISO 8601 timestamp, immutable after create
  show_from?: string                       // YYYY-MM, inclusive lower bound for Monthly Update visibility
  show_until?: string                      // YYYY-MM, inclusive upper bound for Monthly Update visibility
}

export interface DataPoint {
  id: string        // UUID v4 via crypto.randomUUID() (MODEL-03)
  asset_id: string
  // YYYY-MM — ALWAYS provided by the frontend client (decisions D-02, D-03).
  // NEVER compute this server-side with toISOString() — UTC shift corrupts month keys for UTC+ users.
  year_month: string
  value: number     // EUR amount as float64
  notes?: string
  created_at: string
  updated_at: string
}

export interface Database {
  categories: Category[]
  assets: Asset[]
  persons: Person[]
  budget?: Budget
  review?: Ledger
  planning?: Planning
  receipts?: ReceiptBook
}
