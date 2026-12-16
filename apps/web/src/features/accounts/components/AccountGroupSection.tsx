import React from 'react'
import { useTranslation } from 'react-i18next'
import {
  Landmark,
  Banknote,
  Smartphone,
  CreditCard as CreditCardIcon,
  Building,
  PiggyBank,
  EyeOff,
  Archive,
  ChevronUp,
  ChevronDown,
} from 'lucide-react'
import { Card, Amount } from '../../../ui'
import { accountBalance, getInvestmentValuation } from '../../../domain/balance'
import { getCreditCardSummary } from '../../../domain/creditCards'
import { formatMoney } from '../../../lib/money'
import { cn } from '../../../lib/cn'
import type { Account, AccountKind, Transaction } from '@sanchay/shared'
import type { AccountGroupKey } from '../lib/accountGroups'

export interface AccountLedgerGroup {
  id: AccountGroupKey
  title: string
  isLiability?: boolean | undefined
  isCreditTwoCol?: boolean | undefined
  borderClass: string
  dotClass: string
  items: Account[]
  subtotalBase: number
  subtotalPayableBase?: number | undefined
  subtotalUnbilledBase?: number | undefined
}

interface AccountGroupSectionProps {
  group: AccountLedgerGroup
  transactions: Transaction[] | undefined
  baseCurrency: string
  locale: string
  onSelectAccount: (accountId: string) => void
  isReorderMode?: boolean | undefined
  canMoveGroupUp?: boolean | undefined
  canMoveGroupDown?: boolean | undefined
  onMoveGroup?: ((direction: 'up' | 'down') => void) | undefined
  onMoveAccount?: ((accountId: string, direction: 'up' | 'down') => void) | undefined
}

function renderKindIcon(kind: AccountKind) {
  switch (kind) {
    case 'bank':
      return <Landmark size={14} />
    case 'cash':
      return <Banknote size={14} />
    case 'wallet':
      return <Smartphone size={14} />
    case 'savings':
      return <PiggyBank size={14} />
    case 'credit_card':
    case 'pay_later':
      return <CreditCardIcon size={14} />
    case 'loan':
      return <Building size={14} />
    default:
      return <Landmark size={14} />
  }
}

export const AccountGroupSection: React.FC<AccountGroupSectionProps> = ({
  group,
  transactions,
  baseCurrency,
  locale,
  onSelectAccount,
  isReorderMode = false,
  canMoveGroupUp = false,
  canMoveGroupDown = false,
  onMoveGroup,
  onMoveAccount,
}) => {
  const { t } = useTranslation()

  const handleKeyDown = (e: React.KeyboardEvent, accountId: string) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onSelectAccount(accountId)
    }
  }

  return (
    <Card className={cn('p-0 overflow-hidden', group.borderClass)}>
      <div
        className={cn(
          'flex items-center justify-between bg-surface-elevated px-4 py-2.5 border-b border-border/60 gap-2',
        )}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className={cn('w-2 h-2 rounded-full shrink-0', group.dotClass)} />
          <span className="text-xs sm:text-sm font-semibold text-text truncate">{group.title}</span>
          {isReorderMode && onMoveGroup && (
            <div className="flex items-center gap-0.5 ml-1">
              <button
                type="button"
                disabled={!canMoveGroupUp}
                onClick={() => onMoveGroup('up')}
                aria-label={t('accounts.moveGroupUp', 'Move group up')}
                className="p-0.5 rounded border border-border bg-surface text-text-muted hover:text-text disabled:opacity-30"
              >
                <ChevronUp size={12} />
              </button>
              <button
                type="button"
                disabled={!canMoveGroupDown}
                onClick={() => onMoveGroup('down')}
                aria-label={t('accounts.moveGroupDown', 'Move group down')}
                className="p-0.5 rounded border border-border bg-surface text-text-muted hover:text-text disabled:opacity-30"
              >
                <ChevronDown size={12} />
              </button>
            </div>
          )}
        </div>

        {group.isCreditTwoCol ? (
          <div className="hidden sm:grid sm:grid-cols-[120px_120px] gap-2 text-right tabular-nums shrink-0">
            <Amount
              minor={group.subtotalPayableBase ?? 0}
              currency={baseCurrency}
              tone="neutral"
              showSign={false}
              className="text-xs sm:text-sm font-bold text-rose-600 dark:text-rose-400"
            />
            <Amount
              minor={group.subtotalUnbilledBase ?? 0}
              currency={baseCurrency}
              tone="neutral"
              showSign={false}
              className="text-xs sm:text-sm font-bold text-text"
            />
          </div>
        ) : (
          <Amount
            minor={group.subtotalBase}
            currency={baseCurrency}
            tone="neutral"
            showSign={false}
            className={cn(
              'text-xs sm:text-sm font-bold tabular-nums shrink-0',
              group.isLiability ? 'text-rose-600 dark:text-rose-400' : 'text-blue-600 dark:text-blue-400',
            )}
          />
        )}
      </div>

      {group.isCreditTwoCol && (
        <div className="hidden sm:grid sm:grid-cols-[minmax(0,1fr)_120px_120px] items-center gap-2 px-4 py-2 border-b border-border/40 bg-surface-overlay/40 text-xs font-semibold uppercase tracking-wider text-text-muted">
          <span>{group.title}</span>
          <span className="text-right">{t('accounts.balancePayable', 'Balance Payable')}</span>
          <span className="text-right">{t('accounts.outstBalance', 'Outst. Balance')}</span>
        </div>
      )}

      <div className="divide-y divide-border/40">
        {group.items.map((account, idx) => {
          const currentBalance = transactions
            ? accountBalance(account, transactions)
            : account.openingBalanceMinor
          const canMoveUp = idx > 0
          const canMoveDown = idx < group.items.length - 1

          const reorderControls = isReorderMode && onMoveAccount && (
            <div
              className="flex items-center gap-0.5 shrink-0"
              onClick={(e) => e.stopPropagation()}
              role="presentation"
            >
              <button
                type="button"
                disabled={!canMoveUp}
                onClick={() => onMoveAccount(account.id, 'up')}
                aria-label={t('accounts.moveUp', 'Move account up')}
                className="p-1 rounded border border-border bg-surface text-text-muted hover:text-text disabled:opacity-30"
              >
                <ChevronUp size={12} />
              </button>
              <button
                type="button"
                disabled={!canMoveDown}
                onClick={() => onMoveAccount(account.id, 'down')}
                aria-label={t('accounts.moveDown', 'Move account down')}
                className="p-1 rounded border border-border bg-surface text-text-muted hover:text-text disabled:opacity-30"
              >
                <ChevronDown size={12} />
              </button>
            </div>
          )

          if (group.isCreditTwoCol) {
            const summary = transactions ? getCreditCardSummary(account, transactions) : null
            const creditLimit = account.creditLimitMinor ?? 0
            const utilization = summary?.utilizationPercent ?? 0
            const payableMinor = summary?.payableMinor ?? 0
            const unbilledMinor =
              summary?.unbilledMinor ?? (currentBalance < 0 ? Math.abs(currentBalance) : 0)

            return (
              <div
                key={account.id}
                onClick={() => !isReorderMode && onSelectAccount(account.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => !isReorderMode && handleKeyDown(e, account.id)}
                className="cursor-pointer px-4 py-3.5 hover:bg-surface-overlay/70 active:scale-[0.98] transition-all space-y-2"
              >
                <div className="flex flex-col gap-2 sm:grid sm:grid-cols-[minmax(0,1fr)_120px_120px] sm:items-center sm:gap-2">
                  <div className="min-w-0 flex items-center gap-3">
                    {reorderControls}
                    <div className="w-9 h-9 rounded-xl bg-surface-overlay border border-border/70 text-text flex items-center justify-center shrink-0">
                      <CreditCardIcon size={16} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-[15px] sm:text-base text-text truncate">
                          {account.name}
                        </span>
                        {account.excludeFromNetWorth && (
                          <EyeOff size={12} className="text-text-muted shrink-0" />
                        )}
                        {account.archivedAt && (
                          <Archive size={12} className="text-text-muted shrink-0" />
                        )}
                      </div>
                      {summary?.paymentDueDate && (
                        <span className="text-xs text-text-muted block">
                          {t('accounts.dueLabel', 'Due')}: {summary.paymentDueDate}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Mobile stacked payable / outstanding row so long INR values never collide */}
                  <div className="grid grid-cols-2 gap-3 pl-12 sm:hidden">
                    <div className="min-w-0">
                      <span className="text-xs text-text-muted block truncate">
                        {t('accounts.balancePayable', 'Balance Payable')}
                      </span>
                      {payableMinor > 0 ? (
                        <Amount
                          minor={payableMinor}
                          currency={account.currency}
                          tone="neutral"
                          size="sm"
                          showSign={false}
                          className="text-[15px] font-bold text-rose-600 dark:text-rose-400 tabular-nums"
                        />
                      ) : (
                        <span className="text-[15px] text-text-muted">-</span>
                      )}
                    </div>
                    <div className="min-w-0 text-right">
                      <span className="text-xs text-text-muted block truncate">
                        {t('accounts.outstBalance', 'Outst. Balance')}
                      </span>
                      <Amount
                        minor={unbilledMinor}
                        currency={account.currency}
                        tone="neutral"
                        size="sm"
                        showSign={false}
                        className="text-[15px] font-bold text-text tabular-nums"
                      />
                    </div>
                  </div>

                  <div className="hidden sm:block text-right tabular-nums">
                    {payableMinor > 0 ? (
                      <Amount
                        minor={payableMinor}
                        currency={account.currency}
                        tone="neutral"
                        size="sm"
                        showSign={false}
                        className="font-bold text-rose-600 dark:text-rose-400 text-[15px]"
                      />
                    ) : (
                      <span className="text-sm text-text-muted">-</span>
                    )}
                  </div>

                  <div className="hidden sm:block text-right tabular-nums">
                    <Amount
                      minor={unbilledMinor}
                      currency={account.currency}
                      tone="neutral"
                      size="sm"
                      showSign={false}
                      className="font-bold text-text text-[15px]"
                    />
                  </div>
                </div>

                {creditLimit > 0 && (
                  <div className="pl-12 flex items-center gap-2 flex-wrap">
                    <div className="flex-1 min-w-[80px] h-1.5 bg-surface-overlay rounded-full overflow-hidden">
                      <div
                        className={cn(
                          'h-full rounded-full',
                          utilization > 80
                            ? 'bg-danger'
                            : utilization > 50
                              ? 'bg-amber-400'
                              : 'bg-success',
                        )}
                        style={{ width: `${Math.min(100, utilization)}%` }}
                      />
                    </div>
                    <span className="text-xs text-text-muted tabular-nums shrink-0">
                      {t('accounts.limitLabel', 'Limit')}:{' '}
                      {formatMoney(creditLimit, account.currency, locale)}
                    </span>
                  </div>
                )}
              </div>
            )
          }

          const isInvestment = account.kind === 'investment'
          const inv =
            isInvestment && transactions ? getInvestmentValuation(account, transactions) : null

          return (
            <div
              key={account.id}
              onClick={() => !isReorderMode && onSelectAccount(account.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => !isReorderMode && handleKeyDown(e, account.id)}
              className="cursor-pointer px-4 py-3.5 hover:bg-surface-overlay/70 active:scale-[0.98] transition-all flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                {reorderControls}
                <div className="w-9 h-9 rounded-xl bg-surface-overlay border border-border/70 text-text flex items-center justify-center shrink-0">
                  {renderKindIcon(account.kind as AccountKind)}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-[15px] sm:text-base text-text truncate">
                      {account.name}
                    </span>
                    {account.currency !== baseCurrency && (
                      <span className="text-xs font-mono uppercase px-1.5 rounded bg-surface-overlay text-text-muted">
                        {account.currency}
                      </span>
                    )}
                    {account.excludeFromNetWorth && (
                      <EyeOff size={12} className="text-text-muted shrink-0" />
                    )}
                    {account.archivedAt && (
                      <Archive size={12} className="text-text-muted shrink-0" />
                    )}
                  </div>
                  {inv && inv.hasMarketValue && (
                    <div className="flex items-center gap-2 text-xs text-text-muted mt-0.5 tabular-nums flex-wrap">
                      <span>
                        {t('accounts.invested', 'Invested')}:{' '}
                        {formatMoney(inv.investedMinor, account.currency, locale)}
                      </span>
                      <span
                        className={cn(
                          'font-semibold px-1.5 py-0.5 rounded-full',
                          inv.gainLossMinor >= 0
                            ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                            : 'bg-rose-500/10 text-rose-700 dark:text-rose-400',
                        )}
                      >
                        {inv.gainLossMinor >= 0 ? '+' : ''}
                        {formatMoney(inv.gainLossMinor, account.currency, locale)}
                        {inv.gainLossPercent !== null
                          ? ` (${inv.gainLossMinor >= 0 ? '+' : ''}${inv.gainLossPercent}%)`
                          : ''}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <Amount
                minor={inv && inv.hasMarketValue ? inv.currentValueMinor : currentBalance}
                currency={account.currency}
                tone={(inv && inv.hasMarketValue ? inv.currentValueMinor : currentBalance) < 0 ? 'danger' : 'neutral'}
                size="sm"
                showSign={(inv && inv.hasMarketValue ? inv.currentValueMinor : currentBalance) < 0}
                className={cn(
                  'text-[15px] sm:text-base font-bold shrink-0 tabular-nums',
                  (inv && inv.hasMarketValue ? inv.currentValueMinor : currentBalance) < 0
                    ? 'text-danger'
                    : 'text-text',
                )}
              />
            </div>
          )
        })}
      </div>
    </Card>
  )
}
