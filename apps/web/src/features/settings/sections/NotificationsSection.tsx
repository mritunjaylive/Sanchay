import React from 'react'
import { useTranslation } from 'react-i18next'
import { Bell, CalendarCheck, Clock, ShieldAlert } from 'lucide-react'
import { Button, Card, Select, TimeInput } from '../../../ui'
import type { BackupReminderDays, ReconcileReminderDays } from '../stores/settingsStore'
import { SettingsRow } from '../components/SettingsRow'

export interface NotificationsSectionProps {
  visibleRowIds: Set<string>
  dailyReminderEnabled: boolean
  dailyReminderTime: string
  onToggleDailyReminder: (enabled: boolean) => void
  onDailyReminderTimeChange: (time: string) => void
  billAlertsEnabled: boolean
  onToggleBillAlerts: (enabled: boolean) => void
  showBillAlerts: boolean
  notificationsDisabled: boolean
  pushSupported: boolean
  pushPermission: NotificationPermission
  backupReminderDays: BackupReminderDays
  setBackupReminderDays: (days: BackupReminderDays) => void
  lastBackupAt: string | null
  reconcileReminderDays: ReconcileReminderDays
  setReconcileReminderDays: (days: ReconcileReminderDays) => void
}

export function NotificationsSection({
  visibleRowIds,
  dailyReminderEnabled,
  dailyReminderTime,
  onToggleDailyReminder,
  onDailyReminderTimeChange,
  billAlertsEnabled,
  onToggleBillAlerts,
  showBillAlerts,
  notificationsDisabled,
  pushSupported,
  pushPermission,
  backupReminderDays,
  setBackupReminderDays,
  lastBackupAt,
  reconcileReminderDays,
  setReconcileReminderDays,
}: NotificationsSectionProps) {
  const { t } = useTranslation()

  const showDaily = visibleRowIds.has('notif-daily')
  const showBills = showBillAlerts && visibleRowIds.has('notif-bills')
  const showBackup = visibleRowIds.has('notif-backup')
  const showReconcile = visibleRowIds.has('notif-reconcile')

  if (!showDaily && !showBills && !showBackup && !showReconcile) {
    return null
  }

  return (
    <Card className="rounded-2xl divide-y divide-border/60 overflow-hidden">
      <div className="px-4 py-3.5 border-b border-border/60">
        <h2 className="text-sm sm:text-base font-bold text-text">
          {t('settings.notifications', 'Notifications')}
        </h2>
        <p className="text-xs text-text-muted mt-0.5">
          {t('settings.sectionNotificationsDesc', 'Daily, bill, backup, and reconciliation reminders')}
        </p>
      </div>

      {notificationsDisabled && (
        <div role="alert" className="px-4 py-3 bg-danger/10 text-danger text-xs">
          {t(
            'settings.nativeNotificationsDeniedHint',
            'Android notification permission was denied. Enable notifications for Sanchay in system App Settings to use reminders.',
          )}
        </div>
      )}

      {showDaily && (
        <SettingsRow
          icon={<Bell size={16} />}
          label={t('settings.dailyReminderTitle', 'Daily Expense Reminder')}
          info={
            pushSupported
              ? t(
                  'settings.dailyReminderPushDesc',
                  'Send a push alert (with an in-app nudge fallback if zero transactions are logged today).',
                )
              : t(
                  'settings.dailyReminderFallbackDesc',
                  'Show a gentle in-app banner when no transactions have been logged today.',
                )
          }
          value={
            dailyReminderEnabled && pushSupported
              ? `${t('settings.pushPermission', 'Browser push status')}: ${pushPermission}`
              : undefined
          }
          action={
            <Button
              type="button"
              variant={dailyReminderEnabled ? 'primary' : 'outline'}
              size="sm"
              role="switch"
              aria-checked={dailyReminderEnabled}
              disabled={notificationsDisabled}
              onClick={() => onToggleDailyReminder(!dailyReminderEnabled)}
              className="min-h-[44px] sm:min-h-[34px] px-3 text-xs"
            >
              {dailyReminderEnabled
                ? t('common.enabled', 'Enabled')
                : t('common.enable', 'Enable')}
            </Button>
          }
        >
          {dailyReminderEnabled && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-surface border border-border">
              <span className="text-xs text-text-muted">
                {t('settings.reminderTimeLabel', 'Preferred reminder time (local)')}
              </span>
              <TimeInput
                aria-label={t('settings.reminderTimeLabel', 'Preferred reminder time (local)')}
                value={dailyReminderTime}
                onChange={onDailyReminderTimeChange}
                allowClear={false}
                className="w-36 h-10 text-xs"
              />
            </div>
          )}
        </SettingsRow>
      )}

      {showBills && (
        <SettingsRow
          icon={<ShieldAlert size={16} />}
          label={t('settings.billAlertsTitle', 'Bill, Card & EMI Alerts')}
          info={t(
            'settings.billAlertsDesc',
            'Schedule offline Android notifications for upcoming credit card due dates, bills, and loan EMIs.',
          )}
          action={
            <Button
              type="button"
              variant={billAlertsEnabled ? 'primary' : 'outline'}
              size="sm"
              role="switch"
              aria-checked={billAlertsEnabled}
              disabled={notificationsDisabled}
              onClick={() => onToggleBillAlerts(!billAlertsEnabled)}
              className="min-h-[44px] sm:min-h-[34px] px-3 text-xs"
            >
              {billAlertsEnabled
                ? t('common.enabled', 'Enabled')
                : t('common.enable', 'Enable')}
            </Button>
          }
        />
      )}

      {showBackup && (
        <SettingsRow
          icon={<Clock size={16} />}
          label={t('settings.backupReminderTitle', 'Scheduled Backup Reminder')}
          value={
            lastBackupAt
              ? `${t('settings.lastBackup', 'Last backup')}: ${new Date(lastBackupAt).toLocaleDateString()}`
              : t('settings.noBackupYet', 'No local backup downloaded yet')
          }
          info={t('settings.backupReminderDesc', 'Remind you to download an offline JSON or encrypted backup.')}
          stackActionOnMobile
          action={
            <div className="w-full sm:w-44">
              <Select
                aria-label={t('settings.backupReminderTitle', 'Scheduled Backup Reminder')}
                value={String(backupReminderDays)}
                onChange={(e) => setBackupReminderDays(Number(e.target.value) as BackupReminderDays)}
                options={[
                  { value: '0', label: t('settings.reminderOff', 'Off') },
                  { value: '7', label: t('settings.every7Days', 'Every 7 days') },
                  { value: '30', label: t('settings.every30Days', 'Every 30 days') },
                ]}
              />
            </div>
          }
        />
      )}

      {showReconcile && (
        <SettingsRow
          icon={<CalendarCheck size={16} />}
          label={t('settings.reconcileReminderTitle', 'Reconciliation Reminder')}
          info={t(
            'settings.reconcileReminderDesc',
            'Optionally remind you when an account has not been reconciled recently.',
          )}
          stackActionOnMobile
          action={
            <div className="w-full sm:w-44">
              <Select
                aria-label={t('settings.reconcileReminderTitle', 'Reconciliation Reminder')}
                value={String(reconcileReminderDays)}
                onChange={(e) =>
                  setReconcileReminderDays(Number(e.target.value) as ReconcileReminderDays)
                }
                options={[
                  { value: '0', label: t('settings.reminderOff', 'Off') },
                  { value: '30', label: t('settings.every30Days', 'Every 30 days') },
                  { value: '60', label: t('settings.every60Days', 'Every 60 days') },
                  { value: '90', label: t('settings.every90Days', 'Every 90 days') },
                ]}
              />
            </div>
          }
        />
      )}
    </Card>
  )
}
