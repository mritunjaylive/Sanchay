import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSyncStore } from '../stores/syncStore'
import { Wifi, WifiOff, RefreshCw, AlertCircle, CheckCircle2, Clock, ShieldAlert } from 'lucide-react'
import { cn } from '../../../lib/cn'
import type { SyncStatus } from '@sanchay/shared'
import { SyncDiagnosticsModal } from './SyncDiagnosticsModal'

const statusConfig: Record<SyncStatus, {
  icon: React.ElementType
  labelKey: string
  colorClass: string
}> = {
  synced: { icon: CheckCircle2, labelKey: 'sync.synced', colorClass: 'text-success' },
  syncing: { icon: RefreshCw, labelKey: 'sync.syncing', colorClass: 'text-primary' },
  pending: { icon: Clock, labelKey: 'sync.pending', colorClass: 'text-warning' },
  offline: { icon: WifiOff, labelKey: 'sync.offline', colorClass: 'text-text-muted' },
  error: { icon: AlertCircle, labelKey: 'sync.error', colorClass: 'text-danger' },
  auth_required: { icon: Wifi, labelKey: 'sync.authRequired', colorClass: 'text-danger' },
  suspended: { icon: ShieldAlert, labelKey: 'sync.suspended', colorClass: 'text-danger' },
}

export function SyncStatusBadge() {
  const { t } = useTranslation()
  const { status, pendingCount, syncProgress, lastSyncAt } = useSyncStore()
  const [isModalOpen, setIsModalOpen] = useState(false)
  const config = statusConfig[status]
  const Icon = config.icon

  const label =
    status === 'syncing' && syncProgress && syncProgress.total > 0
      ? t('sync.syncingProgress', {
          synced: syncProgress.synced.toLocaleString(),
          total: syncProgress.total.toLocaleString(),
          defaultValue: 'Syncing {{synced}} of {{total}}',
        })
      : status === 'pending' && pendingCount > 0
        ? t('sync.pending', { count: pendingCount })
        : t(config.labelKey)

  const isAttentionState =
    status === 'error' || status === 'auth_required' || status === 'suspended'
  const lastSyncFormatted = lastSyncAt ? new Date(lastSyncAt).toLocaleTimeString() : null
  const tapHint = isAttentionState
    ? t('sync.tapForDetails', 'Tap for details and how to fix.')
    : ''
  const ariaLabel = lastSyncFormatted
    ? t('sync.statusWithLastSync', {
        status: label,
        time: lastSyncFormatted,
        defaultValue: 'Sync status: {{status}} · Last synced {{time}}',
      }) + (tapHint ? ` — ${tapHint}` : '')
    : t('sync.statusAria', {
        status: label,
        defaultValue: 'Sync status: {{status}}',
      }) + (tapHint ? ` — ${tapHint}` : '')

  return (
    <>
      <button
        type="button"
        onClick={() => setIsModalOpen(true)}
        aria-label={ariaLabel}
        title={ariaLabel}
        data-testid="sync-status-badge"
        className={cn(
          'min-h-[44px] min-w-[44px] sm:w-auto sm:min-w-[4.5rem] flex items-center justify-center sm:justify-end gap-1.5 text-xs font-medium px-2 rounded-md hover:bg-surface-overlay transition-colors cursor-pointer shrink-0 tabular-nums whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
          isAttentionState && 'bg-danger/10 border border-danger/30',
          config.colorClass,
        )}
      >
        <Icon
          size={14}
          aria-hidden="true"
          className={cn(status === 'syncing' && 'animate-spin')}
        />
        <span className={cn(isAttentionState ? 'inline' : 'hidden sm:inline')}>
          {label}
        </span>
      </button>

      {isModalOpen && (
        <SyncDiagnosticsModal
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
        />
      )}
    </>
  )
}
