import { db } from '../../../db/db'

export const LAST_BACKUP_AT_KEY = 'lastBackupAt'
export const BACKUP_REMINDER_DISMISSED_KEY = 'backupReminderDismissedAt'
export const DAILY_NUDGE_DISMISSED_DATE_KEY = 'dailyNudgeDismissedDate'

export async function recordLocalBackupTimestamp(iso = new Date().toISOString()): Promise<void> {
  try {
    await db.kv.put({ key: LAST_BACKUP_AT_KEY, value: iso })
    await db.kv.delete(BACKUP_REMINDER_DISMISSED_KEY).catch(() => {})
  } catch {
    // Best-effort local KV write
  }
}

export async function getLastBackupTimestamp(): Promise<string | null> {
  try {
    const row = await db.kv.get(LAST_BACKUP_AT_KEY)
    return typeof row?.value === 'string' ? row.value : null
  } catch {
    return null
  }
}

export function isBackupOverdue(
  lastBackupAt: string | null,
  intervalDays: number,
  nowMs = Date.now(),
): boolean {
  if (!intervalDays || intervalDays <= 0) return false
  if (!lastBackupAt) return true
  const parsed = Date.parse(lastBackupAt)
  if (!Number.isFinite(parsed)) return true
  return nowMs - parsed >= intervalDays * 86_400_000
}
