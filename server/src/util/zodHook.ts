import type { Context } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'

interface Issues { issues: readonly Pick<z.core.$ZodIssue, 'path' | 'message'>[] }

function invalid({ issues }: Issues) {
  return { error: issues[0]?.message ?? 'Invalid request', issues: issues.map(({ path, message }) => ({ field: path.join('.'), message })) }
}

export function zodErrorHook(result: { success: boolean; error?: Issues }, c: Context) {
  if (result.error) return c.json(invalid(result.error), 400)
}

export function invalidRequest(error: Issues): HTTPException {
  return new HTTPException(400, { res: Response.json(invalid(error), { status: 400 }) })
}

export function invalidField(field: string, message: string): HTTPException {
  return invalidRequest({ issues: [{ path: [field], message }] })
}

export const noQuery = zValidator('query', z.strictObject({}), zodErrorHook)
