/**
 * features/transactions/services/ocrService.ts — Lazy, strictly offline-local receipt scanner.
 *
 * Extracts probable total amount, date (YYYY-MM-DD), and merchant name from receipt OCR text
 * or receipt image via `ocr.worker.ts` (zero external CDN requests).
 */

import { extractDateFromSms } from '../../../domain/smsParser'
import type { OcrWorkerRequest, OcrWorkerResponse } from '../../../workers/ocr.worker'

export interface ReceiptSuggestions {
  amountDecimal: string | null
  occurredOn: string | null
  payee: string | null
  rawText: string
  engine: 'text-detector' | 'unavailable'
}

/**
 * Pure heuristic parser over recognized receipt lines.
 */
export function parseReceiptText(rawText: string): Omit<ReceiptSuggestions, 'engine'> {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)

  // 1. Probable total amount: prioritize lines containing Total / Grand Total / Net / Paid / Amount
  let amountDecimal: string | null = null
  const totalKeywordRegex = /\b(?:grand\s*total|net\s*amount|total\s*due|amount\s*paid|total|payable|bill\s*amt)\b/i
  const priceRegex = /(?:₹|rs\.?|inr)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/gi

  for (const line of [...lines].reverse()) {
    if (!totalKeywordRegex.test(line)) continue
    const matches = Array.from(line.matchAll(priceRegex))
    const last = matches[matches.length - 1]
    if (last && last[1]) {
      const cleaned = last[1].replace(/,/g, '')
      if (parseFloat(cleaned) > 0) {
        amountDecimal = cleaned
        break
      }
    }
  }

  // Fallback: largest reasonable decimal amount in the receipt
  if (!amountDecimal) {
    let maxVal = 0
    for (const line of lines) {
      for (const m of line.matchAll(/\b([0-9][0-9,]*\.[0-9]{2})\b/g)) {
        if (!m[1]) continue
        const cleaned = m[1].replace(/,/g, '')
        const num = parseFloat(cleaned)
        if (Number.isFinite(num) && num > maxVal && num < 10_000_000) {
          maxVal = num
          amountDecimal = cleaned
        }
      }
    }
  }

  // 2. Date
  const occurredOn = extractDateFromSms(rawText)

  // 3. Merchant / Payee: typically first non-numeric header line
  let payee: string | null = null
  for (const line of lines.slice(0, 5)) {
    if (line.length < 3 || line.length > 60) continue
    if (/^(?:tax invoice|invoice|receipt|bill|gstin|date|time|tel|ph[:\s])/i.test(line)) continue
    if (/^[\d\s\-/:.+*#]+$/.test(line)) continue
    payee = line.replace(/\s+/g, ' ').trim()
    break
  }

  return {
    amountDecimal,
    occurredOn,
    payee,
    rawText,
  }
}

export async function scanReceiptImage(file: File): Promise<ReceiptSuggestions> {
  if (typeof Worker === 'undefined') {
    return {
      amountDecimal: null,
      occurredOn: null,
      payee: null,
      rawText: '',
      engine: 'unavailable',
    }
  }

  const buffer = await file.arrayBuffer()
  const worker = new Worker(new URL('../../../workers/ocr.worker.ts', import.meta.url), {
    type: 'module',
  })

  try {
    const res = await new Promise<OcrWorkerResponse>((resolve, reject) => {
      const id = 1
      const timer = setTimeout(() => reject(new Error('Receipt scan timed out')), 15_000)
      worker.addEventListener('message', (event: MessageEvent<OcrWorkerResponse>) => {
        if (event.data?.id !== id) return
        clearTimeout(timer)
        resolve(event.data)
      })
      worker.addEventListener('error', () => {
        clearTimeout(timer)
        reject(new Error('OCR worker error'))
      })
      const msg: OcrWorkerRequest = {
        id,
        imageBuffer: buffer,
        mimeType: file.type || 'image/jpeg',
      }
      worker.postMessage(msg, [buffer])
    })

    if (!res.ok) {
      throw new Error(res.error)
    }

    const parsed = parseReceiptText(res.text)
    return {
      ...parsed,
      engine: res.engine,
    }
  } finally {
    worker.terminate()
  }
}
