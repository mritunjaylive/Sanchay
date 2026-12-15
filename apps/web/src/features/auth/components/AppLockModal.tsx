import React, { useState, useEffect, useRef, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { Lock, Delete, AlertCircle, Fingerprint, Check } from 'lucide-react'
import { Button, Logo, BrandName } from '../../../ui'
import { lightTap, errorVibrate } from '../../../lib/haptics'

export interface AppLockModalProps {
  isOpen: boolean
  onUnlock: (pin: string) => Promise<{ success: boolean; lockoutSeconds?: number }>
  pinLength?: number | null | undefined
  initialLockoutUntil?: number | null | undefined
  hasBiometric?: boolean | undefined
  biometricEnabled?: boolean | undefined
  onBiometricUnlock?: (() => Promise<boolean>) | undefined
}

export function AppLockModal({
  isOpen,
  onUnlock,
  pinLength = null,
  initialLockoutUntil = null,
  hasBiometric = false,
  biometricEnabled = false,
  onBiometricUnlock,
}: AppLockModalProps) {
  const { t } = useTranslation()
  const [pin, setPin] = useState('')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [lockoutDeadlineMs, setLockoutDeadlineMs] = useState<number | null>(null)
  const [lockoutRemaining, setLockoutRemaining] = useState<number | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isBiometricPending, setIsBiometricPending] = useState(false)
  const promptedOnOpenRef = useRef(false)

  const knownPinLength =
    typeof pinLength === 'number' && pinLength >= 4 && pinLength <= 6 ? pinLength : null
  const displayDotCount = knownPinLength ?? 6

  // Sync persisted lockout timestamp on mount/open
  useEffect(() => {
    if (initialLockoutUntil && initialLockoutUntil > Date.now()) {
      setLockoutDeadlineMs(initialLockoutUntil)
      setLockoutRemaining(Math.ceil((initialLockoutUntil - Date.now()) / 1000))
    }
  }, [initialLockoutUntil, isOpen])

  // Real-clock countdown timer using deadline timestamp so tab sleep doesn't freeze seconds
  useEffect(() => {
    if (!lockoutDeadlineMs) {
      setLockoutRemaining(null)
      return
    }
    const tick = () => {
      const secs = Math.ceil((lockoutDeadlineMs - Date.now()) / 1000)
      if (secs <= 0) {
        setLockoutDeadlineMs(null)
        setLockoutRemaining(null)
      } else {
        setLockoutRemaining(secs)
      }
    }
    tick()
    const timer = window.setInterval(tick, 500)
    return () => window.clearInterval(timer)
  }, [lockoutDeadlineMs])

  const triggerBiometric = useCallback(async () => {
    if (!onBiometricUnlock || lockoutRemaining || isBiometricPending) return
    setIsBiometricPending(true)
    setErrorMessage(null)
    try {
      const ok = await onBiometricUnlock()
      if (!ok) {
        setErrorMessage(
          t('auth.biometricFallback', 'Biometric verification unavailable or cancelled. Enter PIN instead.'),
        )
      }
    } finally {
      setIsBiometricPending(false)
    }
  }, [onBiometricUnlock, lockoutRemaining, isBiometricPending, t])

  useEffect(() => {
    if (!isOpen) {
      promptedOnOpenRef.current = false
      return
    }
    if ((biometricEnabled || hasBiometric) && onBiometricUnlock && !lockoutRemaining && !promptedOnOpenRef.current) {
      promptedOnOpenRef.current = true
      void triggerBiometric()
    }
  }, [isOpen, biometricEnabled, hasBiometric, onBiometricUnlock, lockoutRemaining, triggerBiometric])

  const submitPin = useCallback(
    async (inputPin: string) => {
      if (inputPin.length < 4 || isSubmitting || lockoutRemaining) return
      setIsSubmitting(true)
      setErrorMessage(null)
      try {
        const result = await onUnlock(inputPin)
        if (result.success) {
          setPin('')
          setErrorMessage(null)
          setLockoutDeadlineMs(null)
        } else {
          errorVibrate()
          setPin('')
          if (result.lockoutSeconds && result.lockoutSeconds > 0) {
            setLockoutDeadlineMs(Date.now() + result.lockoutSeconds * 1000)
            setLockoutRemaining(result.lockoutSeconds)
            setErrorMessage(
              t('auth.tooManyPinAttempts', {
                seconds: result.lockoutSeconds,
                defaultValue: `Too many incorrect attempts. Locked for ${result.lockoutSeconds}s.`,
              }),
            )
          } else {
            setErrorMessage(t('auth.incorrectPin', 'Incorrect PIN. Please try again.'))
          }
        }
      } finally {
        setIsSubmitting(false)
      }
    },
    [isSubmitting, lockoutRemaining, onUnlock, t],
  )

  const handleDigit = (digit: string) => {
    if (lockoutRemaining || isSubmitting) return
    lightTap()
    const maxLen = knownPinLength ?? 6
    if (pin.length < maxLen) {
      const nextPin = pin + digit
      setPin(nextPin)
      // Auto-submit ONLY when stored PIN length matches, preventing 5/6-digit PINs from failing at digit 4
      if (knownPinLength !== null && nextPin.length === knownPinLength) {
        void submitPin(nextPin)
      }
    }
  }

  const handleBackspace = () => {
    if (lockoutRemaining || isSubmitting) return
    lightTap()
    if (pin.length > 0) setPin(pin.slice(0, -1))
  }

  if (!isOpen) return null

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('auth.appLockedTitle', 'App Locked')}
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-surface backdrop-blur-md animate-in fade-in duration-200"
    >
      <div className="w-full max-w-xs flex flex-col items-center text-center space-y-6">
        <div className="relative">
          <Logo size={60} className="shadow-md rounded-2xl" />
          <div className="absolute -bottom-1 -right-1 bg-surface-elevated border border-border p-1 rounded-full shadow-sm text-primary">
            <Lock size={14} />
          </div>
        </div>

        <div>
          <h2 className="text-xl font-bold text-text">
            <BrandName /> {t('auth.lockedLabel', 'Locked')}
          </h2>
          <p className="text-xs text-text-muted mt-1">
            {knownPinLength
              ? t('auth.enterExactPinPrompt', {
                  count: knownPinLength,
                  defaultValue: `Enter your ${knownPinLength}-digit PIN to unlock`,
                })
              : t('auth.enterVariablePinPrompt', 'Enter your 4–6 digit PIN and tap Unlock')}
          </p>
        </div>

        {/* PIN Dots Display matching stored length */}
        <div
          className="flex items-center gap-3 my-2"
          aria-label={t('auth.pinProgress', {
            entered: pin.length,
            total: displayDotCount,
            defaultValue: `${pin.length} of ${displayDotCount} digits entered`,
          })}
        >
          {Array.from({ length: displayDotCount }).map((_, idx) => (
            <div
              key={idx}
              className={`w-3.5 h-3.5 rounded-full border transition-all ${
                pin.length > idx
                  ? 'bg-primary border-primary scale-110'
                  : 'bg-surface-elevated border-border'
              }`}
            />
          ))}
        </div>

        {/* Live Error or Lockout Region for Screen Readers */}
        <div role="alert" aria-live="assertive" className="min-h-[2rem] w-full flex justify-center">
          {(errorMessage || lockoutRemaining) && (
            <div className="p-2.5 bg-danger/10 border border-danger/20 rounded-xl flex items-center gap-2 text-danger text-xs font-semibold">
              <AlertCircle size={14} className="shrink-0" />
              <span>
                {lockoutRemaining
                  ? t('auth.lockedTryAgainIn', {
                      seconds: lockoutRemaining,
                      defaultValue: `Locked: try again in ${lockoutRemaining}s`,
                    })
                  : errorMessage}
              </span>
            </div>
          )}
        </div>

        {/* Numeric Keypad */}
        <div className="grid grid-cols-3 gap-3 w-full max-w-[260px]">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
            <button
              key={digit}
              type="button"
              disabled={Boolean(lockoutRemaining) || isSubmitting}
              onClick={() => handleDigit(digit)}
              className="h-14 rounded-2xl bg-surface-elevated hover:bg-surface-overlay border border-border text-xl font-bold text-text transition-all active:scale-95 disabled:opacity-40"
            >
              {digit}
            </button>
          ))}
          {knownPinLength === null ? (
            <button
              type="button"
              disabled={Boolean(lockoutRemaining) || isSubmitting || pin.length < 4}
              onClick={() => void submitPin(pin)}
              aria-label={t('auth.unlockAction', 'Unlock')}
              className="h-14 rounded-2xl bg-primary text-primary-foreground hover:brightness-105 flex items-center justify-center transition-all active:scale-95 disabled:opacity-40"
            >
              <Check size={20} />
            </button>
          ) : (
            <div />
          )}
          <button
            type="button"
            disabled={Boolean(lockoutRemaining) || isSubmitting}
            onClick={() => handleDigit('0')}
            className="h-14 rounded-2xl bg-surface-elevated hover:bg-surface-overlay border border-border text-xl font-bold text-text transition-all active:scale-95 disabled:opacity-40"
          >
            0
          </button>
          <button
            type="button"
            disabled={Boolean(lockoutRemaining) || isSubmitting}
            onClick={handleBackspace}
            aria-label={t('auth.backspace', 'Backspace')}
            className="h-14 rounded-2xl bg-surface-elevated hover:bg-surface-overlay border border-border text-text-muted hover:text-text flex items-center justify-center transition-all active:scale-95 disabled:opacity-40"
          >
            <Delete size={20} />
          </button>
        </div>

        {hasBiometric && onBiometricUnlock && (
          <Button
            type="button"
            variant="outline"
            size="md"
            isLoading={isBiometricPending}
            disabled={Boolean(lockoutRemaining) || isSubmitting}
            leftIcon={<Fingerprint size={18} className="text-primary" />}
            onClick={() => void triggerBiometric()}
            className="w-full max-w-[260px]"
          >
            {t('auth.unlockWithBiometrics', 'Unlock with Biometrics')}
          </Button>
        )}
      </div>
    </div>
  )
}
