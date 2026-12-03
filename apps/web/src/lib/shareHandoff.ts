/**
 * lib/shareHandoff.ts — In-memory handoff between `/share-target` and target screens.
 */

export interface PendingSharePayload {
  text?: string
  file?: File
}

let pendingShare: PendingSharePayload | null = null

export function setPendingShare(payload: PendingSharePayload | null): void {
  pendingShare = payload
}

export function consumePendingShare(): PendingSharePayload | null {
  const value = pendingShare
  pendingShare = null
  return value
}
