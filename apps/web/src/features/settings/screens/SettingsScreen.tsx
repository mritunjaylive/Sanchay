import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Search,
  X,
} from 'lucide-react'
import { useAuthStore } from '../../auth/stores/authStore'
import { useSettingsStore } from '../stores/settingsStore'
import { useSyncStore } from '../../sync/stores/syncStore'
import { syncEngine } from '../../sync/services/syncEngine'
import { profileRepo } from '../../../db/repositories/profileRepo'
import { transactionRepo } from '../../../db/repositories/transactionRepo'
import { db } from '../../../db/db'
import {
  Button,
  Card,
  Input,
  Modal,
  Page,
  PageHeader,
  confirmDialog,
  toast,
} from '../../../ui'
import { useMediaQuery } from '../../../ui/useMediaQuery'
import { ensureLocaleChunks } from '../../../i18n/i18n'
import { ChangePasswordModal } from '../../auth/components/ChangePasswordModal'
import { SyncDiagnosticsModal } from '../../sync/components/SyncDiagnosticsModal'
import { DuplicateScannerModal } from '../../transactions/components/DuplicateScannerModal'
import { CategorizationRulesModal } from '../components/CategorizationRulesModal'
import { DecryptBackupModal } from '../components/DecryptBackupModal'
import { useBackupRestore } from '../hooks/useBackupRestore'
import { useOnlineStatus } from '../hooks/useOnlineStatus'
import { fxService } from '../../fx/services/fxService'
import { todayLocal } from '../../../domain/dates'
import { useAppLock } from '../../auth/hooks/useAppLock'
import { isPlatformBiometricAvailable } from '../../../lib/webauthn'
import { isNativeBiometricAvailable } from '../../../lib/nativeBiometric'
import { isNativeAndroid } from '../../../lib/platform'
import { collectFullBackupPayload, createEncryptedBackup } from '../../../lib/backup'
import { pushService } from '../../notifications/services/pushService'
import { scheduleReminders } from '../../notifications/services/nativeNotifications'
import { LAST_BACKUP_AT_KEY, recordLocalBackupTimestamp } from '../lib/backupReminder'
import { isChangeEmailEnabled } from '../../auth/lib/changeEmail'
import { isLocalFolderBackupSupported } from '../../backup/services/autoBackupService'
import {
  BACKUP_PASSPHRASE_MIN_LENGTH,
  PIN_MAX_LENGTH,
  PIN_MIN_LENGTH,
  validateBackupPassphrase,
  validatePin,
} from '../../auth/lib/passwordPolicy'
import {
  SECTION_ICON_CLASS,
  getVisibleRowIdsForQuery,
  getVisibleSettingsSections,
  isSubPageAllowed,
  resolveSettingsSection,
  type SettingsSectionId,
  type SettingsVisibilityContext,
} from '../config/settingsRegistry'
import { Avatar } from '../../../ui'
import { extractUserFullName } from '../../auth/lib/userDisplayName'
import { useSyncedAvatar } from '../../auth/hooks/useSyncedAvatar'
import { ProfileSection } from '../sections/ProfileSection'
import { PreferencesSection } from '../sections/PreferencesSection'
import { TransactionsSection } from '../sections/TransactionsSection'
import { PrivacySecuritySection } from '../sections/PrivacySecuritySection'
import { NotificationsSection } from '../sections/NotificationsSection'
import { DataSyncSection } from '../sections/DataSyncSection'
import { AboutSection } from '../sections/AboutSection'
import { cn } from '../../../lib/cn'

const ImportScreen = lazy(async () => {
  const [mod] = await Promise.all([
    import('../../import/screens/ImportScreen'),
    ensureLocaleChunks(['settings', 'accounts']),
  ])
  return mod
})
const ExportScreen = lazy(async () => {
  const [mod] = await Promise.all([
    import('../../export/screens/ExportScreen'),
    ensureLocaleChunks(['settings', 'accounts', 'reports', 'transactions']),
  ])
  return mod
})

export default function SettingsScreen() {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const isDesktop = useMediaQuery('(min-width: 1024px)')
  const isOnline = useOnlineStatus()

  const requestedTab = searchParams.get('tab')
  const requestedPanel = searchParams.get('panel')
  const requestedSub = searchParams.get('sub')
  const resolvedSection = resolveSettingsSection(requestedTab)
  const avatarUrl = useSyncedAvatar()

  const deletedTxCount = useLiveQuery(() => transactionRepo.countDeleted(), [], 0)
  const user = useAuthStore((s) => s.session?.user)
  const profile = useAuthStore((s) => s.profile)
  const isAdmin = user?.app_metadata?.['role'] === 'admin'
  const signOut = useAuthStore((s) => s.signOut)
  const signOutAll = useAuthStore((s) => s.signOutAll)
  const deleteAccount = useAuthStore((s) => s.deleteAccount)

  const {
    theme,
    setTheme,
    accent,
    setAccent,
    customAccentColor,
    setCustomAccentColor,
    fontScale,
    setFontScale,
    locale,
    setLocale,
    baseCurrency,
    setBaseCurrency,
    hideBalances,
    setHideBalances,
    startScreen,
    setStartScreen,
    inputOrder,
    setInputOrder,
    showDescriptionInList,
    setShowDescriptionInList,
    autocompleteEnabled,
    setAutocompleteEnabled,
    swipeActionsEnabled,
    setSwipeActionsEnabled,
    animationsEnabled,
    setAnimationsEnabled,
    glassEnabled,
    setGlassEnabled,
    glassTransparency,
    setGlassTransparency,
    glassBlur,
    setGlassBlur,
    glassBackdrop,
    setGlassBackdrop,
    resetGlass,
    timeInputMode,
    setTimeInputMode,
    subcategoriesEnabled,
    setSubcategoriesEnabled,
    useMarketValueInNetWorth,
    setUseMarketValueInNetWorth,
    syncReceiptPhotos,
    setSyncReceiptPhotos,
    backupReminderDays,
    setBackupReminderDays,
    reconcileReminderDays,
    setReconcileReminderDays,
    dailyReminderEnabled,
    setDailyReminderEnabled,
    dailyReminderTime,
    setDailyReminderTime,
    billAlertsEnabled,
    setBillAlertsEnabled,
  } = useSettingsStore()

  useEffect(() => {
    if (requestedTab === 'help') {
      navigate('/help?tab=support', { replace: true })
    }
  }, [requestedTab, navigate])

  const [searchQuery, setSearchQuery] = useState('')
  const [isProfileDirty, setIsProfileDirty] = useState(false)
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false)
  const [isDiagnosticsOpen, setIsDiagnosticsOpen] = useState(false)
  const [isDuplicateScannerOpen, setIsDuplicateScannerOpen] = useState(false)
  const [isRulesModalOpen, setIsRulesModalOpen] = useState(false)
  const backupRestore = useBackupRestore(user?.id)

  const hasEmailPassword = Boolean(
    user?.app_metadata?.providers?.includes('email') ||
      user?.identities?.some((i) => i.provider === 'email'),
  )

  const lastBackupKv = useLiveQuery(() => db.kv.get(LAST_BACKUP_AT_KEY), [])
  const lastBackupAt = typeof lastBackupKv?.value === 'string' ? lastBackupKv.value : null

  const {
    hasPin,
    hasBiometric,
    autoLockMinutes,
    setPin,
    removePin,
    updateAutoLockMinutes,
    enableBiometric,
    disableBiometric,
  } = useAppLock()

  const [isPinModalOpen, setIsPinModalOpen] = useState(false)
  const [newPin, setNewPin] = useState('')
  const [confirmPin, setConfirmPin] = useState('')
  const [pinError, setPinError] = useState<string | null>(null)
  const [pinChallenge, setPinChallenge] = useState<{
    mode: 'remove' | 'auto_lock'
    nextMinutes?: number
  } | null>(null)
  const [challengePin, setChallengePin] = useState('')
  const [challengeError, setChallengeError] = useState<string | null>(null)
  const [isBiometricSupported, setIsBiometricSupported] = useState(false)
  const [biometricBusy, setBiometricBusy] = useState(false)
  const [nativeNotificationDenied, setNativeNotificationDenied] = useState(false)

  useEffect(() => {
    if (isNativeAndroid()) {
      void isNativeBiometricAvailable().then(setIsBiometricSupported)
      void import('@capacitor/local-notifications')
        .then(({ LocalNotifications }) => LocalNotifications.checkPermissions())
        .then((perm) => {
          if (perm.display === 'denied') setNativeNotificationDenied(true)
        })
        .catch(() => {})
    } else {
      void isPlatformBiometricAvailable().then(setIsBiometricSupported)
    }
  }, [])

  const visibilityCtx = useMemo<SettingsVisibilityContext>(
    () => ({
      isAndroid: isNativeAndroid(),
      isAdmin,
      hasPin,
      isBiometricSupported,
      changeEmailEnabled: isChangeEmailEnabled(),
      folderBackupSupported: isLocalFolderBackupSupported(),
      hasEmailPassword,
      isOnline,
      dailyReminderEnabled,
    }),
    [isAdmin, hasPin, isBiometricSupported, hasEmailPassword, isOnline, dailyReminderEnabled],
  )

  const visibleSections = useMemo(
    () => getVisibleSettingsSections(visibilityCtx),
    [visibilityCtx],
  )

  const visibleRowIds = useMemo(
    () =>
      getVisibleRowIdsForQuery(visibilityCtx, searchQuery, (row) =>
        t(row.labelKey, row.defaultLabel),
      ),
    [visibilityCtx, searchQuery, t],
  )

  const isSearching = searchQuery.trim().length > 0
  const activeSection: SettingsSectionId | null = resolvedSection ?? (isDesktop ? 'preferences' : null)
  const isRequestedSubAllowed = Boolean(
    requestedSub && activeSection && isSubPageAllowed(activeSection, requestedSub, visibilityCtx),
  )
  const activeSub: string | null = !isSearching && isRequestedSubAllowed ? requestedSub : null

  // Redirect any URL referencing a hidden or unavailable sub-page back to its parent section
  useEffect(() => {
    if (!requestedSub) return
    if (!activeSection) {
      navigate('/settings', { replace: true })
      return
    }
    if (!isSubPageAllowed(activeSection, requestedSub, visibilityCtx)) {
      navigate(`/settings?tab=${activeSection}`, { replace: true })
    }
  }, [requestedSub, activeSection, visibilityCtx, navigate])

  // Guard browser/Android back while Profile has unsaved inline edits
  useEffect(() => {
    if (!isProfileDirty) return
    const sentinel = { settingsProfileUnsavedGuard: true }
    window.history.pushState(sentinel, '')
    const handlePop = () => {
      void confirmDialog({
        title: t('settings.unsavedProfileTitle', 'Unsaved profile changes'),
        message: t(
          'settings.unsavedProfileMessage',
          'You have unsaved changes to your name or photo. Discard them?',
        ),
        confirmLabel: t('settings.discardChanges', 'Discard changes'),
        cancelLabel: t('settings.keepEditing', 'Keep editing'),
        variant: 'danger',
      }).then((discard) => {
        if (discard) {
          setIsProfileDirty(false)
          window.history.back()
        } else {
          window.history.pushState(sentinel, '')
        }
      })
    }
    window.addEventListener('popstate', handlePop)
    return () => {
      window.removeEventListener('popstate', handlePop)
    }
  }, [isProfileDirty, t])

  const confirmLeaveDirtyProfile = async (): Promise<boolean> => {
    if (!isProfileDirty) return true
    const discard = await confirmDialog({
      title: t('settings.unsavedProfileTitle', 'Unsaved profile changes'),
      message: t(
        'settings.unsavedProfileMessage',
        'You have unsaved changes to your name or photo. Discard them?',
      ),
      confirmLabel: t('settings.discardChanges', 'Discard changes'),
      cancelLabel: t('settings.keepEditing', 'Keep editing'),
      variant: 'danger',
    })
    if (discard) setIsProfileDirty(false)
    return discard
  }

  const handleSelectSection = async (id: SettingsSectionId) => {
    if (id === activeSection && !(requestedPanel === 'import' || requestedPanel === 'export')) return
    const ok = await confirmLeaveDirtyProfile()
    if (!ok) return
    setSearchQuery('')
    // Push on phone so Android hardware Back returns cleanly to the section list; replace on desktop.
    navigate(id === 'preferences' && isDesktop ? '/settings' : `/settings?tab=${id}`, {
      replace: isDesktop,
    })
  }

  const handleBackToList = async () => {
    const ok = await confirmLeaveDirtyProfile()
    if (!ok) return
    navigate('/settings')
  }

  const handleOpenSub = (sectionId: SettingsSectionId, sub: string) => {
    setSearchQuery('')
    navigate(`/settings?tab=${sectionId}&sub=${sub}`)
  }

  const handleBackFromSub = async (sectionId: SettingsSectionId) => {
    const ok = await confirmLeaveDirtyProfile()
    if (!ok) return
    navigate(`/settings?tab=${sectionId}`)
  }

  const handleAutoLockChange = async (valueStr: string) => {
    const nextMinutes = Number(valueStr)
    const result = await updateAutoLockMinutes(nextMinutes)
    if (!result.success && result.error === 'pin_required') {
      setChallengePin('')
      setChallengeError(null)
      setPinChallenge({ mode: 'auto_lock', nextMinutes })
    }
  }

  const handleToggleBiometric = async () => {
    setBiometricBusy(true)
    try {
      if (hasBiometric) {
        await disableBiometric()
      } else {
        const res = await enableBiometric(user?.email ?? 'Sanchay User')
        if (!res.success && res.error) toast.error(res.error)
      }
    } finally {
      setBiometricBusy(false)
    }
  }

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault()
    setPinError(null)
    if (!validatePin(newPin)) {
      setPinError(
        t('settings.pinInvalidFormat', {
          min: PIN_MIN_LENGTH,
          max: PIN_MAX_LENGTH,
          defaultValue: `PIN must be ${PIN_MIN_LENGTH} to ${PIN_MAX_LENGTH} numeric digits`,
        }),
      )
      return
    }
    if (newPin !== confirmPin) {
      setPinError(t('settings.pinMismatch', 'PINs do not match'))
      return
    }
    await setPin(newPin)
    setIsPinModalOpen(false)
    setNewPin('')
    setConfirmPin('')
  }

  const handleRemovePin = async () => {
    const confirmed = await confirmDialog({
      title: t('settings.removePinTitle', 'Remove PIN Lock'),
      message: t('settings.removePinConfirm', 'Are you sure you want to remove the PIN lock?'),
      confirmLabel: t('settings.removePinAction', 'Remove Lock'),
      variant: 'danger',
    })
    if (!confirmed) return
    setChallengePin('')
    setChallengeError(null)
    setPinChallenge({ mode: 'remove' })
  }

  const handleSubmitPinChallenge = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!pinChallenge || !challengePin) return
    setChallengeError(null)
    if (pinChallenge.mode === 'remove') {
      const result = await removePin(challengePin)
      if (!result.success) {
        setChallengeError(
          result.error === 'locked_out'
            ? t('auth.tooManyAttemptsGeneric', 'Too many incorrect attempts. Please try again later.')
            : t('settings.pinIncorrectNotRemoved', 'Incorrect PIN. The lock was not removed.'),
        )
        return
      }
      toast.success(t('settings.pinRemoved', 'PIN lock removed'))
      setPinChallenge(null)
    } else if (pinChallenge.mode === 'auto_lock' && pinChallenge.nextMinutes !== undefined) {
      const retry = await updateAutoLockMinutes(pinChallenge.nextMinutes, challengePin)
      if (!retry.success) {
        setChallengeError(
          retry.error === 'locked_out'
            ? t('auth.tooManyAttemptsGeneric', 'Too many incorrect attempts. Please try again later.')
            : t('settings.pinIncorrectAutoLockUnchanged', 'Incorrect PIN. Auto-lock timeout unchanged.'),
        )
        return
      }
      setPinChallenge(null)
    }
  }

  const { status: syncStatus, lastSyncAt, pendingCount } = useSyncStore()
  const [isExporting, setIsExporting] = useState(false)
  const [isEncModalOpen, setIsEncModalOpen] = useState(false)
  const [encPassphrase, setEncPassphrase] = useState('')
  const [encConfirmPassphrase, setEncConfirmPassphrase] = useState('')
  const [encError, setEncError] = useState<string | null>(null)
  const [isEncExporting, setIsEncExporting] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false)
  const [deleteConfirmText, setDeleteConfirmText] = useState('')
  const [deletePassword, setDeletePassword] = useState('')
  const [hasDownloadedBeforeDelete, setHasDownloadedBeforeDelete] = useState(false)
  const [skipDeleteExportConfirm, setSkipDeleteExportConfirm] = useState(false)
  const [isDownloadingDeleteExport, setIsDownloadingDeleteExport] = useState(false)
  const [monthStartDay, setMonthStartDay] = useState(profile?.monthStartDay?.toString() ?? '1')

  const [pendingCurrency, setPendingCurrency] = useState<string | null>(null)
  const [shouldConvertBudgets, setShouldConvertBudgets] = useState(true)
  const [isConvertingCurrency, setIsConvertingCurrency] = useState(false)
  const [conversionProgress, setConversionProgress] = useState<{ processed: number; total: number } | null>(null)

  const handleConfirmCurrencyChange = async () => {
    if (!pendingCurrency) return
    setIsConvertingCurrency(true)
    setConversionProgress({ processed: 0, total: 1 })
    try {
      await fxService.migrateBaseCurrency({
        fromCurrency: baseCurrency,
        toCurrency: pendingCurrency,
        convertBudgets: shouldConvertBudgets,
        userId: user?.id,
        applyBaseCurrency: setBaseCurrency,
        onProgress: (processed, total) => setConversionProgress({ processed, total }),
      })
      setPendingCurrency(null)
    } catch (err) {
      console.error('Failed to change base currency:', err)
      toast.error(t('settings.currencyChangeFailed', 'Failed to change base currency. Please try again.'))
    } finally {
      setIsConvertingCurrency(false)
      setConversionProgress(null)
    }
  }

  const currentLang = (i18n.resolvedLanguage || i18n.language || locale || 'en').startsWith('hi') ? 'hi' : 'en'

  const handleLanguageChange = async (lang: string) => {
    const newLocale = lang === 'hi' ? 'hi-IN' : 'en-IN'
    setLocale(newLocale)
    try {
      localStorage.setItem('i18nextLng', lang)
    } catch {
      // ignore
    }
    await i18n.changeLanguage(lang)
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang
    }
    if (user) void profileRepo.update(user.id, { locale: newLocale })
  }

  const handleMonthStartChange = async (dayStr: string) => {
    setMonthStartDay(dayStr)
    const day = parseInt(dayStr, 10) || 1
    if (user) await profileRepo.update(user.id, { monthStartDay: day })
  }

  const handleFullExport = async () => {
    setIsExporting(true)
    try {
      const data = await collectFullBackupPayload()
      const jsonStr = JSON.stringify(data, null, 2)
      const blob = new Blob([jsonStr], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `sanchay-backup-${todayLocal()}.json`
      link.click()
      URL.revokeObjectURL(url)
      await recordLocalBackupTimestamp()
      toast.success(t('settings.backupDownloaded', 'Backup downloaded'))
    } finally {
      setIsExporting(false)
    }
  }

  const handleEncryptedExport = async (e: React.FormEvent) => {
    e.preventDefault()
    setEncError(null)
    if (!validateBackupPassphrase(encPassphrase).isValid) {
      setEncError(
        t('settings.passphraseMinLength', {
          min: BACKUP_PASSPHRASE_MIN_LENGTH,
          defaultValue: `Passphrase must be at least ${BACKUP_PASSPHRASE_MIN_LENGTH} characters.`,
        }),
      )
      return
    }
    if (encPassphrase !== encConfirmPassphrase) {
      setEncError(t('settings.passphraseMismatch', 'Passphrases do not match.'))
      return
    }
    setIsEncExporting(true)
    try {
      const encryptedPayload = await createEncryptedBackup(encPassphrase)
      const blob = new Blob([encryptedPayload], { type: 'application/octet-stream' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `sanchay-backup-${todayLocal()}.sanchay.enc`
      link.click()
      URL.revokeObjectURL(url)
      await recordLocalBackupTimestamp()
      setIsEncModalOpen(false)
      setEncPassphrase('')
      setEncConfirmPassphrase('')
      toast.success(t('settings.backupDownloaded', 'Backup downloaded'))
    } catch (err) {
      setEncError(err instanceof Error ? err.message : 'Failed to create encrypted backup')
    } finally {
      setIsEncExporting(false)
    }
  }

  const syncReminderPrefsToKv = async (enabled: boolean, time: string) => {
    await db.kv.put({ key: 'dailyReminderConfig', value: { enabled, time } }).catch(() => {})
    void pushService.syncDailyReminderPreference(enabled, time)
    if (pushService.isSupported() && enabled) {
      const sub = await pushService.subscribe()
      if (!sub) {
        toast.info(
          t(
            'settings.pushFallbackNotice',
            'Browser push blocked or unsupported; an evening in-app reminder banner will appear instead.',
          ),
        )
      }
    }
  }

  const syncNativeAndroidReminders = async (
    nextDailyEnabled: boolean,
    nextTime: string,
    nextBillAlerts: boolean,
  ) => {
    if (!isNativeAndroid()) return
    const result = await scheduleReminders({
      dailyReminderEnabled: nextDailyEnabled,
      dailyReminderTime: nextTime,
      billAlertsEnabled: nextBillAlerts,
    })
    if (result.permissionDenied) {
      setDailyReminderEnabled(false)
      setBillAlertsEnabled(false)
      setNativeNotificationDenied(true)
      toast.error(
        t(
          'settings.nativeNotificationsDenied',
          'Notification permission was denied. Enable notifications in Android settings to turn reminders back on.',
        ),
      )
    }
  }

  const handleToggleDailyReminder = async (enabled: boolean) => {
    if (nativeNotificationDenied && enabled) return
    setDailyReminderEnabled(enabled)
    await syncReminderPrefsToKv(enabled, dailyReminderTime)
    await syncNativeAndroidReminders(enabled, dailyReminderTime, billAlertsEnabled)
  }

  const handleDailyReminderTimeChange = async (time: string) => {
    setDailyReminderTime(time)
    await syncReminderPrefsToKv(dailyReminderEnabled, time)
    await syncNativeAndroidReminders(dailyReminderEnabled, time, billAlertsEnabled)
  }

  const handleToggleBillAlerts = async (enabled: boolean) => {
    if (nativeNotificationDenied && enabled) return
    setBillAlertsEnabled(enabled)
    await syncNativeAndroidReminders(dailyReminderEnabled, dailyReminderTime, enabled)
  }

  const handleSignOutClick = async () => {
    const result = await signOut()
    if (!result.ok) {
      const proceed = await confirmDialog({
        title: t('settings.unsyncedChangesTitle', 'Unsynced changes'),
        message: t('settings.unsyncedChangesMessage', {
          count: result.pending,
          defaultValue: `${result.pending} change(s) have not synced yet. Signing out now will permanently discard them. Sign out anyway?`,
        }),
        confirmLabel: t('settings.signOutAnyway', 'Sign out anyway'),
        variant: 'danger',
      })
      if (!proceed) return
      await signOut({ discardUnsynced: true })
    }
    navigate('/auth/sign-in')
  }

  const handleSignOutAllClick = async () => {
    const confirmAll = await confirmDialog({
      title: t('settings.signOutAll', 'Sign Out Everywhere'),
      message: t('settings.signOutAllConfirm', 'Sign out from all active devices and sessions?'),
      confirmLabel: t('settings.signOutAll', 'Sign Out Everywhere'),
      variant: 'danger',
    })
    if (!confirmAll) return
    const result = await signOutAll()
    if (!result.ok) {
      const proceed = await confirmDialog({
        title: t('settings.unsyncedChangesTitle', 'Unsynced changes'),
        message: t('settings.unsyncedChangesMessage', {
          count: result.pending,
          defaultValue: `${result.pending} change(s) have not synced yet. Signing out now will permanently discard them. Sign out anyway?`,
        }),
        confirmLabel: t('settings.signOutAnyway', 'Sign out anyway'),
        variant: 'danger',
      })
      if (!proceed) return
      await signOutAll({ discardUnsynced: true })
    }
    navigate('/auth/sign-in')
  }

  const handleDownloadDataBeforeDelete = async () => {
    setIsDownloadingDeleteExport(true)
    try {
      const data = await collectFullBackupPayload()
      const exportPayload = {
        ...data,
        settings: {
          theme,
          accent,
          customAccentColor,
          fontScale,
          locale,
          baseCurrency,
          hideBalances,
          startScreen,
          inputOrder,
          showDescriptionInList,
          autocompleteEnabled,
          swipeActionsEnabled,
          animationsEnabled,
          timeInputMode,
          subcategoriesEnabled,
          useMarketValueInNetWorth,
          syncReceiptPhotos,
          backupReminderDays,
          reconcileReminderDays,
          dailyReminderEnabled,
          dailyReminderTime,
        },
      }
      const blob = new Blob([JSON.stringify(exportPayload, null, 2)], {
        type: 'application/json',
      })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `sanchay-account-export-${todayLocal()}.json`
      link.click()
      URL.revokeObjectURL(url)
      setHasDownloadedBeforeDelete(true)
      toast.success(t('settings.backupDownloaded', 'Backup downloaded'))
    } finally {
      setIsDownloadingDeleteExport(false)
    }
  }

  const handleConfirmDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault()
    if (deleteConfirmText.trim().toUpperCase() !== 'DELETE') return
    if (!hasDownloadedBeforeDelete && !skipDeleteExportConfirm) return
    setIsDeleting(true)
    try {
      const res = await deleteAccount({
        confirmation: 'DELETE',
        ...(deletePassword ? { password: deletePassword } : {}),
      })
      if (res.error) {
        toast.error(res.error)
        return
      }
      setDeletePassword('')
      setIsDeleteModalOpen(false)
      navigate('/auth/sign-in', { replace: true })
    } catch {
      toast.error(t('settings.deleteAccountFailed', 'Failed to delete account. Please try again.'))
    } finally {
      setIsDeleting(false)
    }
  }

  const appVersion = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.6.0'
  const showEmbeddedDataPanel =
    !isSearching &&
    activeSection === 'data' &&
    (requestedPanel === 'import' || requestedPanel === 'export')

  const showSectionList = isDesktop || (!isSearching && activeSection === null)
  const showSectionContent = isSearching || isDesktop || activeSection !== null

  const renderSectionContent = (sectionId: SettingsSectionId) => {
    switch (sectionId) {
      case 'profile':
        return (
          <ProfileSection
            visibleRowIds={visibleRowIds}
            isOnline={isOnline}
            hasEmailPassword={hasEmailPassword}
            isDeleting={isDeleting}
            onOpenPasswordModal={() => setIsPasswordModalOpen(true)}
            onSignOut={() => void handleSignOutClick()}
            onDeleteAccount={() => {
              setDeleteConfirmText('')
              setDeletePassword('')
              setHasDownloadedBeforeDelete(false)
              setSkipDeleteExportConfirm(false)
              setIsDeleteModalOpen(true)
            }}
            onDirtyChange={setIsProfileDirty}
            activeSub={activeSub}
            onOpenSub={(sub) => handleOpenSub('profile', sub)}
            onBackSub={() => void handleBackFromSub('profile')}
          />
        )
      case 'preferences':
        return (
          <PreferencesSection
            visibleRowIds={visibleRowIds}
            theme={theme}
            setTheme={setTheme}
            accent={accent}
            setAccent={setAccent}
            customAccentColor={customAccentColor}
            setCustomAccentColor={setCustomAccentColor}
            fontScale={fontScale}
            setFontScale={setFontScale}
            currentLang={currentLang}
            onLanguageChange={handleLanguageChange}
            baseCurrency={baseCurrency}
            onRequestCurrencyChange={setPendingCurrency}
            startScreen={startScreen}
            setStartScreen={setStartScreen}
            monthStartDay={monthStartDay}
            onMonthStartChange={(d) => void handleMonthStartChange(d)}
            useMarketValueInNetWorth={useMarketValueInNetWorth}
            setUseMarketValueInNetWorth={setUseMarketValueInNetWorth}
            animationsEnabled={animationsEnabled}
            setAnimationsEnabled={setAnimationsEnabled}
            glassEnabled={glassEnabled}
            setGlassEnabled={setGlassEnabled}
            glassTransparency={glassTransparency}
            setGlassTransparency={setGlassTransparency}
            glassBlur={glassBlur}
            setGlassBlur={setGlassBlur}
            glassBackdrop={glassBackdrop}
            setGlassBackdrop={setGlassBackdrop}
            resetGlass={resetGlass}
            activeSub={activeSub}
            onOpenSub={(sub) => handleOpenSub('preferences', sub)}
            onBackSub={() => void handleBackFromSub('preferences')}
          />
        )
      case 'transactions':
        return (
          <TransactionsSection
            visibleRowIds={visibleRowIds}
            subcategoriesEnabled={subcategoriesEnabled}
            setSubcategoriesEnabled={setSubcategoriesEnabled}
            inputOrder={inputOrder}
            setInputOrder={setInputOrder}
            timeInputMode={timeInputMode}
            setTimeInputMode={setTimeInputMode}
            showDescriptionInList={showDescriptionInList}
            setShowDescriptionInList={setShowDescriptionInList}
            autocompleteEnabled={autocompleteEnabled}
            setAutocompleteEnabled={setAutocompleteEnabled}
            swipeActionsEnabled={swipeActionsEnabled}
            setSwipeActionsEnabled={setSwipeActionsEnabled}
            onOpenRulesModal={() => setIsRulesModalOpen(true)}
            activeSub={activeSub}
            onOpenSub={(sub) => handleOpenSub('transactions', sub)}
            onBackSub={() => void handleBackFromSub('transactions')}
          />
        )
      case 'privacy':
        return (
          <PrivacySecuritySection
            visibleRowIds={visibleRowIds}
            isOnline={isOnline}
            hideBalances={hideBalances}
            setHideBalances={setHideBalances}
            hasPin={hasPin}
            onOpenPinModal={() => {
              setPinError(null)
              setNewPin('')
              setConfirmPin('')
              setIsPinModalOpen(true)
            }}
            onRemovePin={() => void handleRemovePin()}
            autoLockMinutes={autoLockMinutes}
            onAutoLockChange={(val) => void handleAutoLockChange(val)}
            isBiometricSupported={isBiometricSupported}
            hasBiometric={hasBiometric}
            biometricBusy={biometricBusy}
            onToggleBiometric={() => void handleToggleBiometric()}
            onSignOutAll={() => void handleSignOutAllClick()}
            activeSub={activeSub}
            onOpenSub={(sub) => handleOpenSub('privacy', sub)}
            onBackSub={() => void handleBackFromSub('privacy')}
          />
        )
      case 'notifications':
        return (
          <NotificationsSection
            visibleRowIds={visibleRowIds}
            dailyReminderEnabled={dailyReminderEnabled}
            dailyReminderTime={dailyReminderTime}
            onToggleDailyReminder={(enabled) => void handleToggleDailyReminder(enabled)}
            onDailyReminderTimeChange={(time) => void handleDailyReminderTimeChange(time)}
            billAlertsEnabled={billAlertsEnabled}
            onToggleBillAlerts={(enabled) => void handleToggleBillAlerts(enabled)}
            showBillAlerts={isNativeAndroid()}
            notificationsDisabled={nativeNotificationDenied}
            pushSupported={pushService.isSupported()}
            pushPermission={pushService.getPermission()}
            backupReminderDays={backupReminderDays}
            setBackupReminderDays={setBackupReminderDays}
            lastBackupAt={lastBackupAt}
            reconcileReminderDays={reconcileReminderDays}
            setReconcileReminderDays={setReconcileReminderDays}
            activeSub={activeSub}
            onOpenSub={(sub) => handleOpenSub('notifications', sub)}
            onBackSub={() => void handleBackFromSub('notifications')}
          />
        )
      case 'data':
        return (
          <DataSyncSection
            visibleRowIds={visibleRowIds}
            isOnline={isOnline}
            syncStatus={syncStatus}
            lastSyncAt={lastSyncAt}
            pendingCount={pendingCount}
            onManualSync={() => syncEngine.triggerSync(true)}
            syncReceiptPhotos={syncReceiptPhotos}
            onToggleSyncReceiptPhotos={(enabled) => {
              setSyncReceiptPhotos(enabled)
              if (enabled) syncEngine.triggerSync(true)
            }}
            onOpenEncModal={() => {
              setEncError(null)
              setEncPassphrase('')
              setEncConfirmPassphrase('')
              setIsEncModalOpen(true)
            }}
            isExporting={isExporting}
            onFullExport={() => void handleFullExport()}
            onRestoreBackupFile={(file) => void backupRestore.handleBackupFile(file)}
            onOpenDuplicateScanner={() => setIsDuplicateScannerOpen(true)}
            deletedTxCount={deletedTxCount ?? 0}
            folderBackupSupported={isLocalFolderBackupSupported()}
            activeSub={activeSub}
            onOpenSub={(sub) => handleOpenSub('data', sub)}
            onBackSub={() => void handleBackFromSub('data')}
          />
        )
      case 'about':
        return (
          <AboutSection
            visibleRowIds={visibleRowIds}
            appVersion={appVersion}
            onOpenDiagnostics={() => setIsDiagnosticsOpen(true)}
          />
        )
    }
  }

  const displayName =
    profile?.displayName?.trim() ||
    extractUserFullName(user) ||
    user?.email?.split('@')[0] ||
    t('profile.defaultName', 'My Profile')

  const activeSectionMeta = activeSection
    ? visibleSections.find((s) => s.id === activeSection)
    : undefined

  return (
    <Page width="settings" className="space-y-4 pb-24 lg:pb-12">
      <PageHeader
        title={t('settings.title', 'Settings')}
        subtitle={t('settings.subtitle', 'Manage preferences, appearance, currency, and data')}
      />

      {/* Phone-only search bar (desktop places search inside the left column, matching settings-desktop.png) */}
      {(isDesktop === false && (activeSection === null || isSearching)) && (
        <div className="relative">
          <Search
            size={15}
            aria-hidden="true"
            className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none"
          />
          <input
            type="search"
            aria-label={t('settings.searchPlaceholder', 'Search settings...')}
            placeholder={t('settings.searchPlaceholder', 'Search settings...')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            data-testid="settings-search-input"
            className="w-full h-11 pl-9 pr-10 rounded-[14px] border border-border bg-surface-elevated text-sm text-text placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-primary/40"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label={t('common.clear', 'Clear')}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-md text-text-muted hover:text-text"
            >
              <X size={15} aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {/* Main layout: stacked list -> page on phone; two-column on desktop (960px cap) */}
      <div className="flex flex-col lg:flex-row gap-5 items-start">
        {showSectionList && (
          <nav
            aria-label={t('settings.title', 'Settings')}
            data-testid="settings-section-list"
            className={cn(
              'w-full shrink-0 space-y-3',
              isDesktop ? 'lg:w-64 lg:sticky lg:top-20' : '',
            )}
          >
            {/* Desktop search at top of left column */}
            {isDesktop && (
              <div className="relative">
                <Search
                  size={15}
                  aria-hidden="true"
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none"
                />
                <input
                  type="search"
                  aria-label={t('settings.searchPlaceholder', 'Search settings...')}
                  placeholder={t('settings.searchPlaceholder', 'Search settings...')}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  data-testid="settings-search-input"
                  className="w-full h-11 pl-9 pr-10 rounded-[14px] border border-border bg-surface-elevated text-sm text-text placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label={t('common.clear', 'Clear')}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-md text-text-muted hover:text-text"
                  >
                    <X size={15} aria-hidden="true" />
                  </button>
                )}
              </div>
            )}

            {/* Phone-only Profile summary card (matches settings-phone.png) */}
            {!isDesktop && !isSearching && (
              <button
                type="button"
                onClick={() => void handleSelectSection('profile')}
                data-testid="settings-profile-summary-card"
                className="w-full rounded-[16px] border border-border bg-surface-elevated p-3.5 flex items-center gap-3.5 text-left hover:bg-surface-overlay/50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <Avatar
                  src={avatarUrl}
                  name={displayName}
                  size={52}
                  className="ring-1 ring-border shrink-0"
                />
                <span className="flex-1 min-w-0">
                  <span className="block text-[15px] font-bold text-text truncate">
                    {displayName}
                  </span>
                  <span className="block text-xs text-text-muted truncate">
                    {profile?.username
                      ? `@${profile.username}`
                      : user?.email || t('auth.offlineMode', 'Offline Account')}
                  </span>
                </span>
                <ChevronRight size={16} className="shrink-0 text-text-muted" aria-hidden="true" />
              </button>
            )}

            <Card className="rounded-[16px] divide-y divide-border/50 lg:divide-y-0 lg:bg-transparent lg:border-0 lg:shadow-none lg:space-y-1 overflow-hidden">
              {visibleSections.map((sec) => {
                const Icon = sec.icon
                const isActive = !isSearching && activeSection === sec.id
                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => void handleSelectSection(sec.id)}
                    data-testid={`settings-nav-${sec.id}`}
                    aria-current={isActive ? 'page' : undefined}
                    className={cn(
                      'w-full flex items-center gap-3 px-4 py-3 lg:px-3 lg:py-2.5 min-h-[56px] lg:min-h-[44px] text-left transition-colors lg:rounded-[12px]',
                      isActive
                        ? 'bg-surface-overlay text-text font-semibold'
                        : 'text-text hover:bg-surface-overlay/60',
                    )}
                  >
                    <span
                      className={cn(
                        'shrink-0 inline-flex items-center justify-center w-6 h-6',
                        SECTION_ICON_CLASS[sec.id],
                      )}
                      aria-hidden="true"
                    >
                      <Icon size={19} strokeWidth={2} />
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-semibold truncate">
                        {t(sec.labelKey, sec.defaultLabel)}
                      </span>
                      <span className="block text-xs text-text-muted line-clamp-2 leading-snug lg:hidden">
                        {t(sec.descriptionKey, sec.defaultDescription)}
                      </span>
                    </span>
                    <ChevronRight
                      size={16}
                      className="shrink-0 text-text-muted lg:hidden"
                      aria-hidden="true"
                    />
                  </button>
                )
              })}
            </Card>
          </nav>
        )}

        {showSectionContent && (
          <div className="flex-1 min-w-0 w-full space-y-4">
            {!isDesktop && !isSearching && activeSection !== null && activeSub === null && !showEmbeddedDataPanel && (
              <div className="flex items-center gap-2 pb-0.5">
                <button
                  type="button"
                  onClick={() => void handleBackToList()}
                  data-testid="settings-mobile-back"
                  aria-label={t('settings.backToSettings', 'Back to Settings')}
                  className="inline-flex items-center justify-center w-11 h-11 -ml-2 rounded-xl text-text hover:bg-surface-overlay transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <ChevronLeft size={20} aria-hidden="true" />
                </button>
                {activeSectionMeta && (
                  <h2 className="text-base font-bold text-text truncate">
                    {t(activeSectionMeta.labelKey, activeSectionMeta.defaultLabel)}
                  </h2>
                )}
              </div>
            )}

            {isDesktop && !isSearching && activeSectionMeta && activeSub === null && !showEmbeddedDataPanel && (
              <h2 className="text-lg font-bold text-text">
                {t(activeSectionMeta.labelKey, activeSectionMeta.defaultLabel)}
              </h2>
            )}

            {showEmbeddedDataPanel ? (
              <div className="space-y-4" data-testid={`settings-data-panel-${requestedPanel}`}>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    leftIcon={<ChevronLeft size={15} />}
                    onClick={() => navigate('/settings?tab=data')}
                    className="min-h-[44px] sm:min-h-[36px]"
                  >
                    {t('nav.backToDataBackup', 'Back to Data & Backup')}
                  </Button>
                  <h2 className="text-sm sm:text-base font-bold text-text">
                    {requestedPanel === 'import'
                      ? t('import.title', 'Data Import')
                      : t('export.title', 'Export Data')}
                  </h2>
                </div>
                <Suspense
                  fallback={
                    <div role="status" className="p-6 text-center text-xs text-text-muted">
                      {t('common.loading', 'Loading…')}
                    </div>
                  }
                >
                  {requestedPanel === 'import' ? <ImportScreen embedded /> : <ExportScreen embedded />}
                </Suspense>
              </div>
            ) : isSearching ? (
              visibleRowIds.size === 0 ? (
                <Card className="p-8 text-center text-sm text-text-muted rounded-2xl">
                  {t('settings.noSearchResults', 'No matching settings found.')}
                </Card>
              ) : (
                <div className="space-y-4">
                  {visibleSections.map((sec) => (
                    <React.Fragment key={sec.id}>
                      {renderSectionContent(sec.id)}
                    </React.Fragment>
                  ))}
                </div>
              )
            ) : (
              activeSection && renderSectionContent(activeSection)
            )}
          </div>
        )}
      </div>

      {/* Modals */}
      <ChangePasswordModal
        isOpen={isPasswordModalOpen}
        onClose={() => setIsPasswordModalOpen(false)}
      />
      <SyncDiagnosticsModal isOpen={isDiagnosticsOpen} onClose={() => setIsDiagnosticsOpen(false)} />
      <DuplicateScannerModal
        isOpen={isDuplicateScannerOpen}
        onClose={() => setIsDuplicateScannerOpen(false)}
      />
      <CategorizationRulesModal
        isOpen={isRulesModalOpen}
        onClose={() => setIsRulesModalOpen(false)}
      />

      {/* Base Currency Change Modal */}
      <Modal
        isOpen={Boolean(pendingCurrency)}
        onClose={() => {
          if (!isConvertingCurrency) setPendingCurrency(null)
        }}
        title={t('settings.changeCurrencyTitle', {
          currency: pendingCurrency ?? '',
          defaultValue: `Change Base Currency to ${pendingCurrency}?`,
        })}
      >
        <div className="space-y-4">
          <div className="p-3 bg-warning/10 border border-warning/30 rounded-xl flex items-start gap-2.5 text-warning text-xs leading-relaxed">
            <AlertTriangle size={18} className="shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="font-bold">{t('settings.changeCurrencyImportant', 'Important Information:')}</p>
              <p className="mt-1">
                {t('settings.changeCurrencyDesc', {
                  currency: pendingCurrency ?? '',
                  defaultValue: `Changing your base currency will recompute the base reporting amounts for all existing transactions using historical exchange rates. Reports and net worth charts will now display in ${pendingCurrency}.`,
                })}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 p-3 bg-surface-elevated rounded-xl border border-border">
            <input
              type="checkbox"
              id="convertBudgetsCheckbox"
              checked={shouldConvertBudgets}
              disabled={isConvertingCurrency}
              onChange={(e) => setShouldConvertBudgets(e.target.checked)}
              className="w-4 h-4 rounded border-border text-primary focus:ring-primary"
            />
            <label htmlFor="convertBudgetsCheckbox" className="text-xs font-medium text-text select-none cursor-pointer">
              {t('settings.changeCurrencyConvertBudgets', 'Convert existing budget amounts using current exchange rate')}
            </label>
          </div>

          {isConvertingCurrency && conversionProgress && (
            <div className="space-y-1.5 pt-2">
              <div className="flex justify-between text-xs text-text-muted">
                <span>{t('settings.changeCurrencyUpdating', 'Updating transactions...')}</span>
                <span>
                  {conversionProgress.processed} / {conversionProgress.total}
                </span>
              </div>
              <div className="w-full h-2 bg-surface-overlay rounded-full overflow-hidden">
                <div
                  className="h-full bg-primary transition-all duration-150"
                  style={{
                    width: `${Math.round((conversionProgress.processed / Math.max(1, conversionProgress.total)) * 100)}%`,
                  }}
                />
              </div>
            </div>
          )}

          <div className="flex justify-end gap-3 pt-4 border-t border-border">
            <Button
              type="button"
              variant="outline"
              disabled={isConvertingCurrency}
              onClick={() => setPendingCurrency(null)}
              className="min-h-[44px] sm:min-h-[36px]"
            >
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button
              type="button"
              variant="primary"
              isLoading={isConvertingCurrency}
              onClick={() => void handleConfirmCurrencyChange()}
              className="min-h-[44px] sm:min-h-[36px]"
            >
              {t('settings.changeCurrencyConfirm', 'Confirm Currency Change')}
            </Button>
          </div>
        </div>
      </Modal>

      {/* PIN Setup / Change Modal */}
      <Modal
        isOpen={isPinModalOpen}
        onClose={() => setIsPinModalOpen(false)}
        title={
          hasPin
            ? t('settings.changePinModalTitle', 'Change Application PIN')
            : t('settings.setPinModalTitle', 'Set Application PIN')
        }
      >
        <form onSubmit={(e) => void handleSavePin(e)} className="space-y-4">
          <p className="text-xs text-text-muted leading-relaxed">
            {t(
              'settings.pinModalDesc',
              'Choose a 4 to 6 digit privacy-screen PIN. Your PIN is hashed locally using PBKDF2, while stored local records remain unencrypted on this device.',
            )}
          </p>

          {pinError && (
            <div role="alert" className="p-3 bg-danger/10 border border-danger/20 rounded-xl text-xs text-danger font-medium">
              {pinError}
            </div>
          )}

          <Input
            type="password"
            label={t('settings.enterPinLabel', 'Enter PIN (4-6 digits)')}
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={PIN_MAX_LENGTH}
            value={newPin}
            onChange={(e) => setNewPin(e.target.value)}
            helperText={
              newPin.length > 0 && validatePin(newPin)
                ? t('settings.pinLengthReady', {
                    count: newPin.length,
                    defaultValue: `${newPin.length}-digit PIN ready`,
                  })
                : t('settings.pinHelperRange', 'Numeric only, 4 to 6 digits')
            }
            error={
              newPin.length > 0 && !validatePin(newPin)
                ? t('settings.pinInvalidFormat', {
                    min: PIN_MIN_LENGTH,
                    max: PIN_MAX_LENGTH,
                    defaultValue: `PIN must be ${PIN_MIN_LENGTH} to ${PIN_MAX_LENGTH} numeric digits`,
                  })
                : undefined
            }
            placeholder="••••"
            required
          />

          <Input
            type="password"
            label={t('settings.confirmPinLabel', 'Confirm PIN')}
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={PIN_MAX_LENGTH}
            value={confirmPin}
            onChange={(e) => setConfirmPin(e.target.value)}
            error={
              confirmPin.length > 0 && confirmPin !== newPin
                ? t('settings.pinMismatch', 'PINs do not match')
                : undefined
            }
            placeholder="••••"
            required
          />

          <div className="flex justify-end gap-3 pt-3 border-t border-border">
            <Button type="button" variant="outline" onClick={() => setIsPinModalOpen(false)} className="min-h-[44px] sm:min-h-[36px]">
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button type="submit" variant="primary" className="min-h-[44px] sm:min-h-[36px]">
              {t('settings.savePin', 'Save PIN')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Verify Current PIN Modal */}
      <Modal
        isOpen={Boolean(pinChallenge)}
        onClose={() => setPinChallenge(null)}
        title={t('settings.verifyCurrentPin', 'Verify Current PIN')}
        size="sm"
      >
        <form onSubmit={(e) => void handleSubmitPinChallenge(e)} className="space-y-4">
          <p className="text-xs text-text-muted">
            {pinChallenge?.mode === 'remove'
              ? t('settings.enterPinToRemove', 'Enter your current PIN to remove the lock.')
              : t('settings.enterPinToAutoLock', 'Enter your current PIN to update auto-lock timeout.')}
          </p>
          {challengeError && (
            <div className="p-2.5 bg-danger/10 border border-danger/20 rounded-xl text-xs text-danger">
              {challengeError}
            </div>
          )}
          <Input
            type="password"
            inputMode="numeric"
            maxLength={6}
            label={t('settings.currentPinLabel', 'Current PIN')}
            value={challengePin}
            onChange={(e) => setChallengePin(e.target.value)}
            placeholder="••••"
            required
          />
          <div className="flex justify-end gap-2 pt-2 border-t border-border">
            <Button type="button" variant="outline" onClick={() => setPinChallenge(null)} className="min-h-[44px] sm:min-h-[36px]">
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button type="submit" variant="primary" className="min-h-[44px] sm:min-h-[36px]">
              {t('common.confirm', 'Confirm')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Encrypted Backup Passphrase Modal */}
      <Modal
        isOpen={isEncModalOpen}
        onClose={() => setIsEncModalOpen(false)}
        title={t('settings.encryptedBackupTitle', 'Create Encrypted Backup')}
      >
        <form onSubmit={(e) => void handleEncryptedExport(e)} className="space-y-4">
          <p className="text-xs text-text-muted leading-relaxed">
            {t(
              'settings.encryptedBackupDesc',
              'Your backup is encrypted locally with AES-256-GCM using a key derived from your passphrase (PBKDF2 600,000 iterations). Do not lose this passphrase — it cannot be recovered.',
            )}
          </p>

          {encError && (
            <div role="alert" className="p-3 bg-danger/10 border border-danger/20 rounded-xl text-xs text-danger font-medium">
              {encError}
            </div>
          )}

          <Input
            type="password"
            label={t('settings.backupPassphrase', 'Backup Passphrase (min 12 chars)')}
            value={encPassphrase}
            onChange={(e) => setEncPassphrase(e.target.value)}
            helperText={
              encPassphrase.length > 0 && validateBackupPassphrase(encPassphrase).isValid
                ? t(`auth.strength.${validateBackupPassphrase(encPassphrase).strength}`, {
                    defaultValue: `Strength: ${validateBackupPassphrase(encPassphrase).strength}`,
                  })
                : t('settings.passphraseMinHint', 'Use at least 12 characters with mixed letters and digits')
            }
            error={
              encPassphrase.length > 0 && !validateBackupPassphrase(encPassphrase).isValid
                ? t('settings.passphraseMinLength', {
                    min: BACKUP_PASSPHRASE_MIN_LENGTH,
                    defaultValue: `Passphrase must be at least ${BACKUP_PASSPHRASE_MIN_LENGTH} characters.`,
                  })
                : undefined
            }
            minLength={BACKUP_PASSPHRASE_MIN_LENGTH}
            required
          />

          <Input
            type="password"
            label={t('settings.confirmPassphrase', 'Confirm Passphrase')}
            value={encConfirmPassphrase}
            onChange={(e) => setEncConfirmPassphrase(e.target.value)}
            error={
              encConfirmPassphrase.length > 0 && encConfirmPassphrase !== encPassphrase
                ? t('settings.passphraseMismatch', 'Passphrases do not match.')
                : undefined
            }
            minLength={BACKUP_PASSPHRASE_MIN_LENGTH}
            required
          />

          <div className="flex justify-end gap-3 pt-3 border-t border-border">
            <Button type="button" variant="outline" onClick={() => setIsEncModalOpen(false)} className="min-h-[44px] sm:min-h-[36px]">
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button type="submit" variant="primary" isLoading={isEncExporting} className="min-h-[44px] sm:min-h-[36px]">
              {t('settings.downloadEncrypted', 'Encrypt & Download')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Permanent Account Deletion Modal */}
      <Modal
        isOpen={isDeleteModalOpen}
        onClose={() => setIsDeleteModalOpen(false)}
        title={t('settings.deleteAccount', 'Delete Account')}
        size="md"
      >
        <form onSubmit={(e) => void handleConfirmDeleteAccount(e)} className="space-y-4">
          <div
            role="alert"
            className="p-3 bg-danger/10 border border-danger/25 rounded-xl flex items-start gap-2.5 text-danger text-xs leading-relaxed font-medium"
          >
            <AlertTriangle size={16} className="shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              {t(
                'settings.deleteAccountPermanentWarning',
                'This permanently deletes your account and erases all cloud and local financial data (accounts, transactions, categories, budgets, loans, and profile). This cannot be undone.',
              )}
            </span>
          </div>

          <div className="p-3.5 rounded-xl border border-border bg-surface space-y-2.5">
            <div className="text-xs text-text-muted leading-relaxed">
              {t(
                'settings.downloadMyDataDesc',
                'Download a complete JSON export of your accounts, transactions, categories, budgets, loans, settings, and profile before deleting.',
              )}
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              isLoading={isDownloadingDeleteExport}
              onClick={() => void handleDownloadDataBeforeDelete()}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-[36px]"
            >
              <Download size={14} className="mr-1.5" aria-hidden="true" />
              {t('settings.downloadMyData', 'Download My Data')}
            </Button>
            {hasDownloadedBeforeDelete && (
              <div className="flex items-center gap-1.5 text-xs text-success font-medium">
                <CheckCircle2 size={14} className="shrink-0" aria-hidden="true" />
                <span>
                  {t(
                    'settings.deleteDataDownloadedReady',
                    'Data export downloaded. You can proceed with permanent deletion below.',
                  )}
                </span>
              </div>
            )}
          </div>

          {!hasDownloadedBeforeDelete && (
            <label
              htmlFor="delete-skip-export"
              className="flex items-start gap-2.5 text-xs text-text cursor-pointer select-none"
            >
              <input
                id="delete-skip-export"
                type="checkbox"
                checked={skipDeleteExportConfirm}
                onChange={(e) => setSkipDeleteExportConfirm(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded border-border text-danger focus:ring-danger"
              />
              <span>
                {t(
                  'settings.skipDeleteDownloadConfirm',
                  'Skip downloading my data and permanently erase all cloud and local data without a backup.',
                )}
              </span>
            </label>
          )}

          <Input
            label={t('settings.typeDeleteLabel', 'Type DELETE')}
            value={deleteConfirmText}
            onChange={(e) => setDeleteConfirmText(e.target.value)}
            placeholder="DELETE"
            required
          />
          {hasEmailPassword && (
            <Input
              type="password"
              label={t('auth.currentPassword', 'Current Password')}
              value={deletePassword}
              onChange={(e) => setDeletePassword(e.target.value)}
              placeholder="••••••••"
              helperText={t(
                'settings.deletePasswordReauthHint',
                'Required if you signed in more than 15 minutes ago',
              )}
              autoComplete="current-password"
            />
          )}
          <div className="flex justify-end gap-2 pt-2 border-t border-border">
            <Button type="button" variant="outline" onClick={() => setIsDeleteModalOpen(false)} className="min-h-[44px] sm:min-h-[36px]">
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button
              type="submit"
              variant="danger"
              isLoading={isDeleting}
              disabled={
                deleteConfirmText.trim().toUpperCase() !== 'DELETE' ||
                (!hasDownloadedBeforeDelete && !skipDeleteExportConfirm)
              }
              className="min-h-[44px] sm:min-h-[36px]"
            >
              {t('settings.deleteAccount', 'Delete Account')}
            </Button>
          </div>
        </form>
      </Modal>

      <DecryptBackupModal
        isOpen={backupRestore.isDecryptModalOpen}
        onClose={backupRestore.closeDecryptModal}
        onSubmit={(e) => void backupRestore.submitDecryptAndRestore(e)}
        passphrase={backupRestore.encPassphrase}
        setPassphrase={backupRestore.setEncPassphrase}
        error={backupRestore.encError}
        isDecrypting={backupRestore.isDecrypting}
      />
    </Page>
  )
}
