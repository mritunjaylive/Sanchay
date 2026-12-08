/**
 * domain/rules.ts — Pure auto-categorization rules matcher.
 * Zero DOM/window dependencies.
 */

import type { CategorizationRule, TransactionType } from '@sanchay/shared'

export interface RuleMatchInput {
  payee?: string | null
  note?: string | null
  type?: TransactionType | 'any'
}

export interface RuleMatchResult {
  matchedRule: CategorizationRule | null
  categoryId: string | null
  accountId: string | null
  tagIds: string[]
}

function matchPattern(
  candidate: string | null | undefined,
  pattern: string,
  matchType: CategorizationRule['matchType'],
): boolean {
  const hay = (candidate ?? '').trim().toLowerCase()
  const needle = pattern.trim().toLowerCase()
  if (!hay || !needle) return false
  if (matchType === 'exact') return hay === needle
  if (matchType === 'starts_with') return hay.startsWith(needle)
  return hay.includes(needle)
}

export function matchesRule(input: RuleMatchInput, rule: CategorizationRule): boolean {
  if (rule.deletedAt || !rule.enabled) return false
  if (
    rule.targetType !== 'any' &&
    input.type &&
    input.type !== 'any' &&
    rule.targetType !== input.type
  ) {
    return false
  }

  if (rule.matchField === 'payee') {
    return matchPattern(input.payee, rule.pattern, rule.matchType)
  }
  if (rule.matchField === 'note') {
    return matchPattern(input.note, rule.pattern, rule.matchType)
  }
  return (
    matchPattern(input.payee, rule.pattern, rule.matchType) ||
    matchPattern(input.note, rule.pattern, rule.matchType)
  )
}

export function applyCategorizationRules(
  input: RuleMatchInput,
  rules: CategorizationRule[],
): RuleMatchResult {
  const ordered = [...rules]
    .filter((r) => !r.deletedAt && r.enabled)
    .sort((a, b) => a.priority - b.priority || a.createdAt.localeCompare(b.createdAt))

  for (const rule of ordered) {
    if (matchesRule(input, rule)) {
      return {
        matchedRule: rule,
        categoryId: rule.categoryId ?? null,
        accountId: rule.accountId ?? null,
        tagIds: rule.tagIds ? [...rule.tagIds] : [],
      }
    }
  }

  return {
    matchedRule: null,
    categoryId: null,
    accountId: null,
    tagIds: [],
  }
}
