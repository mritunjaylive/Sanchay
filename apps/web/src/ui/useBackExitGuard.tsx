/**
 * ui/useBackExitGuard.tsx — Android PWA "Press back again to exit" guard (P1-G).
 *
 * Active only in standalone display mode on Android.
 * - On Home (/): arms sentinel. On first Back, shows toast "Press back again to exit".
 *   Second Back within 2s exits PWA natively.
 * - On other top-level tabs: Back navigates to Home (/) first.
 * - On detail routes (e.g. /accounts/:id) or programmatic overlay closes: does not hijack Back.
 */

import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { toast } from './Toast'
import { shouldIgnoreExitGuardPopstate } from './useBackClose'
import { BACK_EXIT_WINDOW_MS, evaluateBackExitArm } from './backExitArm'
import { isNativePlatform } from '../lib/platform'

const TOP_LEVEL_NON_HOME_TABS = new Set([
  '/home',
  '/transactions',
  '/calendar',
  '/reports/summary',
  '/budgets',
  '/accounts',
  '/export',
  '/settings',
])

export function isStandaloneAndroid(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false
  if (isNativePlatform()) return false
  const isAndroid = /android/i.test(navigator.userAgent)
  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    // @ts-expect-error iOS Safari standalone fallback
    Boolean(navigator.standalone)
  return isAndroid && isStandalone
}

export function useBackExitGuard() {
  const { t } = useTranslation()
  const location = useLocation()
  const navigate = useNavigate()
  const lastBackPressTimeRef = useRef<number>(0)
  const armedRef = useRef<boolean>(false)

  useEffect(() => {
    if (!isStandaloneAndroid()) return

    const isHome = location.pathname === '/'

    if (isHome) {
      if (!location.state?.backGuard) {
        navigate('/', { state: { backGuard: true }, replace: false })
        armedRef.current = true
      }
    }

    const handlePopState = () => {
      if (shouldIgnoreExitGuardPopstate()) {
        return
      }
      if (location.pathname === '/' || window.location.pathname === '/') {
        const now = Date.now()
        const evaluation = evaluateBackExitArm(lastBackPressTimeRef.current, now, BACK_EXIT_WINDOW_MS)
        if (evaluation.shouldExit) {
          lastBackPressTimeRef.current = 0
          return
        }

        lastBackPressTimeRef.current = evaluation.nextLastPressAt
        toast.info(t('common.pressBackAgainToExit', 'Press back again to exit'), {
          duration: BACK_EXIT_WINDOW_MS,
        })

        setTimeout(() => {
          if (window.location.pathname === '/') {
            navigate('/', { state: { backGuard: true }, replace: false })
          }
        }, BACK_EXIT_WINDOW_MS + 100)
      } else if (TOP_LEVEL_NON_HOME_TABS.has(location.pathname)) {
        navigate('/', { replace: true })
      }
    }

    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [location.pathname, location.state, navigate, t])
}
