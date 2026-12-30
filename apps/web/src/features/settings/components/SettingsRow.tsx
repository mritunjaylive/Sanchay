import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Info, WifiOff } from 'lucide-react'
import { Modal, Button } from '../../../ui'
import { cn } from '../../../lib/cn'

export interface SettingsRowProps {
  icon?: React.ReactNode
  label: string
  /** Short current value or compact subtitle shown directly under label. */
  value?: React.ReactNode
  /** Inline warning that must stay visible (e.g. data loss, unencrypted data). */
  warning?: React.ReactNode
  /** Optional explanation opened on tap via the `i` button (never hover-only). */
  info?: string
  /** Shows a localized "Needs internet" indicator when a server-only action is offline. */
  needsInternet?: boolean
  /** Right-side control slot (Button, Switch, Select, chevron, etc.). */
  action?: React.ReactNode
  /** Stacks wide actions (Selects, long buttons) below the label on small screens so info buttons never overlap. */
  stackActionOnMobile?: boolean
  /** Optional children rendered cleanly below the main row (e.g. sliders, expanded controls). */
  children?: React.ReactNode
  /** Optional click handler for link-style rows. */
  onClick?: () => void
  className?: string
  danger?: boolean
  testId?: string
}

/**
 * Shared row primitive for all Settings sections.
 * Keeps touch targets >= 44px on mobile, text >= 12px, tap-to-open info dialogs,
 * and visible inline warnings where required.
 */
export function SettingsRow({
  icon,
  label,
  value,
  warning,
  info,
  needsInternet = false,
  action,
  stackActionOnMobile = false,
  children,
  onClick,
  className,
  danger = false,
  testId,
}: SettingsRowProps) {
  const { t } = useTranslation()
  const [infoOpen, setInfoOpen] = useState(false)

  const infoButton = info ? (
    <button
      type="button"
      aria-label={t('settings.infoFor', { label, defaultValue: `More info about ${label}` })}
      onClick={() => setInfoOpen(true)}
      className="shrink-0 inline-flex items-center justify-center min-w-[44px] min-h-[44px] sm:min-w-[32px] sm:min-h-[32px] rounded-full text-text-muted hover:text-primary hover:bg-primary/10 transition-colors"
    >
      <Info size={15} aria-hidden="true" />
    </button>
  ) : null

  const labelBlock = (
    <div className="flex items-start gap-3 min-w-0 flex-1">
      {icon && (
        <span
          className={cn(
            'mt-0.5 sm:mt-0 shrink-0 inline-flex items-center justify-center w-8 h-8 rounded-lg',
            danger
              ? 'bg-danger/10 text-danger'
              : 'bg-surface-overlay text-text-muted',
          )}
          aria-hidden="true"
        >
          {icon}
        </span>
      )}
      <div className="min-w-0 flex-1 space-y-0.5">
        <span
          className={cn(
            'text-sm font-medium leading-snug block',
            danger ? 'text-danger' : 'text-text',
          )}
        >
          {label}
        </span>
        {value !== undefined && value !== null && (
          <div className="text-xs text-text-muted leading-snug">{value}</div>
        )}
        {needsInternet && (
          <div
            data-testid={testId ? `${testId}-offline` : undefined}
            className="inline-flex items-center gap-1 text-xs font-medium text-text-muted pt-0.5"
          >
            <WifiOff size={12} aria-hidden="true" />
            <span>{t('settings.needsInternet', 'Needs internet')}</span>
          </div>
        )}
        {warning && (
          <div className="text-xs text-warning leading-snug pt-0.5">{warning}</div>
        )}
      </div>
    </div>
  )

  return (
    <div
      data-testid={testId}
      className={cn('py-3.5 px-4 space-y-3', className)}
    >
      <div
        className={cn(
          'w-full gap-2',
          stackActionOnMobile
            ? 'flex flex-col sm:flex-row sm:items-center sm:justify-between'
            : 'flex items-start sm:items-center justify-between',
        )}
      >
        <div className="flex items-start sm:items-center justify-between gap-2 min-w-0 flex-1 w-full">
          {onClick ? (
            <button
              type="button"
              onClick={onClick}
              className="flex-1 min-w-0 text-left min-h-[44px] flex items-center rounded-lg hover:bg-surface-overlay/50 transition-colors -mx-2 px-2 py-1"
            >
              {labelBlock}
            </button>
          ) : (
            labelBlock
          )}

          {stackActionOnMobile && infoButton && (
            <div className="shrink-0 flex items-center">{infoButton}</div>
          )}
        </div>

        {stackActionOnMobile ? (
          action && (
            <div className="w-full sm:w-auto sm:shrink-0 flex items-center justify-end gap-1.5">
              {action}
            </div>
          )
        ) : (
          (infoButton || action) && (
            <div className="shrink-0 flex items-center gap-1.5">
              {infoButton}
              {action}
            </div>
          )
        )}
      </div>

      {children && <div className="space-y-3">{children}</div>}

      {info && (
        <Modal
          isOpen={infoOpen}
          onClose={() => setInfoOpen(false)}
          title={label}
          size="sm"
        >
          <div className="space-y-4">
            <p className="text-sm text-text-muted leading-relaxed">{info}</p>
            <div className="flex justify-end">
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => setInfoOpen(false)}
                className="min-h-[44px] sm:min-h-[36px] px-4"
              >
                {t('common.done', 'Done')}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
