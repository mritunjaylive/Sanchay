import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearTransactionDraft,
  loadTransactionDraft,
  saveTransactionDraft,
} from '../lib/transactionDraft'

const sampleDraft = {
  type: 'expense' as const,
  amountExpr: '250+50',
  toAmountExpr: '',
  accountId: 'acc-1',
  toAccountId: '',
  categoryId: 'cat-1',
  occurredOn: '2026-12-26',
  occurredTime: '14:30',
  payee: 'Chai Point',
  note: 'Team snacks',
  adjustmentSign: '+' as const,
  selectedTagIds: ['tag-1'],
  personId: 'person-1',
  iouDirection: 'lent' as const,
  isSplitMode: false,
  splitRows: [],
  customFxRate: '1',
  customFxRateTouched: false,
}

describe('transactionDraft', () => {
  beforeEach(() => {
    sessionStorage.clear()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-26T10:00:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
    sessionStorage.clear()
  })

  it('persists and loads drafts scoped by user id', () => {
    saveTransactionDraft('user-a', sampleDraft)

    const loaded = loadTransactionDraft('user-a')
    expect(loaded).not.toBeNull()
    expect(loaded?.payee).toBe('Chai Point')
    expect(loaded?.amountExpr).toBe('250+50')
    expect(loaded?.personId).toBe('person-1')
    expect(loadTransactionDraft('user-b')).toBeNull()
  })

  it('clears saved draft cleanly', () => {
    saveTransactionDraft('user-a', sampleDraft)
    clearTransactionDraft('user-a')
    expect(loadTransactionDraft('user-a')).toBeNull()
  })

  it('expires drafts older than 1 hour', () => {
    saveTransactionDraft('user-a', sampleDraft)
    vi.advanceTimersByTime(60 * 60 * 1000 + 1)
    expect(loadTransactionDraft('user-a')).toBeNull()
  })
})
