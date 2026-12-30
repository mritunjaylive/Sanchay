import React from 'react'
import { useTranslation } from 'react-i18next'
import { Clock, Eye, EyeOff, Fingerprint, Lock, LogOut } from 'lucide-react'
import { Button, Card, Select } from '../../../ui'
import { AUTO_LOCK_OPTIONS } from '../../auth/stores/appLockStore'
import { SettingsRow } from '../components/SettingsRow'

export interface PrivacySecuritySectionProps {
  visibleRowIds: Set<string>
  isOnline: boolean
  hideBalances: boolean
  setHideBalances: (hide: boolean) => void
  hasPin: boolean
  onOpenPinModal: () => void
  onRemovePin: () => void
  autoLockMinutes: number
  onAutoLockChange: (valueStr: string) => void
  isBiometricSupported: boolean
  hasBiometric: boolean
  biometricBusy: boolean
  onToggleBiometric: () => void
  onSignOutAll: () => void
}

export function PrivacySecuritySection({
  visibleRowIds,
  isOnline,
  hideBalances,
  setHideBalances,
  hasPin,
  onOpenPinModal,
  onRemovePin,
  autoLockMinutes,
  onAutoLockChange,
  isBiometricSupported,
  hasBiometric,
  biometricBusy,
  onToggleBiometric,
  onSignOutAll,
}: PrivacySecuritySectionProps) {
  const { t } = useTranslation()

  const showHide = visibleRowIds.has('sec-hide-balances')
  const showPin = visibleRowIds.has('sec-pin-lock')
  const showAutoLock = hasPin && visibleRowIds.has('sec-auto-lock')
  const showBiometric = hasPin && isBiometricSupported && visibleRowIds.has('sec-biometric')
  const showSignOutAll = visibleRowIds.has('sec-sign-out-all')

  if (!showHide && !showPin && !showAutoLock && !showBiometric && !showSignOutAll) {
    return null
  }

  return (
    <Card className="rounded-2xl divide-y divide-border/60 overflow-hidden">
      <div className="px-4 py-3.5 border-b border-border/60">
        <h2 className="text-sm sm:text-base font-bold text-text">
          {t('settings.privacy', 'Privacy & Security')}
        </h2>
        <p className="text-xs text-text-muted mt-0.5">
          {t('settings.sectionPrivacyDesc', 'App lock, biometrics, hidden amounts, and sessions')}
        </p>
      </div>

      {showHide && (
        <SettingsRow
          icon={hideBalances ? <EyeOff size={16} /> : <Eye size={16} />}
          label={t('settings.hideBalances', 'Hide Account Balances')}
          info={t(
            'settings.hideBalancesDesc',
            'Mask balances on screens with dots (••••••) for privacy in public',
          )}
          action={
            <Button
              type="button"
              variant={hideBalances ? 'primary' : 'outline'}
              size="sm"
              role="switch"
              aria-checked={hideBalances}
              aria-label={t('settings.hideBalances', 'Hide Account Balances')}
              onClick={() => setHideBalances(!hideBalances)}
              className="min-h-[44px] sm:min-h-[36px] px-3"
            >
              {hideBalances ? <EyeOff size={15} /> : <Eye size={15} />}
            </Button>
          }
        />
      )}

      {showPin && (
        <SettingsRow
          icon={<Lock size={16} />}
          label={t('settings.pinLock', 'PIN App Lock')}
          value={
            hasPin
              ? t('settings.pinLockActive', 'PIN protection active • Locks when app is minimized or hidden.')
              : t('settings.pinLockInactive', 'Require a 4 to 6-digit PIN to open the app.')
          }
          warning={t(
            'settings.pinPrivacyScreenNote',
            'Privacy screen for shared devices — local financial data remains unencrypted on-device.',
          )}
          action={
            hasPin ? (
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onOpenPinModal}
                  className="min-h-[44px] sm:min-h-[34px] text-xs"
                >
                  {t('settings.changePin', 'Change PIN')}
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  onClick={onRemovePin}
                  className="min-h-[44px] sm:min-h-[34px] text-xs"
                >
                  {t('settings.removePin', 'Remove PIN')}
                </Button>
              </div>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                leftIcon={<Lock size={14} />}
                onClick={onOpenPinModal}
                className="min-h-[44px] sm:min-h-[34px] text-xs"
              >
                {t('settings.setPin', 'Set PIN')}
              </Button>
            )
          }
        />
      )}

      {showAutoLock && (
        <SettingsRow
          icon={<Clock size={16} />}
          label={t('settings.autoLockTimeout', 'Auto-Lock Grace Period')}
          info={t('settings.autoLockDesc', 'How soon Sanchay locks after leaving the app.')}
          stackActionOnMobile
          action={
            <div className="w-full sm:w-52">
              <Select
                aria-label={t('settings.autoLockTimeout', 'Auto-Lock Grace Period')}
                value={String(autoLockMinutes)}
                onChange={(e) => onAutoLockChange(e.target.value)}
                options={AUTO_LOCK_OPTIONS.map((opt) => ({
                  value: String(opt.value),
                  label: t(opt.labelKey, opt.defaultLabel),
                }))}
              />
            </div>
          }
        />
      )}

      {showBiometric && (
        <SettingsRow
          icon={<Fingerprint size={16} />}
          label={t('settings.biometricLock', 'Biometric Unlock')}
          value={
            hasBiometric
              ? t('settings.biometricActive', 'Face ID / Fingerprint enabled alongside PIN fallback.')
              : t('settings.biometricInactive', 'Use device biometrics to unlock Sanchay faster.')
          }
          action={
            <Button
              type="button"
              variant={hasBiometric ? 'danger' : 'outline'}
              size="sm"
              isLoading={biometricBusy}
              leftIcon={<Fingerprint size={14} />}
              onClick={onToggleBiometric}
              className="min-h-[44px] sm:min-h-[34px] text-xs"
            >
              {hasBiometric
                ? t('settings.disableBiometric', 'Disable')
                : t('settings.enableBiometric', 'Enable')}
            </Button>
          }
        />
      )}

      {showSignOutAll && (
        <SettingsRow
          testId="sec-sign-out-all-row"
          danger
          icon={<LogOut size={16} />}
          label={t('settings.signOutAll', 'Sign Out Everywhere')}
          value={t('settings.signOutAllConfirm', 'Sign out from all active devices and sessions?')}
          needsInternet={!isOnline}
          stackActionOnMobile
          action={
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!isOnline}
              onClick={onSignOutAll}
              data-testid="sign-out-all-btn"
              className="w-full sm:w-auto min-h-[44px] sm:min-h-[36px] text-xs text-danger border-danger/30 hover:bg-danger/10 whitespace-nowrap"
            >
              {t('settings.signOutAll', 'Sign Out Everywhere')}
            </Button>
          }
        />
      )}
    </Card>
  )
}
