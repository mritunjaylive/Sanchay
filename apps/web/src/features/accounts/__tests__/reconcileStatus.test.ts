import { describe, it, expect } from 'vitest'
import {
  formatLastReconciledDate,
  getOverdueReconcileAccounts,
  isAccountReconcileOverdue,
} from '../lib/reconcileStatus'

const NOW = Date.parse('2026-12-27T12:00:00.000Z')
const DAY_MS = 86_400_000

describe('reconcileStatus helpers', () => {
  it('never marks accounts overdue when reminders are disabled (0 / default)', () => {
    expect(
      isAccountReconcileOverdue({ lastReconciledAt: null, archivedAt: null, deletedAt: null }, 0, NOW),
    ).toBe(false)
    expect(
      isAccountReconcileOverdue(
        { lastReconciledAt: '2020-01-01T00:00:00.000Z', archivedAt: null, deletedAt: null },
        0,
        NOW,
      ),
    ).toBe(false)
  })

  it('flags active accounts never reconciled or at/past interval boundary', () => {
    const exactBoundary = new Date(NOW - 30 * DAY_MS).toISOString()
    const justInside = new Date(NOW - 29 * DAY_MS).toISOString()

    expect(
      isAccountReconcileOverdue({ lastReconciledAt: null, archivedAt: null, deletedAt: null }, 30, NOW),
    ).toBe(true)
    expect(
      isAccountReconcileOverdue({ lastReconciledAt: 'not-a-date', archivedAt: null, deletedAt: null }, 30, NOW),
    ).toBe(true)
    expect(
      isAccountReconcileOverdue({ lastReconciledAt: exactBoundary, archivedAt: null, deletedAt: null }, 30, NOW),
    ).toBe(true)
    expect(
      isAccountReconcileOverdue({ lastReconciledAt: justInside, archivedAt: null, deletedAt: null }, 30, NOW),
    ).toBe(false)
  })

  it('excludes archived and deleted accounts from overdue lists', () => {
    const accounts = [
      { id: 'active-overdue', lastReconciledAt: null, archivedAt: null, deletedAt: null },
      { id: 'archived', lastReconciledAt: null, archivedAt: '2026-01-01T00:00:00.000Z', deletedAt: null },
      { id: 'deleted', lastReconciledAt: null, archivedAt: null, deletedAt: '2026-01-01T00:00:00.000Z' },
      { id: 'recent', lastReconciledAt: new Date(NOW - 5 * DAY_MS).toISOString(), archivedAt: null, deletedAt: null },
    ]
    expect(getOverdueReconcileAccounts(accounts, 30, NOW).map((a) => a.id)).toEqual([
      'active-overdue',
    ])
  })

  it('formats ISO timestamps in EN and HI locales and returns null for empty/invalid values', () => {
    expect(formatLastReconciledDate(null, 'en-IN')).toBeNull()
    expect(formatLastReconciledDate(undefined, 'en-IN')).toBeNull()
    expect(formatLastReconciledDate('invalid', 'en-IN')).toBeNull()

    const en = formatLastReconciledDate('2026-12-27T10:00:00.000Z', 'en-IN')
    const hi = formatLastReconciledDate('2026-12-27T10:00:00.000Z', 'hi-IN')
    expect(en).toBeTruthy()
    expect(hi).toBeTruthy()
    expect(en).toContain('2026')
    expect(hi).toContain('2026')
  })
})
