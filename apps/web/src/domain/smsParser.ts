/**
 * domain/smsParser.ts — Deterministic parser for Indian bank & UPI SMS/notifications.
 *
 * Pure function with zero network calls. Extracts amount, debit/credit type,
 * payee/merchant, last 4 account digits, and local date (YYYY-MM-DD).
 */

import { parseAmountToMinor } from '../lib/money'
import { applyCategorizationRules } from './rules'
import type { CategorizationRule } from '@sanchay/shared'

export interface ParsedSmsTransaction {
  amountMinor: number | null
  amountDecimal: string | null
  type: 'expense' | 'income'
  payee: string | null
  accountLast4: string | null
  occurredOn: string | null
  providerHint: string | null
  matchedCategoryId?: string | null
  matchedAccountId?: string | null
  matchedTagIds?: string[]
}

const MONTHS: Record<string, string> = {
  jan: '01',
  january: '01',
  feb: '02',
  february: '02',
  mar: '03',
  march: '03',
  apr: '04',
  april: '04',
  may: '05',
  jun: '06',
  june: '06',
  jul: '07',
  july: '07',
  aug: '08',
  august: '08',
  sep: '09',
  sept: '09',
  september: '09',
  oct: '10',
  october: '10',
  nov: '11',
  november: '11',
  dec: '12',
  december: '12',
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function normalizeYear(rawYear: string): number {
  const num = parseInt(rawYear, 10)
  if (rawYear.length === 2) {
    return num >= 70 ? 1900 + num : 2000 + num
  }
  return num
}

export function extractDateFromSms(text: string): string | null {
  // DD-MM-YYYY, DD/MM/YYYY, DD-MM-YY, DD/MM/YY
  const dmyNum = text.match(/\b(0?[1-9]|[12]\d|3[01])[/-](0?[1-9]|1[0-2])[/-](\d{2,4})\b/)
  if (dmyNum && dmyNum[1] && dmyNum[2] && dmyNum[3]) {
    const d = pad2(parseInt(dmyNum[1], 10))
    const m = pad2(parseInt(dmyNum[2], 10))
    const y = normalizeYear(dmyNum[3])
    return `${y}-${m}-${d}`
  }

  // YYYY-MM-DD
  const iso = text.match(/\b(\d{4})-(0?[1-9]|1[0-2])-(0?[1-9]|[12]\d|3[01])\b/)
  if (iso && iso[1] && iso[2] && iso[3]) {
    return `${iso[1]}-${pad2(parseInt(iso[2], 10))}-${pad2(parseInt(iso[3], 10))}`
  }

  // DD-MMM-YY or DD MMM YYYY (e.g. 03-Dec-26, 15 Mar 2026)
  const dmyAlpha = text.match(
    /\b(0?[1-9]|[12]\d|3[01])[-\s](Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t|tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)[-\s,]?(\d{2,4})\b/i,
  )
  if (dmyAlpha && dmyAlpha[1] && dmyAlpha[2] && dmyAlpha[3]) {
    const month = MONTHS[dmyAlpha[2].toLowerCase()]
    if (month) {
      const y = normalizeYear(dmyAlpha[3])
      return `${y}-${month}-${pad2(parseInt(dmyAlpha[1], 10))}`
    }
  }

  return null
}

function cleanPayee(raw: string): string | null {
  const cleaned = raw
    .replace(/\b(?:via|using|through|by|on|ref|upi|vpa|info|bal|avl|available)\b.*$/i, '')
    .replace(/[.;,:-]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!cleaned || cleaned.length < 2) return null
  return cleaned.slice(0, 80)
}

/**
 * Parses Indian bank & UPI SMS / payment alert text into structured fields.
 */
export function parseSmsOrUpiText(
  rawText: string,
  currency = 'INR',
  rules?: CategorizationRule[],
): ParsedSmsTransaction {
  const text = rawText.replace(/\s+/g, ' ').trim()
  if (!text) {
    return {
      amountMinor: null,
      amountDecimal: null,
      type: 'expense',
      payee: null,
      accountLast4: null,
      occurredOn: null,
      providerHint: null,
    }
  }

  // 1. Amount extraction (Rs., INR, ₹)
  let amountMinor: number | null = null
  let amountDecimal: string | null = null
  const amountPatterns = [
    /(?:\b(?:rs\.?|inr)|₹)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i,
    /\b([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*(?:rs\.?|inr)\b/i,
    /\b(?:debited|credited|spent|paid|received|sent)\s+(?:by\s+|for\s+|of\s+)?(?:(?:\b(?:rs\.?|inr)|₹)\s*)?([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i,
  ]
  for (const pat of amountPatterns) {
    const m = text.match(pat)
    if (m && m[1]) {
      const normalized = m[1].replace(/,/g, '')
      try {
        const minor = parseAmountToMinor(normalized, currency)
        if (minor > 0) {
          amountMinor = minor
          amountDecimal = normalized
          break
        }
      } catch {
        // try next pattern
      }
    }
  }

  // 2. Transaction type (income vs expense)
  const isCredit =
    /\b(?:credited|received|deposited|refund(?:ed)?|cashback|salary)\b/i.test(text) &&
    !/\b(?:debited|spent|paid|withdrawn|sent|deducted|purchase)\b/i.test(text)
  const isExplicitDebit = /\b(?:debited|spent|paid|withdrawn|sent|deducted|purchase|dr\b)/i.test(text)
  const type: 'expense' | 'income' = isCredit && !isExplicitDebit ? 'income' : 'expense'

  // 3. Account / Card last 4 digits
  let accountLast4: string | null = null
  const accMatch = text.match(
    /\b(?:a\/c|acct?|account|card)\s*(?:no\.?|ending|with|x+|\*+)?\s*[x*]*(\d{4})\b/i,
  )
  if (accMatch && accMatch[1]) {
    accountLast4 = accMatch[1]
  } else {
    const maskedMatch = text.match(/(?:\*{2,}|x{2,})(\d{4})\b/i)
    if (maskedMatch && maskedMatch[1]) {
      accountLast4 = maskedMatch[1]
    }
  }

  // 4. Payee / Merchant / VPA
  let payee: string | null = null
  const payeePatterns = [
    /\bpaid\s+(?:₹|\b(?:rs\.?|inr))?\s*[0-9,.]+\s+to\s+([A-Za-z0-9@._&'\-\s]{2,50}?)(?=\s+(?:via|using|on|from|upi|ref)\b|[.,]|$)/i,
    /\bto\s+VPA\s+([A-Za-z0-9._-]+@[A-Za-z0-9._-]+)/i,
    /(?:\b(?:at|to|towards|merchant)\s+|\binfo[:\s]+UPI\/[^/]+\/\s*)([A-Za-z0-9@._&'\-\s]{2,50}?)(?=\s+(?:on|via|using|ref|avl|bal|upi)\b|[.,;]|$)/i,
  ]
  if (type === 'income') {
    payeePatterns.push(
      /\bfrom\s+([A-Za-z0-9@._&'\-\s]{2,45}?)(?=\s+(?:via|on|ref|to your)\b|[.,]|$)/i,
    )
  }
  for (const pat of payeePatterns) {
    const m = text.match(pat)
    if (m && m[1]) {
      const candidate = cleanPayee(m[1])
      if (candidate && !/^(?:your|a\/c|acct?|account|bank|card|hdfc|sbi|icici|axis)$/i.test(candidate)) {
        payee = candidate
        break
      }
    }
  }

  // 5. Date
  const occurredOn = extractDateFromSms(text)

  // 6. Bank / UPI Provider Hint
  const providerMatch = text.match(
    /\b(HDFC|SBI|ICICI|AXIS|KOTAK|GPay|Google Pay|PhonePe|Paytm|BHIM|Amazon Pay)\b/i,
  )
  const providerHint = providerMatch?.[1] ?? null

  const ruleMatch =
    rules && rules.length > 0
      ? applyCategorizationRules({ payee, note: text, type }, rules)
      : null

  return {
    amountMinor,
    amountDecimal,
    type,
    payee,
    accountLast4,
    occurredOn,
    providerHint,
    ...(ruleMatch?.matchedRule
      ? {
          matchedCategoryId: ruleMatch.categoryId,
          matchedAccountId: ruleMatch.accountId,
          matchedTagIds: ruleMatch.tagIds,
        }
      : {}),
  }
}
