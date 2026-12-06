import React, { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ChevronDown, ChevronUp, Pencil, Search } from 'lucide-react'
import type { Account, AccountKind, TransactionType } from '@sanchay/shared'
import { Card, Input } from '../../../ui'
import { lightTap } from '../../../lib/haptics'
import { cn } from '../../../lib/cn'

type AccountBucketKey = 'cash_banks' | 'cards' | 'wallets' | 'investments' | 'other'

function bucketForKind(kind: AccountKind): AccountBucketKey {
  if (kind === 'cash' || kind === 'bank' || kind === 'savings') return 'cash_banks'
  if (kind === 'credit_card' || kind === 'pay_later' || kind === 'loan' || kind === 'other_liability') {
    return 'cards'
  }
  if (kind === 'wallet') return 'wallets'
  if (kind === 'investment') return 'investments'
  return 'other'
}

const BUCKET_ORDER: Array<{ key: AccountBucketKey; labelKey: string; fallback: string }> = [
  { key: 'cash_banks', labelKey: 'accounts.groupCashBanks', fallback: 'Cash & Banks' },
  { key: 'cards', labelKey: 'accounts.groupCardsPayLater', fallback: 'Cards & Credit' },
  { key: 'wallets', labelKey: 'accounts.groupWallets', fallback: 'Wallets' },
  { key: 'investments', labelKey: 'accounts.groupInvestments', fallback: 'Investments' },
  { key: 'other', labelKey: 'accounts.groupOther', fallback: 'Other' },
]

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
}

function groupAccounts(list: Account[]) {
  const map = new Map<AccountBucketKey, Account[]>()
  for (const acc of list) {
    const key = bucketForKind(acc.kind as AccountKind)
    const bucket = map.get(key) ?? []
    bucket.push(acc)
    map.set(key, bucket)
  }
  return BUCKET_ORDER.filter((b) => (map.get(b.key)?.length ?? 0) > 0).map((b) => ({
    ...b,
    items: map.get(b.key)!,
  }))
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
}: AccountGridPickerProps) {
  const { t } = useTranslation()
  const [filterQuery, setFilterQuery] = useState('')

  const filteredAccounts = useMemo(() => {
    const q = filterQuery.trim().toLowerCase()
    if (!q) return accounts
    return accounts.filter((a) => a.name.toLowerCase().includes(q))
  }, [accounts, filterQuery])

  const groupedFrom = useMemo(() => groupAccounts(filteredAccounts), [filteredAccounts])
  const groupedTo = useMemo(
    () => groupAccounts(filteredAccounts.filter((a) => a.id !== accountId)),
    [filteredAccounts, accountId],
  )

  return (
    <Card className="overflow-hidden p-0">
      <div className="flex items-center justify-between bg-surface-elevated px-3.5 py-2.5 border-b border-border/60 gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-text shrink-0">
          {type === 'transfer'
            ? t('transactions.fromAccount', 'From Account')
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
          <button
            type="button"
            onClick={onToggleOpen}
            className="p-0.5 text-text-muted hover:text-text"
            aria-label={t('common.toggle', 'Toggle')}
          >
            {isOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>
        </div>
      </div>

      {isOpen && (
        <div className="max-h-72 overflow-y-auto">
          {accounts.length > 6 && (
            <div className="hidden md:flex items-center gap-2 px-3 py-1.5 border-b border-border/40 bg-surface sticky top-0 z-10">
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

          {groupedFrom.map((group) => (
            <div key={group.key} className="border-b border-border/40 last:border-b-0">
              <div className="px-3 py-1 bg-surface-overlay/45 text-[10px] font-bold uppercase tracking-wider text-text-muted">
                {t(group.labelKey, group.fallback)}
              </div>
              <div className="grid grid-cols-3 divide-x divide-y divide-border/40">
                {group.items.map((acc) => {
                  const isSelected = accountId === acc.id
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      data-testid={`from-account-${acc.id}`}
                      onClick={() => {
                        lightTap()
                        onSelectAccount(acc.id)
                      }}
                      className={cn(
                        'flex flex-col items-center justify-center px-2 py-2.5 text-center transition-colors',
                        isSelected
                          ? 'bg-primary/12 text-primary font-semibold'
                          : 'bg-surface text-text hover:bg-surface-overlay',
                      )}
                    >
                      <span className="text-xs truncate max-w-full">{acc.name}</span>
                      <span className="text-[10px] text-text-muted uppercase">{acc.currency}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {type === 'transfer' && (
        <div className="border-t border-border/60">
          <div className="flex items-center justify-between bg-surface-elevated px-3.5 py-2 border-b border-border/60">
            <span className="text-xs font-semibold uppercase tracking-wider text-text">
              {t('transactions.toAccount', 'To Account')}
            </span>
          </div>
          <div className="max-h-56 overflow-y-auto">
            {groupedTo.map((group) => (
              <div key={group.key} className="border-b border-border/40 last:border-b-0">
                <div className="px-3 py-1 bg-surface-overlay/45 text-[10px] font-bold uppercase tracking-wider text-text-muted">
                  {t(group.labelKey, group.fallback)}
                </div>
                <div className="grid grid-cols-3 divide-x divide-y divide-border/40">
                  {group.items.map((acc) => {
                    const isSelected = toAccountId === acc.id
                    return (
                      <button
                        key={acc.id}
                        type="button"
                        data-testid={`to-account-${acc.id}`}
                        onClick={() => {
                          lightTap()
                          onSelectToAccount(acc.id)
                        }}
                        className={cn(
                          'flex flex-col items-center justify-center px-2 py-2.5 text-center transition-colors',
                          isSelected
                            ? 'bg-primary/12 text-primary font-semibold'
                            : 'bg-surface text-text hover:bg-surface-overlay',
                        )}
                      >
                        <span className="text-xs truncate max-w-full">{acc.name}</span>
                        <span className="text-[10px] text-text-muted uppercase">{acc.currency}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>

          {toAccountCurrency && activeAccountCurrency && toAccountCurrency !== activeAccountCurrency && (
            <div className="p-3 border-t border-border/40">
              <Input
                type="text"
                inputMode="decimal"
                label={t('transactions.destinationAmount', {
                  currency: toAccountCurrency,
                  defaultValue: `Destination Amount (${toAccountCurrency})`,
                })}
                placeholder={t('transactions.autoConvertedPlaceholder', 'Auto-converted if left blank')}
                value={toAmountExpr}
                onFocus={onCollapseKeypad}
                onChange={(e) => onToAmountChange(e.target.value)}
                className="h-9 text-sm"
              />
            </div>
          )}
        </div>
      )}
    </Card>
  )
}
