import { useEffect, useState, type ReactNode } from 'react'
import {
  useSettingsStore,
  type Accent,
  type FontScale,
  type GlassBackdrop,
} from '../features/settings/stores/settingsStore'
import { useReducedMotion } from '../lib/reducedMotion'

interface ThemeProviderProps {
  children: ReactNode
}

const VALID_ACCENTS: Accent[] = ['teal', 'blue', 'violet', 'rose', 'amber', 'emerald', 'custom']

export const FONT_SCALE_PERCENT: Record<FontScale, string> = {
  normal: '100%',
  large: '106.25%',
  xlarge: '112.5%',
}

export interface GlassTokens {
  dataGlass: 'on' | 'off'
  dataGlassBackdrop: GlassBackdrop
  glassAlpha: number
  glassCardAlpha: number
  glassStrongAlpha: number
  glassLiteAlpha: number
  glassBlurPx: number
}

/**
 * Computes CSS custom properties for frosted glass surfaces from Transparency (0–100%)
 * and Blur (0–40px):
 * - 0% transparency -> 1.0 solid-tinted surface
 * - 100% transparency -> clear frosted floor (0.35 bars/headers/dock, 0.45 hero cards, 0.55 sheets/drawers)
 */
export function computeGlassTokens(
  enabled: boolean,
  transparencyPercent: number,
  blurPx: number,
  backdrop: GlassBackdrop = 'subtle',
): GlassTokens {
  if (!enabled) {
    return {
      dataGlass: 'off',
      dataGlassBackdrop: 'none',
      glassAlpha: 1,
      glassCardAlpha: 1,
      glassStrongAlpha: 1,
      glassLiteAlpha: 1,
      glassBlurPx: 0,
    }
  }
  const t = Math.max(0, Math.min(100, transparencyPercent)) / 100
  const blur = Math.max(0, Math.min(40, Math.round(blurPx)))
  return {
    dataGlass: 'on',
    dataGlassBackdrop: backdrop,
    glassAlpha: Number((1 - t * 0.65).toFixed(3)),
    glassCardAlpha: Number((1 - t * 0.55).toFixed(3)),
    glassStrongAlpha: Number((1 - t * 0.45).toFixed(3)),
    glassLiteAlpha: Number((1 - t * 0.25).toFixed(3)),
    glassBlurPx: blur,
  }
}

function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const match = /^#([0-9a-fA-F]{6})$/.exec(hex.trim())
  if (!match || !match[1]) return null
  const intVal = parseInt(match[1], 16)
  return {
    r: (intVal >> 16) & 255,
    g: (intVal >> 8) & 255,
    b: intVal & 255,
  }
}

function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  let h = 0
  let s = 0
  const l = (max + min) / 2

  if (max !== min) {
    const d = max - min
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0)
        break
      case gn:
        h = (bn - rn) / d + 2
        break
      case bn:
        h = (rn - gn) / d + 4
        break
    }
    h /= 6
  }

  return {
    h: Math.round(h * 360),
    s: Math.round(s * 100),
    l: Math.round(l * 100),
  }
}

function hslToRgb(h: number, s: number, l: number): { r: number; g: number; b: number } {
  const sn = s / 100
  const ln = l / 100
  const c = (1 - Math.abs(2 * ln - 1)) * sn
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = ln - c / 2
  let r = 0
  let g = 0
  let b = 0

  if (h < 60) {
    r = c; g = x; b = 0
  } else if (h < 120) {
    r = x; g = c; b = 0
  } else if (h < 180) {
    r = 0; g = c; b = x
  } else if (h < 240) {
    r = 0; g = x; b = c
  } else if (h < 300) {
    r = x; g = 0; b = c
  } else {
    r = c; g = 0; b = x
  }

  return {
    r: Math.round((r + m) * 255),
    g: Math.round((g + m) * 255),
    b: Math.round((b + m) * 255),
  }
}

function hslTripletToHex(triplet: string): string | null {
  const parts = triplet
    .trim()
    .replace(/%/g, '')
    .split(/\s+/)
    .map(Number)
  if (parts.length < 3 || parts.some((n) => !Number.isFinite(n))) return null
  const { r, g, b } = hslToRgb(parts[0]!, parts[1]!, parts[2]!)
  return `#${[r, g, b].map((c) => Math.max(0, Math.min(255, c)).toString(16).padStart(2, '0')).join('')}`
}

function relativeLuminance(r: number, g: number, b: number): number {
  const [rs, gs, bs] = [r, g, b].map((c) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  })
  return 0.2126 * (rs ?? 0) + 0.7152 * (gs ?? 0) + 0.0722 * (bs ?? 0)
}

export function ThemeProvider({ children }: ThemeProviderProps) {
  const theme = useSettingsStore((s) => s.theme)
  const accent = useSettingsStore((s) => s.accent)
  const customAccentColor = useSettingsStore((s) => s.customAccentColor)
  const fontScale = useSettingsStore((s) => s.fontScale)
  const glassEnabled = useSettingsStore((s) => s.glassEnabled)
  const glassTransparency = useSettingsStore((s) => s.glassTransparency)
  const glassBlur = useSettingsStore((s) => s.glassBlur)
  const glassBackdrop = useSettingsStore((s) => s.glassBackdrop)
  const reduceMotion = useReducedMotion()
  const [systemIsDark, setSystemIsDark] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)').matches : false,
  )

  useEffect(() => {
    if (theme !== 'system') return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    setSystemIsDark(mq.matches)
    const handler = (e: MediaQueryListEvent) => setSystemIsDark(e.matches)
    mq.addEventListener('change', handler)
    return () => mq.removeEventListener('change', handler)
  }, [theme])

  const isDark = theme === 'system' ? systemIsDark : theme === 'dark'

  useEffect(() => {
    const root = document.documentElement
    root.classList.toggle('dark', isDark)

    const validAccent = VALID_ACCENTS.includes(accent) ? accent : 'teal'
    root.setAttribute('data-accent', validAccent)

    // Keep Android/iOS theme-color meta matched to the resolved CSS --color-surface token
    const computedSurface = getComputedStyle(root).getPropertyValue('--color-surface')
    const themeColor = hslTripletToHex(computedSurface) ?? (isDark ? '#000000' : '#f1f5f4')
    document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
      meta.setAttribute('content', themeColor)
    })

    if (validAccent === 'custom') {
      const rgb = hexToRgb(customAccentColor)
      if (rgb) {
        const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b)
        // Ensure legible primary against black in dark mode and white in light mode
        const adjustedL = isDark ? Math.max(46, Math.min(72, hsl.l)) : Math.max(24, Math.min(54, hsl.l))
        const textL = isDark ? Math.max(58, Math.min(76, hsl.l)) : Math.max(24, Math.min(38, hsl.l))
        const adjustedRgb = hslToRgb(hsl.h, hsl.s, adjustedL)
        const lum = relativeLuminance(adjustedRgb.r, adjustedRgb.g, adjustedRgb.b)
        const fg = lum > 0.36 ? '169 33% 9%' : '0 0% 100%'
        const hslValue = `${hsl.h} ${hsl.s}% ${adjustedL}%`
        const textHslValue = `${hsl.h} ${hsl.s}% ${textL}%`
        root.style.setProperty('--color-primary', hslValue)
        root.style.setProperty('--color-primary-text', textHslValue)
        root.style.setProperty('--color-accent', hslValue)
        root.style.setProperty('--color-primary-foreground', fg)
        return
      }
    }

    root.style.removeProperty('--color-primary')
    root.style.removeProperty('--color-primary-text')
    root.style.removeProperty('--color-accent')
    root.style.removeProperty('--color-primary-foreground')
  }, [isDark, accent, customAccentColor])

  useEffect(() => {
    document.documentElement.style.fontSize = FONT_SCALE_PERCENT[fontScale] ?? '100%'
  }, [fontScale])

  useEffect(() => {
    const root = document.documentElement
    if (reduceMotion) {
      root.setAttribute('data-reduce-motion', 'true')
    } else {
      root.removeAttribute('data-reduce-motion')
    }
  }, [reduceMotion])

  useEffect(() => {
    const root = document.documentElement
    const tokens = computeGlassTokens(glassEnabled, glassTransparency, glassBlur, glassBackdrop)
    root.setAttribute('data-glass', tokens.dataGlass)
    root.setAttribute('data-glass-backdrop', tokens.dataGlassBackdrop)
    root.style.setProperty('--glass-alpha', String(tokens.glassAlpha))
    root.style.setProperty('--glass-card-alpha', String(tokens.glassCardAlpha))
    root.style.setProperty('--glass-strong-alpha', String(tokens.glassStrongAlpha))
    root.style.setProperty('--glass-lite-alpha', String(tokens.glassLiteAlpha))
    root.style.setProperty('--glass-blur', `${tokens.glassBlurPx}px`)
  }, [glassEnabled, glassTransparency, glassBlur, glassBackdrop])

  return <>{children}</>
}
