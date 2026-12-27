import { describe, it, expect } from 'vitest'
import { fromServer, toServer } from '../mapper'

describe('db/mapper', () => {
  it('omits undefined keys while preserving explicit null values to clear columns', () => {
    const mapped = toServer({
      id: 'acc-1',
      name: 'HDFC',
      note: null,
      categoryId: null,
      deletedAt: null,
      lastReconciledAt: undefined,
      valuedAt: undefined,
      creditLimitMinor: null,
      amountMinor: 0,
      excludeFromNetWorth: false,
    })

    // undefined keys must be omitted so sync_push preserves server values
    expect('last_reconciled_at' in mapped).toBe(false)
    expect('valued_at' in mapped).toBe(false)

    // Explicit null values MUST be preserved so clearing any nullable field syncs to Postgres
    expect('note' in mapped).toBe(true)
    expect(mapped['note']).toBeNull()
    expect('category_id' in mapped).toBe(true)
    expect(mapped['category_id']).toBeNull()
    expect('deleted_at' in mapped).toBe(true)
    expect(mapped['deleted_at']).toBeNull()
    expect('credit_limit_minor' in mapped).toBe(true)
    expect(mapped['credit_limit_minor']).toBeNull()

    // Falsy defined primitives must be preserved
    expect(mapped['amount_minor']).toBe(0)
    expect(mapped['exclude_from_net_worth']).toBe(false)
  })

  it('converts snake_case back to camelCase and preserves null values', () => {
    const mapped = fromServer({
      id: 'acc-1',
      last_reconciled_at: '2026-12-27T08:00:00.000Z',
      credit_limit_minor: null,
      opening_balance_minor: 0,
    })

    expect(mapped).toEqual({
      id: 'acc-1',
      lastReconciledAt: '2026-12-27T08:00:00.000Z',
      creditLimitMinor: null,
      openingBalanceMinor: 0,
    })
  })
})
