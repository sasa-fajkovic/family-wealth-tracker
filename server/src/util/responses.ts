import type { Context } from 'hono'

export function created(c: Context, id: string, body: object) {
  return c.json(body, 201, { Location: `${c.req.path}/${id}` })
}
