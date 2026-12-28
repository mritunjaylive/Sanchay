import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  AlertTriangle,
  CheckCircle2,
  FolderOpen,
  HardDrive,
  KeyRound,
  Play,
  ShieldAlert,
  Trash2,
} from 'lucide-react'
import { BACKUP_MIN_PASSPHRASE_LENGTH } from '../../../lib/crypto'
import { Badge, Button, Card, Input, Select, toast } from '../../../ui'
import { useAuthStore } from '../../auth/stores/authStore'
import { useAppLock } from '../../auth/hooks/useAppLock'
import {
  useAutoBackupStore,
  type AutoBackupKeepCount,
  type AutoBackupSchedule,
} from '../stores/autoBackupStore'
import {
  clearAutoBackupKey,
  isAutoBackupDue,
  isLocalFolderBackupSupported,
  isNativeAndroidFolderBackup,
  pickBackupFolder,
  reRequestFolderPermission,
  runAutoBackupOnce,
  setupAutoBackupKey,
} from '../services/autoBackupService'

export default function AutoBackupCard() {
  const { t } = useTranslation()
  const userId = useAuthStore((s) => s.session?.user?.id ?? null)
  const { isLocked, isReady: isAppLockReady } = useAppLock()
  const {
    enabled,
    schedule,
    keepCount,
    folderName,
    keyConfigured,
    permissionState,
    clearedReason,
    lastSuccessAt,
    lastSuccessFile,
    lastFailureAt,
    lastFailureReason,
    setEnabled,
    setSchedule,
    setKeepCount,
    recordFailure,
  } = useAutoBackupStore()

  // Passphrase lives strictly in component memory while deriving the non-extractable CryptoKey.
  const [passphrase, setPassphrase] = useState('')
  const [isSettingKey, setIsSettingKey] = useState(false)
  const [isRunning, setIsRunning] = useState(false)

  // Strictly hide where local folders are unsupported (e.g., browsers without FSA API).
  if (!isLocalFolderBackupSupported()) return null

  const isAndroid = isNativeAndroidFolderBackup()
  const isDue = enabled && isAutoBackupDue(schedule, lastSuccessAt)
  const needsPermission =
    !isAndroid && Boolean(folderName) && permissionState !== 'granted' && permissionState !== 'unknown'

  const handleSavePassword = async () => {
    if (passphrase.length < BACKUP_MIN_PASSPHRASE_LENGTH) {
      toast.error(
        t('autoBackup.passphraseMinLength', 'Use at least {{min}} characters for the backup password.', {
          min: BACKUP_MIN_PASSPHRASE_LENGTH,
        }),
      )
      return
    }
    setIsSettingKey(true)
    try {
      await setupAutoBackupKey(passphrase, userId)
      // Wipe password from component memory immediately after deriving the CryptoKey.
      setPassphrase('')
      toast.success(
        t('autoBackup.keySaved', 'Backup key derived and saved securely (password not stored).'),
      )
    } catch (err) {
      const msg = err instanceof Error ? err.message : t('autoBackup.keyFailed', 'Could not configure backup key.')
      recordFailure(msg)
      toast.error(msg)
    } finally {
      setIsSettingKey(false)
    }
  }

  const handleChooseFolder = async () => {
    try {
      const picked = await pickBackupFolder()
      if (picked) {
        toast.success(t('autoBackup.folderSelected', 'Backup folder set to {{name}}', { name: picked }))
      }
    } catch (err) {
      if ((err as DOMException)?.name === 'AbortError') return
      const msg = t('autoBackup.folderError', 'Could not select folder. Please try again.')
      recordFailure(msg)
      toast.error(msg)
    }
  }

  const handleRegrantPermission = async () => {
    const state = await reRequestFolderPermission()
    if (state === 'granted') {
      toast.success(t('autoBackup.permissionGranted', 'Folder access restored.'))
    } else {
      const msg = t(
        'autoBackup.permissionLost',
        'Folder permission was lost. Re-grant folder access to resume automatic backups.',
      )
      recordFailure(msg)
      toast.error(msg)
    }
  }

  const handleRunNow = async () => {
    setIsRunning(true)
    try {
      const result = await runAutoBackupOnce({
        trigger: 'manual',
        userId,
        isLocked,
        isAppLockReady,
      })
      if (result.status === 'success') {
        toast.success(t('autoBackup.runSuccess', 'Encrypted backup verified & saved: {{file}}', { file: result.fileName }))
      } else if (result.status === 'failed') {
        toast.error(result.reason)
      }
    } finally {
      setIsRunning(false)
    }
  }

  const handleReset = async () => {
    await clearAutoBackupKey('manual')
    setPassphrase('')
    toast.success(t('autoBackup.cleared', 'Automatic backup key and folder cleared.'))
  }

  const handleToggleEnabled = () => {
    if (!enabled && !keyConfigured) {
      toast.error(t('autoBackup.setupFirst', 'Set a backup password before enabling automatic backups.'))
      return
    }
    if (!enabled && !isAndroid && !folderName) {
      toast.error(t('autoBackup.folderFirst', 'Choose a local folder before enabling automatic backups.'))
      return
    }
    setEnabled(!enabled)
  }

  return (
    <Card className="p-3.5 sm:p-5 rounded-2xl space-y-4" data-testid="auto-backup-card">
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-1 min-w-0">
          <div className="flex items-start gap-2">
            <HardDrive size={16} className="text-primary shrink-0 mt-0.5" aria-hidden="true" />
            <div className="min-w-0 flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-bold text-text leading-snug">
                {t('autoBackup.title', 'Automatic Encrypted Folder Backup')}
              </h3>
              {isDue && (
                <Badge variant="warning" size="sm">
                  {t('autoBackup.dueBadge', 'Due')}
                </Badge>
              )}
            </div>
          </div>
          <p className="text-xs text-text-muted">
            {t(
              'autoBackup.subtitle',
              'Runs on app start and resume (never while locked), verifies each new .sanchay.enc file, and keeps only the latest copies.',
            )}
          </p>
        </div>
        <Button
          type="button"
          variant={enabled ? 'outline' : 'primary'}
          size="sm"
          onClick={handleToggleEnabled}
          className="whitespace-nowrap shrink-0 min-h-[44px] sm:min-h-[36px]"
        >
          {enabled ? t('autoBackup.disable', 'Turn off') : t('autoBackup.enable', 'Enable')}
        </Button>
      </div>

      <div className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/10 p-3 text-xs text-text">
        <ShieldAlert size={15} className="text-warning shrink-0 mt-0.5" aria-hidden="true" />
        <span>
          {t(
            'autoBackup.lostPasswordWarning',
            'Your password is never stored — only a non-extractable encryption key stays on this device until sign-out. Backups can always be restored with your password alone; a lost password cannot be recovered.',
          )}
        </span>
      </div>

      {!keyConfigured && clearedReason && (
        <div
          data-testid="auto-backup-needs-setup-banner"
          role="status"
          className="flex items-start gap-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-xs text-text"
        >
          <AlertTriangle size={15} className="text-warning shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            {clearedReason === 'account_switch'
              ? t(
                  'autoBackup.clearedAccountSwitch',
                  'Automatic backup is off because you switched accounts and the previous encryption key was removed. Set your backup password and folder again to resume.',
                )
              : t(
                  'autoBackup.clearedSignOut',
                  'Automatic backup is off because you signed out and your encryption key was removed. Set your backup password and folder again to resume.',
                )}
          </span>
        </div>
      )}

      {needsPermission && (
        <div className="flex items-center justify-between gap-2 flex-wrap rounded-xl border border-danger/30 bg-danger/10 p-3 text-xs text-text">
          <span className="flex items-start gap-2 min-w-0">
            <AlertTriangle size={15} className="text-danger shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              {t(
                'autoBackup.permissionBanner',
                'Folder access was lost. Re-grant permission to resume automatic backups.',
              )}
            </span>
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleRegrantPermission()}
            className="whitespace-nowrap shrink-0 min-h-[44px] sm:min-h-[36px]"
          >
            {t('autoBackup.regrantBtn', 'Re-grant access')}
          </Button>
        </div>
      )}

      {/* Password setup (derives non-extractable CryptoKey once) */}
      <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2.5 items-end">
        <Input
          type="password"
          label={
            keyConfigured
              ? t('autoBackup.updatePasswordLabel', 'Update backup password (not stored)')
              : t('autoBackup.setPasswordLabel', 'Backup password (not stored)')
          }
          placeholder={t('autoBackup.passwordPlaceholder', 'At least 12 characters')}
          value={passphrase}
          onChange={(e) => setPassphrase(e.target.value)}
          autoComplete="new-password"
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          leftIcon={<KeyRound size={14} />}
          isLoading={isSettingKey}
          onClick={() => void handleSavePassword()}
          className="whitespace-nowrap min-h-[44px] sm:min-h-[40px]"
        >
          {keyConfigured
            ? t('autoBackup.updateKeyBtn', 'Update Key')
            : t('autoBackup.setKeyBtn', 'Set Key')}
        </Button>
      </div>

      {/* Folder destination */}
      <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
        <span className="font-semibold text-text">
          {t('autoBackup.folderLabel', 'Folder')}:{' '}
          <span className="text-text-muted font-normal">
            {isAndroid
              ? 'Documents/SanchayBackups'
              : folderName || t('autoBackup.noFolder', 'None selected')}
          </span>
        </span>
        {!isAndroid && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            leftIcon={<FolderOpen size={14} />}
            onClick={() => void handleChooseFolder()}
            className="whitespace-nowrap shrink-0 min-h-[44px] sm:min-h-[36px]"
          >
            {t('autoBackup.chooseFolder', 'Choose folder')}
          </Button>
        )}
      </div>

      {/* Schedule & Retention */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Select
          label={t('autoBackup.scheduleLabel', 'Schedule')}
          value={schedule}
          onChange={(e) => setSchedule(e.target.value as AutoBackupSchedule)}
        >
          <option value="off">{t('autoBackup.scheduleOff', 'Off')}</option>
          <option value="daily">{t('autoBackup.scheduleDaily', 'Daily')}</option>
          <option value="weekly">{t('autoBackup.scheduleWeekly', 'Weekly')}</option>
          <option value="monthly">{t('autoBackup.scheduleMonthly', 'Monthly')}</option>
        </Select>

        <Select
          label={t('autoBackup.keepCountLabel', 'Keep last copies')}
          value={String(keepCount)}
          onChange={(e) => setKeepCount(Number(e.target.value) as AutoBackupKeepCount)}
        >
          <option value="3">3</option>
          <option value="5">5</option>
          <option value="10">10</option>
        </Select>
      </div>

      {/* Actions */}
      <div className="flex items-center gap-2 flex-wrap">
        <Button
          type="button"
          variant="primary"
          size="sm"
          leftIcon={<Play size={14} />}
          isLoading={isRunning}
          disabled={!keyConfigured || (!isAndroid && !folderName)}
          onClick={() => void handleRunNow()}
          className="whitespace-nowrap min-h-[44px] sm:min-h-[36px]"
        >
          {t('autoBackup.runNow', 'Run Backup Now')}
        </Button>
        {(keyConfigured || folderName) && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            leftIcon={<Trash2 size={14} />}
            onClick={() => void handleReset()}
            className="text-danger hover:bg-danger/10 whitespace-nowrap min-h-[44px] sm:min-h-[36px]"
          >
            {t('autoBackup.removeKey', 'Remove key')}
          </Button>
        )}
      </div>

      {/* Status */}
      <div className="space-y-1.5 text-xs pt-2 border-t border-border/50">
        <div className="flex items-center gap-1.5 text-text-muted">
          <CheckCircle2
            size={13}
            className={lastSuccessAt ? 'text-income shrink-0' : 'text-text-muted shrink-0'}
            aria-hidden="true"
          />
          <span>
            {t('autoBackup.lastSuccess', 'Last success')}:{' '}
            {lastSuccessAt
              ? `${new Date(lastSuccessAt).toLocaleString()}${lastSuccessFile ? ` (${lastSuccessFile})` : ''}`
              : t('autoBackup.never', 'Never')}
          </span>
        </div>
        {lastFailureAt && lastFailureReason && (
          <div className="flex items-start gap-1.5 text-danger" role="alert">
            <AlertTriangle size={13} className="shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              {t('autoBackup.lastError', 'Last error')}: {new Date(lastFailureAt).toLocaleString()} —{' '}
              {lastFailureReason}
            </span>
          </div>
        )}
      </div>
    </Card>
  )
}
