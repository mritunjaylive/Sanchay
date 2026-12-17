import React from 'react'
import { cn } from '../lib/cn'

export interface StatBlockProps {
  label: React.ReactNode
  value: React.ReactNode
  hint?: React.ReactNode | undefined
  align?: 'left' | 'center' | 'right' | undefined
  size?: 'card' | 'hero' | undefined
  className?: string | undefined
}

/**
 * Shared readable mobile-first typography container for stat labels + monetary amounts.
 * Enforces legible phone labels (>= 13px), captions (>= 12px), and non-shrinking wrapping amounts.
 */
export function StatBlock({
  label,
  value,
  hint,
  align = 'left',
  size = 'card',
  className,
}: StatBlockProps) {
  return (
    <div
      className={cn(
        'min-w-0',
        align === 'center' && 'text-center',
        align === 'right' && 'text-right',
        className,
      )}
    >
      <span className="text-label block truncate">{label}</span>
      <div
        className={cn(
          'mt-0.5 tabular-nums break-words',
          size === 'hero' ? 'text-money-hero' : 'text-money-card',
        )}
      >
        {value}
      </div>
      {hint && <span className="text-caption block mt-0.5">{hint}</span>}
    </div>
  )
}
