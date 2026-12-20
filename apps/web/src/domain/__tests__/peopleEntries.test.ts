import { describe, expect, it } from 'vitest'
import type { Account, Person, PersonEntry, Transaction } from '@sanchay/shared'
import { calculatePeopleLedger, applyEntry, applyTransaction } from '../people'
import { accountBalance, netWorth } from '../balance'
import { calculatePeriodSummary } from '../reports'

const USER_ID = '11111111-1111-4111-8111-111111111111'

function makePerson(id: string, name: string, overrides: Partial<Person> = {}): Person {
  return {
    id,
    userId: USER_ID,
    name,
    phone: null,
    note: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
    serverSeq: null,
    version: 1,
    ...overrides,
  }
}

function makeTx(id: string, overrides: Partial<Transaction> = {}): Transaction {
  return {
    id,
    userId: USER_ID,
    type: 'expense',
    accountId: 'acc-1',
    toAccountId: null,
    amountMinor: 50000,
    toAmountMinor: null,
    baseAmountMinor: 50000,
    fxRate: '1',
    occurredOn: '2026-12-01',
    occurredTime: null,
    categoryId: null,
    payee: null,
    note: null,
    paymentMethod: null,
    recurringRuleId: null,
    recurringOccurrenceDate: null,
    personId: 'p1',
    iouDirection: 'lent',
    source: 'manual',
    adjustmentSign: null,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    deletedAt: null,
    serverSeq: null,
    version: 1,
    ...overrides,
  }
}

function makeEntry(id: string, overrides: Partial<PersonEntry> = {}): PersonEntry {
  return {
    id,
    userId: USER_ID,
    personId: 'p1',
    direction: 'gave',
    amountMinor: 20000,
    occurredOn: '2026-12-01',
    occurredTime: null,
    note: null,
    source: 'manual',
    importKey: null,
    importBatchId: null,
    createdAt: '2026-12-01T08:00:00.000Z',
    updatedAt: '2026-12-01T08:00:00.000Z',
    deletedAt: null,
    serverSeq: null,
    version: 1,
    ...overrides,
  }
}

describe('calculatePeopleLedger with person_entries', () => {
  it('handles Section 1 scenario: lent 500, settled-income 700 -> -200; add gave 200 -> 0', () => {
    const p1 = makePerson('p1', 'Rahul')
    const txs = [
      makeTx('tx-lent', { amountMinor: 50000, baseAmountMinor: 50000, iouDirection: 'lent', type: 'expense', occurredOn: '2026-12-01' }),
      makeTx('tx-settled', { amountMinor: 70000, baseAmountMinor: 70000, iouDirection: 'settled', type: 'income', occurredOn: '2026-12-05' }),
    ]

    const before = calculatePeopleLedger([p1], txs, [])
    expect(before.items[0]?.netMinor).toBe(-20000)

    const after = calculatePeopleLedger(
      [p1],
      txs,
      [makeEntry('e-old', { direction: 'gave', amountMinor: 20000, occurredOn: '2026-11-20', note: 'Older due' })],
    )
    const item = after.items[0]!
    expect(item.netMinor).toBe(0)
    expect(item.lentMinor).toBe(50000)
    expect(item.settledMinor).toBe(70000)
    expect(item.entryGaveMinor).toBe(20000)
    expect(item.entryGotMinor).toBe(0)
    expect(item.entryCount).toBe(1)
    expect(item.txCount).toBe(2)
    expect(item.timeline.map((r) => r.runningBalanceMinor)).toEqual([20000, 70000, 0])
  })

  it('supports entries-only people, both directions, and soft-deleted filtering', () => {
    const p1 = makePerson('p1', 'Active')
    const p2 = makePerson('p2', 'Idle')
    const pDeleted = makePerson('p-del', 'Removed', { deletedAt: '2026-12-01T00:00:00.000Z' })

    const entries = [
      makeEntry('e1', { personId: 'p1', direction: 'gave', amountMinor: 30000, occurredOn: '2026-12-01' }),
      makeEntry('e2', { personId: 'p1', direction: 'got', amountMinor: 12000, occurredOn: '2026-12-04' }),
      makeEntry('e-del', { personId: 'p1', direction: 'gave', amountMinor: 99999, deletedAt: '2026-12-05T00:00:00.000Z' }),
      makeEntry('e-orphan', { personId: 'p-del', direction: 'gave', amountMinor: 50000 }),
    ]

    const summary = calculatePeopleLedger([p1, p2, pDeleted], [], entries)
    expect(summary.items).toHaveLength(2)
    const active = summary.items.find((i) => i.person.id === 'p1')!
    expect(active.netMinor).toBe(18000)
    expect(active.entryGaveMinor).toBe(30000)
    expect(active.entryGotMinor).toBe(12000)
    expect(active.lastActivityOn).toBe('2026-12-04')
    expect(active.timeline[active.timeline.length - 1]?.runningBalanceMinor).toBe(active.netMinor)
    expect(summary.totalOwedToYouMinor).toBe(18000)
    expect(summary.totalYouOweMinor).toBe(0)
    expect(summary.netBalanceMinor).toBe(18000)

    const idle = summary.items.find((i) => i.person.id === 'p2')!
    expect(idle.netMinor).toBe(0)
    expect(idle.timeline).toHaveLength(0)
    expect(idle.lastActivityOn).toBeNull()
  })

  it('orders same-day transactions and entries by occurredTime then createdAt', () => {
    const p1 = makePerson('p1', 'SameDay')
    // transfer/adjustment settled nudges toward 0, making order observable
    const txTransfer = makeTx('tx-transfer', {
      type: 'transfer',
      toAccountId: 'acc-2',
      toAmountMinor: 10000,
      iouDirection: 'settled',
      amountMinor: 10000,
      baseAmountMinor: 10000,
      occurredOn: '2026-12-10',
      occurredTime: '09:00',
      createdAt: '2026-12-10T18:00:00.000Z', // created later, occurred earlier
    })
    const entryLater = makeEntry('e-later', {
      direction: 'gave',
      amountMinor: 50000,
      occurredOn: '2026-12-10',
      occurredTime: '14:00',
      createdAt: '2026-12-10T08:00:00.000Z', // created earlier, occurred later
    })

    const summary = calculatePeopleLedger([p1], [txTransfer], [entryLater])
    const item = summary.items[0]!
    // Transfer at 09:00 hits net=0 (no nudge); gave 500 at 14:00 makes net=+500.
    expect(item.timeline.map((r) => r.id)).toEqual(['tx-transfer', 'e-later'])
    expect(item.netMinor).toBe(50000)
    expect(item.timeline[1]?.runningBalanceMinor).toBe(50000)

    // Sanity check single-source helpers match
    expect(applyTransaction(0, txTransfer).nextNetMinor).toBe(0)
    expect(applyEntry(0, entryLater).nextNetMinor).toBe(50000)
  })

  it('handles 5,000+ entries cleanly with last runningBalanceMinor === netMinor', () => {
    const people = Array.from({ length: 10 }, (_, i) => makePerson(`p-${i}`, `Person ${i}`))
    const entries: PersonEntry[] = Array.from({ length: 5000 }, (_, i) =>
      makeEntry(`e-${i}`, {
        personId: `p-${i % 10}`,
        direction: i % 3 === 0 ? 'got' : 'gave',
        amountMinor: 100 + (i % 50),
        occurredOn: `2026-0${(i % 9) + 1}-${String((i % 28) + 1).padStart(2, '0')}`,
      }),
    )

    const summary = calculatePeopleLedger(people, [], entries)
    for (const item of summary.items) {
      expect(item.timeline).toHaveLength(500)
      expect(item.timeline[item.timeline.length - 1]?.runningBalanceMinor).toBe(item.netMinor)
    }
  })

  it('keeps entry-only people completely invisible to account balances, net worth, and reports', () => {
    const acc: Account = {
      id: 'acc-1',
      userId: USER_ID,
      name: 'Bank',
      kind: 'bank',
      currency: 'INR',
      openingBalanceMinor: 100000,
      openingDate: '2026-01-01',
      creditLimitMinor: null,
      statementDay: null,
      dueDay: null,
      note: null,
      excludeFromNetWorth: false,
      icon: null,
      color: null,
      sortOrder: 0,
      archivedAt: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      deletedAt: null,
      serverSeq: null,
      version: 1,
    }
    const p1 = makePerson('p1', 'Khatabook Contact')
    const entries = [makeEntry('e1', { personId: 'p1', direction: 'gave', amountMinor: 500000 })]

    const ledger = calculatePeopleLedger([p1], [], entries)
    expect(ledger.items[0]?.netMinor).toBe(500000)

    // Account balance, net worth, and period summary do not accept or reflect person entries
    expect(accountBalance(acc, [])).toBe(100000)
    expect(netWorth([acc], [], (minor) => minor).netWorth).toBe(100000)
    const report = calculatePeriodSummary([], '2026-12-01', '2026-12-31')
    expect(report.incomeMinor).toBe(0)
    expect(report.expenseMinor).toBe(0)
  })
})
