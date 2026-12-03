/**
 * workers/ocr.worker.ts — Strictly offline-local Web Worker for receipt OCR.
 *
 * Uses the browser's built-in on-device Shape Detection API (`TextDetector`)
 * when available — zero remote CDN calls or external model downloads.
 */

export interface OcrWorkerRequest {
  id: number
  imageBuffer: ArrayBuffer
  mimeType: string
}

export type OcrWorkerResponse =
  | {
      id: number
      ok: true
      text: string
      engine: 'text-detector' | 'unavailable'
    }
  | {
      id: number
      ok: false
      error: string
    }

interface TextDetectorLike {
  detect(source: ImageBitmap): Promise<Array<{ rawValue?: string }>>
}

self.addEventListener('message', async (event: MessageEvent<OcrWorkerRequest>) => {
  const req = event.data
  if (!req || typeof req.id !== 'number') return

  try {
    const globalWithDetector = self as unknown as {
      TextDetector?: new () => TextDetectorLike
    }

    if (
      typeof globalWithDetector.TextDetector === 'function' &&
      typeof createImageBitmap === 'function'
    ) {
      const blob = new Blob([req.imageBuffer], { type: req.mimeType || 'image/jpeg' })
      const bitmap = await createImageBitmap(blob)
      try {
        const detector = new globalWithDetector.TextDetector()
        const blocks = await detector.detect(bitmap)
        const text = blocks
          .map((b) => b.rawValue ?? '')
          .filter(Boolean)
          .join('\n')
        const resp: OcrWorkerResponse = {
          id: req.id,
          ok: true,
          text,
          engine: 'text-detector',
        }
        self.postMessage(resp)
        return
      } finally {
        bitmap.close?.()
      }
    }

    const resp: OcrWorkerResponse = {
      id: req.id,
      ok: true,
      text: '',
      engine: 'unavailable',
    }
    self.postMessage(resp)
  } catch (err) {
    const resp: OcrWorkerResponse = {
      id: req.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    }
    self.postMessage(resp)
  }
})
