import type { Asset, Category } from './household.js'

export type RangeKey = 'ytd' | '6m' | '1y' | '2y' | '3y' | '5y' | '10y' | 'max'
export type ObservationStatus = 'observed' | 'carried' | 'missing'
export type Coverage = Record<ObservationStatus | 'total', number>

export interface PeriodChange {
  period_start_month: string | null
  period_delta_available: boolean
  period_delta_pct_available: boolean
  period_delta_abs: number
  period_delta_pct: number
}

interface SummaryCategory {
  category_id: string
  category_name: string
  category_icon?: Category['icon']
  color: string
  category_type: Category['type']
}

interface SummaryAsset extends SummaryCategory {
  archived?: boolean
  closed_at: string | null
  asset_id: string
  asset_name: string
  asset_icon?: Asset['icon']
  asset_icon_color?: Asset['icon_color']
  person_id: string
}

interface Share {
  value: number
  pct_of_total: number
}

interface AssetHistory extends SummaryAsset {
  observation_months: (string | null)[]
  observation_status: ObservationStatus[]
  values: number[]
}

interface AssetBreakdown extends SummaryAsset, Share, PeriodChange {
  observation_month: string | null
  observation_status: ObservationStatus
  monthly_delta_abs: number | null
}

export interface SummaryOptions {
  range: RangeKey
  person?: string
  tracking?: boolean
  planned?: boolean
  asOf?: string
}

export interface SummaryResponse extends PeriodChange {
  current_month?: string
  monthly_coverage?: Coverage
  coverage: Coverage
  months: string[]
  series: (SummaryCategory & { values: number[] })[]
  totals: number[]
  current_total: number
  gross_assets: number
  total_liabilities: number
  monthly_delta_abs: number | null
  category_breakdown: (SummaryCategory & Share)[]
  asset_series: AssetHistory[]
  asset_breakdown: AssetBreakdown[]
}

export type ProjectionScenario = 'conservative' | 'base' | 'aggressive'

export interface ProjectionSeries extends Omit<SummaryCategory, 'category_type'> {
  values: number[]
  available: boolean[]
}

export interface ProjectionBlock {
  asOf: string
  method: 'compound-growth-with-planned-interpolation'
  months: string[]
  series: ProjectionSeries[]
  totals: number[]
  available: boolean[]
  asset_series: { asset_id: string; category_id: string; values: (number | null)[] }[]
  asset_metadata: {
    asset_id: string
    category_id: string
    annual_growth: number
    closed_at: string | null
    effective_include_in_current_wealth: boolean
    effective_include_in_projections: boolean
    projection_start_month: string | null
  }[]
}

export interface ProjectionsResponse {
  historical: SummaryResponse
  projection: ProjectionBlock
}

export interface ProjectionComparison extends ProjectionsResponse {
  categories: Category[]
  assets: Pick<Asset, 'id' | 'name' | 'category_id' | 'closed_at' | 'projected_yearly_growth' | 'expected_end' | 'include_in_current_wealth' | 'include_in_projections'>[]
  alternatives: Record<Exclude<ProjectionScenario, 'base'>, ProjectionBlock | { error: string }>
}
