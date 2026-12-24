import { api } from '../api.js'

type Issue = { field?: string; message?: string }

export class ApiCallError extends Error {
  constructor(readonly status: number, message: string, readonly body: unknown) {
    super(message)
  }
}

function describe(status: number, body: unknown): string {
  const record = body && typeof body === 'object' ? body as Record<string, unknown> : {}
  const error = typeof record.error === 'string' ? record.error : `Request failed with status ${status}`
  const issues = Array.isArray(record.issues) ? record.issues as Issue[] : []
  const details = issues.map(({ field, message }) => field ? `${field}: ${message}` : message).join('; ')
  if (!details || error.includes(details)) return error
  return issues[0].message === error ? details : `${error} (${details})`
}

export async function callApi<T>(method: string, path: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method }
  if (body !== undefined) {
    init.body = JSON.stringify(body)
    init.headers = { 'Content-Type': 'application/json' }
  }
  const response = await api.request(path, init)
  const text = await response.text()
  let parsed: unknown = null
  if (text) {
    try {
      parsed = JSON.parse(text)
    } catch {
      parsed = text
    }
  }
  if (!response.ok) throw new ApiCallError(response.status, describe(response.status, parsed), parsed)
  return parsed as T
}

export function query(params: Record<string, string | number | boolean | undefined | null>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value))
  }
  const text = search.toString()
  return text ? `?${text}` : ''
}
