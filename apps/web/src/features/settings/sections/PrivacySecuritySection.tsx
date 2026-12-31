import React from 'react'
import { useTranslation } from 'react-i18next'
import { Clock, Eye, EyeOff, Fingerprint, Lock, LogOut } from 'lucide-react'
import { Button, Card } from '../../../ui'
import { AUTO_LOCK_OPTIONS } from '../../auth/stores/appLockStore'
import {
  SettingsOptionList,
  SettingsRow,
  SettingsSubPageHeader,
  SettingsValueChevron,
} from '../components/SettingsRow'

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
  activeSub?: string | null
  onOpenSub?: (sub: string) => void
  onBackSub?: () => void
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
  activeSub = null,
  onOpenSub,
  onBackSub,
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

  if (activeSub === 'auto-lock' && hasPin && onBackSub) {
    return (
      <div className="space-y-3">
        <SettingsSubPageHeader
          title={t('settings.autoLockTimeout', 'Auto-Lock Grace Period')}
          onBack={onBackSub}
        />
        <Card className="rounded-[16px] overflow-hidden">
          <div className="px-4 pt-3 pb-2 text-xs text-text-muted border-b border-border/60">
            {t('settings.autoLockDesc', 'How soon Sanchay locks after leaving the app.')}
          </div>
          <SettingsOptionList
            ariaLabel={t('settings.autoLockTimeout', 'Auto-Lock Grace Period')}
            testIdPrefix="autolock-option"
            value={String(autoLockMinutes)}
            onChange={(v) => onAutoLockChange(v)}
            options={AUTO_LOCK_OPTIONS.map((opt) => ({
              value: String(opt.value),
              label: t(opt.labelKey, opt.defaultLabel),
            }))}
          />
        </Card>
      </div>
    )
  }

  const currentAutoLockOpt = AUTO_LOCK_OPTIONS.find((opt) => opt.value === autoLockMinutes)
  const autoLockLabel = currentAutoLockOpt
    ? t(currentAutoLockOpt.labelKey, currentAutoLockOpt.defaultLabel)
    : `${autoLockMinutes}m`

  return (
    <div className="space-y-4">
      {(showHide || showPin || showAutoLock || showBiometric) && (
        <Card className="rounded-[16px] divide-y divide-border/60 overflow-hidden">
          {showHide && (
            <SettingsRow
              icon={hideBalances ? <EyeOff size={17} /> : <Eye size={17} />}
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
                  className="min-h-[44px] sm:min-h-[34px] px-3 text-xs"
                >
                  {hideBalances ? 'ON' : 'OFF'}
                </Button>
              }
            />
          )}

          {showPin && (
            <SettingsRow
              icon={<Lock size={17} />}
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
              stackActionOnMobile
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
              testId="sec-auto-lock-row"
              icon={<Clock size={17} />}
              label={t('settings.autoLockTimeout', 'Auto-Lock Grace Period')}
              onClick={() => onOpenSub?.('auto-lock')}
              action={<SettingsValueChevron value={autoLockLabel} />}
            />
          )}

          {showBiometric && (
            <SettingsRow
              icon={<Fingerprint size={17} />}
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
        </Card>
      )}

      {showSignOutAll && (
        <Card className="rounded-[16px] border-danger/30 overflow-hidden">
          <SettingsRow
            testId="sec-sign-out-all-row"
            danger
            icon={<LogOut size={17} />}
            label={t('settings.signOutAll', 'Sign Out Everywhere')}
            value={t(
              'settings.signOutAllDesc',
              'Signs you out from all active devices and sessions.',
            )}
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
        </Card>
      )}
    </div>
  )
}
