/**
 * receiptSyncService.ts — Background cloud upload for compressed receipt photos
 * and signed-URL resolution with in-memory TTL caching.
 *
 * Keeps `sync_push` metadata-only (no base64 blobs): binary images upload
 * asynchronously into the private Supabase Storage `receipts` bucket at
 * `<userId>/<transactionId>/<attachmentId>.<ext>` when the user opts in via
 * Settings -> Sync Receipt Photos to Cloud.
 */
import { db } from '../../../db/db'
import { upsertWithOutbox } from '../../../db/outboxHelper'
import { getReceiptForTransaction } from '../lib/receiptAttachments'
import { useSettingsStore } from '../../settings/stores/settingsStore'

const RECEIPTS_BUCKET = 'receipts'
const SIGNED_URL_TTL_SECONDS = 3600 // 1 hour
const SIGNED_URL_CACHE_MS = 50 * 60 * 1000 // Refresh 10 minutes before expiry

interface CachedSignedUrl {
  url: string
  expiresAtMs: number
}

const signedUrlCache = new Map<string, CachedSignedUrl>()

export function buildRemoteReceiptPath(
  userId: string,
  transactionId: string,
  attachmentId: string,
  mimeType: string,
): string {
  const ext = mimeType === 'image/jpeg' ? 'jpg' : 'webp'
  return `${userId}/${transactionId}/${attachmentId}.${ext}`
}

export function clearSignedReceiptCache(): void {
  signedUrlCache.clear()
}

export interface ReceiptUploadSummary {
  uploaded: number
  failed: number
  skipped: number
}

/**
 * Uploads queued compressed receipt images from `db.pendingUploads` into the
 * private `receipts` bucket and updates `db.attachments` + `outbox` metadata.
 */
export async function uploadPendingReceipts(maxBatch = 10): Promise<ReceiptUploadSummary> {
  if (!useSettingsStore.getState().syncReceiptPhotos) {
    return { uploaded: 0, failed: 0, skipped: 0 }
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { uploaded: 0, failed: 0, skipped: 0 }
  }

  const queue = await db.pendingUploads.limit(maxBatch).toArray()
  if (queue.length === 0) {
    return { uploaded: 0, failed: 0, skipped: 0 }
  }

  const { supabase } = await import('../../../lib/supabase')
  const {
    data: { session },
  } = await supabase.auth.getSession()
  const userId = session?.user?.id
  if (!userId) {
    return { uploaded: 0, failed: 0, skipped: queue.length }
  }

  let uploaded = 0
  let failed = 0
  let skipped = 0

  for (const item of queue) {
    try {
      const attachment = await db.attachments.get(item.attachmentId)
      if (!attachment || attachment.deletedAt) {
        if (item.id !== undefined) await db.pendingUploads.delete(item.id)
        skipped++
        continue
      }

      const remotePath = buildRemoteReceiptPath(
        userId,
        attachment.transactionId,
        attachment.id,
        item.mimeType || attachment.mimeType,
      )

      const { error: uploadError } = await supabase.storage
        .from(RECEIPTS_BUCKET)
        .upload(remotePath, item.blob, {
          contentType: item.mimeType || attachment.mimeType,
          upsert: true,
        })

      if (uploadError) {
        if (item.id !== undefined) {
          await db.pendingUploads.update(item.id, { attempt: (item.attempt ?? 0) + 1 })
        }
        failed++
        continue
      }

      const updatedAttachment = {
        ...attachment,
        userId,
        storagePath: remotePath,
        uploadState: 'uploaded' as const,
        updatedAt: new Date().toISOString(),
        version: (attachment.version ?? 1) + 1,
      }

      await upsertWithOutbox(db.attachments, 'attachments', updatedAttachment)
      if (item.id !== undefined) {
        await db.pendingUploads.delete(item.id)
      }
      uploaded++
    } catch {
      if (item.id !== undefined) {
        await db.pendingUploads.update(item.id, { attempt: (item.attempt ?? 0) + 1 })
      }
      failed++
    }
  }

  return { uploaded, failed, skipped }
}

async function blobToDataUrl(blob: Blob, mimeType: string): Promise<string | null> {
  if (typeof blob.arrayBuffer !== 'function') {
    return null
  }
  const buf = await blob.arrayBuffer()
  const bytes = new Uint8Array(buf)
  let binary = ''
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!)
  }
  return `data:${mimeType};base64,${btoa(binary)}`
}

/**
 * Resolves a displayable URL for a transaction's receipt photo:
 * 1. Local IndexedDB blob (`pendingUploads`) -> immediate `objectURL` (or data URL fallback)
 * 2. Remote Supabase Storage path (`storagePath`) -> cached 1h signed URL
 */
export async function resolveReceiptDisplayUrl(
  transactionId: string,
): Promise<{ url: string; isObjectUrl: boolean } | null> {
  const local = await getReceiptForTransaction(transactionId)
  if (local?.blob) {
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      return { url: URL.createObjectURL(local.blob), isObjectUrl: true }
    }
    const dataUrl = await blobToDataUrl(
      local.blob,
      local.attachment.mimeType || 'image/webp',
    )
    if (dataUrl) return { url: dataUrl, isObjectUrl: false }
  }

  const attachments = await db.attachments
    .where('transactionId')
    .equals(transactionId)
    .filter((a) => !a.deletedAt && Boolean(a.storagePath) && !a.storagePath.startsWith('local-only/'))
    .toArray()

  const latest = attachments[attachments.length - 1]
  if (!latest?.storagePath) return null

  const now = Date.now()
  const cached = signedUrlCache.get(latest.storagePath)
  if (cached && cached.expiresAtMs > now) {
    return { url: cached.url, isObjectUrl: false }
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return null
  }

  try {
    const { supabase } = await import('../../../lib/supabase')
    const { data, error } = await supabase.storage
      .from(RECEIPTS_BUCKET)
      .createSignedUrl(latest.storagePath, SIGNED_URL_TTL_SECONDS)
    if (error || !data?.signedUrl) return null
    signedUrlCache.set(latest.storagePath, {
      url: data.signedUrl,
      expiresAtMs: now + SIGNED_URL_CACHE_MS,
    })
    return { url: data.signedUrl, isObjectUrl: false }
  } catch {
    return null
  }
}

export async function removeRemoteReceiptObject(storagePath: string): Promise<void> {
  if (!storagePath || storagePath.startsWith('local-only/')) return
  signedUrlCache.delete(storagePath)
  try {
    const { supabase } = await import('../../../lib/supabase')
    await supabase.storage.from(RECEIPTS_BUCKET).remove([storagePath])
  } catch {
    // Best-effort cleanup
  }
}
