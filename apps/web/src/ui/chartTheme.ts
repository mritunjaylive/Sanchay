import type { CSSProperties } from 'react'

/** Theme-aware color strings resolved via CSS HSL tokens for Recharts SVG and tooltips. */
export const CHART_COLORS = {
  border: 'hsl(var(--color-border))',
  text: 'hsl(var(--color-text))',
  textMuted: 'hsl(var(--color-text-muted))',
  surfaceElevated: 'hsl(var(--color-surface-elevated))',
  surfaceOverlay: 'hsl(var(--color-surface-overlay))',
  primary: 'hsl(var(--color-primary))',
  income: 'hsl(var(--color-income))',
  danger: 'hsl(var(--color-danger))',
} as const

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
