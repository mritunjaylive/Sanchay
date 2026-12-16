import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  AlertTriangle,
  ArrowLeft,
  CheckSquare,
  Info,
  RotateCcw,
  Square,
  Trash2,
} from 'lucide-react'
import type { Account, Category, Transaction } from '@sanchay/shared'
import { db } from '../../../db/db'
import {
  MissingRestoreAccountError,
  transactionRepo,
} from '../../../db/repositories/transactionRepo'
import { useAuthStore } from '../../auth/stores/authStore'
import {
  Amount,
  Badge,
  Button,
  Card,
  CategoryIcon,
  EmptyState,
  Modal,
  Page,
  PageHeader,
  Select,
  TransactionRowSkeleton,
  confirmDialog,
  toast,
} from '../../../ui'
import { formatDayLabel } from '../../../lib/formatDayLabel'
import { lightTap } from '../../../lib/haptics'
import { cn } from '../../../lib/cn'

const RETENTION_DAYS = 90

function daysRemaining(deletedAt: string | null | undefined, nowMs: number): number {
  if (!deletedAt) return RETENTION_DAYS
  const parsed = Date.parse(deletedAt)
  if (!Number.isFinite(parsed)) return RETENTION_DAYS
  const elapsedDays = Math.floor((nowMs - parsed) / 86_400_000)
  return Math.max(0, RETENTION_DAYS - elapsedDays)
}

export default function TrashScreen() {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const profile = useAuthStore((s) => s.profile)
  const baseCurrency = profile?.baseCurrency ?? 'INR'

  const [deletedItems, setDeletedItems] = useState<Transaction[] | undefined>(undefined)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [isBusy, setIsBusy] = useState(false)
  const [fallbackModalState, setFallbackModalState] = useState<{
    pendingIds: string[]
    selectedAccountId: string
  } | null>(null)

  const refreshTrash = useCallback(async () => {
    const items = await transactionRepo.listDeleted()
    setDeletedItems(items)
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev
      const validIds = new Set(items.map((item) => item.id))
      const next = new Set<string>()
      for (const id of prev) {
        if (validIds.has(id)) next.add(id)
      }
      return next
    })
  }, [])

  useEffect(() => {
    void refreshTrash()
  }, [refreshTrash])

  const allAccounts = useLiveQuery(() => db.accounts.toArray(), [], [])
  const allCategories = useLiveQuery(() => db.categories.toArray(), [], [])

  const { activeAccounts, accountMap } = useMemo(() => {
    const map = new Map<string, Account>()
    const active: Account[] = []
    for (const acc of allAccounts) {
      map.set(acc.id, acc)
      if (!acc.deletedAt) active.push(acc)
    }
    return { activeAccounts: active, accountMap: map }
  }, [allAccounts])

  const categoryMap = useMemo(() => {
    const map = new Map<string, Category>()
    for (const cat of allCategories) {
      if (!cat.deletedAt) map.set(cat.id, cat)
    }
    return map
  }, [allCategories])

  const hasMissingAccount = useCallback(
    (tx: Transaction): boolean => {
      const src = accountMap.get(tx.accountId)
      if (!src || src.deletedAt) return true
      if (tx.toAccountId) {
        const dest = accountMap.get(tx.toAccountId)
        if (!dest || dest.deletedAt) return true
      }
      return false
    },
    [accountMap],
  )

  const performRestore = useCallback(
    async (ids: string[], fallbackAccountId?: string) => {
      if (ids.length === 0) return
      setIsBusy(true)
      try {
        const restoredCount = await transactionRepo.restoreTransactionsBulk(
          ids,
          fallbackAccountId ? { accountId: fallbackAccountId } : undefined,
        )
        lightTap()
        toast.success(
          restoredCount === 1
            ? t('transactions.restoredOne', 'Transaction restored.')
            : t('transactions.restoredMany', {
                count: restoredCount,
                defaultValue: `Restored ${restoredCount} transactions.`,
              }),
        )
        setFallbackModalState(null)
        await refreshTrash()
      } catch (err) {
        if (err instanceof MissingRestoreAccountError) {
          const defaultAccId = activeAccounts[0]?.id ?? ''
          setFallbackModalState({ pendingIds: ids, selectedAccountId: defaultAccId })
        } else {
          toast.error(t('transactions.restoreFailed', 'Could not restore transaction.'))
        }
      } finally {
        setIsBusy(false)
      }
    },
    [activeAccounts, refreshTrash, t],
  )

  const handleRestoreClick = useCallback(
    (ids: string[]) => {
      if (!deletedItems || ids.length === 0) return
      const idSet = new Set(ids)
      const needsFallback = deletedItems.some(
        (tx) => idSet.has(tx.id) && hasMissingAccount(tx),
      )
      if (needsFallback) {
        setFallbackModalState({
          pendingIds: ids,
          selectedAccountId: activeAccounts[0]?.id ?? '',
        })
        return
      }
      void performRestore(ids)
    },
    [activeAccounts, deletedItems, hasMissingAccount, performRestore],
  )

  const handlePurgeIds = useCallback(
    async (ids: string[], isAll = false) => {
      if (ids.length === 0) return
      const ok = await confirmDialog({
        title: isAll
          ? t('transactions.emptyTrashTitle', 'Empty Trash?')
          : ids.length === 1
            ? t('transactions.purgeOneTitle', 'Delete forever?')
            : t('transactions.purgeManyTitle', {
                count: ids.length,
                defaultValue: `Delete ${ids.length} items forever?`,
              }),
        message: t(
          'transactions.trashLocalExplain',
          'Removes permanently from this device; if synced, another device’s tombstone may still exist in cloud history until server retention clears.',
        ),
        confirmLabel: isAll
          ? t('transactions.emptyTrash', 'Empty Trash')
          : t('transactions.deleteForever', 'Delete forever'),
        cancelLabel: t('common.cancel', 'Cancel'),
        variant: 'danger',
      })
      if (!ok) return

      setIsBusy(true)
      try {
        const count = isAll
          ? await transactionRepo.emptyTrashLocally()
          : await transactionRepo.purgeTransactionsLocally(ids)
        lightTap()
        toast.info(
          t('transactions.purgedMany', {
            count,
            defaultValue: `Permanently removed ${count} ${count === 1 ? 'item' : 'items'} from this device.`,
          }),
        )
        await refreshTrash()
      } finally {
        setIsBusy(false)
      }
    },
    [refreshTrash, t],
  )

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const allSelected =
    Boolean(deletedItems && deletedItems.length > 0 && selectedIds.size === deletedItems.length)

  const toggleSelectAll = () => {
    if (!deletedItems) return
    if (allSelected) {
      setSelectedIds(new Set())
    } else {
      setSelectedIds(new Set(deletedItems.map((tx) => tx.id)))
    }
  }

  const nowMs = Date.now()

  return (
    <Page width="wide" className="pb-16 space-y-4">
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => navigate('/transactions')}
          aria-label={t('common.back', 'Back')}
          className="min-h-[44px] min-w-[44px] px-2"
        >
          <ArrowLeft size={18} aria-hidden="true" />
        </Button>
        <PageHeader
          title={t('transactions.recentlyDeleted', 'Recently deleted')}
          subtitle={t(
            'transactions.trashRetentionSubtitle',
            'Items stay in Trash for 90 days before automatic local cleanup.',
          )}
          className="mb-0 flex-1"
        />
      </div>

      {/* Clear local-vs-sync explanation */}
      <div className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-surface-elevated border border-border text-xs text-text-secondary leading-relaxed">
        <Info size={16} className="text-primary shrink-0 mt-0.5" aria-hidden="true" />
        <p>
          {t(
            'transactions.trashLocalExplain',
            'Removes permanently from this device; if synced, another device’s tombstone may still exist in cloud history until server retention clears.',
          )}
        </p>
      </div>

      {deletedItems === undefined ? (
        <Card className="p-0 overflow-hidden divide-y divide-border/60 rounded-2xl border border-border">
          <TransactionRowSkeleton />
          <TransactionRowSkeleton />
          <TransactionRowSkeleton />
        </Card>
      ) : deletedItems.length === 0 ? (
        <EmptyState
          icon={<Trash2 size={32} className="text-text-muted" aria-hidden="true" />}
          title={t('transactions.trashEmptyTitle', 'Trash is empty')}
          description={t(
            'transactions.trashEmptyDesc',
            'Deleted transactions will appear here for 90 days so you can restore them anytime.',
          )}
          actionLabel={t('transactions.backToTransactions', 'Back to Transactions')}
          onAction={() => navigate('/transactions')}
        />
      ) : (
        <>
          {/* Selection & Empty Trash toolbar */}
          <Card className="p-3 sm:px-4 rounded-2xl border border-border flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={toggleSelectAll}
                className="min-h-[44px] inline-flex items-center gap-2 px-2 rounded-lg hover:bg-surface-overlay text-xs sm:text-sm font-semibold text-text"
              >
                {allSelected ? (
                  <CheckSquare size={17} className="text-primary" aria-hidden="true" />
                ) : (
                  <Square size={17} className="text-text-muted" aria-hidden="true" />
                )}
                <span>
                  {allSelected
                    ? t('common.deselectAll', 'Deselect all')
                    : t('common.selectAll', 'Select all')}
                </span>
              </button>
              {selectedIds.size > 0 && (
                <Badge variant="neutral" className="text-xs">
                  {t('common.selectedCount', {
                    count: selectedIds.size,
                    defaultValue: `${selectedIds.size} selected`,
                  })}
                </Badge>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {selectedIds.size > 0 && (
                <>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={isBusy}
                    leftIcon={<RotateCcw size={14} aria-hidden="true" />}
                    onClick={() => handleRestoreClick(Array.from(selectedIds))}
                    className="min-h-[40px]"
                  >
                    {t('transactions.restoreSelected', 'Restore selected')}
                  </Button>
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    disabled={isBusy}
                    leftIcon={<Trash2 size={14} aria-hidden="true" />}
                    onClick={() => void handlePurgeIds(Array.from(selectedIds))}
                    className="min-h-[40px]"
                  >
                    {t('transactions.deleteForever', 'Delete forever')}
                  </Button>
                </>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isBusy}
                leftIcon={<Trash2 size={14} aria-hidden="true" />}
                onClick={() => void handlePurgeIds(deletedItems.map((tx) => tx.id), true)}
                className="min-h-[40px] text-danger border-danger/30 hover:bg-danger/10"
              >
                {t('transactions.emptyTrash', 'Empty Trash')}
              </Button>
            </div>
          </Card>

          {/* Deleted transaction items */}
          <Card className="p-0 overflow-hidden divide-y divide-border/50 rounded-2xl border border-border">
            {deletedItems.map((tx) => {
              const cat = tx.categoryId ? categoryMap.get(tx.categoryId) : undefined
              const account = accountMap.get(tx.accountId)
              const toAccount = tx.toAccountId ? accountMap.get(tx.toAccountId) : undefined
              const accountMissing = hasMissingAccount(tx)
              const categoryMissing = Boolean(tx.categoryId && !cat)
              const isChecked = selectedIds.has(tx.id)
              const daysLeft = daysRemaining(tx.deletedAt, nowMs)
              const tone =
                tx.type === 'income'
                  ? 'income'
                  : tx.type === 'expense'
                    ? 'expense'
                    : 'neutral'

              return (
                <div
                  key={tx.id}
                  data-testid={`trash-row-${tx.id}`}
                  className={cn(
                    'flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-3.5 sm:px-4 py-3 transition-colors',
                    isChecked && 'bg-primary/5',
                  )}
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => toggleSelect(tx.id)}
                      aria-label={t('common.selectItem', 'Select item')}
                      aria-pressed={isChecked}
                      className="min-h-[44px] min-w-[36px] flex items-center justify-center shrink-0 text-text-muted hover:text-primary"
                    >
                      {isChecked ? (
                        <CheckSquare size={18} className="text-primary" aria-hidden="true" />
                      ) : (
                        <Square size={18} aria-hidden="true" />
                      )}
                    </button>

                    <div className="pt-0.5 shrink-0">
                      <CategoryIcon
                        icon={cat?.icon ?? null}
                        name={cat?.name}
                        color={cat?.color ?? null}
                        kind={tx.type === 'income' ? 'income' : tx.type === 'transfer' ? 'transfer' : 'expense'}
                        size="sm"
                      />
                    </div>

                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-text truncate">
                          {tx.payee ||
                            tx.note ||
                            cat?.name ||
                            t('transactions.untitled', 'Transaction')}
                        </span>
                        <Amount
                          minor={tx.amountMinor}
                          currency={account?.currency ?? baseCurrency}
                          tone={tone}
                          showSign={tx.type === 'income' || tx.type === 'expense'}
                          className="text-sm font-bold shrink-0"
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-text-muted">
                        <span>{formatDayLabel(tx.occurredOn, i18n.language)}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {account && !account.deletedAt
                            ? toAccount
                              ? `${account.name} -> ${toAccount.deletedAt ? t('transactions.deletedAccount', 'Deleted account') : toAccount.name}`
                              : account.name
                            : t('transactions.deletedAccount', 'Deleted account')}
                        </span>
                        {categoryMissing && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{t('transactions.uncategorizedOnRestore', 'Category removed (restores as Uncategorized)')}</span>
                          </>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        <span className="text-[11px] text-text-subtle">
                          {t('transactions.autoDeletesInDays', {
                            count: daysLeft,
                            defaultValue: `Deletes in ${daysLeft}d`,
                          })}
                        </span>
                        {accountMissing && (
                          <Badge variant="warning" className="text-[10px] inline-flex items-center gap-1">
                            <AlertTriangle size={11} aria-hidden="true" />
                            {t('transactions.accountMissingBadge', 'Account deleted')}
                          </Badge>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 shrink-0 pl-11 sm:pl-0">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={isBusy}
                      leftIcon={<RotateCcw size={14} aria-hidden="true" />}
                      onClick={() => handleRestoreClick([tx.id])}
                      className="min-h-[40px]"
                    >
                      {t('transactions.restore', 'Restore')}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={isBusy}
                      onClick={() => void handlePurgeIds([tx.id])}
                      aria-label={t('transactions.deleteForever', 'Delete forever')}
                      className="min-h-[40px] min-w-[40px] text-danger hover:bg-danger/10"
                    >
                      <Trash2 size={15} aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              )
            })}
          </Card>
        </>
      )}

      {/* Fallback account picker modal when restoring orphan transaction(s) */}
      <Modal
        isOpen={Boolean(fallbackModalState)}
        onClose={() => setFallbackModalState(null)}
        title={t('transactions.chooseRestoreAccountTitle', 'Choose an active account')}
      >
        <div className="space-y-4">
          <p className="text-xs text-text-secondary leading-relaxed">
            {t(
              'transactions.chooseRestoreAccountDesc',
              'The original account for one or more selected transactions was deleted. Pick an active account to restore them into.',
            )}
          </p>

          {activeAccounts.length === 0 ? (
            <div className="p-3 rounded-xl bg-warning/10 border border-warning/30 text-xs text-warning">
              {t(
                'transactions.noActiveAccountsForRestore',
                'You currently have no active accounts. Create or restore an account before restoring these transactions.',
              )}
            </div>
          ) : (
            <Select
              label={t('transactions.account', 'Account')}
              value={fallbackModalState?.selectedAccountId ?? ''}
              onChange={(e) =>
                setFallbackModalState((prev) =>
                  prev ? { ...prev, selectedAccountId: e.target.value } : null,
                )
              }
              options={activeAccounts.map((acc) => ({
                value: acc.id,
                label: acc.name,
              }))}
            />
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-border">
            <Button
              type="button"
              variant="outline"
              onClick={() => setFallbackModalState(null)}
            >
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={!fallbackModalState?.selectedAccountId || activeAccounts.length === 0 || isBusy}
              onClick={() => {
                if (!fallbackModalState?.selectedAccountId) return
                void performRestore(
                  fallbackModalState.pendingIds,
                  fallbackModalState.selectedAccountId,
                )
              }}
            >
              {t('transactions.restoreHere', 'Restore to selected account')}
            </Button>
          </div>
        </div>
      </Modal>
    </Page>
  )
}
