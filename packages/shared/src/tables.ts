/**
 * Dependency order for sync — parents must be pushed before children.
 * @see Sanchay_spec.md section 9.6
 */
export const TABLES = [
  'profiles',
  'accounts',
  'categories',
  'loan_terms',
  'tags',
  'categorization_rules',
  'people',
  'person_entries',
  'recurring_rules',
  'recurring_overrides',
  'subscription_decisions',
  'goals',
  'transactions',
  'transaction_tags',
  'transaction_splits',
  'attachments',
  'budgets',
  'goal_contributions',
  'saved_filters',
  'notifications',
] as const

export type TableName = (typeof TABLES)[number]
