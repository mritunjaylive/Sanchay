import React, { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowUpDown, ChevronDown, ChevronUp, Pencil, Search } from 'lucide-react'
import type { Account, TransactionType } from '@sanchay/shared'
import { Card, Input } from '../../../ui'
import { lightTap } from '../../../lib/haptics'
import { cn } from '../../../lib/cn'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { groupAccountsByOrder } from '../../accounts/lib/accountGroups'

export type TransferSlot = 'from' | 'to' | null

export interface AccountGridPickerProps {
  type: TransactionType
  accounts: Account[]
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

  return (
    <Card className="overflow-hidden p-0">
      <div className="flex items-center justify-between bg-surface-elevated px-3.5 py-2.5 border-b border-border/60 gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-text shrink-0">
          {isTransfer
            ? t('transactions.transferAccounts', 'Transfer Accounts')
            : t('transaction.account', 'Account')}
        </span>
        <div className="flex items-center gap-2">
          <Link
            to="/accounts"
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-text-secondary hover:text-primary"
          >
            <Pencil size={12} />
            <span>{t('common.edit', 'Edit')}</span>
          </Link>
          {!isTransfer && (
            <button
              type="button"
              onClick={onToggleOpen}
              className="p-0.5 text-text-muted hover:text-text"
              aria-label={t('common.toggle', 'Toggle')}
            >
              {isOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            </button>
          )}
        </div>
      </div>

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
                <span className="text-[10px] font-semibold uppercase tracking-wider text-text-muted block">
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
              className="p-2 rounded-xl border border-border bg-surface hover:bg-surface-overlay hover:border-primary/50 text-text-secondary hover:text-primary transition-colors shrink-0"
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
                <span className="text-[10px] font-semibold uppercase tracking-wider text-text-muted block">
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
            <div className="px-1 text-[11px] font-semibold text-primary">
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
                  'rounded-lg border border-border/60 overflow-hidden',
                  def.borderClass,
                )}
              >
                <div className="px-2.5 py-1 bg-surface-overlay/45 text-[10px] font-bold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
                  <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', def.dotClass)} />
                  <span>{t(def.titleKey, def.fallbackTitle)}</span>
                </div>
                <div className="grid grid-cols-3 divide-x divide-y divide-border/40">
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
                          'flex flex-col items-center justify-center px-2 py-2.5 text-center transition-colors',
                          isSelected
                            ? 'bg-primary/12 text-primary font-semibold'
                            : 'bg-surface text-text hover:bg-surface-overlay',
                        )}
                      >
                        <span className="text-xs truncate max-w-full">{acc.name}</span>
                        <span className="text-[10px] text-text-muted uppercase">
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
