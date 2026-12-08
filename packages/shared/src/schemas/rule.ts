import { z } from 'zod'
import { syncRowSchema } from './sync.js'

export const categorizationRuleSchema = syncRowSchema.extend({
  name: z.string().min(1).max(100),
  matchField: z.enum(['payee', 'note', 'either']),
  matchType: z.enum(['contains', 'starts_with', 'exact']),
  pattern: z.string().min(1).max(200),
  targetType: z.enum(['expense', 'income', 'transfer', 'any']),
  categoryId: z.string().uuid().nullable(),
  accountId: z.string().uuid().nullable(),
  tagIds: z.array(z.string().uuid()).default([]),
  priority: z.number().int().min(0).default(100),
  enabled: z.boolean().default(true),
})

export type CategorizationRule = z.infer<typeof categorizationRuleSchema>
