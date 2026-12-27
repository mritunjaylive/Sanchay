import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../../db/db'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import {
  BACKUP_REMINDER_DISMISSED_KEY,
  DAILY_NUDGE_DISMISSED_DATE_KEY,
  LAST_BACKUP_AT_KEY,
  isBackupOverdue,
} from '../../settings/lib/backupReminder'
import {
  RECONCILE_REMINDER_DISMISSED_KEY,
  getOverdueReconcileAccounts,
} from '../../accounts/lib/reconcileStatus'
import { todayLocal } from '../../../domain/dates'
import { pushService } from '../services/pushService'

export function useActiveReminders() {
  const {
    backupReminderDays,
    reconcileReminderDays,
    dailyReminderEnabled,
    dailyReminderTime,
  } = useSettingsStore()
  const todayStr = todayLocal()

  const kvEntries = useLiveQuery(
    () =>
      db.kv
        .where('key')
        .anyOf([
          LAST_BACKUP_AT_KEY,
          BACKUP_REMINDER_DISMISSED_KEY,
          DAILY_NUDGE_DISMISSED_DATE_KEY,
          RECONCILE_REMINDER_DISMISSED_KEY,
        ])
        .toArray(),
    [],
  )

  const activeAccounts = useLiveQuery(
    async () =>
      reconcileReminderDays > 0
        ? db.accounts.filter((a) => !a.deletedAt && !a.archivedAt).toArray()
        : [],
    [reconcileReminderDays],
  )

  const txCounts = useLiveQuery(async () => {
    const [firstActive, todayCount] = await Promise.all([
      db.transactions.orderBy('occurredOn').filter((tx) => !tx.deletedAt).first(),
      db.transactions
        .where('occurredOn')
        .equals(todayStr)
        .filter((tx) => !tx.deletedAt)
        .count(),
    ])
    return { total: firstActive ? 1 : 0, todayCount }
  }, [todayStr])

  const [hasPushSub, setHasPushSub] = useState(false)

  useEffect(() => {
    let active = true
    void pushService.getSubscription().then((sub) => {
      if (active) setHasPushSub(Boolean(sub))
    })
    return () => {
      active = false
    }
  }, [dailyReminderEnabled])

  if (!kvEntries || !txCounts || txCounts.total === 0) {
    return {
      ready: Boolean(kvEntries && txCounts),
      showBackupBanner: false,
      showEveningNudge: false,
      overdueReconcileCount: 0,
      todayStr,
    }
  }

  const kvMap = new Map(kvEntries.map((row) => [row.key, row.value]))
  const lastBackupAt =
    typeof kvMap.get(LAST_BACKUP_AT_KEY) === 'string'
      ? (kvMap.get(LAST_BACKUP_AT_KEY) as string)
      : null
  const dismissedBackupAt =
    typeof kvMap.get(BACKUP_REMINDER_DISMISSED_KEY) === 'string'
      ? (kvMap.get(BACKUP_REMINDER_DISMISSED_KEY) as string)
      : null
  const dismissedReconcileAt =
    typeof kvMap.get(RECONCILE_REMINDER_DISMISSED_KEY) === 'string'
      ? (kvMap.get(RECONCILE_REMINDER_DISMISSED_KEY) as string)
      : null
  const dismissedDailyDate =
    typeof kvMap.get(DAILY_NUDGE_DISMISSED_DATE_KEY) === 'string'
      ? (kvMap.get(DAILY_NUDGE_DISMISSED_DATE_KEY) as string)
      : null

  const backupDismissedRecently =
    dismissedBackupAt &&
    Number.isFinite(Date.parse(dismissedBackupAt)) &&
    Date.now() - Date.parse(dismissedBackupAt) < 86_400_000

  const reconcileDismissedRecently =
    dismissedReconcileAt &&
    Number.isFinite(Date.parse(dismissedReconcileAt)) &&
    Date.now() - Date.parse(dismissedReconcileAt) < 86_400_000

  const showBackupBanner =
    backupReminderDays > 0 &&
    isBackupOverdue(lastBackupAt, backupReminderDays) &&
    !backupDismissedRecently

  const overdueReconcileCount =
    reconcileReminderDays > 0 && !reconcileDismissedRecently && activeAccounts
      ? getOverdueReconcileAccounts(activeAccounts, reconcileReminderDays).length
      : 0

  const now = new Date()
  const nowHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
  const thresholdTime = dailyReminderEnabled && dailyReminderTime ? dailyReminderTime : '19:00'
  const showEveningNudge =
    !hasPushSub &&
    txCounts.todayCount === 0 &&
    nowHHMM >= thresholdTime &&
    dismissedDailyDate !== todayStr

  return {
    ready: true,
    showBackupBanner,
    showEveningNudge,
    overdueReconcileCount,
    todayStr,
  }
}

export async function dismissBackupReminder() {
  await db.kv.put({
    key: BACKUP_REMINDER_DISMISSED_KEY,
    value: new Date().toISOString(),
  })
}

export async function dismissReconcileReminder() {
  await db.kv.put({
    key: RECONCILE_REMINDER_DISMISSED_KEY,
    value: new Date().toISOString(),
  })
}

export async function dismissEveningNudge(todayStr: string) {
  await db.kv.put({
    key: DAILY_NUDGE_DISMISSED_DATE_KEY,
    value: todayStr,
  })
}
