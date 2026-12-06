import React from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, Calculator, X } from 'lucide-react'
import { Card, Input, Keypad } from '../../../ui'
import { formatMoney } from '../../../lib/money'
import { cn } from '../../../lib/cn'
import type { EditorField } from '../hooks/useTransactionForm'
import type { TransactionType } from '@sanchay/shared'

export interface AmountSectionProps {
  type: TransactionType
  typeAccentColor: string
  activeField: EditorField
  setActiveField: (f: EditorField) => void
  occurredOn: string
  setOccurredOn: (d: string) => void
  occurredTime: string
  setOccurredTime: (t: string) => void
  todayStr: string
  yesterdayStr: string
  timeInputMode: 'input_only_desc' | 'always_show' | 'off'
  amountExpr: string
  setAmountExpr: (v: string) => void
  addQuickAmount: (delta: number) => void
  commitInlineAmountMath: () => void
  hasMathInAmount: boolean
  liveEvaluatedMinor: number | null
  amountInputRef: React.RefObject<HTMLInputElement>
  currencySymbol: string
  txCurrency: string
  baseCurrency: string
  locale: string
  approxBaseAmountMinor: number | null
  budgetWarning: string | null
  showKeypad: boolean
  setShowKeypad: (show: boolean) => void
  onKeypadDone: () => void
}

const QUICK_AMOUNT_CHIPS = [50, 100, 500] as const

export function AmountSection({
  type,
  typeAccentColor,
  activeField,
  setActiveField,
  occurredOn,
  setOccurredOn,
  occurredTime,
  setOccurredTime,
  todayStr,
  yesterdayStr,
  timeInputMode,
  amountExpr,
  setAmountExpr,
  addQuickAmount,
  commitInlineAmountMath,
  hasMathInAmount,
  liveEvaluatedMinor,
  amountInputRef,
  currencySymbol,
  txCurrency,
  baseCurrency,
  locale,
  approxBaseAmountMinor,
  budgetWarning,
  showKeypad,
  setShowKeypad,
  onKeypadDone,
}: AmountSectionProps) {
  const { t } = useTranslation()

  const formattedDateChip = React.useMemo(() => {
    if (!occurredOn) return ''
    const parts = occurredOn.split('-')
    if (parts.length !== 3) return occurredOn
    const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]))
    const dayName = d.toLocaleDateString(locale || 'en', { weekday: 'short' })
    return `${parts[2]}/${parts[1]}/${parts[0]!.slice(2)} (${dayName})`
  }, [occurredOn, locale])

  return (
    <div className="space-y-3">
      <Card className="p-4 sm:p-5 divide-y divide-border/50 space-y-0">
        {/* Date & Time */}
        <div
          onFocusCapture={() => setActiveField('date')}
          className={cn(
            'pb-3 transition-colors',
            activeField === 'date' && 'border-b-2 ' + typeAccentColor.split(' ')[0],
          )}
        >
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <div className="flex items-center gap-2">
              <span className="w-16 text-xs font-medium text-text-muted shrink-0">
                {t('transaction.date', 'Date')}
              </span>
              <span className="text-xs font-semibold text-text">{formattedDateChip}</span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setOccurredOn(todayStr)}
                className={cn(
                  'px-2 py-0.5 rounded text-[11px] font-medium border',
                  occurredOn === todayStr
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'border-border text-text-muted hover:text-text',
                )}
              >
                {t('common.today', 'Today')}
              </button>
              <button
                type="button"
                onClick={() => setOccurredOn(yesterdayStr)}
                className={cn(
                  'px-2 py-0.5 rounded text-[11px] font-medium border',
                  occurredOn === yesterdayStr
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'border-border text-text-muted hover:text-text',
                )}
              >
                {t('common.yesterday', 'Yesterday')}
              </button>
            </div>
          </div>

          <div
            className={cn(
              'grid gap-2 pl-18',
              timeInputMode === 'off' ? 'grid-cols-1' : 'grid-cols-2',
            )}
          >
            <Input
              type="date"
              aria-label={t('transaction.date', 'Date')}
              value={occurredOn}
              onFocus={() => setActiveField('date')}
              onChange={(e) => setOccurredOn(e.target.value)}
              className="h-9 text-xs"
              required
            />
            {timeInputMode !== 'off' && (
              <Input
                type="time"
                aria-label={t('transaction.time', 'Time')}
                value={occurredTime}
                onFocus={() => setActiveField('date')}
                onChange={(e) => setOccurredTime(e.target.value)}
                className="h-9 text-xs"
              />
            )}
          </div>
        </div>

        {/* Amount Input + Quick Amount Chips + Desktop Keypad Toggle */}
        <div
          onFocusCapture={() => setActiveField('amount')}
          className={cn(
            'pt-3 transition-colors',
            activeField === 'amount' && 'border-b-2 pb-3 ' + typeAccentColor.split(' ')[0],
          )}
        >
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="text-xs font-medium text-text-muted">
              {t('transaction.amount', 'Amount')}
            </span>
            <div className="flex items-center gap-1.5">
              {QUICK_AMOUNT_CHIPS.map((delta) => (
                <button
                  key={delta}
                  type="button"
                  onClick={() => addQuickAmount(delta)}
                  className="px-2 py-0.5 rounded-full border border-border bg-surface-overlay/70 hover:bg-primary/15 hover:border-primary/40 hover:text-primary text-[11px] font-semibold text-text tabular-nums transition-colors"
                >
                  +{delta}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-baseline gap-2 min-w-0 flex-1">
              <span className="text-xl font-bold text-text-muted select-none">
                {currencySymbol}
              </span>
              <input
                ref={amountInputRef}
                type="text"
                inputMode={showKeypad ? 'none' : 'decimal'}
                data-testid="tx-amount-input"
                aria-label={`Amount in ${txCurrency}`}
                value={amountExpr}
                onFocus={() => setActiveField('amount')}
                onBlur={commitInlineAmountMath}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && hasMathInAmount) {
                    e.preventDefault()
                    commitInlineAmountMath()
                  }
                }}
                onChange={(e) => setAmountExpr(e.target.value)}
                className={cn(
                  'w-full bg-transparent text-2xl sm:text-3xl font-extrabold tabular-nums tracking-tight border-none outline-none',
                  type === 'income'
                    ? 'text-blue-500'
                    : type === 'transfer'
                      ? 'text-amber-500'
                      : 'text-rose-500',
                )}
                placeholder="0"
              />
            </div>

            {liveEvaluatedMinor !== null && (
              <span className="font-mono text-xs font-bold text-primary shrink-0">
                = {formatMoney(liveEvaluatedMinor, txCurrency, locale)}
              </span>
            )}

            <button
              type="button"
              onClick={() => setShowKeypad(!showKeypad)}
              aria-label={
                showKeypad
                  ? t('transactions.hideKeypad', 'Hide Keypad')
                  : t('transactions.showKeypad', 'Show Keypad')
              }
              title={
                showKeypad
                  ? t('transactions.hideKeypad', 'Hide Keypad')
                  : t('transactions.showKeypad', 'Show Keypad')
              }
              className="inline-flex shrink-0 items-center gap-1 px-2.5 py-1 rounded-lg border border-border bg-surface-elevated hover:bg-surface-overlay text-xs font-medium text-primary transition-colors"
            >
              <Calculator size={13} />
              <span className="md:hidden">
                {showKeypad
                  ? t('transactions.hideKeypad', 'Hide Keypad')
                  : t('transactions.showKeypad', 'Show Keypad')}
              </span>
            </button>
          </div>

          {txCurrency !== baseCurrency && (
            <div className="mt-1.5 flex items-center gap-2 text-xs text-text-muted">
              <span className="px-1.5 py-0.5 rounded bg-surface-overlay text-[10px] font-mono font-semibold uppercase">
                {txCurrency}
              </span>
              {approxBaseAmountMinor !== null && (
                <span>
                  ≈ {formatMoney(approxBaseAmountMinor, baseCurrency, locale)} at today&apos;s rate
                </span>
              )}
            </div>
          )}

          {budgetWarning && (
            <div className="mt-2.5 p-2.5 bg-danger/10 border border-danger/30 rounded-xl flex items-center gap-2 text-danger text-xs font-semibold">
              <AlertTriangle size={15} className="shrink-0" />
              <span>{budgetWarning}</span>
            </div>
          )}
        </div>
      </Card>

      {/* Calculator Keypad (hidden on desktop unless toggled) */}
      {showKeypad && (
        <Card className="p-3 sm:p-4 space-y-2 border-primary/40">
          <div className="flex items-center justify-between border-b border-border/50 pb-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-text-muted">
              {t('transactions.amountKeypad', 'Amount')}
            </span>
            <button
              type="button"
              onClick={() => setShowKeypad(false)}
              className="p-1 text-text-muted hover:text-text"
              aria-label={t('common.close', 'Close')}
            >
              <X size={15} />
            </button>
          </div>
          <Keypad
            value={amountExpr}
            currency={txCurrency}
            onChange={setAmountExpr}
            onConfirm={onKeypadDone}
          />
        </Card>
      )}
    </div>
  )
}
