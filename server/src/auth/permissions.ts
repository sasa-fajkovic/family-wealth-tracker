import type { ApiKey, ApiKeyGroup } from './credentials.js'

export type Requirement = ApiKeyGroup | 'full'

export const GROUP_LABELS: Record<ApiKeyGroup, string> = {
  read: 'Read',
  balances: 'Balances',
  setup: 'Setup',
  budget: 'Budget',
  review: 'Review',
  planning: 'Planning',
}

export const WRITE_ROUTES: Record<string, Requirement> = {
  'POST /api/v1/projection-plan/preview': 'read',
  'PUT /api/v1/projection-plan': 'planning',
  'POST /api/v1/review/edit': 'review',
  'POST /api/v1/review/statements/preview': 'review',
  'POST /api/v1/review/statements/apply': 'review',
  'PATCH /api/v1/budget/months/:month': 'budget',
  'POST /api/v1/budget/months/:month/copy': 'budget',
  'POST /api/v1/budget/months/:month/clear': 'budget',
  'POST /api/v1/budget/movements': 'budget',
  'PUT /api/v1/budget/movements/:id': 'budget',
  'DELETE /api/v1/budget/movements/:id': 'budget',
  'POST /api/v1/budget/pockets': 'budget',
  'PATCH /api/v1/budget/pockets/:id': 'budget',
  'DELETE /api/v1/budget/pockets/:id': 'budget',
  'POST /api/v1/categories': 'setup',
  'PUT /api/v1/categories/:id': 'setup',
  'PATCH /api/v1/categories/:id': 'setup',
  'DELETE /api/v1/categories/:id': 'setup',
  'POST /api/v1/assets': 'setup',
  'PUT /api/v1/assets/:id': 'setup',
  'PATCH /api/v1/assets/:id': 'setup',
  'DELETE /api/v1/assets/:id': 'setup',
  'POST /api/v1/persons': 'setup',
  'PUT /api/v1/persons/:id': 'setup',
  'DELETE /api/v1/persons/:id': 'setup',
  'POST /api/v1/data-points': 'balances',
  'POST /api/v1/data-points/batch': 'balances',
  'PUT /api/v1/data-points/:id': 'balances',
  'DELETE /api/v1/data-points/:id': 'balances',
  'POST /api/v1/import/household': 'full',
  'POST /api/v1/import/database': 'full',
  'POST /api/v1/import/datapoints': 'full',
}

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

const COMPILED = Object.entries(WRITE_ROUTES).map(([route, requirement]) => {
  const [method, path] = route.split(' ')
  const pattern = path.split('/').map(segment => segment.startsWith(':') ? '[^/]+' : escape(segment)).join('/')
  return { method, pattern: new RegExp(`^${pattern}$`), requirement }
})

const ASSET = /^\/api\/v1\/assets\/[^/]+$/

export function requiredAccess(method: string, path: string, search = new URLSearchParams()): Requirement[] {
  if (method === 'GET' || method === 'HEAD') {
    const privateData = path.startsWith('/api/v1/persons/') || /^\/api\/v1\/export\/(database|household)\/?$/.test(path)
    return privateData ? ['full'] : ['read']
  }
  const matches = new Set(COMPILED.filter(route => route.method === method && route.pattern.test(path)).map(route => route.requirement))
  if (matches.size !== 1) return ['full']
  const required = [...matches]
  if (method === 'DELETE' && ASSET.test(path) && search.has('force')) required.push('balances')
  return required
}

type Holder = Pick<ApiKey, 'scope' | 'groups'>

function allowed({ scope, groups }: Holder, requirement: Requirement): boolean {
  return requirement === 'full' ? scope === 'write' : groups.includes(requirement)
}

export function missing(holder: Holder, required: readonly Requirement[]): Requirement[] {
  return required.filter(requirement => !allowed(holder, requirement))
}

function name(requirement: Requirement): string {
  return requirement === 'full' ? 'full access' : `the ${GROUP_LABELS[requirement]} permission`
}

export function refusal({ groups }: Holder, lacking: readonly Requirement[]): { error: string; required: Requirement[] } {
  if (groups.every(group => group === 'read')) return { error: 'This API key is read-only', required: [...lacking] }
  if (lacking.includes('full')) return { error: 'This request needs an API key with full access', required: [...lacking] }
  return { error: `This API key does not have ${lacking.map(name).join(' and ')}`, required: [...lacking] }
}
