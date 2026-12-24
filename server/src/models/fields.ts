import { z } from 'zod'
import { iconIds } from '../shared/icons.js'

export const iconSchema = z.enum(iconIds)
export const colorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'color must be a 6-digit hex color')

export const flagSchema = z.stringbool({ truthy: ['true'], falsy: ['false'], case: 'sensitive', error: 'must be true or false' }).default(false)
export const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)
export const idSchema = z.string().regex(/^[a-z0-9][a-z0-9-]*$/)
export const revisionSchema = z.string().regex(/^[0-9a-f]{64}$/)
export const categoryTypeSchema = z.enum(['asset', 'cash-inflow', 'liability', 'expense'])

export const growthSchema = z.number().finite().min(-1).max(1)
export const displayName = z.string().trim().min(1).max(240).regex(/^[^\p{Cc}\p{Cf}]+$/u, 'Use visible characters only.')
export const balanceValue = z.number().finite('value must be a finite number').refine(
  value => Number.isSafeInteger(Math.round(value * 100)) && Math.round(value * 100) / 100 === value,
  'Enter an amount with at most two decimal places within the supported range.',
)
