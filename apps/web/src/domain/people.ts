/**
 * domain/people.ts — Pure People / IOU Ledger calculations.
 *
 * Tracks money lent (`lent`), borrowed (`borrowed`), and settled (`settled`)
 * per counterparty without inflating expense budgets or income reports.
 */
import type { Person, Transaction } from '@sanchay/shared'

export function isIouTransaction(tx: Pick<Transaction, 'personId' | 'iouDirection'>): boolean {
  return Boolean(tx.personId || tx.iouDirection)
}

export interface PersonLedgerItem {
  person: Person
  /** Total lent to them / paid on their behalf (base currency minor units) */
  lentMinor: number
  /** Total borrowed from them (base currency minor units) */
  borrowedMinor: number
  /** Total settled so far (base currency minor units) */
  settledMinor: number
  /** Net balance: > 0 means they owe you; < 0 means you owe them; 0 = settled */
  netMinor: number
  txCount: number
  lastActivityOn: string | null
  transactions: Transaction[]
}

export interface PeopleLedgerSummary {
  items: PersonLedgerItem[]
  totalOwedToYouMinor: number
  totalYouOweMinor: number
  netBalanceMinor: number
}

/**
 * Computes net IOU balances for all active people from transaction history.
 * - `iouDirection === 'lent'` adds `+amount` (they owe you more)
 * - `iouDirection === 'borrowed'` adds `-amount` (you owe them more)
 * - `iouDirection === 'settled'`:
 *   - `type === 'income'` (they paid you back) reduces what they owe you (`-amount`)
 *   - `type === 'expense'` (you paid them back) reduces what you owe them (`+amount`)
 *   - other types nudge balance toward zero
 */
export function calculatePeopleLedger(
  people: Person[],
  transactions: Transaction[],
): PeopleLedgerSummary {
  const map = new Map<string, PersonLedgerItem>()
  for (const person of people) {
    if (person.deletedAt) continue
    map.set(person.id, {
      person,
      lentMinor: 0,
      borrowedMinor: 0,
      settledMinor: 0,
      netMinor: 0,
      txCount: 0,
      lastActivityOn: null,
      transactions: [],
    })
  }

  const orderedTxs = [...transactions]
    .filter((tx) => !tx.deletedAt && Boolean(tx.personId))
    .sort(
      (a, b) =>
        a.occurredOn.localeCompare(b.occurredOn) || a.createdAt.localeCompare(b.createdAt),
    )

  for (const tx of orderedTxs) {
    if (!tx.personId) continue
    const entry = map.get(tx.personId)
    if (!entry) continue

    const amt = tx.baseAmountMinor ?? tx.amountMinor
    const dir = tx.iouDirection ?? (tx.type === 'income' ? 'borrowed' : 'lent')

    if (dir === 'lent') {
      entry.lentMinor += amt
      entry.netMinor += amt
    } else if (dir === 'borrowed') {
      entry.borrowedMinor += amt
      entry.netMinor -= amt
    } else {
      entry.settledMinor += amt
      if (tx.type === 'income') {
        entry.netMinor -= amt
      } else if (tx.type === 'expense') {
        entry.netMinor += amt
      } else if (entry.netMinor > 0) {
        entry.netMinor = Math.max(0, entry.netMinor - amt)
      } else if (entry.netMinor < 0) {
        entry.netMinor = Math.min(0, entry.netMinor + amt)
      }
    }

    entry.txCount += 1
    if (!entry.lastActivityOn || tx.occurredOn > entry.lastActivityOn) {
      entry.lastActivityOn = tx.occurredOn
    }
    entry.transactions.push(tx)
  }

  const items = Array.from(map.values()).map((entry) => ({
    ...entry,
    transactions: [...entry.transactions].sort(
      (a, b) =>
        b.occurredOn.localeCompare(a.occurredOn) ||
        (b.occurredTime ?? '').localeCompare(a.occurredTime ?? '') ||
        b.createdAt.localeCompare(a.createdAt),
    ),
  }))

  items.sort(
    (a, b) =>
      Math.abs(b.netMinor) - Math.abs(a.netMinor) ||
      a.person.name.localeCompare(b.person.name),
  )

  let totalOwedToYouMinor = 0
  let totalYouOweMinor = 0
  for (const item of items) {
    if (item.netMinor > 0) totalOwedToYouMinor += item.netMinor
    else if (item.netMinor < 0) totalYouOweMinor += Math.abs(item.netMinor)
  }

  return {
    items,
    totalOwedToYouMinor,
    totalYouOweMinor,
    netBalanceMinor: totalOwedToYouMinor - totalYouOweMinor,
  }
}
