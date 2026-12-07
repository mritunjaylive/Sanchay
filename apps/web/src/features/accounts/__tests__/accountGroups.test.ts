import { describe, it, expect } from 'vitest'
import type { Account } from '@sanchay/shared'
import { groupAccountsByOrder, resolveAccountGroupOrder } from '../lib/accountGroups'

function makeAcc(id: string, kind: Account['kind'], sortOrder: number): Account {
  return {
    id,
    userId: 'u-1',
    name: id,
    kind,
    currency: 'INR',
    openingBalanceMinor: 0,
    openingBilledMinor: 0,
    openingDate: '2026-01-01',
    icon: null,
    color: null,
    sortOrder,
    archivedAt: null,
    excludeFromNetWorth: false,
    creditLimitMinor: null,
    statementDay: null,
    dueDay: null,
    note: null,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    deletedAt: null,
    serverSeq: null,
    version: 1,
  }
}

describe('accountGroups separation & ordering', () => {
  it('separates Cash, Bank, Credit Card, Pay Later, Wallets, Investments, Loans and respects groupOrder + sortOrder', () => {
    const list: Account[] = [
      makeAcc('b2', 'bank', 2),
      makeAcc('b1', 'bank', 0),
      makeAcc('c1', 'cash', 0),
      makeAcc('cc1', 'credit_card', 0),
      makeAcc('pl1', 'pay_later', 0),
      makeAcc('w1', 'wallet', 0),
      makeAcc('inv1', 'investment', 0),
      makeAcc('l1', 'loan', 0),
    ]

    const defaultGrouped = groupAccountsByOrder(list)
    expect(defaultGrouped.map((g) => g.def.id)).toEqual([
      'cash',
      'bank',
      'credit_card',
      'pay_later',
      'wallet',
      'investment',
      'loan',
    ])
    expect(defaultGrouped[1]?.items.map((a) => a.id)).toEqual(['b1', 'b2'])

    const customOrder = resolveAccountGroupOrder(['wallet', 'credit_card', 'cash'])
    const reordered = groupAccountsByOrder(list, customOrder)
    expect(reordered[0]?.def.id).toBe('wallet')
    expect(reordered[1]?.def.id).toBe('credit_card')
    expect(reordered[2]?.def.id).toBe('cash')
  })
})
