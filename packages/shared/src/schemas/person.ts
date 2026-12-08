import { z } from 'zod'
import { syncRowSchema } from './sync.js'

export const IOU_DIRECTIONS = ['lent', 'borrowed', 'settled'] as const
export type IouDirection = (typeof IOU_DIRECTIONS)[number]

export const personSchema = syncRowSchema.extend({
  name: z.string().min(1).max(80),
  phone: z.string().max(40).nullable(),
  note: z.string().max(500).nullable(),
})

export type Person = z.infer<typeof personSchema>
