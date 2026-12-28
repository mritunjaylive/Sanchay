import React, { Suspense, useEffect } from 'react'
import { AppRouter, router } from './router'
import { ThemeProvider } from './ThemeProvider'
import { isNativePlatform, registerNativeSaveFile } from '../lib/platform'
import { ensureTransactionStoreHydrated } from '../db/transactionStore'
import { useAuthStore } from '../features/auth/stores/authStore'
import { useAppLock } from '../features/auth/hooks/useAppLock'
import { useRecurringScheduler } from '../features/bills/hooks/useRecurringScheduler'
import { useAutoBackupScheduler } from '../features/backup/hooks/useAutoBackupScheduler'
import { PWAUpdateToast } from '../ui/PWAUpdateToast'
import { ToastContainer } from '../ui/Toast'
import { useConfirmStore } from '../ui/confirmStore'
import { Logo } from '../ui/Logo'
import { LoadingSpinner } from '../ui/LoadingSpinner'

const ConfirmHost = React.lazy(() =>
  import('../ui/ConfirmDialog').then((m) => ({ default: m.ConfirmHost })),
)
const AppLockModal = React.lazy(() =>
  import('../features/auth/components/AppLockModal').then((m) => ({ default: m.AppLockModal })),
)

export default function App() {
  const initialize = useAuthStore((s) => s.initialize)
  const {
    isReady: isAppLockReady,
    loadError: appLockLoadError,
    init: initAppLock,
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
  useAutoBackupScheduler()

  const hasPendingConfirm = useConfirmStore((s) => s.queue.length > 0)

  useEffect(() => {
    let disposed = false
    let unregisterDeepLinks: (() => void) | undefined

    if (isNativePlatform()) {
      registerNativeSaveFile()
      void import('@capacitor/splash-screen')
        .then(({ SplashScreen }) => SplashScreen.hide())
        .catch(() => { })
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
          .catch(() => { })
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

  // Fail closed on cold start: never render routes before app lock state finishes loading.
  if (!isAppLockReady) {
    return (
      <ThemeProvider>
        <div
          className="min-h-dvh flex flex-col items-center justify-center gap-4 bg-surface"
          data-testid="app-lock-splash"
        >
          <Logo size={52} className="shadow-md rounded-2xl" />
          <LoadingSpinner size="md" />
        </div>
        <ToastContainer />
      </ThemeProvider>
    )
  }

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
      {hasPin && appLockLoadError && isLocked && (
        <div
          className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-surface p-6 text-center"
          role="alertdialog"
          aria-modal="true"
          data-testid="app-lock-error-gate"
        >
          <Logo size={48} className="shadow-md rounded-2xl" />
          <h1 className="text-lg font-bold text-text">Unable to verify app lock</h1>
          <p className="text-sm text-text-muted max-w-xs">
            Sanchay stayed locked to protect your data. Please retry loading your security settings.
          </p>
          <button
            type="button"
            onClick={() => void initAppLock()}
            className="inline-flex items-center justify-center rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-glow hover:brightness-110 active:scale-[0.98] transition-all"
          >
            Retry
          </button>
        </div>
      )}
      {hasPin && !appLockLoadError && (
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
