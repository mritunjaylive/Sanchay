import React, { Suspense, useEffect } from 'react'
import { AppRouter, router } from './router'
import { ThemeProvider } from './ThemeProvider'
import { isNativePlatform, registerNativeSaveFile } from '../lib/platform'
import { useAuthStore } from '../features/auth/stores/authStore'
import { useAppLock } from '../features/auth/hooks/useAppLock'
import { useRecurringScheduler } from '../features/bills'
import { PWAUpdateToast } from '../ui/PWAUpdateToast'
import { ToastContainer } from '../ui/Toast'
import { useConfirmStore } from '../ui/confirmStore'

const ConfirmHost = React.lazy(() =>
  import('../ui/ConfirmDialog').then((m) => ({ default: m.ConfirmHost })),
)
const AppLockModal = React.lazy(() =>
  import('../features/auth/components/AppLockModal').then((m) => ({ default: m.AppLockModal })),
)

export default function App() {
  const initialize = useAuthStore((s) => s.initialize)
  const {
    isLocked,
    isAppHidden,
    verifyAndUnlock,
    hasPin,
    pinLength,
    lockoutUntil,
    hasBiometric,
    biometricEnabled,
    verifyBiometricAndUnlock,
  } = useAppLock()
  useRecurringScheduler()

  const hasPendingConfirm = useConfirmStore((s) => s.queue.length > 0)

  useEffect(() => {
    let disposed = false
    let unregisterDeepLinks: (() => void) | undefined

    if (isNativePlatform()) {
      registerNativeSaveFile()
      void import('@capacitor/splash-screen')
        .then(({ SplashScreen }) => SplashScreen.hide())
        .catch(() => {})
      const viewportMeta = document.querySelector('meta[name="viewport"]')
      if (viewportMeta) {
        const content = viewportMeta.getAttribute('content') ?? ''
        viewportMeta.setAttribute(
          'content',
          content.replace(/,\s*interactive-widget=resizes-content/gi, ''),
        )
      }
      void import('../lib/nativeDeepLink').then(({ registerNativeAppUrlListener }) => {
        if (disposed) return
        unregisterDeepLinks = registerNativeAppUrlListener((to, options) => {
          void router.navigate(to, options)
        })
      })
    }

    void initialize()
    void import('../features/sync/services/syncEngine').then(({ syncEngine }) => {
      syncEngine.init()
    })

    const handleOnline = () => {
      const state = useAuthStore.getState()
      if (state.session) {
        void state.validateServerSession()
      }
    }
    window.addEventListener('online', handleOnline)
    return () => {
      disposed = true
      unregisterDeepLinks?.()
      window.removeEventListener('online', handleOnline)
    }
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
      {hasPendingConfirm && (
        <Suspense fallback={null}>
          <ConfirmHost />
        </Suspense>
      )}
      {hasPin && (
        <Suspense fallback={null}>
          <AppLockModal
            isOpen={isLocked}
            onUnlock={verifyAndUnlock}
            pinLength={pinLength}
            initialLockoutUntil={lockoutUntil}
            hasBiometric={hasBiometric}
            biometricEnabled={biometricEnabled}
            onBiometricUnlock={verifyBiometricAndUnlock}
          />
        </Suspense>
      )}
    </ThemeProvider>
  )
}
