import { z } from 'zod'
import { iconIds } from '../shared/icons.js'

export const iconSchema = z.enum(iconIds)

export const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)
export const idSchema = z.string().regex(/^[a-z0-9][a-z0-9-]*$/)
