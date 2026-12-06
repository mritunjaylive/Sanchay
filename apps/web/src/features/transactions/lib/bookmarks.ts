export type BookmarkTransactionType = 'income' | 'expense' | 'transfer'

export interface TransactionBookmark {
  id: string
  label: string
  type: BookmarkTransactionType
  amountMinor: number
  accountId: string
  toAccountId?: string | null
  categoryId?: string | null
  payee?: string | null
  note?: string | null
  createdAt: string
}

const BOOKMARKS_KEY = 'sanchay_tx_bookmarks_v1'
const LAST_ACCOUNT_KEY_PREFIX = 'sanchay_last_account_v1_'
const LAST_CATEGORY_KEY_PREFIX = 'sanchay_last_category_v1_'

export function loadBookmarks(userId?: string): TransactionBookmark[] {
  try {
    const key = userId ? `${BOOKMARKS_KEY}_${userId}` : BOOKMARKS_KEY
    const raw = localStorage.getItem(key)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as TransactionBookmark[]) : []
  } catch {
    return []
  }
}

export function saveBookmarks(bookmarks: TransactionBookmark[], userId?: string): void {
  try {
    const key = userId ? `${BOOKMARKS_KEY}_${userId}` : BOOKMARKS_KEY
    localStorage.setItem(key, JSON.stringify(bookmarks))
  } catch {
    // Ignore storage quota errors
  }
}

export function addBookmark(
  bookmark: Omit<TransactionBookmark, 'id' | 'createdAt'>,
  userId?: string,
): TransactionBookmark[] {
  const existing = loadBookmarks(userId)
  const item: TransactionBookmark = {
    ...bookmark,
    id: `bm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    createdAt: new Date().toISOString(),
  }
  const next = [item, ...existing].slice(0, 30)
  saveBookmarks(next, userId)
  return next
}

export function removeBookmark(id: string, userId?: string): TransactionBookmark[] {
  const next = loadBookmarks(userId).filter((b) => b.id !== id)
  saveBookmarks(next, userId)
  return next
}

export function getLastUsedAccountId(
  type: 'income' | 'expense' | 'transfer',
  userId?: string,
): string | null {
  try {
    const key = `${LAST_ACCOUNT_KEY_PREFIX}${userId ?? 'anon'}_${type}`
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function setLastUsedAccountId(
  type: 'income' | 'expense' | 'transfer',
  accountId: string,
  userId?: string,
): void {
  if (!accountId) return
  try {
    const key = `${LAST_ACCOUNT_KEY_PREFIX}${userId ?? 'anon'}_${type}`
    localStorage.setItem(key, accountId)
  } catch {
    // Ignore storage quota errors
  }
}

export function getLastUsedCategoryId(
  type: 'income' | 'expense' | 'transfer',
  userId?: string,
): string | null {
  try {
    const key = `${LAST_CATEGORY_KEY_PREFIX}${userId ?? 'anon'}_${type}`
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function setLastUsedCategoryId(
  type: 'income' | 'expense' | 'transfer',
  categoryId: string,
  userId?: string,
): void {
  if (!categoryId) return
  try {
    const key = `${LAST_CATEGORY_KEY_PREFIX}${userId ?? 'anon'}_${type}`
    localStorage.setItem(key, categoryId)
  } catch {
    // Ignore storage quota errors
  }
}
