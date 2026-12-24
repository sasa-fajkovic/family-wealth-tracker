import { randomBytes } from 'node:crypto'

export function shortLived<T>(ms: number) {
  const items = new Map<string, { value: T; ends: number }>()
  const get = (id: string): T | undefined => {
    const item = items.get(id)
    return item && item.ends > Date.now() ? item.value : undefined
  }
  return {
    get,
    put(value: T, id = randomBytes(32).toString('base64url')): string {
      for (const [key, { ends }] of items) if (ends <= Date.now()) items.delete(key)
      items.set(id, { value, ends: Date.now() + ms })
      return id
    },
    take(id: string): T | undefined {
      const value = get(id)
      items.delete(id)
      return value
    },
  }
}
