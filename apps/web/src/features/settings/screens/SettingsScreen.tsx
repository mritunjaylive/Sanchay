import React, { useEffect, useState, lazy, Suspense } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useLiveQuery } from 'dexie-react-hooks'
import { useAuthStore } from '../../auth/stores/authStore'
import { extractUserFullName } from '../../auth/lib/userDisplayName'
import { useSettingsStore } from '../stores/settingsStore'
import { useSyncStore } from '../../sync/stores/syncStore'
import { syncEngine } from '../../sync/services/syncEngine'
import { profileRepo } from '../../../db/repositories/profileRepo'
import { transactionRepo } from '../../../db/repositories/transactionRepo'
import { db } from '../../../db/db'
import {
  Page,
  PageHeader,
  Card,
  Button,
  Input,
  Badge,
  Avatar,
  Modal,
  Logo,
  BrandName,
  confirmDialog,
  toast,
} from '../../../ui'
import { useSyncedAvatar } from '../../auth/hooks/useSyncedAvatar'
import { ensureLocaleChunks } from '../../../i18n/i18n'

const EditProfileModal = lazy(() =>
  import('../../auth/components/EditProfileModal').then((m) => ({ default: m.EditProfileModal })),
)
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
import { ChangePasswordModal } from '../../auth/components/ChangePasswordModal'
import { SyncDiagnosticsModal } from '../../sync/components/SyncDiagnosticsModal'
import { DuplicateScannerModal } from '../../transactions/components/DuplicateScannerModal'
import { CategorizationRulesModal } from '../components/CategorizationRulesModal'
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
import { BasicSettings } from '../components/BasicSettings'
import { AdvancedSettings } from '../components/AdvancedSettings'
import { SecuritySettings } from '../components/SecuritySettings'
import { DataBackupSettings } from '../components/DataBackupSettings'
import { DecryptBackupModal } from '../components/DecryptBackupModal'
import { useBackupRestore } from '../hooks/useBackupRestore'
import {
  BACKUP_PASSPHRASE_MIN_LENGTH,
  PIN_MAX_LENGTH,
  PIN_MIN_LENGTH,
  validateBackupPassphrase,
  validatePin,
} from '../../auth/lib/passwordPolicy'
import {
  Palette,
  Sliders,
  Shield,
  Database,
  Info,
  Search,
  X,
  AlertTriangle,
  Download,
  CheckCircle2,
  ExternalLink,
  Pencil,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react'

type SettingsTab = 'basic' | 'advanced' | 'security' | 'data' | 'about'

const VALID_SETTINGS_TABS = new Set<SettingsTab>(['basic', 'advanced', 'security', 'data', 'about'])

export default function SettingsScreen() {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const requestedTab = searchParams.get('tab')
  const requestedPanel = searchParams.get('panel')
  const deletedTxCount = useLiveQuery(() => transactionRepo.countDeleted(), [], 0)
  const user = useAuthStore((s) => s.session?.user)
  const profile = useAuthStore((s) => s.profile)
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

  const [activeTab, setActiveTab] = useState<SettingsTab>(() =>
    requestedTab && VALID_SETTINGS_TABS.has(requestedTab as SettingsTab)
      ? (requestedTab as SettingsTab)
      : 'basic',
  )

  useEffect(() => {
    if (requestedTab === 'help') {
      navigate('/help?tab=support', { replace: true })
    } else if (requestedTab && VALID_SETTINGS_TABS.has(requestedTab as SettingsTab)) {
      setActiveTab(requestedTab as SettingsTab)
    } else if (!requestedTab) {
      setActiveTab('basic')
    }
  }, [requestedTab, navigate])
  const [searchQuery, setSearchQuery] = useState('')
  const [isEditProfileOpen, setIsEditProfileOpen] = useState(false)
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

  const displayName =
    profile?.displayName?.trim() ||
    extractUserFullName(user) ||
    user?.email?.split('@')[0] ||
    'User'

  const avatarUrl = useSyncedAvatar()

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
          if (perm.display === 'denied') {
            setNativeNotificationDenied(true)
          }
        })
        .catch(() => {})
    } else {
      void isPlatformBiometricAvailable().then(setIsBiometricSupported)
    }
  }, [])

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
        if (!res.success && res.error) {
          toast.error(res.error)
        }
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

  // Base Currency Change Migration State
  const [pendingCurrency, setPendingCurrency] = useState<string | null>(null)
  const [shouldConvertBudgets, setShouldConvertBudgets] = useState(true)
  const [isConvertingCurrency, setIsConvertingCurrency] = useState(false)
  const [conversionProgress, setConversionProgress] = useState<{ processed: number; total: number } | null>(null)

  const handleConfirmCurrencyChange = async () => {
    if (!pendingCurrency) return
    setIsConvertingCurrency(true)
    setConversionProgress({ processed: 0, total: 1 })

    try {
      const oldCurrency = baseCurrency
      const newCurrency = pendingCurrency

      await fxService.migrateBaseCurrency({
        fromCurrency: oldCurrency,
        toCurrency: newCurrency,
        convertBudgets: shouldConvertBudgets,
        userId: user?.id,
        applyBaseCurrency: setBaseCurrency,
        onProgress: (processed, total) => {
          setConversionProgress({ processed, total })
        },
      })

      setPendingCurrency(null)
    } catch (err) {
      console.error('Failed to change base currency:', err)
      toast.error('Failed to change base currency. Please try again.')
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
    if (user) {
      void profileRepo.update(user.id, { locale: newLocale })
    }
  }

  const handleMonthStartChange = async (dayStr: string) => {
    setMonthStartDay(dayStr)
    const day = parseInt(dayStr, 10) || 1
    if (user) {
      await profileRepo.update(user.id, { monthStartDay: day })
    }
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
        message: `${result.pending} change(s) have not synced yet. Signing out now will permanently discard them. Sign out anyway?`,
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
        message: `${result.pending} change(s) have not synced yet. Signing out now will permanently discard them. Sign out anyway?`,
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
      const jsonStr = JSON.stringify(exportPayload, null, 2)
      const blob = new Blob([jsonStr], { type: 'application/json' })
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

  const navItems = [
    { id: 'basic' as const, label: t('settings.basicTab', 'Basic'), icon: Palette },
    { id: 'advanced' as const, label: t('settings.advancedTab', 'Advanced'), icon: Sliders },
    {
      id: 'security' as const,
      label: t('settings.privacy', 'Security'),
      shortLabel: t('settings.privacyShort', 'Privacy'),
      icon: Shield,
    },
    { id: 'data' as const, label: t('settings.syncAndData', 'Data & Sync'), icon: Database },
    { id: 'about' as const, label: t('settings.about', 'About'), icon: Info },
  ]

  const isSearching = searchQuery.trim().length > 0
  const appVersion = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.1.0'
  const showAboutSearch =
    !isSearching ||
    'about version developer sanchay contact support help faq guide github email'.includes(searchQuery.trim().toLowerCase())

  return (
    <Page width="default" className="space-y-5 pb-12">
      <PageHeader
        title={t('settings.title', 'Settings')}
        subtitle={t('settings.subtitle', 'Manage preferences, accent color, currency, security, and data')}
      />

      {/* Compact single-row profile bar */}
      <Card data-testid="settings-profile-card" className="p-3 sm:p-3.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Avatar
            src={avatarUrl}
            name={displayName}
            size="md"
            className="ring-1 ring-border shrink-0"
          />
          <div className="min-w-0">
            <span className="text-sm font-bold text-text block truncate">{displayName}</span>
            <span className="text-xs text-text-muted block truncate">
              {user?.email || t('auth.offlineMode', 'Offline Account')} · {baseCurrency}
            </span>
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          leftIcon={<Pencil size={13} />}
          onClick={() => setIsEditProfileOpen(true)}
          className="min-h-[44px] sm:min-h-[36px] shrink-0 text-xs whitespace-nowrap"
        >
          {t('settings.editProfile', 'Edit Profile')}
        </Button>
      </Card>

      {/* Settings Quick Search Bar */}
      <div className="relative max-w-md">
        <Search
          size={15}
          className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none"
        />
        <input
          type="search"
          aria-label={t('settings.searchPlaceholder', 'Search settings...')}
          placeholder={t('settings.searchPlaceholder', 'Search settings...')}
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="w-full h-10 pl-9 pr-8 rounded-xl border border-border bg-surface-elevated text-sm text-text placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-primary/40"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            aria-label={t('common.clear', 'Clear search')}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-text-muted hover:text-text"
          >
            <X size={14} />
          </button>
        )}
      </div>

      {/* Grouped Tabs (hidden while actively filtering across all settings) */}
      {!isSearching && (
        <SettingsTabsBar
          navItems={navItems}
          activeTab={activeTab}
          onSelectTab={(id) => {
            setActiveTab(id)
            navigate(id === 'basic' ? '/settings' : `/settings?tab=${id}`, { replace: true })
          }}
        />
      )}

      {/* Active Section Content (or Cross-Group Search Results) */}
      <div className="space-y-5 stagger-in">
        {(isSearching || activeTab === 'basic') && (
          <BasicSettings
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
            glassEnabled={glassEnabled}
            setGlassEnabled={setGlassEnabled}
            glassTransparency={glassTransparency}
            setGlassTransparency={setGlassTransparency}
            glassBlur={glassBlur}
            setGlassBlur={setGlassBlur}
            glassBackdrop={glassBackdrop}
            setGlassBackdrop={setGlassBackdrop}
            resetGlass={resetGlass}
            query={searchQuery}
          />
        )}

        {(isSearching || activeTab === 'advanced') && (
          <AdvancedSettings
            monthStartDay={monthStartDay}
            onMonthStartChange={(d) => void handleMonthStartChange(d)}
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
            animationsEnabled={animationsEnabled}
            setAnimationsEnabled={setAnimationsEnabled}
            useMarketValueInNetWorth={useMarketValueInNetWorth}
            setUseMarketValueInNetWorth={setUseMarketValueInNetWorth}
            onOpenDiagnostics={() => setIsDiagnosticsOpen(true)}
            onOpenRulesModal={() => setIsRulesModalOpen(true)}
            query={searchQuery}
          />
        )}

        {(isSearching || activeTab === 'security') && (
          <SecuritySettings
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
            isDeleting={isDeleting}
            hasEmailPassword={hasEmailPassword}
            onOpenPasswordModal={() => setIsPasswordModalOpen(true)}
            onSignOut={() => void handleSignOutClick()}
            onSignOutAll={() => void handleSignOutAllClick()}
            onDeleteAccount={() => {
              setDeleteConfirmText('')
              setDeletePassword('')
              setHasDownloadedBeforeDelete(false)
              setSkipDeleteExportConfirm(false)
              setIsDeleteModalOpen(true)
            }}
            query={searchQuery}
          />
        )}

        {(isSearching || activeTab === 'data') &&
          !isSearching &&
          (requestedPanel === 'import' || requestedPanel === 'export') && (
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
          )}

        {(isSearching || (activeTab === 'data' && requestedPanel !== 'import' && requestedPanel !== 'export')) && (
          <DataBackupSettings
            syncStatus={syncStatus}
            lastSyncAt={lastSyncAt}
            pendingCount={pendingCount}
            onManualSync={() => syncEngine.triggerSync(true)}
            onOpenEncModal={() => {
              setEncError(null)
              setEncPassphrase('')
              setEncConfirmPassphrase('')
              setIsEncModalOpen(true)
            }}
            isExporting={isExporting}
            onFullExport={() => void handleFullExport()}
            onRestoreBackupFile={(file) => void backupRestore.handleBackupFile(file)}
            lastBackupAt={lastBackupAt}
            backupReminderDays={backupReminderDays}
            setBackupReminderDays={setBackupReminderDays}
            reconcileReminderDays={reconcileReminderDays}
            setReconcileReminderDays={setReconcileReminderDays}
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
            syncReceiptPhotos={syncReceiptPhotos}
            onToggleSyncReceiptPhotos={(enabled) => {
              setSyncReceiptPhotos(enabled)
              if (enabled) syncEngine.triggerSync(true)
            }}
            onOpenDuplicateScanner={() => setIsDuplicateScannerOpen(true)}
            deletedTxCount={deletedTxCount ?? 0}
            query={searchQuery}
          />
        )}

        {(isSearching ? showAboutSearch : activeTab === 'about') && (
          <Card className="p-4 sm:p-6 space-y-2 sm:space-y-5 rounded-2xl">
            <div className="flex items-center gap-2 pb-3 border-b border-border/60">
              <Info size={17} className="text-primary" />
              <h2 className="text-sm sm:text-base font-bold text-text">{t('settings.about', 'About')}</h2>
            </div>

            <div className="flex flex-col items-center justify-center py-4 text-center space-y-2.5">
              <Logo size={44} className="rounded-xl" />
              <BrandName className="text-2xl text-text" />
              <p className="text-xs text-text-muted max-w-sm">
                {t(
                  'settings.aboutTagline',
                  'Offline-first personal finance with local on-device storage and optional cloud sync.',
                )}
              </p>
              <Badge variant="neutral" size="sm" className="font-mono text-xs">
                Version {appVersion}
              </Badge>
            </div>

            <div className="py-3 border-t border-border/50 sm:p-4 sm:rounded-lg sm:bg-surface sm:border sm:border-border text-xs space-y-1.5">
              <p className="font-semibold text-text">Project Contact</p>
              <p className="text-text-muted">Support, feedback, and inquiries for Sanchay:</p>
              <a
                href="mailto:sanchay@mritunjaylive.in"
                className="inline-block font-medium text-primary hover:underline"
              >
                sanchay@mritunjaylive.in
              </a>
            </div>

            <div className="py-3 border-t border-border/50 sm:p-4 sm:rounded-lg sm:bg-surface sm:border sm:border-border text-xs space-y-1">
              <p className="font-semibold text-text">Developer Information</p>
              <p className="text-text-muted">Mritunjay Pandey</p>
              <p className="text-text-muted">GitHub: @mritunjaylive</p>
              <p className="text-text-muted">Website: mritunjaylive.in</p>
              <p className="text-text-muted">Email: mritunjay@mritunjaylive.in</p>
            </div>

            <div className="pt-3 border-t border-border/50 sm:p-4 sm:rounded-lg sm:bg-surface sm:border sm:border-border flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-text">
                  {t('settings.helpGuideTitle', 'Help & Guide')}
                </p>
                <p className="text-xs text-text-muted">
                  {t('settings.helpGuideDesc', 'FAQs, privacy policy, and support tickets')}
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                rightIcon={<ExternalLink size={13} aria-hidden="true" />}
                onClick={() => navigate('/help')}
                className="h-8 text-xs shrink-0"
              >
                {t('common.open', 'Open')}
              </Button>
            </div>
          </Card>
        )}
      </div>

      {/* Modals */}
      {isEditProfileOpen && (
        <Suspense
          fallback={
            <div
              role="status"
              aria-live="polite"
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/40"
            >
              <div className="rounded-xl bg-surface-elevated border border-border px-4 py-3 text-xs font-medium text-text shadow-xl">
                {t('common.loading', 'Loading…')}
              </div>
            </div>
          }
        >
          <EditProfileModal
            isOpen={isEditProfileOpen}
            onClose={() => setIsEditProfileOpen(false)}
          />
        </Suspense>
      )}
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
        title={`Change Base Currency to ${pendingCurrency}?`}
      >
        <div className="space-y-4">
          <div className="p-3 bg-warning/10 border border-warning/30 rounded-xl flex items-start gap-2.5 text-warning text-xs leading-relaxed">
            <AlertTriangle size={18} className="shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Important Information:</p>
              <p className="mt-1">
                Changing your base currency will recompute the base reporting amounts for all existing
                transactions using historical exchange rates. Reports and net worth charts will now display in{' '}
                <strong className="text-text">{pendingCurrency}</strong>.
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
              Convert existing budget amounts using current exchange rate
            </label>
          </div>

          {isConvertingCurrency && conversionProgress && (
            <div className="space-y-1.5 pt-2">
              <div className="flex justify-between text-xs text-text-muted">
                <span>Updating transactions...</span>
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
            >
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button
              type="button"
              variant="primary"
              isLoading={isConvertingCurrency}
              onClick={() => void handleConfirmCurrencyChange()}
            >
              Confirm Currency Change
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
            <div
              role="alert"
              className="p-3 bg-danger/10 border border-danger/20 rounded-xl text-xs text-danger font-medium"
            >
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
            <Button type="button" variant="outline" onClick={() => setIsPinModalOpen(false)}>
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button type="submit" variant="primary">
              {t('settings.savePin', 'Save PIN')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Verify Current PIN Modal (replaces window.prompt/alert) */}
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
            <Button type="button" variant="outline" onClick={() => setPinChallenge(null)}>
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button type="submit" variant="primary">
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
            <div
              role="alert"
              className="p-3 bg-danger/10 border border-danger/20 rounded-xl text-xs text-danger font-medium"
            >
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
            <Button type="button" variant="outline" onClick={() => setIsEncModalOpen(false)}>
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button type="submit" variant="primary" isLoading={isEncExporting}>
              {t('settings.downloadEncrypted', 'Encrypt & Download')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Permanent Account Deletion Confirmation Modal */}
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
            <AlertTriangle size={16} className="shrink-0 mt-0.5" />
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
              className="w-full sm:w-auto"
            >
              <Download size={14} className="mr-1.5" />
              {t('settings.downloadMyData', 'Download My Data')}
            </Button>
            {hasDownloadedBeforeDelete && (
              <div className="flex items-center gap-1.5 text-xs text-success font-medium">
                <CheckCircle2 size={14} className="shrink-0" />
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
            <Button type="button" variant="outline" onClick={() => setIsDeleteModalOpen(false)}>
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

interface SettingsTabsBarProps {
  navItems: Array<{
    id: SettingsTab
    label: string
    shortLabel?: string
    icon: React.ComponentType<{ size?: string | number }>
  }>
  activeTab: SettingsTab
  onSelectTab: (tab: SettingsTab) => void
}

function SettingsTabsBar({ navItems, activeTab, onSelectTab }: SettingsTabsBarProps) {
  const { t } = useTranslation()
  const scrollRef = React.useRef<HTMLDivElement>(null)
  const activeTabRef = React.useRef<HTMLButtonElement>(null)
  const [canScrollLeft, setCanScrollLeft] = useState(false)
  const [canScrollRight, setCanScrollRight] = useState(false)
  const [isFinePointer, setIsFinePointer] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
    return window.matchMedia('(pointer: fine)').matches
  })

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia('(pointer: fine)')
    const onChange = (e: MediaQueryListEvent) => setIsFinePointer(e.matches)
    setIsFinePointer(mq.matches)
    mq.addEventListener?.('change', onChange)
    return () => mq.removeEventListener?.('change', onChange)
  }, [])

  const updateScrollState = React.useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    setCanScrollLeft(el.scrollLeft > 4)
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4)
  }, [])

  // Keep the active tab scrolled into view on mount and whenever activeTab changes
  useEffect(() => {
    const tab = activeTabRef.current
    if (tab && typeof tab.scrollIntoView === 'function') {
      tab.scrollIntoView({ behavior: 'auto', inline: 'center', block: 'nearest' })
    }
    const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(updateScrollState) : 0
    updateScrollState()
    return () => {
      if (raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf)
    }
  }, [activeTab, navItems, updateScrollState])

  useEffect(() => {
    const el = scrollRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    updateScrollState()
    const ro = new ResizeObserver(updateScrollState)
    ro.observe(el)
    return () => ro.disconnect()
  }, [updateScrollState])

  const scrollByAmount = (delta: number) => {
    scrollRef.current?.scrollBy({ left: delta, behavior: 'smooth' })
  }

  // True transparent edge fade mask only where more tabs exist off-screen (48px smooth fade so peeking tab is obvious)
  const maskImage = (() => {
    if (canScrollLeft && canScrollRight) {
      return 'linear-gradient(to right, transparent 0px, rgba(0,0,0,0.35) 20px, black 48px, black calc(100% - 48px), rgba(0,0,0,0.35) calc(100% - 20px), transparent 100%)'
    }
    if (canScrollLeft) {
      return 'linear-gradient(to right, transparent 0px, rgba(0,0,0,0.35) 20px, black 48px, black 100%)'
    }
    if (canScrollRight) {
      return 'linear-gradient(to right, black 0px, black calc(100% - 48px), rgba(0,0,0,0.35) calc(100% - 20px), transparent 100%)'
    }
    return undefined
  })()

  return (
    <div className="relative flex items-center border-b border-border">
      {isFinePointer && canScrollLeft && (
        <button
          type="button"
          onClick={() => scrollByAmount(-160)}
          aria-label={t('settings.scrollTabsLeft', 'Scroll tabs left')}
          data-testid="settings-tabs-arrow-left"
          className="shrink-0 mr-1 h-8 w-8 inline-flex items-center justify-center rounded-lg text-text-muted hover:text-text hover:bg-surface-overlay transition-colors"
        >
          <ChevronLeft size={16} aria-hidden="true" />
        </button>
      )}

      <div className="relative flex-1 min-w-0">
        <div
          ref={scrollRef}
          onScroll={updateScrollState}
          style={maskImage ? { maskImage, WebkitMaskImage: maskImage } : undefined}
          className="overflow-x-auto no-scrollbar -mb-px"
        >
          <div className="inline-flex items-center gap-0.5 sm:gap-1 min-w-full sm:min-w-0">
            {navItems.map((item) => {
              const Icon = item.icon
              const isActive = activeTab === item.id
              return (
                <button
                  key={item.id}
                  ref={isActive ? activeTabRef : undefined}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  className={`relative px-2.5 sm:px-3.5 py-2.5 min-h-[44px] sm:min-h-0 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors border-b-2 ${
                    isActive
                      ? 'border-primary text-primary'
                      : 'border-transparent text-text-muted hover:text-text'
                  }`}
                >
                  <Icon size={14} />
                  {item.shortLabel ? (
                    <>
                      <span className="sm:hidden">{item.shortLabel}</span>
                      <span className="hidden sm:inline">{item.label}</span>
                    </>
                  ) : (
                    <span>{item.label}</span>
                  )}
                </button>
              )
            })}
          </div>
        </div>
        {!isFinePointer && canScrollLeft && (
          <div
            aria-hidden="true"
            data-testid="settings-tabs-scroll-hint-left"
            className="pointer-events-none absolute inset-y-0 left-0 w-10"
          />
        )}
        {!isFinePointer && canScrollRight && (
          <div
            aria-hidden="true"
            data-testid="settings-tabs-scroll-hint"
            className="pointer-events-none absolute inset-y-0 right-0 w-10"
          />
        )}
      </div>

      {isFinePointer && canScrollRight && (
        <button
          type="button"
          onClick={() => scrollByAmount(160)}
          aria-label={t('settings.scrollTabsRight', 'Scroll tabs right')}
          data-testid="settings-tabs-arrow-right"
          className="shrink-0 ml-1 h-8 w-8 inline-flex items-center justify-center rounded-lg text-text-muted hover:text-text hover:bg-surface-overlay transition-colors"
        >
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      )}
    </div>
  )
}
