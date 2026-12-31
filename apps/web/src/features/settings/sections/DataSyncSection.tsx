import React, { Suspense, lazy, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  AlertTriangle,
  ChevronRight,
  CopyCheck,
  Database,
  Download,
  Image as ImageIcon,
  KeyRound,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react'
import { Badge, Button, Card } from '../../../ui'
import {
  SettingsRow,
  SettingsSubPageHeader,
  SettingsValueChevron,
} from '../components/SettingsRow'

const AutoBackupCard = lazy(() => import('../../backup/components/AutoBackupCard'))

export interface DataSyncSectionProps {
  visibleRowIds: Set<string>
  isOnline: boolean
  syncStatus: string
  lastSyncAt: string | null
  pendingCount: number
  onManualSync: () => void
  syncReceiptPhotos: boolean
  onToggleSyncReceiptPhotos: (enabled: boolean) => void
  onOpenEncModal: () => void
  isExporting: boolean
  onFullExport: () => void
  onRestoreBackupFile: (file: File) => void
  onOpenDuplicateScanner: () => void
  deletedTxCount: number
  folderBackupSupported?: boolean
  activeSub?: string | null
  onOpenSub?: (sub: string) => void
  onBackSub?: () => void
}

export function DataSyncSection({
  visibleRowIds,
  isOnline,
  syncStatus,
  lastSyncAt,
  pendingCount,
  onManualSync,
  syncReceiptPhotos,
  onToggleSyncReceiptPhotos,
  onOpenEncModal,
  isExporting,
  onFullExport,
  onRestoreBackupFile,
  onOpenDuplicateScanner,
  deletedTxCount,
  folderBackupSupported = false,
  activeSub = null,
  onOpenSub,
  onBackSub,
}: DataSyncSectionProps) {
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

  const showSync = visibleRowIds.has('data-sync')
  const showReceipts = visibleRowIds.has('data-receipts')
  const showBackup = visibleRowIds.has('data-backup')
  const showAutoBackup = folderBackupSupported || visibleRowIds.has('data-auto-backup')
  const showImport = visibleRowIds.has('data-import')
  const showExport = visibleRowIds.has('data-export')
  const showDuplicates = visibleRowIds.has('data-duplicates')
  const showTrash = visibleRowIds.has('data-trash')

  if (
    !showSync &&
    !showReceipts &&
    !showBackup &&
    !showAutoBackup &&
    !showImport &&
    !showExport &&
    !showDuplicates &&
    !showTrash
  ) {
    return null
  }

  // Sub-page: Backup & Restore (includes lazy-loaded AutoBackupCard when supported)
  if (activeSub === 'backup' && onBackSub) {
    return (
      <div className="space-y-3">
        <SettingsSubPageHeader
          title={t('settings.backupAndRestore', 'Backup & Restore')}
          onBack={onBackSub}
        />
        <Card className="rounded-[16px] divide-y divide-border/60 overflow-hidden">
          <div className="p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <Button
                type="button"
                variant="primary"
                className="w-full min-h-[44px]"
                leftIcon={<KeyRound size={15} />}
                onClick={onOpenEncModal}
              >
                {t('settings.exportEncrypted', 'Export Encrypted Backup (.sanchay.enc)')}
              </Button>
              <Button
                type="button"
                variant="secondary"
                className="w-full min-h-[44px]"
                leftIcon={<Download size={15} />}
                isLoading={isExporting}
                onClick={onFullExport}
              >
                {t('settings.exportAll', 'Export All Data as JSON Backup')}
              </Button>
            </div>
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
              className="w-full min-h-[44px]"
              leftIcon={<RotateCcw size={15} />}
              onClick={() => restoreInputRef.current?.click()}
            >
              {t('settings.restoreBackup', 'Restore Backup (.json or .sanchay.enc)')}
            </Button>
          </div>

          {showAutoBackup && (
            <div className="p-4">
              <Suspense fallback={null}>
                <AutoBackupCard />
              </Suspense>
            </div>
          )}
        </Card>
      </div>
    )
  }

  const showLargeTrashNudge =
    showTrash &&
    deletedTxCount > 1000 &&
    (dismissedTrashAtCount === 0 || deletedTxCount >= dismissedTrashAtCount + 500)

  const syncBadgeVariant: 'success' | 'danger' | 'neutral' =
    syncStatus === 'synced'
      ? 'success'
      : syncStatus === 'error' || syncStatus === 'auth_required' || syncStatus === 'suspended'
        ? 'danger'
        : 'neutral'

  const syncStatusLabel = (() => {
    switch (syncStatus) {
      case 'synced':
        return t('sync.synced', 'Synced')
      case 'syncing':
        return t('sync.syncing', 'Syncing…')
      case 'pending':
        return t('sync.pending', { count: pendingCount, defaultValue: `${pendingCount} pending` })
      case 'offline':
        return t('sync.offline', 'Offline')
      case 'error':
        return t('sync.error', 'Sync error (retrying)')
      case 'auth_required':
        return t('sync.authRequired', 'Sign in required')
      case 'suspended':
        return t('sync.suspended', 'Account suspended')
      default:
        return t('sync.offline', 'Offline')
    }
  })()

  return (
    <div className="space-y-4">
      {(showSync || showReceipts) && (
        <Card className="rounded-[16px] divide-y divide-border/60 overflow-hidden">
          {showSync && (
            <SettingsRow
              testId="data-sync-status-row"
              icon={<RefreshCw size={17} />}
              label={t('settings.syncStatus', 'Sync Status')}
              value={
                <span className="inline-flex items-center gap-2 flex-wrap">
                  <Badge variant={syncBadgeVariant} size="sm" data-testid="data-sync-status-badge">
                    {syncStatusLabel}
                  </Badge>
                  <span>
                    {t('settings.lastSynced', 'Last synced')}:{' '}
                    {lastSyncAt ? new Date(lastSyncAt).toLocaleTimeString() : t('settings.never', 'Never')}
                    {pendingCount > 0
                      ? ` · ${t('settings.pendingChanges', { count: pendingCount, defaultValue: `${pendingCount} pending local changes` })}`
                      : ''}
                  </span>
                </span>
              }
              needsInternet={!isOnline}
              action={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!isOnline}
                  leftIcon={<RefreshCw size={14} />}
                  onClick={onManualSync}
                  data-testid="sync-now-btn"
                  className="min-h-[44px] sm:min-h-[34px] text-xs whitespace-nowrap"
                >
                  {t('settings.syncNow', 'Sync Now')}
                </Button>
              }
            />
          )}

          {showReceipts && (
            <SettingsRow
              icon={<ImageIcon size={17} />}
              label={t('settings.syncReceiptPhotos', 'Sync Receipt Photos to Cloud')}
              info={t(
                'settings.syncReceiptPhotosDesc',
                'Upload compressed receipt photos privately in the background across your devices',
              )}
              action={
                <Button
                  type="button"
                  variant={syncReceiptPhotos ? 'primary' : 'outline'}
                  size="sm"
                  role="switch"
                  aria-checked={syncReceiptPhotos}
                  onClick={() => onToggleSyncReceiptPhotos(!syncReceiptPhotos)}
                  className="min-h-[44px] sm:min-h-[34px] px-3 text-xs"
                >
                  {syncReceiptPhotos ? 'ON' : 'OFF'}
                </Button>
              }
            />
          )}
        </Card>
      )}

      {(showBackup || showImport || showExport || showDuplicates || showTrash) && (
        <Card className="rounded-[16px] divide-y divide-border/60 overflow-hidden">
          {showBackup && (
            <SettingsRow
              testId="data-backup-row"
              icon={<Database size={17} />}
              label={t('settings.backupAndRestore', 'Backup & Restore')}
              onClick={() => onOpenSub?.('backup')}
              action={<SettingsValueChevron />}
            />
          )}

          {showImport && (
            <SettingsRow
              icon={<Upload size={17} />}
              label={t('settings.importDataTitle', 'Import Data')}
              value={t('settings.importDataDesc', 'CSV, Money Manager (.mmbak), SQLite, or Backup')}
              onClick={() => navigate('/settings?tab=data&panel=import')}
              action={<ChevronRight size={16} className="text-text-muted" aria-hidden="true" />}
            />
          )}

          {showExport && (
            <SettingsRow
              icon={<Download size={17} />}
              label={t('export.title', 'Export Data')}
              value={t('settings.exportCenterDesc', 'Download CSV, Excel (.xlsx), PDF, or TSV')}
              onClick={() => navigate('/settings?tab=data&panel=export')}
              action={<ChevronRight size={16} className="text-text-muted" aria-hidden="true" />}
            />
          )}

          {showDuplicates && (
            <SettingsRow
              icon={<CopyCheck size={17} />}
              label={t('transactions.duplicateScannerTitle', 'Duplicate Transaction Detector')}
              info={t(
                'settings.duplicateScanDesc',
                'Find and clean up matching transactions within +/- 1 day',
              )}
              onClick={onOpenDuplicateScanner}
              action={<ChevronRight size={16} className="text-text-muted" aria-hidden="true" />}
            />
          )}

          {showTrash && (
            <SettingsRow
              icon={<Trash2 size={17} />}
              label={`${t('transactions.recentlyDeleted', 'Recently deleted')}${
                deletedTxCount > 0 ? ` (${deletedTxCount.toLocaleString()})` : ''
              }`}
              info={t(
                'transactions.trashSettingsDesc',
                'Review, restore, or permanently remove deleted transactions (90-day local retention)',
              )}
              onClick={() => navigate('/transactions/trash')}
              action={<ChevronRight size={16} className="text-text-muted" aria-hidden="true" />}
            >
              {showLargeTrashNudge && (
                <div
                  data-testid="trash-large-nudge"
                  className="rounded-xl border border-warning/40 bg-warning/10 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
                >
                  <div className="flex items-start gap-2 min-w-0">
                    <AlertTriangle size={16} className="text-warning shrink-0 mt-0.5" aria-hidden="true" />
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
                      className="min-h-[44px] sm:min-h-[32px] text-xs"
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
                          // ignore
                        }
                        setDismissedTrashAtCount(deletedTxCount)
                      }}
                      className="min-h-[44px] sm:min-h-[32px] text-xs text-text-muted"
                    >
                      {t('common.dismiss', 'Dismiss')}
                    </Button>
                  </div>
                </div>
              )}
            </SettingsRow>
          )}
        </Card>
      )}
    </div>
  )
}
