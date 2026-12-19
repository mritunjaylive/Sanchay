import React, { Suspense, useEffect } from 'react'
import { AppRouter, router } from './router'
import { ThemeProvider } from './ThemeProvider'
import { isNativePlatform, registerNativeSaveFile } from '../lib/platform'
import { ensureTransactionStoreHydrated } from '../db/transactionStore'
import { useAuthStore } from '../features/auth/stores/authStore'
import { useAppLock } from '../features/auth/hooks/useAppLock'
import { useRecurringScheduler } from '../features/bills'
import { PWAUpdateToast } from '../ui/PWAUpdateToast'
import { ToastContainer } from '../ui/Toast'
import { useConfirmStore } from '../ui/confirmStore'
import { LocalVaultGate } from '../features/auth/components/LocalVaultGate'

const ConfirmHost = React.lazy(() =>
  import('../ui/ConfirmDialog').then((m) => ({ default: m.ConfirmHost })),
)
const AppLockModal = React.lazy(() =>
  import('../features/auth/components/AppLockModal').then((m) => ({ default: m.AppLockModal })),
)

export default function App() {
  if (import.meta.env.DEV && import.meta.env.VITE_EXPOSE_E2E_DB === '1') {
    return <AuthenticatedApp />
  }
  return (
    <LocalVaultGate>
      <AuthenticatedApp />
    </LocalVaultGate>
  )
}

function AuthenticatedApp() {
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

    // Start background hydration of the in-memory transaction store after first paint
    const scheduleHydrate = () => {
      if (disposed) return
      void ensureTransactionStoreHydrated()
      // Defer daily local retention cleanup until well after first paint and avoid colliding with sync
      setTimeout(() => {
        if (disposed) return
        void Promise.all([
          import('../db/repositories/transactionRepo'),
          import('../features/sync/stores/syncStore'),
        ])
          .then(([{ transactionRepo }, { useSyncStore }]) =>
            transactionRepo.runDailyTrashCleanupIfDue(
              90,
              new Date(),
              () => useSyncStore.getState().status === 'syncing',
            ),
          )
          .catch(() => {})
      }, 1500)
    }
    const w = window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number
      cancelIdleCallback?: (id: number) => void
    }
    let idleId: number | undefined
    let hydrateTimer: ReturnType<typeof setTimeout> | undefined
    if (typeof w.requestIdleCallback === 'function') {
      idleId = w.requestIdleCallback(scheduleHydrate, { timeout: 200 })
    } else {
      hydrateTimer = setTimeout(scheduleHydrate, 0)
    }

    const handleOnline = () => {
      const state = useAuthStore.getState()
      if (state.session) {
        void state.validateServerSession()
      }
    }
    window.addEventListener('online', handleOnline)
    return () => {
      disposed = true
      if (idleId !== undefined) w.cancelIdleCallback?.(idleId)
      if (hydrateTimer !== undefined) clearTimeout(hydrateTimer)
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
