import React, { useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowUpDown, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Pencil, Search } from 'lucide-react'
import type { Account, TransactionType } from '@sanchay/shared'
import { Card, Input, useHorizontalScroll } from '../../../ui'
import { formatMoney } from '../../../lib/money'
import { lightTap } from '../../../lib/haptics'
import { cn } from '../../../lib/cn'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { groupAccountsByOrder } from '../../accounts/lib/accountGroups'

export type TransferSlot = 'from' | 'to' | null

export interface AccountGridPickerProps {
  type: TransactionType
  accounts: Account[]
  quickAccounts?: Account[] | undefined
  accountBalances?: Map<string, number> | undefined
  locale?: string | undefined
  accountId: string
  toAccountId: string
  toAmountExpr: string
  activeAccountCurrency?: string | undefined
  toAccountCurrency?: string | undefined
  isOpen: boolean
  onToggleOpen: () => void
  onSelectAccount: (accId: string) => void
  onSelectToAccount: (accId: string) => void
  onToAmountChange: (expr: string) => void
  onCollapseKeypad: () => void
  activeTransferSlot?: TransferSlot | undefined
  onSelectTransferSlot?: ((slot: TransferSlot) => void) | undefined
  onSwapTransferAccounts?: (() => void) | undefined
}

export function AccountGridPicker({
  type,
  accounts,
  quickAccounts,
  accountBalances,
  locale = 'en-IN',
  accountId,
  toAccountId,
  toAmountExpr,
  activeAccountCurrency,
  toAccountCurrency,
  isOpen,
  onToggleOpen,
  onSelectAccount,
  onSelectToAccount,
  onToAmountChange,
  onCollapseKeypad,
  activeTransferSlot = 'from',
  onSelectTransferSlot,
  onSwapTransferAccounts,
}: AccountGridPickerProps) {
  const { t } = useTranslation()
  const { accountGroupOrder } = useSettingsStore()
  const [filterQuery, setFilterQuery] = useState('')
  const mruScrollRef = useRef<HTMLDivElement>(null)
  const { canScrollLeft, canScrollRight, scrollByAmount } = useHorizontalScroll(mruScrollRef, [
    accounts.length,
    isOpen,
    type,
  ])

  const fromAccount = useMemo(
    () => accounts.find((a) => a.id === accountId),
    [accounts, accountId],
  )
  const toAccount = useMemo(
    () => accounts.find((a) => a.id === toAccountId),
    [accounts, toAccountId],
  )

  const filteredAccounts = useMemo(() => {
    const q = filterQuery.trim().toLowerCase()
    if (!q) return accounts
    return accounts.filter((a) => a.name.toLowerCase().includes(q))
  }, [accounts, filterQuery])

  const isTransfer = type === 'transfer'
  const showSinglePickerGrid = isTransfer ? activeTransferSlot !== null : isOpen

  const pickerList = useMemo(() => {
    if (isTransfer && activeTransferSlot === 'to') {
      return filteredAccounts.filter((a) => a.id !== accountId)
    }
    return filteredAccounts
  }, [isTransfer, activeTransferSlot, filteredAccounts, accountId])

  const groupedAccounts = useMemo(
    () => groupAccountsByOrder(pickerList, accountGroupOrder),
    [pickerList, accountGroupOrder],
  )

  const mruAccounts = useMemo(() => {
    const active = accounts.filter((a) => !a.deletedAt && !a.archivedAt)
    if (quickAccounts && quickAccounts.length > 0) return quickAccounts.slice(0, 4)
    const slice = active.slice(0, 4)
    if (accountId && !slice.some((a) => a.id === accountId)) {
      const selected = active.find((a) => a.id === accountId)
      if (selected) {
        return slice.length >= 4 ? [...slice.slice(0, 3), selected] : [...slice, selected]
      }
    }
    return slice
  }, [accounts, quickAccounts, accountId])

  const selectedBalance = fromAccount
    ? accountBalances?.get(fromAccount.id) ?? fromAccount.openingBalanceMinor
    : null

  return (
    <Card className="overflow-hidden p-0">
      <div className="flex items-center justify-between bg-surface-elevated px-3.5 py-2 border-b border-border/60 gap-2">
        <div className="min-w-0 flex items-center gap-2">
          <span className="text-xs font-semibold text-text shrink-0">
            {isTransfer
              ? t('transactions.transferAccounts', 'Transfer Accounts')
              : t('transaction.account', 'Account')}
          </span>
          {!isTransfer && fromAccount && (
            <span className="text-xs text-text-muted truncate">
              {fromAccount.name}
              {selectedBalance !== null
                ? ` · ${formatMoney(selectedBalance, fromAccount.currency, locale)}`
                : ` (${fromAccount.currency})`}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Link
            to="/accounts"
            className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-xs text-text-muted hover:text-primary"
          >
            <Pencil size={12} />
            <span>{t('common.edit', 'Edit')}</span>
          </Link>
          {!isTransfer && (
            <button
              type="button"
              data-testid="account-change-toggle"
              aria-expanded={isOpen}
              onClick={onToggleOpen}
              className="inline-flex items-center gap-1 rounded-lg border border-border/70 bg-surface px-2.5 py-1 min-h-[36px] text-xs font-semibold text-primary hover:bg-surface-overlay transition-colors"
            >
              <span>{isOpen ? t('common.hide', 'Hide') : t('common.change', 'Change')}</span>
              {isOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>
          )}
        </div>
      </div>

      {/* Collapsed single-row MRU chips (1-tap quick switch for non-transfer) */}
      {!isTransfer && !isOpen && mruAccounts.length > 0 && (
        <div className="relative flex items-center gap-1 px-3 py-2">
          {canScrollLeft && (
            <button
              type="button"
              onClick={() => scrollByAmount(-180)}
              aria-label={t('common.scrollLeft', 'Scroll left')}
              className="hidden md:inline-flex items-center justify-center w-6 h-6 rounded-md border border-border bg-surface text-text-muted hover:text-text hover:bg-surface-overlay shrink-0"
            >
              <ChevronLeft size={13} />
            </button>
          )}
          <div
            ref={mruScrollRef}
            role="group"
            aria-label={t('transaction.account', 'Account')}
            className="flex flex-1 min-w-0 flex-nowrap items-center gap-1.5 overflow-x-auto no-scrollbar"
          >
          {mruAccounts.map((acc) => {
            const isSelected = accountId === acc.id
            const bal = accountBalances?.get(acc.id) ?? acc.openingBalanceMinor
            return (
              <button
                key={acc.id}
                type="button"
                data-testid={`from-account-${acc.id}`}
                aria-pressed={isSelected}
                title={`${acc.name} (${formatMoney(bal, acc.currency, locale)})`}
                onClick={() => {
                  lightTap()
                  onSelectAccount(acc.id)
                }}
                className={cn(
                  'inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-xl border text-xs font-medium whitespace-nowrap shrink-0 transition-colors',
                  isSelected
                    ? 'border-primary bg-primary/12 text-primary font-semibold'
                    : 'border-border bg-surface text-text hover:bg-surface-overlay',
                )}
              >
                <span className="truncate max-w-[8rem]">{acc.name}</span>
                {acc.currency !== activeAccountCurrency && (
                  <span className="text-xs text-text-muted">({acc.currency})</span>
                )}
              </button>
            )
          })}
          {accounts.length > mruAccounts.length && (
            <button
              type="button"
              onClick={onToggleOpen}
              className="inline-flex items-center gap-1 min-h-[44px] sm:min-h-[36px] px-2.5 py-1.5 rounded-xl border border-dashed border-border bg-surface-overlay/50 text-xs font-semibold text-text-muted hover:text-text whitespace-nowrap shrink-0 transition-colors"
            >
              <span>{t('transactions.all', 'All')}</span>
              <ChevronDown size={13} />
            </button>
          )}
          </div>
          {canScrollRight && (
            <button
              type="button"
              onClick={() => scrollByAmount(180)}
              aria-label={t('common.scrollRight', 'Scroll right')}
              className="hidden md:inline-flex items-center justify-center w-6 h-6 rounded-md border border-border bg-surface text-text-muted hover:text-text hover:bg-surface-overlay shrink-0"
            >
              <ChevronRight size={13} />
            </button>
          )}
        </div>
      )}

      {/* Transfer Mode: Two compact selector rows (From / To) + Swap button, single active grid below */}
      {isTransfer && (
        <div className="p-2.5 bg-surface-overlay/30 border-b border-border/60 space-y-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="transfer-from-selector"
              onClick={() =>
                onSelectTransferSlot?.(activeTransferSlot === 'from' ? null : 'from')
              }
              aria-expanded={activeTransferSlot === 'from'}
              className={cn(
                'flex-1 min-w-0 flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left transition-colors',
                activeTransferSlot === 'from'
                  ? 'border-primary bg-primary/8 ring-1 ring-primary/30'
                  : 'border-border bg-surface hover:bg-surface-overlay',
              )}
            >
              <div className="min-w-0">
                <span className="text-xs font-semibold text-text-muted block">
                  {t('transactions.fromAccount', 'From Account')}
                </span>
                <span className="text-xs font-bold text-text truncate block">
                  {fromAccount ? `${fromAccount.name} (${fromAccount.currency})` : t('common.select', 'Select')}
                </span>
              </div>
              {activeTransferSlot === 'from' ? (
                <ChevronUp size={14} className="text-primary shrink-0" />
              ) : (
                <ChevronDown size={14} className="text-text-muted shrink-0" />
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                lightTap()
                onSwapTransferAccounts?.()
              }}
              aria-label={t('transactions.swapAccounts', 'Swap From and To accounts')}
              title={t('transactions.swapAccounts', 'Swap From and To accounts')}
              className="p-2 rounded-xl border border-border bg-surface hover:bg-surface-overlay hover:border-primary/50 text-text-muted hover:text-primary transition-colors shrink-0"
            >
              <ArrowUpDown size={15} />
            </button>

            <button
              type="button"
              data-testid="transfer-to-selector"
              onClick={() =>
                onSelectTransferSlot?.(activeTransferSlot === 'to' ? null : 'to')
              }
              aria-expanded={activeTransferSlot === 'to'}
              className={cn(
                'flex-1 min-w-0 flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left transition-colors',
                activeTransferSlot === 'to'
                  ? 'border-primary bg-primary/8 ring-1 ring-primary/30'
                  : 'border-border bg-surface hover:bg-surface-overlay',
              )}
            >
              <div className="min-w-0">
                <span className="text-xs font-semibold text-text-muted block">
                  {t('transactions.toAccount', 'To Account')}
                </span>
                <span className="text-xs font-bold text-text truncate block">
                  {toAccount ? `${toAccount.name} (${toAccount.currency})` : t('common.select', 'Select')}
                </span>
              </div>
              {activeTransferSlot === 'to' ? (
                <ChevronUp size={14} className="text-primary shrink-0" />
              ) : (
                <ChevronDown size={14} className="text-text-muted shrink-0" />
              )}
            </button>
          </div>
        </div>
      )}

      {showSinglePickerGrid && (
        <div className="max-h-72 overflow-y-auto p-2 space-y-2">
          {accounts.length > 6 && (
            <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-border/50 bg-surface sticky top-0 z-10">
              <Search size={13} className="text-text-muted shrink-0" />
              <input
                type="text"
                value={filterQuery}
                onChange={(e) => setFilterQuery(e.target.value)}
                placeholder={t('transactions.searchAccount', 'Filter accounts…')}
                aria-label={t('transactions.searchAccount', 'Filter accounts')}
                className="w-full bg-transparent text-xs text-text placeholder:text-text-muted focus:outline-none"
              />
            </div>
          )}

          {isTransfer && (
            <div className="px-1 text-xs font-semibold text-primary">
              {activeTransferSlot === 'to'
                ? t('transactions.pickingToAccount', 'Select destination (To) account')
                : t('transactions.pickingFromAccount', 'Select source (From) account')}
            </div>
          )}

          {groupedAccounts.map(({ def, items }) => {
            const selectingTo = isTransfer && activeTransferSlot === 'to'
            return (
              <div
                key={def.id}
                className={cn(
                  'rounded-xl border border-border/60 overflow-hidden bg-surface-elevated/40',
                  def.borderClass,
                )}
              >
                <div className="px-2.5 py-1.5 bg-surface-overlay/45 border-b border-border/40 text-xs font-bold text-text-muted flex items-center gap-1.5">
                  <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', def.dotClass)} />
                  <span>{t(def.titleKey, def.fallbackTitle)}</span>
                </div>
                <div className="p-1.5 grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                  {items.map((acc) => {
                    const isSelected = selectingTo
                      ? toAccountId === acc.id
                      : accountId === acc.id
                    return (
                      <button
                        key={acc.id}
                        type="button"
                        data-testid={`${selectingTo ? 'to-account' : 'from-account'}-${acc.id}`}
                        onClick={() => {
                          lightTap()
                          if (selectingTo) {
                            onSelectToAccount(acc.id)
                          } else {
                            onSelectAccount(acc.id)
                          }
                        }}
                        className={cn(
                          'flex flex-col items-center justify-center px-2 py-2 min-h-[44px] rounded-lg border text-center transition-colors',
                          isSelected
                            ? 'border-primary/60 bg-primary/12 text-primary font-semibold'
                            : 'border-border/50 bg-surface text-text hover:bg-surface-overlay',
                        )}
                      >
                        <span className="text-xs truncate max-w-full">{acc.name}</span>
                        <span className="text-xs text-text-muted">
                          {acc.currency}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {isTransfer &&
        toAccountCurrency &&
        activeAccountCurrency &&
        toAccountCurrency !== activeAccountCurrency && (
          <div className="p-3 border-t border-border/40">
            <Input
              type="text"
              inputMode="decimal"
              label={t('transactions.destinationAmount', {
                currency: toAccountCurrency,
                defaultValue: `Destination Amount (${toAccountCurrency})`,
              })}
              placeholder={t(
                'transactions.autoConvertedPlaceholder',
                'Auto-converted if left blank',
              )}
              value={toAmountExpr}
              onFocus={onCollapseKeypad}
              onChange={(e) => onToAmountChange(e.target.value)}
              className="h-9 text-sm"
            />
          </div>
        )}
    </Card>
  )
}
