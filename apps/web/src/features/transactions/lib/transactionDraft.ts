import type { IouDirection, TransactionType } from '@sanchay/shared'

export interface TransactionDraftSplit {
  id: string
  categoryId: string
  amountExpr: string
  note: string
}

export interface TransactionDraft {
  type: TransactionType
  amountExpr: string
  toAmountExpr: string
  accountId: string
  toAccountId: string
  categoryId: string
  occurredOn: string
  occurredTime: string
  payee: string
  note: string
  adjustmentSign: '+' | '-'
  selectedTagIds: string[]
  personId: string
  iouDirection: IouDirection | null
  isSplitMode: boolean
  splitRows: TransactionDraftSplit[]
  customFxRate: string
  customFxRateTouched: boolean
  savedAt: number
}

const DRAFT_MAX_AGE_MS = 60 * 60 * 1000 // 1 hour

function draftKey(userId: string | undefined): string {
  return `sanchay_tx_draft_${userId ?? 'anon'}`
}

export function saveTransactionDraft(
  userId: string | undefined,
  draft: Omit<TransactionDraft, 'savedAt'>,
): void {
  if (typeof sessionStorage === 'undefined') return
  try {
    const payload: TransactionDraft = { ...draft, savedAt: Date.now() }
    sessionStorage.setItem(draftKey(userId), JSON.stringify(payload))
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function loadTransactionDraft(userId: string | undefined): TransactionDraft | null {
  if (typeof sessionStorage === 'undefined') return null
  try {
    const raw = sessionStorage.getItem(draftKey(userId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<TransactionDraft>
    if (!parsed || typeof parsed !== 'object') return null
    if (typeof parsed.savedAt === 'number' && Date.now() - parsed.savedAt > DRAFT_MAX_AGE_MS) {
      sessionStorage.removeItem(draftKey(userId))
      return null
    }
    if (
      parsed.type !== 'expense' &&
      parsed.type !== 'income' &&
      parsed.type !== 'transfer' &&
      parsed.type !== 'adjustment'
    ) {
      return null
    }
    return {
      type: parsed.type,
      amountExpr: typeof parsed.amountExpr === 'string' ? parsed.amountExpr : '0',
      toAmountExpr: typeof parsed.toAmountExpr === 'string' ? parsed.toAmountExpr : '',
      accountId: typeof parsed.accountId === 'string' ? parsed.accountId : '',
      toAccountId: typeof parsed.toAccountId === 'string' ? parsed.toAccountId : '',
      categoryId: typeof parsed.categoryId === 'string' ? parsed.categoryId : '',
      occurredOn: typeof parsed.occurredOn === 'string' ? parsed.occurredOn : '',
      occurredTime: typeof parsed.occurredTime === 'string' ? parsed.occurredTime : '',
      payee: typeof parsed.payee === 'string' ? parsed.payee : '',
      note: typeof parsed.note === 'string' ? parsed.note : '',
      adjustmentSign: parsed.adjustmentSign === '-' ? '-' : '+',
      selectedTagIds: Array.isArray(parsed.selectedTagIds) ? parsed.selectedTagIds : [],
      personId: typeof parsed.personId === 'string' ? parsed.personId : '',
      iouDirection:
        parsed.iouDirection === 'lent' ||
        parsed.iouDirection === 'borrowed' ||
        parsed.iouDirection === 'settled'
          ? parsed.iouDirection
          : null,
      isSplitMode: Boolean(parsed.isSplitMode),
      splitRows: Array.isArray(parsed.splitRows) ? parsed.splitRows : [],
      customFxRate: typeof parsed.customFxRate === 'string' ? parsed.customFxRate : '1',
      customFxRateTouched: Boolean(parsed.customFxRateTouched),
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
    }
  } catch {
    return null
  }
}

export function clearTransactionDraft(userId: string | undefined): void {
  if (typeof sessionStorage === 'undefined') return
  try {
    sessionStorage.removeItem(draftKey(userId))
  } catch {
    // Ignore
  }
}
