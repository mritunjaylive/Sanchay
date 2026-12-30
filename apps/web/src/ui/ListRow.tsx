import React from 'react'
import { cn } from '../lib/cn'

export interface DayBoxProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode
}

/**
 * Shared grouped box for a single day's transactions (16px radius, card background, border).
 */
export function DayBox({ className, children, ...props }: DayBoxProps) {
  return (
    <div
      className={cn(
        'overflow-hidden rounded-[16px] border border-border bg-surface-elevated',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  )
}

export interface DayBoxHeaderProps extends React.HTMLAttributes<HTMLDivElement> {
  label: React.ReactNode
  income?: React.ReactNode
  expense?: React.ReactNode
  right?: React.ReactNode
}

/**
 * Tinted header bar for a DayBox showing separate income and expense totals.
 */
export function DayBoxHeader({
  label,
  income,
  expense,
  right,
  className,
  ...props
}: DayBoxHeaderProps) {
  return (
    <div
      className={cn(
        'flex items-center justify-between gap-2 px-3.5 py-2 bg-day-header border-b border-border/80 text-xs font-semibold',
        className,
      )}
      {...props}
    >
      <div className="min-w-0 truncate text-text">{label}</div>
      <div className="flex items-center gap-3 shrink-0 tabular-nums">
        {income && <span className="text-income-on-day">{income}</span>}
        {expense && <span className="text-expense">{expense}</span>}
        {right}
      </div>
    </div>
  )
}

export interface ListRowProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  leading?: React.ReactNode
  title: React.ReactNode
  subtitle?: React.ReactNode
  meta?: React.ReactNode
  trailing?: React.ReactNode
  actions?: React.ReactNode
  onClick?: (() => void) | undefined
}

/**
 * Shared list row primitive (minimum 44px touch target, icon/leading slot, title/subtitle, trailing amount, optional actions).
 */
export function ListRow({
  leading,
  title,
  subtitle,
  meta,
  trailing,
  actions,
  onClick,
  className,
  ...props
}: ListRowProps) {
  const body = (
    <div className="flex items-center gap-3 min-w-0 flex-1">
      {leading && <div className="shrink-0">{leading}</div>}
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium text-text truncate">{title}</div>
        {subtitle && (
          <div className="text-xs text-text-muted truncate">{subtitle}</div>
        )}
      </div>
      {meta && (
        <div className="hidden sm:block text-xs text-text-muted truncate shrink-0">
          {meta}
        </div>
      )}
    </div>
  )

  return (
    <div
      className={cn(
        'flex items-center justify-between gap-2.5 min-h-[44px] px-3.5 py-2.5 border-b border-border/60 last:border-b-0 transition-colors',
        onClick && 'hover:bg-surface-overlay/50',
        className,
      )}
      {...props}
    >
      {onClick ? (
        <button
          type="button"
          onClick={onClick}
          className="flex items-center justify-between gap-2.5 min-w-0 flex-1 min-h-[44px] -my-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-lg"
        >
          {body}
          {trailing && <div className="shrink-0 text-right">{trailing}</div>}
        </button>
      ) : (
        <>
          {body}
          {trailing && <div className="shrink-0 text-right">{trailing}</div>}
        </>
      )}
      {actions && <div className="shrink-0 flex items-center gap-1">{actions}</div>}
    </div>
  )
}
