/**
 * domain/people.ts — Pure People / IOU Ledger calculations.
 *
 * Tracks money lent (`lent`), borrowed (`borrowed`), and settled (`settled`)
 * via linked transactions AND account-less `person_entries` (`gave` / `got`)
 * without inflating expense budgets, account balances, or income reports.
 */
import type { Person, PersonEntry, PersonEntryDirection, Transaction, IouDirection } from '@sanchay/shared'

export function isIouTransaction(tx: Pick<Transaction, 'personId' | 'iouDirection'>): boolean {
  return Boolean(tx.personId || tx.iouDirection)
}

export type LedgerRow =
  | {
      kind: 'transaction'
      id: string
      occurredOn: string
      occurredTime: string | null
      createdAt: string
      deltaMinor: number
      runningBalanceMinor: number
      direction: IouDirection
      note: string | null
      ref: Transaction
    }
  | {
      kind: 'entry'
      id: string
      occurredOn: string
      occurredTime: string | null
      createdAt: string
      deltaMinor: number
      runningBalanceMinor: number
      direction: PersonEntryDirection
      note: string | null
      ref: PersonEntry
    }

export interface PersonLedgerItem {
  person: Person
  /** Total lent to them / paid on their behalf via linked transactions (base currency minor units) */
  lentMinor: number
  /** Total borrowed from them via linked transactions (base currency minor units) */
  borrowedMinor: number
  /** Total settled so far via linked transactions (base currency minor units) */
  settledMinor: number
  /** Total account-less `gave` entries (base currency minor units) */
  entryGaveMinor: number
  /** Total account-less `got` entries (base currency minor units) */
  entryGotMinor: number
  /** Count of active account-less entries */
  entryCount: number
  /** Net balance: > 0 means they owe you; < 0 means you owe them; 0 = settled */
  netMinor: number
  txCount: number
  lastActivityOn: string | null
  transactions: Transaction[]
  /** Unified chronological timeline (oldest first) with exact running balance at every row */
  timeline: LedgerRow[]
}

export interface PeopleLedgerSummary {
  items: PersonLedgerItem[]
  totalOwedToYouMinor: number
  totalYouOweMinor: number
  netBalanceMinor: number
}

/** Single source of truth for how a linked transaction updates a person's net balance. */
export function applyTransaction(
  netMinor: number,
  tx: Pick<Transaction, 'type' | 'amountMinor' | 'baseAmountMinor' | 'iouDirection'>,
): { nextNetMinor: number; deltaMinor: number; direction: IouDirection } {
  const amt = tx.baseAmountMinor ?? tx.amountMinor
  const direction: IouDirection = tx.iouDirection ?? (tx.type === 'income' ? 'borrowed' : 'lent')
  let nextNetMinor = netMinor

  if (direction === 'lent') {
    nextNetMinor += amt
  } else if (direction === 'borrowed') {
    nextNetMinor -= amt
  } else if (tx.type === 'income') {
    nextNetMinor -= amt
  } else if (tx.type === 'expense') {
    nextNetMinor += amt
  } else if (netMinor > 0) {
    nextNetMinor = Math.max(0, netMinor - amt)
  } else if (netMinor < 0) {
    nextNetMinor = Math.min(0, netMinor + amt)
  }

  return { nextNetMinor, deltaMinor: nextNetMinor - netMinor, direction }
}

/** Single source of truth for how an account-less person entry updates net balance. */
export function applyEntry(
  netMinor: number,
  entry: Pick<PersonEntry, 'direction' | 'amountMinor'>,
): { nextNetMinor: number; deltaMinor: number; direction: PersonEntryDirection } {
  const deltaMinor = entry.direction === 'gave' ? entry.amountMinor : -entry.amountMinor
  return {
    nextNetMinor: netMinor + deltaMinor,
    deltaMinor,
    direction: entry.direction,
  }
}

type RawLedgerEvent =
  | { kind: 'transaction'; occurredOn: string; occurredTime: string; createdAt: string; ref: Transaction }
  | { kind: 'entry'; occurredOn: string; occurredTime: string; createdAt: string; ref: PersonEntry }

function compareEventsChronological(a: RawLedgerEvent, b: RawLedgerEvent): number {
  return (
    a.occurredOn.localeCompare(b.occurredOn) ||
    a.occurredTime.localeCompare(b.occurredTime) ||
    a.createdAt.localeCompare(b.createdAt)
  )
}

/**
 * Computes net IOU balances and unified running-balance timelines for all active
 * people from linked transactions and account-less `person_entries`.
 * - Single pass grouping by person first so large datasets stay fast.
 * - One chronological order (`occurredOn`, `occurredTime ?? ''`, `createdAt`).
 * - `lentMinor` / `borrowedMinor` / `settledMinor` stay transaction-only;
 *   entry totals live on `entryGaveMinor` / `entryGotMinor` / `entryCount`.
 */
export function calculatePeopleLedger(
  people: Person[],
  transactions: Transaction[],
  entries: PersonEntry[] = [],
): PeopleLedgerSummary {
  const map = new Map<string, PersonLedgerItem>()
  const eventsByPerson = new Map<string, RawLedgerEvent[]>()

  for (const person of people) {
    if (person.deletedAt) continue
    map.set(person.id, {
      person,
      lentMinor: 0,
      borrowedMinor: 0,
      settledMinor: 0,
      entryGaveMinor: 0,
      entryGotMinor: 0,
      entryCount: 0,
      netMinor: 0,
      txCount: 0,
      lastActivityOn: null,
      transactions: [],
      timeline: [],
    })
    eventsByPerson.set(person.id, [])
  }

  for (const tx of transactions) {
    if (tx.deletedAt || !tx.personId) continue
    const bucket = eventsByPerson.get(tx.personId)
    if (!bucket) continue
    bucket.push({
      kind: 'transaction',
      occurredOn: tx.occurredOn,
      occurredTime: tx.occurredTime ?? '',
      createdAt: tx.createdAt,
      ref: tx,
    })
  }

  for (const entry of entries) {
    if (entry.deletedAt) continue
    const bucket = eventsByPerson.get(entry.personId)
    if (!bucket) continue
    bucket.push({
      kind: 'entry',
      occurredOn: entry.occurredOn,
      occurredTime: entry.occurredTime ?? '',
      createdAt: entry.createdAt,
      ref: entry,
    })
  }

  const items: PersonLedgerItem[] = []

  for (const [personId, item] of map.entries()) {
    const events = eventsByPerson.get(personId)!
    events.sort(compareEventsChronological)

    let runningNet = 0
    for (const ev of events) {
      if (ev.kind === 'transaction') {
        const tx = ev.ref
        const amt = tx.baseAmountMinor ?? tx.amountMinor
        const applied = applyTransaction(runningNet, tx)
        runningNet = applied.nextNetMinor

        if (applied.direction === 'lent') item.lentMinor += amt
        else if (applied.direction === 'borrowed') item.borrowedMinor += amt
        else item.settledMinor += amt

        item.txCount += 1
        item.transactions.push(tx)
        item.timeline.push({
          kind: 'transaction',
          id: tx.id,
          occurredOn: tx.occurredOn,
          occurredTime: tx.occurredTime,
          createdAt: tx.createdAt,
          deltaMinor: applied.deltaMinor,
          runningBalanceMinor: runningNet,
          direction: applied.direction,
          note: tx.note ?? null,
          ref: tx,
        })
      } else {
        const entry = ev.ref
        const applied = applyEntry(runningNet, entry)
        runningNet = applied.nextNetMinor

        if (entry.direction === 'gave') item.entryGaveMinor += entry.amountMinor
        else item.entryGotMinor += entry.amountMinor

        item.entryCount += 1
        item.timeline.push({
          kind: 'entry',
          id: entry.id,
          occurredOn: entry.occurredOn,
          occurredTime: entry.occurredTime,
          createdAt: entry.createdAt,
          deltaMinor: applied.deltaMinor,
          runningBalanceMinor: runningNet,
          direction: applied.direction,
          note: entry.note ?? null,
          ref: entry,
        })
      }

      if (!item.lastActivityOn || ev.occurredOn > item.lastActivityOn) {
        item.lastActivityOn = ev.occurredOn
      }
    }

    item.netMinor = runningNet
    // Keep existing newest-first contract for `item.transactions`
    item.transactions.reverse()
    items.push(item)
  }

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
