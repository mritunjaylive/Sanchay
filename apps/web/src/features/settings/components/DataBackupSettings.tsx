import React, { Suspense, lazy, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, Bell, Clock, CopyCheck, Database, Download, KeyRound, RefreshCw, RotateCcw, Trash2, Upload } from 'lucide-react'
import { Badge, Button, Card, Select, TimeInput } from '../../../ui'
import type { BackupReminderDays, ReconcileReminderDays } from '../stores/settingsStore'

const AutoBackupCard = lazy(() => import('../../backup/components/AutoBackupCard'))

export interface DataBackupSettingsProps {
  syncStatus: string
  lastSyncAt: string | null
  pendingCount: number
  onManualSync: () => void
  onOpenEncModal: () => void
  isExporting: boolean
  onFullExport: () => void
  onRestoreBackupFile: (file: File) => void
  lastBackupAt: string | null
  backupReminderDays: BackupReminderDays
  setBackupReminderDays: (days: BackupReminderDays) => void
  reconcileReminderDays?: ReconcileReminderDays
  setReconcileReminderDays?: (days: ReconcileReminderDays) => void
  dailyReminderEnabled: boolean
  dailyReminderTime: string
  onToggleDailyReminder: (enabled: boolean) => void
  onDailyReminderTimeChange: (time: string) => void
  billAlertsEnabled?: boolean
  onToggleBillAlerts?: (enabled: boolean) => void
  showBillAlerts?: boolean
  notificationsDisabled?: boolean
  pushSupported: boolean
  pushPermission: NotificationPermission
  syncReceiptPhotos: boolean
  onToggleSyncReceiptPhotos: (enabled: boolean) => void
  onOpenDuplicateScanner: () => void
  deletedTxCount?: number
  query?: string
}

function matchesQuery(q: string, keywords: string): boolean {
  if (!q) return true
  return keywords.toLowerCase().includes(q)
}

export function DataBackupSettings({
  syncStatus,
  lastSyncAt,
  pendingCount,
  onManualSync,
  onOpenEncModal,
  isExporting,
  onFullExport,
  onRestoreBackupFile,
  lastBackupAt,
  backupReminderDays,
  setBackupReminderDays,
  reconcileReminderDays = 0,
  setReconcileReminderDays,
  dailyReminderEnabled,
  dailyReminderTime,
  onToggleDailyReminder,
  onDailyReminderTimeChange,
  billAlertsEnabled = false,
  onToggleBillAlerts,
  showBillAlerts = false,
  notificationsDisabled = false,
  pushSupported,
  pushPermission,
  syncReceiptPhotos,
  onToggleSyncReceiptPhotos,
  onOpenDuplicateScanner,
  deletedTxCount = 0,
  query = '',
}: DataBackupSettingsProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const restoreInputRef = useRef<HTMLInputElement>(null)
  const [dismissedTrashAtCount, setDismissedTrashAtCount] = useState<number>(() => {
    try {
      return Number(localStorage.getItem('sanchay_dismissed_trash_nudge_count') ?? '0')
    } catch {
      return 0
    }
  })
  const showLargeTrashNudge =
    deletedTxCount > 1000 &&
    (dismissedTrashAtCount === 0 || deletedTxCount >= dismissedTrashAtCount + 500)
  const q = query.trim().toLowerCase()

  const showSyncBackup = matchesQuery(
    q,
    'sync backup restore json encrypted sanchay.enc export import csv xlsx pdf mmbak duplicate scan cleanup trash recently deleted bin receipt photos cloud storage',
  )
  const showBackupReminder = matchesQuery(q, 'backup reminder schedule overdue days last backup')
  const showReconcileReminder = matchesQuery(
    q,
    'reconcile reconciliation reminder schedule balance statement check account',
  )
  const showDailyReminder = matchesQuery(q, 'daily reminder notification push evening expense nudge time')

  if (!showSyncBackup && !showBackupReminder && !showReconcileReminder && !showDailyReminder) return null

  return (
    <Card className="p-4 sm:p-6 space-y-2 sm:space-y-5 rounded-2xl">
      <div className="flex items-center gap-2 pb-3 border-b border-border/60">
        <Database size={17} className="text-primary" />
        <h2 className="text-sm sm:text-base font-bold text-text">
          {t('settings.syncAndData', 'Cloud Sync & Data Backup')}
        </h2>
      </div>

      {showSyncBackup && (
        <>
          <div className="flex items-center justify-between gap-3 py-3 border-b border-border/50 sm:p-3.5 sm:bg-surface sm:rounded-lg sm:border sm:border-border text-xs">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-text">
                  {t('settings.syncStatus', 'Sync Status')}:
                </span>
                <Badge
                  variant={
                    syncStatus === 'synced' ? 'success' : syncStatus === 'error' ? 'danger' : 'neutral'
                  }
                >
                  {syncStatus}
                </Badge>
              </div>
              <p className="text-text-muted mt-1">
                {t('settings.lastSynced', 'Last synced')}:{' '}
                {lastSyncAt ? new Date(lastSyncAt).toLocaleTimeString() : t('settings.never', 'Never')}
                {pendingCount > 0
                  ? ` • ${t('settings.pendingChanges', { count: pendingCount, defaultValue: `${pendingCount} pending local changes` })}`
                  : ''}
              </p>
            </div>

            <Button
              variant="outline"
              size="sm"
              leftIcon={<RefreshCw size={14} />}
              onClick={onManualSync}
              className="h-8 text-xs"
            >
              {t('settings.syncNow', 'Sync Now')}
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Button
              variant="primary"
              className="w-full"
              leftIcon={<KeyRound size={15} />}
              onClick={onOpenEncModal}
            >
              {t('settings.exportEncrypted', 'Export Encrypted Backup (.sanchay.enc)')}
            </Button>

            <Button
              variant="secondary"
              className="w-full"
              leftIcon={<Download size={15} />}
              isLoading={isExporting}
              onClick={onFullExport}
            >
              {t('settings.exportAll', 'Export All Data as JSON Backup')}
            </Button>

            <div className="sm:col-span-2">
              <input
                ref={restoreInputRef}
                type="file"
                accept=".json,application/json,.enc,.sanchay.enc"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) onRestoreBackupFile(file)
                  e.target.value = ''
                }}
              />
              <Button
                type="button"
                variant="outline"
                className="w-full"
                leftIcon={<RotateCcw size={15} />}
                onClick={() => restoreInputRef.current?.click()}
              >
                {t('settings.restoreBackup', 'Restore Backup (.json or .sanchay.enc)')}
              </Button>
            </div>
          </div>

          <div className="pt-2 sm:pt-4 border-t border-border/60 grid grid-cols-1 sm:grid-cols-2 gap-0 sm:gap-3 divide-y divide-border/50 sm:divide-y-0">
            <div className="flex items-center justify-between gap-3 py-3 sm:p-3.5 sm:bg-surface sm:rounded-lg sm:border sm:border-border">
              <div>
                <span className="text-xs font-semibold text-text block">
                  {t('settings.importDataTitle', 'Import Data')}
                </span>
                <span className="text-xs text-text-muted">
                  {t('settings.importDataDesc', 'CSV, SQLite (.mmbak), JSON, or .sanchay.enc')}
                </span>
              </div>
              <Button
                variant="outline"
                size="sm"
                leftIcon={<Upload size={14} />}
                onClick={() => navigate('/settings?tab=data&panel=import')}
                className="h-8 text-xs shrink-0"
              >
                {t('common.open', 'Open')}
              </Button>
            </div>

            <div className="flex items-center justify-between gap-3 py-3 sm:p-3.5 sm:bg-surface sm:rounded-lg sm:border sm:border-border">
              <div>
                <span className="text-xs font-semibold text-text block">
                  {t('export.title', 'Export Data')}
                </span>
                <span className="text-xs text-text-muted">
                  {t('settings.exportCenterDesc', 'Download CSV, Excel (.xlsx), PDF, or TSV')}
                </span>
              </div>
              <Button
                variant="outline"
                size="sm"
                leftIcon={<Download size={14} />}
                onClick={() => navigate('/settings?tab=data&panel=export')}
                className="h-8 text-xs shrink-0"
              >
                {t('common.open', 'Open')}
              </Button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 py-3 border-t border-border/50 sm:p-3.5 sm:bg-surface sm:rounded-lg sm:border sm:border-border">
            <div>
              <span className="text-xs font-semibold text-text block">
                {t('settings.syncReceiptPhotos', 'Sync Receipt Photos to Cloud')}
              </span>
              <span className="text-xs text-text-muted">
                {t(
                  'settings.syncReceiptPhotosDesc',
                  'Upload compressed receipt photos privately in the background across your devices',
                )}
              </span>
            </div>
            <Button
              type="button"
              variant={syncReceiptPhotos ? 'primary' : 'outline'}
              size="sm"
              onClick={() => onToggleSyncReceiptPhotos(!syncReceiptPhotos)}
              className="h-8 px-3 text-xs shrink-0"
            >
              {syncReceiptPhotos ? 'ON' : 'OFF'}
            </Button>
          </div>

          <div className="flex items-center justify-between gap-3 py-3 border-t border-border/50 sm:p-3.5 sm:bg-surface sm:rounded-lg sm:border sm:border-border">
            <div>
              <span className="text-xs font-semibold text-text block">
                {t('transactions.duplicateScannerTitle', 'Duplicate Transaction Detector')}
              </span>
              <span className="text-xs text-text-muted">
                {t(
                  'settings.duplicateScanDesc',
                  'Find and clean up matching transactions within +/- 1 day',
                )}
              </span>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              leftIcon={<CopyCheck size={14} />}
              onClick={onOpenDuplicateScanner}
              className="h-8 text-xs shrink-0"
            >
              {t('transactions.scanForDuplicates', 'Scan for Duplicates')}
            </Button>
          </div>

          <div className="flex items-center justify-between gap-3 py-3 border-t border-border/50 sm:p-3.5 sm:bg-surface sm:rounded-lg sm:border sm:border-border">
            <div>
              <span className="text-xs font-semibold text-text block">
                {t('transactions.recentlyDeleted', 'Recently deleted')}
                {deletedTxCount > 0 ? ` (${deletedTxCount.toLocaleString()})` : ''}
              </span>
              <span className="text-xs text-text-muted">
                {t(
                  'transactions.trashSettingsDesc',
                  'Review, restore, or permanently remove deleted transactions (90-day local retention)',
                )}
              </span>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              leftIcon={<Trash2 size={14} />}
              onClick={() => navigate('/transactions/trash')}
              className="h-8 text-xs shrink-0"
            >
              {t('common.open', 'Open')}
            </Button>
          </div>

          {showLargeTrashNudge && (
            <div
              data-testid="trash-large-nudge"
              className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
            >
              <div className="flex items-start gap-2 min-w-0">
                <AlertTriangle size={16} className="text-amber-500 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="min-w-0 space-y-0.5">
                  <span className="font-bold text-text block">
                    {t('transactions.trashLargeNudgeTitle', 'Large Trash backlog ({{countLabel}} deleted transactions)', {
                      countLabel: deletedTxCount.toLocaleString(),
                    })}
                  </span>
                  <span className="text-text-muted block">
                    {t(
                      'transactions.trashLargeNudgeDesc',
                      'Emptying Trash frees local & cloud storage and keeps sync fast.',
                    )}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => navigate('/transactions/trash')}
                  className="h-8 text-xs"
                >
                  {t('transactions.openTrash', 'Open Trash')}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    try {
                      localStorage.setItem('sanchay_dismissed_trash_nudge_count', String(deletedTxCount))
                    } catch {
                      // Ignore storage restrictions
                    }
                    setDismissedTrashAtCount(deletedTxCount)
                  }}
                  className="h-8 text-xs text-text-muted"
                >
                  {t('common.dismiss', 'Dismiss')}
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      {showBackupReminder && (
        <div className="pt-4 border-t border-border/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <span className="text-xs font-semibold text-text flex items-center gap-1.5">
              <Clock size={14} className="text-primary" />
              {t('settings.backupReminderTitle', 'Scheduled Backup Reminder')}
            </span>
            <span className="text-xs text-text-muted block mt-0.5">
              {t('settings.backupReminderDesc', 'Remind you to download an offline JSON or encrypted backup.')}
              {lastBackupAt
                ? ` • ${t('settings.lastBackup', 'Last backup')}: ${new Date(lastBackupAt).toLocaleDateString()}`
                : ` • ${t('settings.noBackupYet', 'No local backup downloaded yet')}`}
            </span>
          </div>
          <div className="w-full sm:w-44 shrink-0">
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
        </div>
      )}

      {showBackupReminder && (
        <div className="pt-4 border-t border-border/60">
          <Suspense fallback={null}>
            <AutoBackupCard />
          </Suspense>
        </div>
      )}

      {showReconcileReminder && setReconcileReminderDays && (
        <div className="pt-4 border-t border-border/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <span className="text-xs font-semibold text-text flex items-center gap-1.5">
              <Clock size={14} className="text-primary" />
              {t('settings.reconcileReminderTitle', 'Reconciliation Reminder')}
            </span>
            <span className="text-xs text-text-muted block mt-0.5">
              {t(
                'settings.reconcileReminderDesc',
                'Optionally remind you when an account has not been reconciled recently.',
              )}
            </span>
          </div>
          <div className="w-full sm:w-44 shrink-0">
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
        </div>
      )}

      {showDailyReminder && (
        <div className="pt-4 border-t border-border/60 space-y-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <span className="text-xs font-semibold text-text flex items-center gap-1.5">
                <Bell size={14} className="text-primary" />
                {t('settings.dailyReminderTitle', 'Daily Expense Reminder')}
              </span>
              <span className="text-xs text-text-muted block mt-0.5">
                {pushSupported
                  ? t(
                      'settings.dailyReminderPushDesc',
                      'Send a push alert (with an in-app nudge fallback if zero transactions are logged today).',
                    )
                  : t(
                      'settings.dailyReminderFallbackDesc',
                      'Show a gentle in-app banner when no transactions have been logged today.',
                    )}
              </span>
            </div>
            <Button
              type="button"
              variant={dailyReminderEnabled ? 'primary' : 'outline'}
              size="sm"
              disabled={notificationsDisabled}
              onClick={() => onToggleDailyReminder(!dailyReminderEnabled)}
              className="h-8 px-3 text-xs"
            >
              {dailyReminderEnabled
                ? t('common.enabled', 'Enabled')
                : t('common.enable', 'Enable')}
            </Button>
          </div>

          {notificationsDisabled && (
            <p className="text-xs text-danger">
              {t(
                'settings.nativeNotificationsDeniedHint',
                'Android notification permission was denied. Enable notifications for Sanchay in system App Settings to use reminders.',
              )}
            </p>
          )}

          {showBillAlerts && onToggleBillAlerts && (
            <div className="flex items-center justify-between gap-3 flex-wrap pt-2 border-t border-border/50">
              <div>
                <span className="text-xs font-semibold text-text block">
                  {t('settings.billAlertsTitle', 'Bill, Card & EMI Alerts')}
                </span>
                <span className="text-xs text-text-muted block mt-0.5">
                  {t(
                    'settings.billAlertsDesc',
                    'Schedule offline Android notifications for upcoming credit card due dates, bills, and loan EMIs.',
                  )}
                </span>
              </div>
              <Button
                type="button"
                variant={billAlertsEnabled ? 'primary' : 'outline'}
                size="sm"
                disabled={notificationsDisabled}
                onClick={() => onToggleBillAlerts(!billAlertsEnabled)}
                className="h-8 px-3 text-xs"
              >
                {billAlertsEnabled
                  ? t('common.enabled', 'Enabled')
                  : t('common.enable', 'Enable')}
              </Button>
            </div>
          )}

          {dailyReminderEnabled && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-border/50 sm:p-3 sm:rounded-lg sm:bg-surface sm:border sm:border-border">
              <div className="text-xs text-text-muted">
                <span>{t('settings.reminderTimeLabel', 'Preferred reminder time (local)')}</span>
                {pushSupported && (
                  <span className="block text-xs mt-0.5">
                    {t('settings.pushPermission', 'Browser push status')}:{' '}
                    <strong className="text-text capitalize">{pushPermission}</strong>
                  </span>
                )}
              </div>
              <TimeInput
                aria-label={t('settings.reminderTimeLabel', 'Preferred reminder time (local)')}
                value={dailyReminderTime}
                onChange={onDailyReminderTimeChange}
                allowClear={false}
                className="w-36 h-9 text-xs"
              />
            </div>
          )}
        </div>
      )}
    </Card>
  )
}
