import type { Account } from '@sanchay/shared'

export const RECONCILE_REMINDER_DISMISSED_KEY = 'reconcileReminderDismissedAt'

const MS_PER_DAY = 86_400_000

/**
 * Returns true when reconciliation reminders are enabled (`intervalDays > 0`),
 * the account is active (not deleted/archived), and it has either never been
 * reconciled or was last reconciled at least `intervalDays` ago.
 */
export function isAccountReconcileOverdue(
  account: Pick<Account, 'lastReconciledAt' | 'archivedAt' | 'deletedAt'>,
  intervalDays: number,
  nowMs = Date.now(),
): boolean {
  if (!intervalDays || intervalDays <= 0) return false
  if (account.deletedAt || account.archivedAt) return false
  const raw = account.lastReconciledAt
  if (!raw) return true
  const parsed = Date.parse(raw)
  if (!Number.isFinite(parsed)) return true
  return nowMs - parsed >= intervalDays * MS_PER_DAY
}

export function getOverdueReconcileAccounts<
  T extends Pick<Account, 'lastReconciledAt' | 'archivedAt' | 'deletedAt'>,
>(accounts: T[], intervalDays: number, nowMs = Date.now()): T[] {
  if (!intervalDays || intervalDays <= 0) return []
  return accounts.filter((a) => isAccountReconcileOverdue(a, intervalDays, nowMs))
}

export function formatLastReconciledDate(
  lastReconciledAt: string | null | undefined,
  locale: string,
): string | null {
  if (!lastReconciledAt) return null
  const parsed = Date.parse(lastReconciledAt)
  if (!Number.isFinite(parsed)) return null
  try {
    return new Intl.DateTimeFormat(locale || 'en-IN', {
      dateStyle: 'medium',
    }).format(new Date(parsed))
  } catch {
    return lastReconciledAt.slice(0, 10)
  }
}
