import { db } from '../../../db/db'
import { softDeleteWithOutbox } from '../../../db/outboxHelper'
import { uuidv7 } from '../../../lib/ids'
import type { Attachment } from '@sanchay/shared'

export interface CompressedReceiptResult {
  blob: Blob
  mimeType: 'image/webp' | 'image/jpeg'
  width: number
  height: number
}

function loadHtmlImage(file: File): Promise<{ width: number; height: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; cleanup: () => void }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      resolve({
        width: img.naturalWidth || img.width || 1,
        height: img.naturalHeight || img.height || 1,
        draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
        cleanup: () => URL.revokeObjectURL(url),
      })
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('Could not decode receipt image'))
    }
    img.src = url
  })
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    if (typeof canvas.toBlob !== 'function') {
      resolve(null)
      return
    }
    canvas.toBlob((blob) => resolve(blob), mimeType, quality)
  })
}

/**
 * Resizes and compresses a receipt image client-side on a <canvas> to WebP (maxWidth 1200px,
 * starting at quality 0.75 and stepping down cleanly to stay under 150 KB).
 */
export async function compressReceiptImage(
  file: File,
  maxWidth = 1200,
  initialQuality = 0.75,
  targetMaxBytes = 150 * 1024,
): Promise<CompressedReceiptResult> {
  if (typeof document === 'undefined') {
    const mime = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp'
    return { blob: file, mimeType: mime, width: 1, height: 1 }
  }

  let sourceWidth = 1
  let sourceHeight = 1
  let drawFn: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
  let cleanup = () => {}

  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file)
    sourceWidth = bitmap.width || 1
    sourceHeight = bitmap.height || 1
    drawFn = (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h)
    cleanup = () => bitmap.close()
  } else {
    const loaded = await loadHtmlImage(file)
    sourceWidth = loaded.width
    sourceHeight = loaded.height
    drawFn = loaded.draw
    cleanup = loaded.cleanup
  }

  try {
    const scale = sourceWidth > maxWidth ? maxWidth / sourceWidth : 1
    const targetW = Math.max(1, Math.round(sourceWidth * scale))
    const targetH = Math.max(1, Math.round(sourceHeight * scale))

    const canvas = document.createElement('canvas')
    canvas.width = targetW
    canvas.height = targetH
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      return { blob: file, mimeType: 'image/jpeg', width: targetW, height: targetH }
    }
    drawFn(ctx, targetW, targetH)

    const qualities = [initialQuality, 0.6, 0.45, 0.35]
    for (const mime of ['image/webp', 'image/jpeg'] as const) {
      let lastBlob: Blob | null = null
      for (const q of qualities) {
        const blob = await canvasToBlob(canvas, mime, q)
        if (!blob || blob.type !== mime) break
        lastBlob = blob
        if (blob.size <= targetMaxBytes) {
          return { blob, mimeType: mime, width: targetW, height: targetH }
        }
      }
      if (lastBlob) {
        return { blob: lastBlob, mimeType: mime, width: targetW, height: targetH }
      }
    }

    return { blob: file, mimeType: 'image/jpeg', width: targetW, height: targetH }
  } finally {
    cleanup()
  }
}

/**
 * Stores a compressed receipt locally in IndexedDB (`attachments` + `pendingUploads`)
 * WITHOUT enqueuing into `outbox` so `sync_push` stays small and never carries binary blobs.
 */
export async function saveCompressedReceiptAttachment(
  transactionId: string,
  file: File,
  userId = 'local',
): Promise<Attachment> {
  const compressed = await compressReceiptImage(file)
  await deleteReceiptForTransaction(transactionId)

  const id = uuidv7()
  const now = new Date().toISOString()
  const ext = compressed.mimeType === 'image/webp' ? 'webp' : 'jpg'
  const storagePath = `local-only/receipts/${transactionId}/${id}.${ext}`

  const meta: Attachment = {
    id,
    userId,
    transactionId,
    storagePath,
    mimeType: compressed.mimeType,
    sizeBytes: compressed.blob.size,
    width: compressed.width,
    height: compressed.height,
    uploadState: 'pending',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    serverSeq: null,
    version: 1,
  }

  await db.transaction('rw', [db.attachments, db.pendingUploads], async () => {
    await db.attachments.put(meta)
    await db.pendingUploads.add({
      attachmentId: id,
      blob: compressed.blob,
      storagePath,
      mimeType: compressed.mimeType,
      attempt: 0,
      createdAt: now,
    })
  })

  return meta
}

export async function getReceiptForTransaction(
  transactionId: string,
): Promise<{ attachment: Attachment; blob: Blob } | null> {
  const attachments = await db.attachments
    .where('transactionId')
    .equals(transactionId)
    .filter((a) => !a.deletedAt)
    .toArray()
  const latest = attachments[attachments.length - 1]
  if (!latest) return null

  const upload = await db.pendingUploads.where('attachmentId').equals(latest.id).first()
  if (!upload?.blob) return null
  return { attachment: latest, blob: upload.blob }
}

export async function deleteReceiptForTransaction(transactionId: string): Promise<void> {
  const existing = await db.attachments.where('transactionId').equals(transactionId).toArray()
  if (existing.length === 0) return

  const remotePaths: string[] = []
  await db.transaction('rw', [db.attachments, db.pendingUploads, db.outbox], async () => {
    for (const att of existing) {
      await db.pendingUploads.where('attachmentId').equals(att.id).delete()
      if (att.storagePath && !att.storagePath.startsWith('local-only/')) {
        remotePaths.push(att.storagePath)
        await softDeleteWithOutbox(db.attachments, 'attachments', att.id)
      } else {
        await db.attachments.delete(att.id)
      }
    }
  })

  if (remotePaths.length > 0) {
    const { removeRemoteReceiptObject } = await import('../services/receiptSyncService')
    await Promise.allSettled(remotePaths.map((p) => removeRemoteReceiptObject(p)))
  }
}
