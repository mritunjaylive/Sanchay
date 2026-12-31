import type { CSSProperties } from 'react'
import { getMinorUnitMultiplier } from '../lib/money'

/** Theme-aware color strings resolved via CSS HSL tokens for Recharts SVG and tooltips. */
export const CHART_COLORS = {
  border: 'hsl(var(--color-border))',
  text: 'hsl(var(--color-text))',
  textMuted: 'hsl(var(--color-text-muted))',
  surfaceElevated: 'hsl(var(--color-surface-elevated))',
  surfaceOverlay: 'hsl(var(--color-surface-overlay))',
  primary: 'hsl(var(--color-primary-text))',
  income: 'hsl(var(--color-income))',
  expense: 'hsl(var(--color-expense))',
  danger: 'hsl(var(--color-danger))',
} as const

const CURRENCY_SYMBOL_CACHE = new Map<string, string>()

function getCurrencySymbol(currency: string): string {
  const code = currency.toUpperCase()
  const cached = CURRENCY_SYMBOL_CACHE.get(code)
  if (cached !== undefined) return cached
  let symbol = ''
  try {
    const parts = new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: code,
      maximumFractionDigits: 0,
    }).formatToParts(0)
    symbol = parts.find((p) => p.type === 'currency')?.value ?? ''
  } catch {
    symbol = code === 'INR' ? '₹' : `${code} `
  }
  CURRENCY_SYMBOL_CACHE.set(code, symbol)
  return symbol
}

function formatScaledUnit(absVal: number, divisor: number, suffix: string): string {
  const scaled = absVal / divisor
  const rounded = scaled >= 10 ? Math.round(scaled).toString() : Number(scaled.toFixed(1)).toString()
  return `${rounded}${suffix}`
}

/** Format a minor-unit currency value into a compact axis label (e.g. ₹0, ₹20k, ₹1.2L). */
export function formatCompactAxisCurrency(minor: number, currency = 'INR'): string {
  if (!Number.isFinite(minor)) return ''
  const code = currency.toUpperCase()
  const symbol = getCurrencySymbol(code)
  const major = minor / getMinorUnitMultiplier(code)
  const sign = major < 0 ? '-' : ''
  const absVal = Math.abs(major)

  if (absVal === 0) return `${symbol}0`
  if (code === 'INR') {
    if (absVal >= 10_000_000) return `${sign}${symbol}${formatScaledUnit(absVal, 10_000_000, 'Cr')}`
    if (absVal >= 100_000) return `${sign}${symbol}${formatScaledUnit(absVal, 100_000, 'L')}`
    if (absVal >= 1_000) return `${sign}${symbol}${formatScaledUnit(absVal, 1_000, 'k')}`
    return `${sign}${symbol}${Math.round(absVal)}`
  }

  if (absVal >= 1_000_000_000) return `${sign}${symbol}${formatScaledUnit(absVal, 1_000_000_000, 'B')}`
  if (absVal >= 1_000_000) return `${sign}${symbol}${formatScaledUnit(absVal, 1_000_000, 'M')}`
  if (absVal >= 1_000) return `${sign}${symbol}${formatScaledUnit(absVal, 1_000, 'k')}`
  return `${sign}${symbol}${Math.round(absVal)}`
}

export const CHART_TOOLTIP_STYLE: CSSProperties = {
  backgroundColor: CHART_COLORS.surfaceElevated,
  borderColor: CHART_COLORS.border,
  borderRadius: '0.75rem',
  fontSize: '12px',
  color: CHART_COLORS.text,
}

export const CHART_TOOLTIP_ITEM_STYLE: CSSProperties = {
  color: CHART_COLORS.text,
}

export const CHART_TOOLTIP_LABEL_STYLE: CSSProperties = {
  color: CHART_COLORS.textMuted,
  fontWeight: 600,
  marginBottom: '2px',
}

export const CHART_BAR_CURSOR = {
  fill: 'hsl(var(--color-surface-overlay) / 0.45)',
} as const

export const CHART_LINE_CURSOR = {
  stroke: CHART_COLORS.border,
  strokeWidth: 1,
} as const
