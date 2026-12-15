import { useEffect, useState } from 'react'
import { isLowEndAndroidDevice } from './platform'
import { useSettingsStore } from '../features/settings/stores/settingsStore'

export { isLowEndAndroidDevice }

export function prefersReducedMotionOS(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function shouldReduceMotion(animationsEnabled?: boolean): boolean {
  const enabled = animationsEnabled ?? useSettingsStore.getState().animationsEnabled
  return !enabled || prefersReducedMotionOS()
}

export function useReducedMotion(): boolean {
  const animationsEnabled = useSettingsStore((s) => s.animationsEnabled)
  const [osReduce, setOsReduce] = useState(prefersReducedMotionOS)

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    setOsReduce(mq.matches)
    const onChange = (e: MediaQueryListEvent) => setOsReduce(e.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  return !animationsEnabled || osReduce
}
