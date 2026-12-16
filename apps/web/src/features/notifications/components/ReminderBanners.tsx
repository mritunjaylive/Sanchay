import React, { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { useTranslation } from 'react-i18next'
import { Bell, ShieldAlert, X } from 'lucide-react'
import { db } from '../../../db/db'
import { Button } from '../../../ui'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import {
  BACKUP_REMINDER_DISMISSED_KEY,
  DAILY_NUDGE_DISMISSED_DATE_KEY,
  LAST_BACKUP_AT_KEY,
  isBackupOverdue,
} from '../../settings/lib/backupReminder'
import { todayLocal } from '../../../domain/dates'
import { pushService } from '../services/pushService'

export function ReminderBanners() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { backupReminderDays, dailyReminderEnabled, dailyReminderTime } = useSettingsStore()

  const todayStr = todayLocal()
  const kvEntries = useLiveQuery(
    () =>
      db.kv
        .where('key')
        .anyOf([
          LAST_BACKUP_AT_KEY,
          BACKUP_REMINDER_DISMISSED_KEY,
          DAILY_NUDGE_DISMISSED_DATE_KEY,
        ])
        .toArray(),
    [],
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

  if (!kvEntries || !txCounts || txCounts.total === 0) return null

  const kvMap = new Map(kvEntries.map((row) => [row.key, row.value]))
  const lastBackupAt =
    typeof kvMap.get(LAST_BACKUP_AT_KEY) === 'string'
      ? (kvMap.get(LAST_BACKUP_AT_KEY) as string)
      : null
  const dismissedBackupAt =
    typeof kvMap.get(BACKUP_REMINDER_DISMISSED_KEY) === 'string'
      ? (kvMap.get(BACKUP_REMINDER_DISMISSED_KEY) as string)
      : null
  const dismissedDailyDate =
    typeof kvMap.get(DAILY_NUDGE_DISMISSED_DATE_KEY) === 'string'
      ? (kvMap.get(DAILY_NUDGE_DISMISSED_DATE_KEY) as string)
      : null

  const backupDismissedRecently =
    dismissedBackupAt &&
    Number.isFinite(Date.parse(dismissedBackupAt)) &&
    Date.now() - Date.parse(dismissedBackupAt) < 86_400_000

  const showBackupBanner =
    backupReminderDays > 0 &&
    isBackupOverdue(lastBackupAt, backupReminderDays) &&
    !backupDismissedRecently

  const now = new Date()
  const nowHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
  const thresholdTime = dailyReminderEnabled && dailyReminderTime ? dailyReminderTime : '19:00'
  const showEveningNudge =
    !hasPushSub &&
    txCounts.todayCount === 0 &&
    nowHHMM >= thresholdTime &&
    dismissedDailyDate !== todayStr

  if (!showBackupBanner && !showEveningNudge) return null

  return (
    <div className="space-y-2">
      {showBackupBanner && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldAlert size={16} className="text-amber-500 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <span className="font-semibold text-text block">
                {t('reminders.backupOverdueTitle', 'Scheduled backup due')}
              </span>
              <span className="text-xs text-text-muted block truncate">
                {t(
                  'reminders.backupOverdueDesc',
                  'Save a local JSON or encrypted (.sanchay.enc) snapshot for extra peace of mind.',
                )}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => navigate('/export')}
              className="min-h-[34px] px-2.5 text-xs"
            >
              {t('reminders.backUpNow', 'Back up now')}
            </Button>
            <button
              type="button"
              onClick={() =>
                void db.kv.put({
                  key: BACKUP_REMINDER_DISMISSED_KEY,
                  value: new Date().toISOString(),
                })
              }
              aria-label={t('common.dismiss', 'Dismiss reminder')}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center p-1 text-text-muted hover:text-text rounded-md"
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {showEveningNudge && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl border border-primary/25 bg-primary/8 px-3.5 py-2.5 text-xs"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Bell size={16} className="text-primary shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <span className="font-semibold text-text block">
                {t('reminders.logTodayTitle', "Log today's expenses")}
              </span>
              <span className="text-xs text-text-muted block truncate">
                {t('reminders.logTodayDesc', 'No transactions recorded yet today.')}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => navigate('/transactions/new?type=expense')}
              className="min-h-[34px] px-2.5 text-xs"
            >
              {t('transactions.addExpense', 'Add Expense')}
            </Button>
            <button
              type="button"
              onClick={() =>
                void db.kv.put({
                  key: DAILY_NUDGE_DISMISSED_DATE_KEY,
                  value: todayStr,
                })
              }
              aria-label={t('common.dismiss', 'Dismiss reminder')}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center p-1 text-text-muted hover:text-text rounded-md"
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
