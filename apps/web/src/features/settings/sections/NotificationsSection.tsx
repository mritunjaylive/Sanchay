import React from 'react'
import { useTranslation } from 'react-i18next'
import { Bell, CalendarCheck, Clock, ShieldAlert } from 'lucide-react'
import { Button, Card, TimeInput } from '../../../ui'
import type { BackupReminderDays, ReconcileReminderDays } from '../stores/settingsStore'
import {
  SettingsOptionList,
  SettingsRow,
  SettingsSubPageHeader,
  SettingsValueChevron,
} from '../components/SettingsRow'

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
  activeSub?: string | null
  onOpenSub?: (sub: string) => void
  onBackSub?: () => void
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
  activeSub = null,
  onOpenSub,
  onBackSub,
}: NotificationsSectionProps) {
  const { t } = useTranslation()

  const showDaily = visibleRowIds.has('notif-daily')
  const showReminderTime = dailyReminderEnabled && visibleRowIds.has('notif-reminder-time')
  const showBills = showBillAlerts && visibleRowIds.has('notif-bills')
  const showBackup = visibleRowIds.has('notif-backup')
  const showReconcile = visibleRowIds.has('notif-reconcile')

  if (!showDaily && !showReminderTime && !showBills && !showBackup && !showReconcile) {
    return null
  }

  if (activeSub === 'reminder-time' && dailyReminderEnabled && onBackSub) {
    return (
      <div className="space-y-3">
        <SettingsSubPageHeader
          title={t('settings.reminderTimeRowLabel', 'Reminder time')}
          onBack={onBackSub}
        />
        <Card className="rounded-[16px] p-4 space-y-3">
          <p className="text-xs text-text-muted">
            {t('settings.reminderTimeLabel', 'Preferred reminder time (local)')}
          </p>
          <TimeInput
            aria-label={t('settings.reminderTimeLabel', 'Preferred reminder time (local)')}
            value={dailyReminderTime}
            onChange={onDailyReminderTimeChange}
            allowClear={false}
            className="w-40 h-11 text-sm"
          />
        </Card>
      </div>
    )
  }

  if (activeSub === 'backup-reminder' && onBackSub) {
    return (
      <div className="space-y-3">
        <SettingsSubPageHeader
          title={t('settings.backupReminderTitle', 'Scheduled Backup Reminder')}
          onBack={onBackSub}
        />
        <Card className="rounded-[16px] overflow-hidden">
          <div className="px-4 py-3 text-xs text-text-muted border-b border-border/60 space-y-1">
            <p>
              {t('settings.backupReminderDesc', 'Remind you to download an offline JSON or encrypted backup.')}
            </p>
            <p className="font-medium text-text">
              {lastBackupAt
                ? `${t('settings.lastBackup', 'Last backup')}: ${new Date(lastBackupAt).toLocaleDateString()}`
                : t('settings.noBackupYet', 'No local backup downloaded yet')}
            </p>
          </div>
          <SettingsOptionList
            ariaLabel={t('settings.backupReminderTitle', 'Scheduled Backup Reminder')}
            value={String(backupReminderDays)}
            onChange={(v) => setBackupReminderDays(Number(v) as BackupReminderDays)}
            options={[
              { value: '0', label: t('settings.reminderOff', 'Off') },
              { value: '7', label: t('settings.every7Days', 'Every 7 days') },
              { value: '30', label: t('settings.every30Days', 'Every 30 days') },
            ]}
          />
        </Card>
      </div>
    )
  }

  if (activeSub === 'reconcile-reminder' && onBackSub) {
    return (
      <div className="space-y-3">
        <SettingsSubPageHeader
          title={t('settings.reconcileReminderTitle', 'Reconciliation Reminder')}
          onBack={onBackSub}
        />
        <Card className="rounded-[16px] overflow-hidden">
          <div className="px-4 py-3 text-xs text-text-muted border-b border-border/60">
            {t(
              'settings.reconcileReminderDesc',
              'Optionally remind you when an account has not been reconciled recently.',
            )}
          </div>
          <SettingsOptionList
            ariaLabel={t('settings.reconcileReminderTitle', 'Reconciliation Reminder')}
            value={String(reconcileReminderDays)}
            onChange={(v) => setReconcileReminderDays(Number(v) as ReconcileReminderDays)}
            options={[
              { value: '0', label: t('settings.reminderOff', 'Off') },
              { value: '30', label: t('settings.every30Days', 'Every 30 days') },
              { value: '60', label: t('settings.every60Days', 'Every 60 days') },
              { value: '90', label: t('settings.every90Days', 'Every 90 days') },
            ]}
          />
        </Card>
      </div>
    )
  }

  const backupLabel =
    backupReminderDays === 7
      ? t('settings.every7Days', 'Every 7 days')
      : backupReminderDays === 30
        ? t('settings.every30Days', 'Every 30 days')
        : t('settings.reminderOff', 'Off')

  const reconcileLabel =
    reconcileReminderDays === 30
      ? t('settings.every30Days', 'Every 30 days')
      : reconcileReminderDays === 60
        ? t('settings.every60Days', 'Every 60 days')
        : reconcileReminderDays === 90
          ? t('settings.every90Days', 'Every 90 days')
          : t('settings.reminderOff', 'Off')

  const pushPermissionLabel =
    pushPermission === 'granted'
      ? t('settings.pushPermissionStatus.granted', 'Allowed')
      : pushPermission === 'denied'
        ? t('settings.pushPermissionStatus.denied', 'Blocked')
        : t('settings.pushPermissionStatus.default', 'Not asked yet')

  return (
    <Card className="rounded-[16px] divide-y divide-border/60 overflow-hidden">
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
          icon={<Bell size={17} />}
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
              ? `${t('settings.pushPermission', 'Browser push status')}: ${pushPermissionLabel}`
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
              {dailyReminderEnabled ? 'ON' : 'OFF'}
            </Button>
          }
        />
      )}

      {showReminderTime && (
        <SettingsRow
          testId="notif-reminder-time-row"
          icon={<Clock size={17} />}
          label={t('settings.reminderTimeRowLabel', 'Reminder time')}
          onClick={() => onOpenSub?.('reminder-time')}
          action={<SettingsValueChevron value={dailyReminderTime} />}
        />
      )}

      {showBills && (
        <SettingsRow
          icon={<ShieldAlert size={17} />}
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
              {billAlertsEnabled ? 'ON' : 'OFF'}
            </Button>
          }
        />
      )}

      {showBackup && (
        <SettingsRow
          testId="notif-backup-row"
          icon={<Clock size={17} />}
          label={t('settings.backupReminderTitle', 'Scheduled Backup Reminder')}
          onClick={() => onOpenSub?.('backup-reminder')}
          action={<SettingsValueChevron value={backupLabel} />}
        />
      )}

      {showReconcile && (
        <SettingsRow
          testId="notif-reconcile-row"
          icon={<CalendarCheck size={17} />}
          label={t('settings.reconcileReminderTitle', 'Reconciliation Reminder')}
          onClick={() => onOpenSub?.('reconcile-reminder')}
          action={<SettingsValueChevron value={reconcileLabel} />}
        />
      )}
    </Card>
  )
}
