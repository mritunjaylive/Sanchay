import { z } from 'zod'
import { syncRowSchema } from './sync.js'

export const SUBSCRIPTION_DECISION_VALUES = ['ignored', 'not_subscription'] as const
export type SubscriptionDecisionKind = (typeof SUBSCRIPTION_DECISION_VALUES)[number]

export const subscriptionDecisionSchema = syncRowSchema.extend({
  fingerprint: z.string().min(1).max(200),
  payeeNorm: z.string().min(1).max(160),
  decision: z.enum(SUBSCRIPTION_DECISION_VALUES),
  lastAmountMinor: z.number().int().positive().nullable().optional(),
  currency: z.string().length(3).nullable().optional(),
})

export type SubscriptionDecision = z.infer<typeof subscriptionDecisionSchema>
