import React from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { HandCoins, Pencil } from 'lucide-react'
import type { Account, PersonEntry } from '@sanchay/shared'
import type { LedgerRow } from '../../../domain/people'
import { formatMoney } from '../../../lib/money'
import { Amount, Badge } from '../../../ui'

export interface IouHistoryLegendProps {
  className?: string
}

export function IouHistoryLegend({ className = '' }: IouHistoryLegendProps) {
  const { t } = useTranslation()
  return (
    <p
      data-testid="iou-history-legend"
      className={`text-xs text-text-muted flex items-center gap-x-2 gap-y-0.5 flex-wrap ${className}`}
    >
      <span className="inline-flex items-center gap-1">
        <span className="font-bold text-income">+</span>
        <span>{t('people.legendMore', 'they owe you more')}</span>
      </span>
      <span aria-hidden="true">·</span>
      <span className="inline-flex items-center gap-1">
        <span className="font-bold text-expense">-</span>
        <span>{t('people.legendLess', 'they owe you less')}</span>
      </span>
    </p>
  )
}

export function getIouTxCashCaption(
  row: Extract<LedgerRow, { kind: 'transaction' }>,
  accountName: string,
  t: TFunction,
): string {
  if (row.ref.type === 'income') {
    return t('people.receivedInAccount', 'Received in {{account}}', { account: accountName })
  }
  return t('people.paidFromAccount', 'Paid from {{account}}', { account: accountName })
}

export function getIouTxDefaultTitle(
  row: Extract<LedgerRow, { kind: 'transaction' }>,
  t: TFunction,
): string {
  if (row.direction === 'lent') return t('people.txLent', 'Lent')
  if (row.direction === 'borrowed') return t('people.txBorrowed', 'Borrowed')
  if (row.ref.type === 'income') return t('people.txSettlementReceived', 'Settlement received')
  if (row.ref.type === 'expense') return t('people.txSettlementPaid', 'Settlement paid')
  return t('people.dirSettled', 'Settlement')
}

export function getIouBalanceTone(deltaMinor: number): 'income' | 'expense' | 'neutral' {
  if (deltaMinor > 0) return 'income'
  if (deltaMinor < 0) return 'expense'
  return 'neutral'
}

export function getIouAmountAriaLabel(
  deltaMinor: number,
  currency: string,
  locale: string,
  hideBalances: boolean,
  t: TFunction,
): string {
  if (hideBalances) return t('people.hiddenBalance', 'Hidden Balance')
  const formatted = formatMoney(Math.abs(deltaMinor), currency, locale)
  if (deltaMinor > 0) {
    return t('people.ariaOweMore', 'they owe you {{amount}} more', { amount: formatted })
  }
  if (deltaMinor < 0) {
    return t('people.ariaOweLess', 'they owe you {{amount}} less', { amount: formatted })
  }
  return formatted
}

export interface IouHistoryRowProps {
  row: LedgerRow
  account?: Account | undefined
  baseCurrency: string
  locale: string
  hideBalances: boolean
  onEditEntry?: ((entry: PersonEntry) => void) | undefined
}

/**
 * Single sign & color convention for every row in a person's IOU history.
 * Sign and tone strictly follow `row.deltaMinor` (effect on the person's balance):
 *   + (green / income token)  = they owe you more
 *   - (red / expense token)   = they owe you less
 */
export function IouHistoryRow({
  row,
  account,
  baseCurrency,
  locale,
  hideBalances,
  onEditEntry,
}: IouHistoryRowProps) {
  const { t } = useTranslation()
  const tone = getIouBalanceTone(row.deltaMinor)
  const amountAriaLabel = getIouAmountAriaLabel(
    row.deltaMinor,
    baseCurrency,
    locale,
    hideBalances,
    t,
  )

  if (row.kind === 'entry') {
    return (
      <div
        data-testid={`iou-row-entry-${row.id}`}
        className="px-4 py-3 flex items-center justify-between gap-3"
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-medium text-text truncate">
              {row.note ||
                (row.direction === 'gave'
                  ? t('people.youGave', 'You gave')
                  : t('people.youGot', 'You got'))}
            </span>
            <Badge variant="neutral" size="sm">
              {t('people.noAccountBadge', 'No account')}
            </Badge>
          </div>
          <span className="text-xs text-text-muted tabular-nums block mt-0.5">
            {row.occurredOn}
            {row.occurredTime ? ` · ${row.occurredTime}` : ''}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {hideBalances ? (
            <span
              aria-label={amountAriaLabel}
              className="text-sm font-bold text-text font-mono tracking-widest select-none"
            >
              ••••••
            </span>
          ) : (
            <span aria-label={amountAriaLabel}>
              <Amount
                minor={row.deltaMinor}
                currency={baseCurrency}
                tone={tone}
                showSign={row.deltaMinor !== 0}
                hideable={false}
                className="text-sm font-bold tabular-nums"
              />
            </span>
          )}
          {onEditEntry && (
            <button
              type="button"
              aria-label={t('common.edit', 'Edit')}
              onClick={() => onEditEntry(row.ref)}
              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-text-muted hover:text-text hover:bg-surface-overlay"
            >
              <Pencil size={13} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    )
  }

  const accountName = account ? account.name : t('people.linkedAccount', 'Account')
  const title = row.note || getIouTxDefaultTitle(row, t)
  const cashCaption = getIouTxCashCaption(row, accountName, t)

  return (
    <Link
      to={`/transactions/${row.ref.id}`}
      data-testid={`iou-row-tx-${row.id}`}
      className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-surface-overlay/40 transition-colors"
    >
      <div className="flex items-start gap-2.5 min-w-0 flex-1">
        <div className="w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0 mt-0.5">
          <HandCoins size={15} aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <span className="text-sm font-medium text-text block truncate">{title}</span>
          <span className="text-xs text-text-muted tabular-nums block mt-0.5 truncate">
            {row.occurredOn}
            {row.occurredTime ? ` · ${row.occurredTime}` : ''}
            {` · ${cashCaption}`}
          </span>
        </div>
      </div>
      <div className="shrink-0">
        {hideBalances ? (
          <span
            aria-label={amountAriaLabel}
            className="text-sm font-bold text-text font-mono tracking-widest select-none"
          >
            ••••••
          </span>
        ) : (
          <span aria-label={amountAriaLabel}>
            <Amount
              minor={row.deltaMinor}
              currency={baseCurrency}
              tone={tone}
              showSign={row.deltaMinor !== 0}
              hideable={false}
              className="text-sm font-bold tabular-nums"
            />
          </span>
        )}
      </div>
    </Link>
  )
}
