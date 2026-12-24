export type ApiKeyGroup = 'read' | 'balances' | 'setup' | 'budget' | 'review' | 'planning'
export type ApiKeyAccess = 'read' | 'full' | 'custom'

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

export interface Account {
  username: string
  mcp_address: string | null
}

export interface AppConnection {
  id: string
  name: string
  host: string | null
  access: 'read' | 'write'
  created_at: string
  last_used_at: string | null
}
