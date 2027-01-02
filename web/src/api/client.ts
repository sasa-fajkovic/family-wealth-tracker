import { ref } from 'vue'
import { tr, translateApiError } from '../i18n.ts'
import { byName, sortedHousehold, sortedMonth } from '../utils/sorting.ts'
import type { Account, ApiKeyGroup, ApiKeySummary, AppConnection } from '../../../contracts/account'
import type { ImportSummary, OrphanReport, RestorePreview, RestoreResult } from '../../../contracts/backup'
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

interface ApiRequest extends RequestInit {
  changesNothing?: boolean
}

async function send(url: string, { changesNothing, ...init }: ApiRequest = {}): Promise<Response> {
  const writing = !!init.method && !changesNothing
  if (writing) forgetAnswers()
  try {
    const res = await fetch(url, init)
    return res.status === 401 ? redirectToLogin(init.method) : res
  } catch (cause) {
    throw cause instanceof TypeError ? new ApiError(0, tr('noConnection')) : cause
  } finally {
    if (writing) forgetAnswers()
  }
}

async function request(path: string, init?: ApiRequest): Promise<Response> {
  const res = await send(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }))
    throw new ApiError(res.status, body.error ?? res.statusText)
  }
  return res
}

export async function apiFetch<T>(path: string, init?: ApiRequest): Promise<T> {
  const res = await request(path, init)
  // 204 No Content (DELETE responses) — skip json parsing
  if (res.status === 204 || res.headers.get('content-length') === '0') {
    return undefined as T
  }
  return res.json() as Promise<T>
}

// apiFetchRaw returns the parsed body even for non-ok responses
async function apiFetchRaw<T>(path: string, init?: RequestInit): Promise<{ ok: boolean; status: number; statusText: string; data: T & { error?: string } }> {
  const res = await send(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  })
  const data = await res.json().catch(() => ({} as T))
  return { ok: res.ok, status: res.status, statusText: res.statusText, data }
}

// ── Remembered answers ─────────────────────────────────────────────────────────

export interface Answer<T> {
  readonly known: T | undefined
  load: (signal?: AbortSignal) => Promise<T>
  show: (use: (data: T) => void) => Promise<void>
  prepare: () => void
}

const answers = new Map<string, { text: string; data: unknown }>()
const underWay = new Set<string>()
export const writes = ref(0)

function forgetAnswers() {
  answers.clear()
  writes.value++
}

function answerTo<T>(path: string, arrange = (data: T) => data): Answer<T> {
  const answer: Answer<T> = {
    get known() { return answers.get(path)?.data as T | undefined },
    async load(signal) {
      const begun = writes.value
      underWay.add(path)
      const text = await request(path, { signal }).then(res => res.text()).finally(() => underWay.delete(path))
      if (begun !== writes.value) return answer.load(signal)
      const last = answers.get(path)
      if (last?.text === text) return last.data as T
      const data = arrange(JSON.parse(text))
      answers.set(path, { text, data })
      return data
    },
    async show(use) {
      const { known } = answer
      if (known !== undefined) use(known)
      const fresh = await answer.load()
      if (fresh !== known) use(fresh)
    },
    prepare() {
      if (!answers.has(path) && !underWay.has(path)) answer.load().catch(() => {})
    },
  }
  return answer
}

function fileUpload(file: File): RequestInit {
  const body = new FormData()
  body.append('file', file)
  return { method: 'POST', headers: {}, body }
}

async function deleteLinked(path: string, expectedCount: number, extra: Record<string, string>): Promise<boolean> {
  const params = new URLSearchParams({ expected_count: String(expectedCount), ...extra })
  const res = await apiFetchRaw<{ needs_reassign?: boolean; needs_confirm?: boolean }>(`${path}?${params}`, { method: 'DELETE' })
  if (res.ok) return true
  if (res.status === 409 && (res.data.needs_reassign || res.data.needs_confirm)) return false
  throw new ApiError(res.status, res.data.error ?? tr('couldNotRemoveThisItem'))
}

// ── Categories ─────────────────────────────────────────────────────────────────

export function createCategory(data: CreateCategoryPayload): Promise<Category> {
  return apiFetch('/categories', { method: 'POST', body: JSON.stringify(data) })
}

export function updateCategory(id: string, data: UpdateCategoryPayload): Promise<Category> {
  return apiFetch(`/categories/${id}`, { method: 'PATCH', body: JSON.stringify(data) })
}

export function deleteCategory(id: string, expectedCount: number, reassignTo?: string): Promise<boolean> {
  return deleteLinked(`/categories/${id}`, expectedCount, reassignTo ? { reassign_to: reassignTo } : {})
}

// ── Assets ─────────────────────────────────────────────────────────────────────

export function createAsset(data: CreateAssetPayload): Promise<Asset> {
  return apiFetch('/assets', { method: 'POST', body: JSON.stringify(data) })
}

export function updateAsset(id: string, data: Partial<UpdateAssetPayload>): Promise<Asset> {
  return apiFetch(`/assets/${id}`, { method: 'PATCH', body: JSON.stringify(data) })
}

export function setIncomeArchived(id: string, archived: boolean): Promise<Asset> {
  return apiFetch(`/assets/${id}`, { method: 'PATCH', body: JSON.stringify({ archived }) })
}

export function deleteAsset(id: string, expectedCount: number): Promise<boolean> {
  return deleteLinked(`/assets/${id}`, expectedCount, expectedCount > 0 ? { force: 'true' } : {})
}

// ── Data Points ────────────────────────────────────────────────────────────────

export function getDataPoints(): Answer<DataPoint[]> {
  return answerTo('/data-points')
}

export async function countDataPoints(assetId: string): Promise<number> {
  const params = new URLSearchParams({ asset_id: assetId, limit: '1' })
  return (await apiFetch<{ total: number }>(`/data-points?${params}`)).total
}

export function getHouseholdMonth(month: string): Answer<HouseholdMonth> {
  return answerTo(`/data-points/months/${encodeURIComponent(month)}?include=household`, sortedHousehold)
}

export function getBalanceMonth(month: string): Answer<BalanceMonth> {
  return answerTo(`/data-points/months/${encodeURIComponent(month)}`)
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
  return apiFetch(`/data-points/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

// ── Summary ────────────────────────────────────────────────────────────────────

export function getSummary({ range, person, tracking, planned, asOf }: SummaryOptions): Answer<SummaryResponse> {
  const params = new URLSearchParams({ range })
  if (person) params.set('person_id', person)
  if (tracking) params.set('tracking', 'true')
  if (planned) params.set('planned', 'true')
  if (asOf) params.set('as_of', asOf)
  return answerTo(`/summary?${params.toString()}`)
}

// ── Projections ────────────────────────────────────────────────────────────────

export function getProjectionComparison(years: number): Answer<ProjectionComparison> {
  return answerTo(`/projections?years=${years}&scenario=all`)
}

// ── Persons ─────────────────────────────────────────────────────────────────

export function getPersons(): Answer<Person[]> {
  return answerTo('/persons', byName)
}

export function createPerson(data: CreatePersonPayload): Promise<Person> {
  return apiFetch('/persons', { method: 'POST', body: JSON.stringify(data) })
}

export function updatePerson(id: string, data: UpdatePersonPayload): Promise<Person> {
  return apiFetch(`/persons/${id}`, { method: 'PATCH', body: JSON.stringify(data) })
}

export function deletePerson(id: string, expectedCount: number, reassignTo?: string): Promise<boolean> {
  return deleteLinked(`/persons/${id}`, expectedCount, reassignTo ? { reassign_to: reassignTo } : {})
}

// ── Import ─────────────────────────────────────────────────────────────────────

export type ImportConflict = OrphanReport & { ok: false }

export type ImportTarget = 'database' | 'datapoints'

export function previewHousehold(file: File): Promise<RestorePreview> {
  return apiFetch('/import/household?preview=true', { method: 'POST', body: file, changesNothing: true })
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
export function previewImport(target: ImportTarget, file: File): Promise<ImportPreview> {
  return apiFetch(`/import/${target}?preview=true`, { ...fileUpload(file), changesNothing: true })
}

export async function importFile(target: ImportTarget, file: File, force = false): Promise<ImportSummary | ImportConflict> {
  const { ok, status, statusText, data } = await apiFetchRaw<ImportSummary | OrphanReport>(
    `/import/${target}${force ? '?force=true' : ''}`, fileUpload(file))
  if ('needs_force' in data) return { ok: false, ...data }
  if (ok) return { ...data, ok: true }
  throw new ApiError(status, data.error ?? statusText)
}

const budgetPath = (month: string) => `/budget/months/${encodeURIComponent(month)}`

export function getBudgetState(): Answer<BudgetState> {
  return answerTo('/budget')
}

export function getBudgetMonth(month: string): Answer<BudgetMonth> {
  return answerTo(budgetPath(month), sortedMonth)
}

export function getBudgetOverview(month: string): Answer<BudgetOverview> {
  return answerTo(`/budget/overview?month=${encodeURIComponent(month)}`)
}

export function editBudgetMonth(month: string, edit: MonthEdit): Promise<BudgetMonth> {
  return apiFetch<BudgetMonth>(budgetPath(month), { method: 'PATCH', body: JSON.stringify(edit) }).then(sortedMonth)
}

export function previewBudgetMonth(month: string, edit: MonthEdit): Promise<BudgetMonth> {
  return apiFetch(budgetPath(month) + '/preview', { method: 'POST', body: JSON.stringify(edit), changesNothing: true })
}

export function copyBudgetMonth(month: string, copy: MonthCopy): Promise<BudgetMonth> {
  return apiFetch<BudgetMonth>(budgetPath(month) + '/copy', { method: 'POST', body: JSON.stringify(copy) }).then(sortedMonth)
}

export function clearBudgetMonth(month: string, revision: string): Promise<BudgetMonth> {
  return apiFetch<BudgetMonth>(budgetPath(month) + '/clear', { method: 'POST', body: JSON.stringify({ revision }) }).then(sortedMonth)
}

export function saveMovement(move: MovementInput, id?: string): Promise<Movement> {
  return apiFetch('/budget/movements' + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', body: JSON.stringify(move) })
}

export function deleteMovement(id: string): Promise<void> {
  return apiFetch('/budget/movements/' + id, { method: 'DELETE' })
}

export function getPockets(): Answer<Pocket[]> {
  return answerTo('/budget/pockets', byName)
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

export function getPocketHistory(id: string): Answer<PocketHistory> {
  return answerTo(`/budget/pockets/${encodeURIComponent(id)}/history`)
}

export type ApiKeyRequest = { scope: 'read' | 'write' } | { groups: ApiKeyGroup[] }

export function getAccount(): Answer<Account> {
  return answerTo('/account')
}

export function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  return apiFetch('/account/password', { method: 'PUT', body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }), changesNothing: true })
}

export function getApiKeys(): Answer<ApiKeySummary[]> {
  return answerTo('/account/api-keys', byName)
}

export function createApiKey(name: string, access: ApiKeyRequest): Promise<{ key: string; api_key: ApiKeySummary }> {
  return apiFetch('/account/api-keys', { method: 'POST', body: JSON.stringify({ name, ...access }) })
}

export function revokeApiKey(id: string): Promise<void> {
  return apiFetch(`/account/api-keys/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export function getConnections(): Answer<AppConnection[]> {
  return answerTo('/account/connections', byName)
}

export function disconnectApp(id: string): Promise<void> {
  return apiFetch(`/account/connections/${encodeURIComponent(id)}`, { method: 'DELETE' })
}
