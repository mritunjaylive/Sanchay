import { useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../../db/db'

const EMPTY_RECEIPT_SET = new Set<string>()

/**
 * Computes the set of transaction IDs that have at least one valid receipt in one
 * list-level query instead of one Dexie liveQuery per TransactionRow.
 *
 * A transaction has a receipt iff a non-deleted attachment exists AND either:
 * - a pending upload blob exists in `pendingUploads`, OR
 * - `storagePath` is set and does not start with `local-only/`.
 */
export function useReceiptTransactionIds(transactionIds?: readonly string[]): Set<string> {
  const idKey = useMemo(
    () => (transactionIds ? transactionIds.join(',') : '__all__'),
    [transactionIds],
  )

  return (
    useLiveQuery(async () => {
      const atts = transactionIds
        ? transactionIds.length > 0
          ? await db.attachments
              .where('transactionId')
              .anyOf(transactionIds as string[])
              .filter((a) => !a.deletedAt)
              .toArray()
          : []
        : await db.attachments.filter((a) => !a.deletedAt).toArray()

      if (atts.length === 0) return EMPTY_RECEIPT_SET

      const pendingCheckIds: string[] = []
      const result = new Set<string>()

      for (const att of atts) {
        if (att.storagePath && !att.storagePath.startsWith('local-only/')) {
          result.add(att.transactionId)
        } else {
          pendingCheckIds.push(att.id)
        }
      }

      if (pendingCheckIds.length > 0) {
        const matchedKeys = await db.pendingUploads
          .where('attachmentId')
          .anyOf(pendingCheckIds)
          .keys()
        const pendingAttIds = new Set(matchedKeys.map(String))
        for (const att of atts) {
          if (pendingAttIds.has(att.id)) {
            result.add(att.transactionId)
          }
        }
      }

      return result
    }, [idKey]) ?? EMPTY_RECEIPT_SET
  )
}
