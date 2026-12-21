import { translateApiError } from '../i18n.ts'
import type { RestorePreview, RestoreResult } from '../../../contracts/backup'
// web/src/api/client.ts
import type { IncomeReceipt, MonthlyLink, BudgetMonthAction, MonthActionMode, BudgetMonth, BudgetOverview, BudgetSave, BudgetSnapshot, BudgetState } from '../types/budget'
import type {
  Category,
  Expense,
  Asset,
  DataPoint,
  BalanceMonth,
  HouseholdMonth,
  Person,
  SummaryResponse,
  ProjectionsResponse,
  ProjectionComparison,
  ProjectionScenario,
  SummaryOptions,
  CreateCategoryPayload,
  UpdateCategoryPayload,
  CreateAssetPayload,
  UpdateAssetPayload,
  CreatePersonPayload,
  UpdatePersonPayload,
} from '../types/index'

// ── Error class ────────────────────────────────────────────────────────────────

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(translateApiError(message))
    this.name = 'ApiError'
  }
}

// ── Core fetch wrapper ─────────────────────────────────────────────────────────

const BASE = '/api/v1'

function redirectToLogin(): Promise<never> {
  window.location.assign(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`)
  return new Promise<never>(() => {})
}

async function send(url: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(url, init)
  return res.status === 401 ? redirectToLogin() : res
}

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await send(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }))
    throw new ApiError(res.status, body.error ?? res.statusText)
  }
  // 204 No Content (DELETE responses) — skip json parsing
  if (res.status === 204 || res.headers.get('content-length') === '0') {
    return undefined as T
  }
  return res.json() as Promise<T>
}

// apiFetchRaw returns the parsed body even for non-ok responses (used by safe deletes)
async function apiFetchRaw<T>(path: string, init?: RequestInit): Promise<{ ok: boolean; status: number; data: T }> {
  const res = await send(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  })
  const data = await res.json().catch(() => ({} as T))
  return { ok: res.ok, status: res.status, data: data as T }
}

// ── Categories ─────────────────────────────────────────────────────────────────

export function saveExpense(data: Omit<Expense, 'id'>, id?: string): Promise<Expense> {
  return apiFetch(id ? '/expenses/' + id : '/expenses', { method: id ? 'PUT' : 'POST', body: JSON.stringify(data) })
}

export function deleteExpense(id: string): Promise<void> {
  return apiFetch('/expenses/' + id, { method: 'DELETE' })
}

export function getCategories(): Promise<Category[]> {
  return apiFetch('/categories')
}

export function createCategory(data: CreateCategoryPayload): Promise<Category> {
  return apiFetch('/categories', { method: 'POST', body: JSON.stringify(data) })
}

export function updateCategory(id: string, data: UpdateCategoryPayload): Promise<Category> {
  return apiFetch(`/categories/${id}`, { method: 'PUT', body: JSON.stringify(data) })
}

export type DeleteCategoryResult =
  | { ok: true }
  | { ok: false; needs_reassign: true; assets: Asset[] }

export async function deleteCategory(id: string, expectedCount: number, reassignTo?: string): Promise<DeleteCategoryResult> {
  const params = new URLSearchParams({ expected_count: String(expectedCount) })
  if (reassignTo) params.set('reassign_to', reassignTo)
  const res = await apiFetchRaw<{ needs_reassign?: boolean; assets?: Asset[] }>(`/categories/${id}?${params}`, { method: 'DELETE' })
  if (res.ok) return { ok: true }
  if (res.status === 409 && res.data.needs_reassign) {
    return { ok: false, needs_reassign: true, assets: res.data.assets ?? [] }
  }
  throw new ApiError(res.status, 'Failed to delete category')
}

// ── Assets ─────────────────────────────────────────────────────────────────────

export function getAssets(): Promise<Asset[]> {
  return apiFetch('/assets')
}

export function createAsset(data: CreateAssetPayload, plan?: MonthlyLink): Promise<Asset> {
  if (plan) return apiFetch('/assets/with-budget', { method: 'POST', body: JSON.stringify({ asset: data, plan }) })
  return apiFetch('/assets', { method: 'POST', body: JSON.stringify(data) })
}

function assetPath(id: string, revision?: string) {
  return `/assets/${id}` + (revision ? '?budget_revision=' + encodeURIComponent(revision) : '')
}

export function updateAsset(id: string, data: UpdateAssetPayload, revision?: string): Promise<Asset> {
  return apiFetch(assetPath(id, revision), { method: 'PUT', body: JSON.stringify(data) })
}

export function setIncomeArchived(id: string, archived: boolean, revision?: string): Promise<Asset> {
  return apiFetch(assetPath(id, revision), { method: 'PATCH', body: JSON.stringify({ archived }) })
}

export type DeleteAssetResult =
  | { ok: true }
  | { ok: false; needs_confirm: true; data_point_count: number }

export async function deleteAsset(id: string, expectedCount: number, budgetRevision?: string): Promise<DeleteAssetResult> {
  const params = new URLSearchParams({ expected_count: String(expectedCount) })
  if (expectedCount > 0 || budgetRevision) params.set('force', 'true')
  if (budgetRevision) params.set('budget_revision', budgetRevision)
  const res = await apiFetchRaw<{ needs_confirm?: boolean; data_point_count?: number }>(`/assets/${id}?${params}`, { method: 'DELETE' })
  if (res.ok) return { ok: true }
  if (res.status === 409 && res.data.needs_confirm) {
    return { ok: false, needs_confirm: true, data_point_count: res.data.data_point_count ?? 0 }
  }
  throw new ApiError(res.status, 'Failed to delete asset')
}

// ── Data Points ────────────────────────────────────────────────────────────────

export interface DataPointsPage {
  items: DataPoint[]
  total: number
}

export interface DataPointsPageParams {
  limit: number
  offset?: number
  person_id?: string
  asset_id?: string
  category_id?: string
  year_month?: string
}

export function getDataPointsPage(params: DataPointsPageParams): Promise<DataPointsPage> {
  const p = new URLSearchParams({ limit: String(params.limit) })
  if (params.offset !== undefined && params.offset > 0) p.set('offset', String(params.offset))
  if (params.person_id) p.set('person_id', params.person_id)
  if (params.asset_id) p.set('asset_id', params.asset_id)
  if (params.category_id) p.set('category_id', params.category_id)
  if (params.year_month) p.set('year_month', params.year_month)
  return apiFetch(`/data-points?${p.toString()}`)
}

export function getHouseholdMonth(month: string): Promise<HouseholdMonth> {
  return apiFetch(`/data-points/months/${encodeURIComponent(month)}?include=household`)
}

export function getBalanceMonth(month: string): Promise<BalanceMonth> {
  return apiFetch(`/data-points/months/${encodeURIComponent(month)}`)
}

// ── Batch upsert ───────────────────────────────────────────────────────────────

export interface BatchUpsertItem {
  asset_id: string
  year_month: string
  value: number
  notes?: string
}

export interface BatchUpsertResult {
  created: number
  updated: number
  skipped: number
  failed: number
  errors: { asset_id: string; year_month: string; error: string }[]
  saved: { id: string; asset_id: string; year_month: string }[]
}

export function batchUpsertDataPoints(data: { items: BatchUpsertItem[] }): Promise<BatchUpsertResult> {
  return apiFetch('/data-points/batch', { method: 'POST', body: JSON.stringify(data) })
}

export function deleteDataPoint(id: string): Promise<void> {
  return apiFetch(`/data-points/${id}`, { method: 'DELETE' })
}

// ── Summary ────────────────────────────────────────────────────────────────────

export function getSummary({ range, person, tracking, planned, asOf }: SummaryOptions): Promise<SummaryResponse> {
  const params = new URLSearchParams({ range })
  if (person) params.set('person', person)
  if (tracking) params.set('tracking', 'true')
  if (planned) params.set('planned', 'true')
  if (asOf) params.set('as_of', asOf)
  return apiFetch(`/summary?${params.toString()}`)
}

// ── Projections ────────────────────────────────────────────────────────────────

export function getProjectionComparison(years: number): Promise<ProjectionComparison> {
  return apiFetch(`/projections?years=${years}&scenario=all`)
}

export function getProjections(years: number, scenario: ProjectionScenario = 'base'): Promise<ProjectionsResponse> {
  return apiFetch(`/projections?years=${years}&scenario=${scenario}`)
}

// ── Persons ─────────────────────────────────────────────────────────────────

export function getPerson(id: string): Promise<Person> {
  return apiFetch('/persons/' + encodeURIComponent(id))
}

export function getPersons(): Promise<Person[]> {
  return apiFetch('/persons')
}

export function createPerson(data: CreatePersonPayload): Promise<Person> {
  return apiFetch('/persons', { method: 'POST', body: JSON.stringify(data) })
}

export function updatePerson(id: string, data: UpdatePersonPayload): Promise<Person> {
  return apiFetch(`/persons/${id}`, { method: 'PUT', body: JSON.stringify(data) })
}

export type DeletePersonResult =
  | { ok: true }
  | { ok: false; needs_reassign: true; assets: Asset[] }

export async function deletePerson(id: string, expectedCount: number, reassignTo?: string): Promise<DeletePersonResult> {
  const params = new URLSearchParams({ expected_count: String(expectedCount) })
  if (reassignTo) params.set('reassign_to', reassignTo)
  const res = await apiFetchRaw<{ needs_reassign?: boolean; assets?: Asset[] }>(`/persons/${id}?${params}`, { method: 'DELETE' })
  if (res.ok) return { ok: true }
  if (res.status === 409 && res.data.needs_reassign) {
    return { ok: false, needs_reassign: true, assets: res.data.assets ?? [] }
  }
  throw new ApiError(res.status, 'Failed to delete person')
}

// ── Import ─────────────────────────────────────────────────────────────────────

export interface ImportSuccess {
  ok: true
  backup: string
  bytes: number
  hash: string
  counts: Record<string, number>
}

export interface ImportConflict {
  ok: false
  needs_force: true
  message: string
  orphans: { kind: string; ids: string[] }[]
}

export type ImportTarget = 'database' | 'datapoints'

export function previewHousehold(file: File): Promise<RestorePreview> {
  return apiFetch('/import/household?preview=true', { method: 'POST', body: file })
}

export function restoreHousehold(file: File, revision: string): Promise<RestoreResult> {
  return apiFetch('/import/household', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'If-Match': `"${revision}"` },
    body: file,
  })
}

export async function downloadHousehold(): Promise<Blob> {
  const response = await send(BASE + '/export/household')
  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    throw new ApiError(response.status, body.error ?? 'Could not download the backup.')
  }
  return response.blob()
}

export interface ImportPreview {
  preview: true
  counts: Record<string, number>
  changes: Record<string, { added: number; replaced: number; removed: number }>
  conflicts: { kind: string; ids: string[] }[]
  orphans: { kind: string; ids: string[] }[]
  needs_force: boolean
}
export async function previewImport(target: ImportTarget, file: File): Promise<ImportPreview> {
  const fd = new FormData()
  fd.append('file', file)
  const res = await send(`${BASE}/import/${target}?preview=true`, { method: 'POST', body: fd })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string }).error ?? res.statusText)
  return data as ImportPreview
}

export async function importFile(target: ImportTarget, file: File, force = false): Promise<ImportSuccess | ImportConflict> {
  const fd = new FormData()
  fd.append('file', file)
  const res = await send(`${BASE}/import/${target}${force ? '?force=true' : ''}`, {
    method: 'POST',
    body: fd,
  })
  const data = await res.json().catch(() => ({} as Record<string, unknown>))
  if (res.ok) return { ok: true, ...(data as Omit<ImportSuccess, 'ok'>) }
  if (res.status === 409 && (data as { needs_force?: boolean }).needs_force) {
    return { ok: false, needs_force: true, message: (data as { message: string }).message, orphans: (data as { orphans: { kind: string; ids: string[] }[] }).orphans }
  }
  throw new ApiError(res.status, (data as { error?: string }).error ?? res.statusText)
}

export function getBudgetState(): Promise<BudgetState> {
  return apiFetch('/budget')
}

export function recordIncome(receipt: IncomeReceipt): Promise<{ success: true }> {
  return apiFetch('/budget/receipt', { method: 'POST', body: JSON.stringify(receipt) })
}

export function getBudgetSnapshot(month: string): Promise<BudgetSnapshot> {
  return apiFetch(`/budget/months/${encodeURIComponent(month)}?include=state`)
}

export function getBudgetOverview(month: string): Promise<BudgetOverview> {
  return apiFetch(`/budget/months/${encodeURIComponent(month)}?include=overview`)
}

export function getBudgetMonth(month: string): Promise<BudgetMonth> {
  return apiFetch(`/budget/months/${encodeURIComponent(month)}`)
}

export function saveBudgetState(state: BudgetSave): Promise<BudgetState> {
  return apiFetch('/budget', { method: 'PUT', body: JSON.stringify(state) })
}

export function changeBudgetMonth(action: BudgetMonthAction, mode: MonthActionMode): Promise<BudgetMonth> {
  return apiFetch('/budget/month-action', { method: 'POST', body: JSON.stringify({ ...action, mode }) })
}

export const API_KEY_GROUPS = ['read', 'balances', 'setup', 'budget', 'review', 'planning'] as const
export type ApiKeyGroup = typeof API_KEY_GROUPS[number]
export type ApiKeyAccess = 'read' | 'full' | 'custom'
export type ApiKeyRequest = { scope: 'read' | 'write' } | { groups: ApiKeyGroup[] }

export interface ApiKeySummary {
  id: string
  name: string
  scope: 'read' | 'write'
  access: ApiKeyAccess
  groups: ApiKeyGroup[]
  prefix: string
  created_at: string
  last_used_at: string | null
}

export function getAccount(): Promise<{ username: string }> {
  return apiFetch('/account')
}

export function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  return apiFetch('/account/password', { method: 'PUT', body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }) })
}

export function getApiKeys(): Promise<ApiKeySummary[]> {
  return apiFetch('/account/api-keys')
}

export function createApiKey(name: string, access: ApiKeyRequest): Promise<{ key: string; api_key: ApiKeySummary }> {
  return apiFetch('/account/api-keys', { method: 'POST', body: JSON.stringify({ name, ...access }) })
}

export function revokeApiKey(id: string): Promise<void> {
  return apiFetch(`/account/api-keys/${encodeURIComponent(id)}`, { method: 'DELETE' })
}
