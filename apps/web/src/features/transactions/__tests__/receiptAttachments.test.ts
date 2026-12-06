import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { db } from '../../../db/db'
import {
  compressReceiptImage,
  saveCompressedReceiptAttachment,
  getReceiptForTransaction,
  deleteReceiptForTransaction,
} from '../lib/receiptAttachments'

describe('receiptAttachments (local-only compression & storage)', () => {
  const originalCreateImageBitmap = globalThis.createImageBitmap

  beforeEach(async () => {
    await db.attachments.clear()
    await db.pendingUploads.clear()
    await db.outbox.clear()

    // Mock createImageBitmap & canvas 2D/toBlob in jsdom
    globalThis.createImageBitmap = vi.fn(async () => ({
      width: 2400,
      height: 1600,
      close: vi.fn(),
    })) as unknown as typeof createImageBitmap

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D)

    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb, mimeType = 'image/webp') => {
      cb(new Blob(['compressed-bytes'], { type: mimeType }))
    })
  })

  afterEach(() => {
    globalThis.createImageBitmap = originalCreateImageBitmap
    vi.restoreAllMocks()
  })

  it('resizes wide images to maxWidth 1200 and compresses as WebP', async () => {
    const file = new File(['raw-image-payload'], 'receipt.jpg', { type: 'image/jpeg' })
    const result = await compressReceiptImage(file, 1200, 0.75)
    expect(result.width).toBe(1200)
    expect(result.height).toBe(800)
    expect(result.mimeType).toBe('image/webp')
    expect(result.blob.size).toBeLessThanOrEqual(150 * 1024)
  })

  it('stores metadata + blob locally in attachments & pendingUploads without writing to outbox', async () => {
    const file = new File(['raw-image-payload'], 'lunch.jpg', { type: 'image/jpeg' })
    const meta = await saveCompressedReceiptAttachment('tx-receipt-1', file, 'user-1')

    expect(meta.transactionId).toBe('tx-receipt-1')
    expect(meta.mimeType).toBe('image/webp')
    expect(meta.sizeBytes).toBeGreaterThan(0)

    // Local retrieval works (note: fake-indexeddb in jsdom clones Blob wrappers without copying JS prototype props)
    const loaded = await getReceiptForTransaction('tx-receipt-1')
    expect(loaded).not.toBeNull()
    expect(loaded?.attachment.id).toBe(meta.id)
    expect(await db.pendingUploads.count()).toBe(1)

    // Guardrail #2: zero outbox rows (binary receipt never pushed in sync_push)
    expect(await db.outbox.count()).toBe(0)

    // Deletion cleans up both tables
    await deleteReceiptForTransaction('tx-receipt-1')
    expect(await getReceiptForTransaction('tx-receipt-1')).toBeNull()
  })
})
