import type { Account, AccountKind } from '@sanchay/shared'

export type AccountGroupKey =
  | 'cash'
  | 'bank'
  | 'credit_card'
  | 'pay_later'
  | 'wallet'
  | 'investment'
  | 'loan'

export interface AccountGroupDefinition {
  id: AccountGroupKey
  titleKey: string
  fallbackTitle: string
  kinds: AccountKind[]
  isLiability?: boolean
  isCreditTwoCol?: boolean
  borderClass: string
  dotClass: string
}

export const DEFAULT_ACCOUNT_GROUP_ORDER: AccountGroupKey[] = [
  'cash',
  'bank',
  'credit_card',
  'pay_later',
  'wallet',
  'investment',
  'loan',
]

export const ACCOUNT_GROUP_DEFS: Record<AccountGroupKey, AccountGroupDefinition> = {
  cash: {
    id: 'cash',
    titleKey: 'accounts.groupCash',
    fallbackTitle: 'Cash',
    kinds: ['cash'],
    borderClass: 'border-l-4 border-l-emerald-500 border-emerald-500/25',
    dotClass: 'bg-emerald-500',
  },
  bank: {
    id: 'bank',
    titleKey: 'accounts.groupBank',
    fallbackTitle: 'Bank Accounts',
    kinds: ['bank'],
    borderClass: 'border-l-4 border-l-blue-500 border-blue-500/25',
    dotClass: 'bg-blue-500',
  },
  credit_card: {
    id: 'credit_card',
    titleKey: 'accounts.groupCard',
    fallbackTitle: 'Credit Cards',
    kinds: ['credit_card'],
    isLiability: true,
    isCreditTwoCol: true,
    borderClass: 'border-l-4 border-l-rose-500 border-rose-500/25',
    dotClass: 'bg-rose-500',
  },
  pay_later: {
    id: 'pay_later',
    titleKey: 'accounts.groupPayLater',
    fallbackTitle: 'Pay Later',
    kinds: ['pay_later'],
    isLiability: true,
    isCreditTwoCol: true,
    borderClass: 'border-l-4 border-l-amber-500 border-amber-500/25',
    dotClass: 'bg-amber-500',
  },
  wallet: {
    id: 'wallet',
    titleKey: 'accounts.groupWallets',
    fallbackTitle: 'Digital Wallets',
    kinds: ['wallet'],
    borderClass: 'border-l-4 border-l-violet-500 border-violet-500/25',
    dotClass: 'bg-violet-500',
  },
  investment: {
    id: 'investment',
    titleKey: 'accounts.groupInvestments',
    fallbackTitle: 'Investments',
    kinds: ['investment', 'savings', 'other_asset'],
    borderClass: 'border-l-4 border-l-teal-500 border-teal-500/25',
    dotClass: 'bg-teal-500',
  },
  loan: {
    id: 'loan',
    titleKey: 'accounts.groupLoans',
    fallbackTitle: 'Loans',
    kinds: ['loan', 'other_liability'],
    isLiability: true,
    borderClass: 'border-l-4 border-l-slate-500 border-slate-500/30',
    dotClass: 'bg-slate-500',
  },
}

export function resolveAccountGroupOrder(saved?: AccountGroupKey[]): AccountGroupKey[] {
  const valid = new Set<AccountGroupKey>(DEFAULT_ACCOUNT_GROUP_ORDER)
  const seen = new Set<AccountGroupKey>()
  const result: AccountGroupKey[] = []

  if (Array.isArray(saved)) {
    for (const key of saved) {
      if (valid.has(key) && !seen.has(key)) {
        seen.add(key)
        result.push(key)
      }
    }
  }
  for (const key of DEFAULT_ACCOUNT_GROUP_ORDER) {
    if (!seen.has(key)) {
      seen.add(key)
      result.push(key)
    }
  }
  return result
}

export function groupKeyForKind(kind: AccountKind): AccountGroupKey {
  for (const key of DEFAULT_ACCOUNT_GROUP_ORDER) {
    if (ACCOUNT_GROUP_DEFS[key].kinds.includes(kind)) {
      return key
    }
  }
  return 'bank'
}

export function groupAccountsByOrder(
  accounts: Account[],
  savedOrder?: AccountGroupKey[],
): Array<{ def: AccountGroupDefinition; items: Account[] }> {
  const order = resolveAccountGroupOrder(savedOrder)
  const buckets = new Map<AccountGroupKey, Account[]>()

  for (const acc of accounts) {
    const key = groupKeyForKind(acc.kind as AccountKind)
    const list = buckets.get(key) ?? []
    list.push(acc)
    buckets.set(key, list)
  }

  return order
    .map((key) => {
      const items = (buckets.get(key) ?? []).slice().sort(
        (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name),
      )
      return { def: ACCOUNT_GROUP_DEFS[key], items }
    })
    .filter((entry) => entry.items.length > 0)
}
