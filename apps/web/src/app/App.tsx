import { useEffect } from 'react'
import { AppRouter } from './router'
import { ThemeProvider } from './ThemeProvider'
import { useAuthStore } from '../features/auth/stores/authStore'
import { useAppLock } from '../features/auth/hooks/useAppLock'
import { AppLockModal } from '../features/auth/components/AppLockModal'
import { useRecurringScheduler } from '../features/bills'
import { PWAUpdateToast } from '../ui/PWAUpdateToast'
import { ToastContainer } from '../ui/Toast'

export default function App() {
  const initialize = useAuthStore((s) => s.initialize)
  const {
    isLocked,
    isAppHidden,
    verifyAndUnlock,
    hasPin,
    hasBiometric,
    verifyBiometricAndUnlock,
  } = useAppLock()
  useRecurringScheduler()

  useEffect(() => {
    void initialize()
    void import('../features/sync/services/syncEngine').then(({ syncEngine }) => {
      syncEngine.init()
    })
  }, [initialize])

  // Memory & screenshot hygiene: unmount sensitive routes when locked, and blur while hidden
  const shouldHideSensitiveContent = hasPin && isLocked
  const shouldPrivacyBlur = hasPin && isAppHidden && !isLocked

  return (
    <ThemeProvider>
      {!shouldHideSensitiveContent && (
        <div className={shouldPrivacyBlur ? 'blur-xl pointer-events-none select-none transition-all duration-75' : undefined}>
          <AppRouter />
        </div>
      )}
      <PWAUpdateToast />
      <ToastContainer />
      {hasPin && (
        <AppLockModal
          isOpen={isLocked}
          onUnlock={verifyAndUnlock}
          hasBiometric={hasBiometric}
          onBiometricUnlock={verifyBiometricAndUnlock}
        />
      )}
    </ThemeProvider>
  )
}


