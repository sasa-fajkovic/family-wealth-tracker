import { tr, translateApiError } from '../i18n.ts'
import type { RestorePreview, RestoreResult } from '../../../contracts/backup'
// web/src/api/client.ts
import type {
  BudgetMonth, BudgetOverview, BudgetState, MonthCopy, MonthEdit, Movement, MovementInput, Pocket, PocketHistory, PocketInput, PocketPatch,
} from '../types/budget'
import type {
  Category,
  Asset,
  DataPoint,
  BalanceMonth,
  HouseholdMonth,
  Person,
  SummaryResponse,
  ProjectionComparison,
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

let signingIn = false
export const isSigningIn = () => signingIn

function redirectToLogin(method = 'GET'): Promise<never> {
  signingIn ||= method !== 'GET'
  const next = encodeURIComponent(window.location.pathname + window.location.search)
  window.location.assign(`/login?next=${next}${signingIn ? '&unsaved=1' : ''}`)
  return new Promise<never>(() => {})
}

async function send(url: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(url, init).catch(cause => {
    throw cause instanceof TypeError ? new Error(tr('noConnection')) : cause
  })
  return res.status === 401 ? redirectToLogin(init?.method) : res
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
async function apiFetchRaw<T>(path: string, init?: RequestInit): Promise<{ ok: boolean; status: number; data: T & { error?: string } }> {
  const res = await send(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  })
  const data = await res.json().catch(() => ({} as T))
  return { ok: res.ok, status: res.status, data }
}

// ── Categories ─────────────────────────────────────────────────────────────────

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
  throw new ApiError(res.status, res.data.error ?? tr('couldNotRemoveThisItem'))
}

// ── Assets ─────────────────────────────────────────────────────────────────────

export function getAssets(): Promise<Asset[]> {
  return apiFetch('/assets')
}

export function createAsset(data: CreateAssetPayload): Promise<Asset> {
  return apiFetch('/assets', { method: 'POST', body: JSON.stringify(data) })
}

export function updateAsset(id: string, data: UpdateAssetPayload): Promise<Asset> {
  return apiFetch(`/assets/${id}`, { method: 'PUT', body: JSON.stringify(data) })
}

export function setIncomeArchived(id: string, archived: boolean): Promise<Asset> {
  return apiFetch(`/assets/${id}`, { method: 'PATCH', body: JSON.stringify({ archived }) })
}

export type DeleteAssetResult =
  | { ok: true }
  | { ok: false; needs_confirm: true; data_point_count: number }

export async function deleteAsset(id: string, expectedCount: number): Promise<DeleteAssetResult> {
  const params = new URLSearchParams({ expected_count: String(expectedCount) })
  if (expectedCount > 0) params.set('force', 'true')
  const res = await apiFetchRaw<{ needs_confirm?: boolean; data_point_count?: number }>(`/assets/${id}?${params}`, { method: 'DELETE' })
  if (res.ok) return { ok: true }
  if (res.status === 409 && res.data.needs_confirm) {
    return { ok: false, needs_confirm: true, data_point_count: res.data.data_point_count ?? 0 }
  }
  throw new ApiError(res.status, res.data.error ?? tr('couldNotRemoveThisItem'))
}

// ── Data Points ────────────────────────────────────────────────────────────────

export function getDataPoints(): Promise<DataPoint[]> {
  return apiFetch('/data-points')
}

export async function countDataPoints(assetId: string): Promise<number> {
  const params = new URLSearchParams({ asset_id: assetId, limit: '1' })
  return (await apiFetch<{ total: number }>(`/data-points?${params}`)).total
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
  throw new ApiError(res.status, res.data.error ?? tr('couldNotRemoveThisItem'))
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

const budgetPath = (month: string) => `/budget/months/${encodeURIComponent(month)}`

export function getBudgetState(): Promise<BudgetState> {
  return apiFetch('/budget')
}

export function getBudgetMonth(month: string, signal?: AbortSignal): Promise<BudgetMonth> {
  return apiFetch(budgetPath(month), { signal })
}

export function getBudgetOverview(month: string): Promise<BudgetOverview> {
  return apiFetch(`/budget/overview?month=${encodeURIComponent(month)}`)
}

export function editBudgetMonth(month: string, edit: MonthEdit): Promise<BudgetMonth> {
  return apiFetch(budgetPath(month), { method: 'PATCH', body: JSON.stringify(edit) })
}

export function copyBudgetMonth(month: string, copy: MonthCopy): Promise<BudgetMonth> {
  return apiFetch(budgetPath(month) + '/copy', { method: 'POST', body: JSON.stringify(copy) })
}

export function clearBudgetMonth(month: string, revision: string): Promise<BudgetMonth> {
  return apiFetch(budgetPath(month) + '/clear', { method: 'POST', body: JSON.stringify({ revision }) })
}

export function saveMovement(move: MovementInput, id?: string): Promise<Movement> {
  return apiFetch('/budget/movements' + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', body: JSON.stringify(move) })
}

export function deleteMovement(id: string): Promise<void> {
  return apiFetch('/budget/movements/' + id, { method: 'DELETE' })
}

export function createPocket(pocket: PocketInput): Promise<Pocket> {
  return apiFetch('/budget/pockets', { method: 'POST', body: JSON.stringify(pocket) })
}

export function updatePocket(id: string, changes: PocketPatch): Promise<Pocket> {
  return apiFetch('/budget/pockets/' + id, { method: 'PATCH', body: JSON.stringify(changes) })
}

export function deletePocket(id: string): Promise<void> {
  return apiFetch('/budget/pockets/' + id, { method: 'DELETE' })
}

export function getPocketHistory(id: string): Promise<PocketHistory> {
  return apiFetch(`/budget/pockets/${id}/history`)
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
