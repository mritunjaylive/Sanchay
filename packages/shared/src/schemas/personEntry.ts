import { z } from 'zod'
import { syncRowSchema } from './sync.js'

export const PERSON_ENTRY_DIRECTIONS = ['gave', 'got'] as const
export type PersonEntryDirection = (typeof PERSON_ENTRY_DIRECTIONS)[number]

export const PERSON_ENTRY_SOURCES = ['manual', 'import'] as const
export type PersonEntrySource = (typeof PERSON_ENTRY_SOURCES)[number]

export const personEntrySchema = syncRowSchema.extend({
  personId: z.string().uuid(),
  direction: z.enum(PERSON_ENTRY_DIRECTIONS),
  amountMinor: z.number().int().positive(),
  occurredOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  occurredTime: z.string().regex(/^\d{2}:\d{2}$/).nullable(),
  note: z.string().max(500).nullable(),
  source: z.enum(PERSON_ENTRY_SOURCES),
  importKey: z.string().max(200).nullable(),
  importBatchId: z.string().uuid().nullable(),
})

export type PersonEntry = z.infer<typeof personEntrySchema>
