import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  AlertTriangle,
  ArrowLeft,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Info,
  RotateCcw,
  Square,
  Trash2,
} from 'lucide-react'
import type { Account, Category, Transaction } from '@sanchay/shared'
import { db } from '../../../db/db'
import {
  MissingRestoreAccountError,
  ServerPurgeError,
  transactionRepo,
  type DeletedCursor,
} from '../../../db/repositories/transactionRepo'
import { useAuthStore } from '../../auth/stores/authStore'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import {
  Amount,
  Badge,
  Button,
  Card,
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
const PAGE_SIZE = 50

function daysRemaining(deletedAt: string | null | undefined, nowMs: number): number {
  if (!deletedAt) return RETENTION_DAYS
  const parsed = Date.parse(deletedAt)
  if (!Number.isFinite(parsed)) return RETENTION_DAYS
  const elapsedDays = Math.floor((nowMs - parsed) / 86_400_000)
  return Math.max(0, RETENTION_DAYS - elapsedDays)
}

interface TrashRowProps {
  tx: Transaction
  title: string
  dayLabel: string
  accountLabel: string
  currency: string
  daysLeft: number
  accountMissing: boolean
  categoryMissing: boolean
  isChecked: boolean
  isBusy: boolean
  locale: string
  restoreLabel: string
  deleteForeverLabel: string
  selectItemLabel: string
  categoryRemovedLabel: string
  accountDeletedBadgeLabel: string
  deletesInDaysLabel: string
  onToggleSelect: (id: string) => void
  onRestoreOne: (tx: Transaction) => void
  onPurgeOne: (id: string) => void
  measureRef: (el: HTMLDivElement | null) => void
  dataIndex: number
}

const TrashRow = React.memo(function TrashRow({
  tx,
  title,
  dayLabel,
  accountLabel,
  currency,
  daysLeft,
  accountMissing,
  categoryMissing,
  isChecked,
  isBusy,
  restoreLabel,
  deleteForeverLabel,
  selectItemLabel,
  categoryRemovedLabel,
  accountDeletedBadgeLabel,
  deletesInDaysLabel,
  onToggleSelect,
  onRestoreOne,
  onPurgeOne,
  measureRef,
  dataIndex,
}: TrashRowProps) {
  const tone =
    tx.type === 'income' ? 'income' : tx.type === 'expense' ? 'expense' : 'neutral'

  return (
    <div
      ref={measureRef}
      data-index={dataIndex}
      data-testid={`trash-row-${tx.id}`}
      className={cn(
        'flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3.5 sm:px-4 py-3 border-b border-border/50 last:border-b-0',
        isChecked && 'bg-primary/5',
      )}
    >
      <div className="flex items-start gap-2.5 min-w-0 flex-1">
        <button
          type="button"
          onClick={() => onToggleSelect(tx.id)}
          aria-label={selectItemLabel}
          aria-pressed={isChecked}
          className="min-h-[44px] min-w-[36px] flex items-center justify-center shrink-0 text-text-muted hover:text-primary"
        >
          {isChecked ? (
            <CheckSquare size={18} className="text-primary" aria-hidden="true" />
          ) : (
            <Square size={18} aria-hidden="true" />
          )}
        </button>

        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[15px] sm:text-sm font-semibold text-text truncate">
              {title}
            </span>
            <Amount
              minor={tx.amountMinor}
              currency={currency}
              tone={tone}
              showSign={tx.type === 'income' || tx.type === 'expense'}
              className="text-[15px] sm:text-sm font-bold shrink-0"
            />
          </div>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-text-muted">
            <span>{dayLabel}</span>
            <span aria-hidden="true">·</span>
            <span>{accountLabel}</span>
            {categoryMissing && (
              <>
                <span aria-hidden="true">·</span>
                <span>{categoryRemovedLabel}</span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <span className="text-xs text-text-subtle">
              {deletesInDaysLabel.replace('{{count}}', String(daysLeft))}
            </span>
            {accountMissing && (
              <Badge variant="warning" size="sm" className="inline-flex items-center gap-1">
                <AlertTriangle size={11} aria-hidden="true" />
                {accountDeletedBadgeLabel}
              </Badge>
            )}
          </div>
        </div>
      </div>

      <div className="flex items-center justify-end gap-2 shrink-0 pl-10 sm:pl-0">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={isBusy}
          leftIcon={<RotateCcw size={14} aria-hidden="true" />}
          onClick={() => onRestoreOne(tx)}
          className="min-h-[44px] sm:min-h-[40px]"
        >
          {restoreLabel}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={isBusy}
          onClick={() => onPurgeOne(tx.id)}
          aria-label={deleteForeverLabel}
          className="min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px] text-danger hover:bg-danger/10"
        >
          <Trash2 size={15} aria-hidden="true" />
        </Button>
      </div>
    </div>
  )
})

export default function TrashScreen() {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const session = useAuthStore((s) => s.session)
  const profile = useAuthStore((s) => s.profile)
  const fontScale = useSettingsStore((s) => s.fontScale)
  const baseCurrency = profile?.baseCurrency ?? 'INR'
  const hasCloudSession = Boolean(
    session?.user && session.access_token && session.access_token !== 'offline_token',
  )

  const [items, setItems] = useState<Transaction[]>([])
  const [totalCount, setTotalCount] = useState<number | null>(null)
  const [nextCursor, setNextCursor] = useState<DeletedCursor | null>(null)
  const [hasMore, setHasMore] = useState(false)
  const [isInitialLoading, setIsInitialLoading] = useState(true)
  const [isLoadingMore, setIsLoadingMore] = useState(false)

  const [accountMap, setAccountMap] = useState<Map<string, Account>>(() => new Map())
  const [activeAccounts, setActiveAccounts] = useState<Account[]>([])
  const [categoryMap, setCategoryMap] = useState<Map<string, Category>>(() => new Map())

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [selectAllMatching, setSelectAllMatching] = useState(false)
  const [excludedIds, setExcludedIds] = useState<Set<string>>(() => new Set())

  const [bulkProgress, setBulkProgress] = useState<{
    action: 'restore' | 'purge'
    processed: number
    total: number
  } | null>(null)
  const abortControllerRef = useRef<AbortController | null>(null)

  const [fallbackModalState, setFallbackModalState] = useState<{
    ids: string[]
    useSelectAll: boolean
    selectedAccountId: string
  } | null>(null)

  const listContainerRef = useRef<HTMLDivElement>(null)
  const [scrollMargin, setScrollMargin] = useState(0)
  const loadingMoreRef = useRef(false)
  const nowMsRef = useRef(Date.now())
  const [collapsedBatches, setCollapsedBatches] = useState<Set<string>>(() => new Set())

  const displayEntries = useMemo(() => {
    type DisplayEntry =
      | {
          kind: 'batch'
          key: string
          ids: string[]
          timeLabel: string
          sourceLabel: string
          isPartial: boolean
        }
      | {
          kind: 'row'
          tx: Transaction
        }

    const entries: DisplayEntry[] = []
    let i = 0
    while (i < items.length) {
      const first = items[i]!
      const minuteKey = first.deletedAt ? first.deletedAt.slice(0, 16) : ''
      const src = first.source ?? 'manual'
      let j = i + 1
      if (minuteKey) {
        while (j < items.length) {
          const cur = items[j]!
          if ((cur.deletedAt ? cur.deletedAt.slice(0, 16) : '') === minuteKey && (cur.source ?? 'manual') === src) {
            j++
          } else {
            break
          }
        }
      }
      const runLen = j - i
      if (runLen >= 3) {
        const key = `${minuteKey}|${src}|${first.id}`
        const batchIds = items.slice(i, j).map((r) => r.id)
        const parsedMs = first.deletedAt ? Date.parse(first.deletedAt) : Number.NaN
        const timeLabel = Number.isFinite(parsedMs)
          ? new Date(parsedMs).toLocaleString(i18n.language, {
              month: 'short',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            })
          : minuteKey
        entries.push({
          kind: 'batch',
          key,
          ids: batchIds,
          timeLabel,
          sourceLabel: src,
          isPartial: hasMore && j === items.length,
        })
        if (!collapsedBatches.has(key)) {
          for (let k = i; k < j; k++) {
            entries.push({ kind: 'row', tx: items[k]! })
          }
        }
      } else {
        for (let k = i; k < j; k++) {
          entries.push({ kind: 'row', tx: items[k]! })
        }
      }
      i = j
    }
    return entries
  }, [items, collapsedBatches, hasMore, i18n.language])

  const loadReferenceMaps = useCallback(async () => {
    const [accounts, categories] = await Promise.all([
      db.accounts.toArray(),
      db.categories.toArray(),
    ])
    const accMap = new Map<string, Account>()
    const activeAccs: Account[] = []
    for (const acc of accounts) {
      accMap.set(acc.id, acc)
      if (!acc.deletedAt) activeAccs.push(acc)
    }
    const catMap = new Map<string, Category>()
    for (const cat of categories) {
      if (!cat.deletedAt) catMap.set(cat.id, cat)
    }
    setAccountMap(accMap)
    setActiveAccounts(activeAccs)
    setCategoryMap(catMap)
  }, [])

  const reloadFirstPage = useCallback(async () => {
    setIsInitialLoading(true)
    try {
      const [count, firstPage] = await Promise.all([
        transactionRepo.countDeleted(),
        transactionRepo.listDeletedPage(null, PAGE_SIZE),
      ])
      nowMsRef.current = Date.now()
      setTotalCount(count)
      setItems(firstPage.items)
      setNextCursor(firstPage.nextCursor)
      setHasMore(firstPage.hasMore)
      setSelectedIds(new Set())
      setSelectAllMatching(false)
      setExcludedIds(new Set())

      if (import.meta.env?.DEV) {
        const mem = (
          performance as Performance & {
            memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number }
          }
        ).memory
        // eslint-disable-next-line no-console
        console.debug('[TrashScreen] Loaded page 1', {
          totalDeleted: count,
          loadedItems: firstPage.items.length,
          usedHeapMB: mem ? Math.round(mem.usedJSHeapSize / 1_048_576) : null,
        })
      }
    } finally {
      setIsInitialLoading(false)
    }
  }, [])

  const loadNextPage = useCallback(async () => {
    if (!hasMore || loadingMoreRef.current || !nextCursor) return
    loadingMoreRef.current = true
    setIsLoadingMore(true)
    try {
      const page = await transactionRepo.listDeletedPage(nextCursor, PAGE_SIZE)
      setItems((prev) => [...prev, ...page.items])
      setNextCursor(page.nextCursor)
      setHasMore(page.hasMore)
    } finally {
      loadingMoreRef.current = false
      setIsLoadingMore(false)
    }
  }, [hasMore, nextCursor])

  useEffect(() => {
    void loadReferenceMaps()
    void reloadFirstPage()
    return () => {
      abortControllerRef.current?.abort()
    }
  }, [loadReferenceMaps, reloadFirstPage])

  useLayoutEffect(() => {
    const el = listContainerRef.current
    const scrollParent = document.getElementById('main-content')
    if (!el || !scrollParent) return

    const updateMargin = () => {
      const parentRect = scrollParent.getBoundingClientRect()
      const elRect = el.getBoundingClientRect()
      setScrollMargin(Math.max(0, elRect.top - parentRect.top + scrollParent.scrollTop))
    }

    updateMargin()
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateMargin) : null
    observer?.observe(scrollParent)
    window.addEventListener('resize', updateMargin)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', updateMargin)
    }
  }, [isInitialLoading, items.length])

  const virtualizer = useVirtualizer({
    count: displayEntries.length,
    getScrollElement: () =>
      typeof document !== 'undefined' ? document.getElementById('main-content') : null,
    estimateSize: (index) => (displayEntries[index]?.kind === 'batch' ? 56 : 88),
    overscan: 6,
    scrollMargin,
    initialRect: { width: 390, height: 800 },
  })

  useLayoutEffect(() => {
    virtualizer.measure()
  }, [fontScale, displayEntries.length, virtualizer])

  const virtualItems = virtualizer.getVirtualItems()
  const lastVirtualIndex = virtualItems[virtualItems.length - 1]?.index ?? 0

  useEffect(() => {
    if (hasMore && !isLoadingMore && displayEntries.length > 0 && lastVirtualIndex >= displayEntries.length - 10) {
      void loadNextPage()
    }
  }, [hasMore, isLoadingMore, displayEntries.length, lastVirtualIndex, loadNextPage])

  const paddingTop =
    virtualItems.length > 0 ? Math.max(0, virtualItems[0]!.start - scrollMargin) : 0
  const paddingBottom =
    virtualItems.length > 0
      ? Math.max(0, virtualizer.getTotalSize() - virtualItems[virtualItems.length - 1]!.end)
      : 0

  const resolvedTotal = totalCount ?? 0
  const selectedCount = selectAllMatching
    ? Math.max(0, resolvedTotal - excludedIds.size)
    : selectedIds.size
  const isBusy = bulkProgress !== null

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
    async (ids: string[], useSelectAll: boolean, fallbackAccountId?: string) => {
      const targetTotal = useSelectAll ? selectedCount : ids.length
      if (targetTotal <= 0) return

      const controller = new AbortController()
      abortControllerRef.current = controller
      setBulkProgress({ action: 'restore', processed: 0, total: targetTotal })

      try {
        const result = await transactionRepo.restoreTransactionsBulk(ids, {
          selectAllMatching: useSelectAll,
          excludedIds: useSelectAll ? excludedIds : undefined,
          fallbackAccountId,
          signal: controller.signal,
          onProgress: (prog) => {
            setBulkProgress({ action: 'restore', ...prog })
          },
        })
        lightTap()
        setFallbackModalState(null)
        if (result.cancelled) {
          toast.info(t('transactions.operationCancelled', 'Operation cancelled.'))
        } else {
          toast.success(
            result.processedCount === 1
              ? t('transactions.restoredOne', 'Transaction restored.')
              : t('transactions.restoredMany', {
                  count: result.processedCount,
                  defaultValue: `Restored ${result.processedCount} transactions.`,
                }),
          )
        }
        await reloadFirstPage()
      } catch (err) {
        if (err instanceof MissingRestoreAccountError) {
          setFallbackModalState({
            ids,
            useSelectAll,
            selectedAccountId: activeAccounts[0]?.id ?? '',
          })
        } else {
          toast.error(t('transactions.restoreFailed', 'Could not restore transaction.'))
        }
      } finally {
        abortControllerRef.current = null
        setBulkProgress(null)
      }
    },
    [activeAccounts, excludedIds, reloadFirstPage, selectedCount, t],
  )

  const handleRestoreOne = useCallback(
    (tx: Transaction) => {
      if (hasMissingAccount(tx)) {
        setFallbackModalState({
          ids: [tx.id],
          useSelectAll: false,
          selectedAccountId: activeAccounts[0]?.id ?? '',
        })
        return
      }
      void performRestore([tx.id], false)
    },
    [activeAccounts, hasMissingAccount, performRestore],
  )

  const handleBulkRestore = useCallback(() => {
    if (selectAllMatching) {
      const loadedMissing = items.some((tx) => !excludedIds.has(tx.id) && hasMissingAccount(tx))
      if (loadedMissing) {
        setFallbackModalState({
          ids: [],
          useSelectAll: true,
          selectedAccountId: activeAccounts[0]?.id ?? '',
        })
        return
      }
      void performRestore([], true)
      return
    }

    const ids = Array.from(selectedIds)
    const idSet = new Set(ids)
    const needsFallback = items.some((tx) => idSet.has(tx.id) && hasMissingAccount(tx))
    if (needsFallback) {
      setFallbackModalState({
        ids,
        useSelectAll: false,
        selectedAccountId: activeAccounts[0]?.id ?? '',
      })
      return
    }
    void performRestore(ids, false)
  }, [
    activeAccounts,
    excludedIds,
    hasMissingAccount,
    items,
    performRestore,
    selectAllMatching,
    selectedIds,
  ])

  const performPurge = useCallback(
    async (ids: string[], useSelectAll: boolean, isEmptyAll = false) => {
      const targetTotal = isEmptyAll ? resolvedTotal : useSelectAll ? selectedCount : ids.length
      if (targetTotal <= 0) return

      const ok = await confirmDialog({
        title: isEmptyAll
          ? t('transactions.emptyTrashTitle', 'Empty Trash?')
          : targetTotal === 1
            ? t('transactions.purgeOneTitle', 'Delete forever?')
            : t('transactions.purgeManyTitle', {
                count: targetTotal,
                defaultValue: `Delete ${targetTotal} items forever?`,
              }),
        message: t(
          'transactions.trashLocalExplain',
          'Removes permanently from this device; if synced, another device’s tombstone may still exist in cloud history until server retention clears.',
        ),
        confirmLabel: isEmptyAll
          ? t('transactions.emptyTrash', 'Empty Trash')
          : t('transactions.deleteForever', 'Delete forever'),
        cancelLabel: t('common.cancel', 'Cancel'),
        variant: 'danger',
      })
      if (!ok) return

      const controller = new AbortController()
      abortControllerRef.current = controller
      setBulkProgress({ action: 'purge', processed: 0, total: targetTotal })

      try {
        const result = isEmptyAll
          ? await transactionRepo.emptyTrashLocally({
              signal: controller.signal,
              onProgress: (prog) => setBulkProgress({ action: 'purge', ...prog }),
            })
          : await transactionRepo.purgeTransactionsLocally(ids, {
              selectAllMatching: useSelectAll,
              excludedIds: useSelectAll ? excludedIds : undefined,
              signal: controller.signal,
              onProgress: (prog) => setBulkProgress({ action: 'purge', ...prog }),
            })

        lightTap()
        if (result.cancelled) {
          toast.info(t('transactions.operationCancelled', 'Operation cancelled.'))
        } else {
          toast.info(
            t('transactions.purgedMany', {
              count: result.processedCount,
              defaultValue: `Permanently removed ${result.processedCount} items from this device.`,
            }),
          )
        }
        await reloadFirstPage()
      } finally {
        abortControllerRef.current = null
        setBulkProgress(null)
      }
    },
    [excludedIds, reloadFirstPage, resolvedTotal, selectedCount, t],
  )

  const performPurgeEverywhere = useCallback(
    async (ids: string[], useSelectAll: boolean, isEmptyAll = false) => {
      const targetTotal = isEmptyAll ? resolvedTotal : useSelectAll ? selectedCount : ids.length
      if (targetTotal <= 0) return

      const ok = await confirmDialog({
        title: isEmptyAll
          ? t('transactions.emptyTrashEverywhereTitle', 'Empty trash everywhere?')
          : t('transactions.purgeEverywhereTitle', {
              count: targetTotal,
              defaultValue: `Delete ${targetTotal} item(s) permanently everywhere?`,
            }),
        message: t(
          'transactions.purgeEverywhereWarning',
          'Permanently deletes these records from cloud sync AND removes them from this device. Other synced devices will reset their history to match; offline unsynced edits on another device cannot be undone. This cannot be reversed.',
        ),
        confirmLabel: isEmptyAll
          ? t('transactions.emptyTrashEverywhere', 'Empty trash everywhere')
          : t('transactions.purgeEverywhere', 'Delete permanently everywhere'),
        cancelLabel: t('common.cancel', 'Cancel'),
        variant: 'danger',
      })
      if (!ok) return

      const controller = new AbortController()
      abortControllerRef.current = controller
      setBulkProgress({ action: 'purge', processed: 0, total: targetTotal })

      try {
        const result = await transactionRepo.purgeTransactionsEverywhere(ids, {
          emptyAll: isEmptyAll,
          selectAllMatching: useSelectAll,
          excludedIds: useSelectAll ? excludedIds : undefined,
          signal: controller.signal,
          onProgress: (prog) => setBulkProgress({ action: 'purge', ...prog }),
        })

        lightTap()
        if (result.cancelled) {
          toast.info(t('transactions.operationCancelled', 'Operation cancelled.'))
        } else {
          toast.success(
            t('transactions.purgedEverywhereSuccess', {
              serverCount: result.serverPurgedCount,
              localCount: result.localPurgedCount,
              defaultValue: `Permanently deleted ${result.serverPurgedCount} cloud and ${result.localPurgedCount} local items.`,
            }),
          )
        }
        await reloadFirstPage()
      } catch (err) {
        toast.error(
          err instanceof ServerPurgeError || err instanceof Error
            ? err.message
            : t('common.error', 'Something went wrong'),
        )
      } finally {
        abortControllerRef.current = null
        setBulkProgress(null)
      }
    },
    [excludedIds, reloadFirstPage, resolvedTotal, selectedCount, t],
  )

  const handlePurgeOne = useCallback(
    (id: string) => {
      void performPurge([id], false, false)
    },
    [performPurge],
  )

  const handleToggleSelect = useCallback(
    (id: string) => {
      if (selectAllMatching) {
        setExcludedIds((prev) => {
          const next = new Set(prev)
          if (next.has(id)) next.delete(id)
          else next.add(id)
          return next
        })
        return
      }
      setSelectedIds((prev) => {
        const next = new Set(prev)
        if (next.has(id)) next.delete(id)
        else next.add(id)
        return next
      })
    },
    [selectAllMatching],
  )

  const allSelected =
    resolvedTotal > 0 &&
    ((selectAllMatching && excludedIds.size === 0) ||
      (!selectAllMatching && selectedIds.size === resolvedTotal))

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectAllMatching(false)
      setExcludedIds(new Set())
      setSelectedIds(new Set())
    } else {
      setSelectAllMatching(true)
      setExcludedIds(new Set())
      setSelectedIds(new Set())
    }
  }

  const labels = useMemo(
    () => ({
      restore: t('transactions.restore', 'Restore'),
      deleteForever: t('transactions.deleteForever', 'Delete forever'),
      selectItem: t('common.selectItem', 'Select item'),
      categoryRemoved: t(
        'transactions.uncategorizedOnRestore',
        'Category removed (restores as Uncategorized)',
      ),
      accountDeletedBadge: t('transactions.accountMissingBadge', 'Account deleted'),
      deletesInDays: t('transactions.autoDeletesInDays', 'Deletes in {{count}}d'),
      untitled: t('transactions.untitled', 'Transaction'),
      deletedAccount: t('transactions.deletedAccount', 'Deleted account'),
    }),
    [t],
  )

  const dayLabelCache = useMemo(() => {
    const cache = new Map<string, string>()
    for (const tx of items) {
      if (!cache.has(tx.occurredOn)) {
        cache.set(tx.occurredOn, formatDayLabel(tx.occurredOn, i18n.language))
      }
    }
    return cache
  }, [items, i18n.language])

  return (
    <Page width="wide" className="pb-16 space-y-3 sm:space-y-4">
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => navigate('/transactions')}
          aria-label={t('common.back', 'Back')}
          className="min-h-[44px] min-w-[44px] px-2 shrink-0"
        >
          <ArrowLeft size={18} aria-hidden="true" />
        </Button>
        <div className="min-w-0 flex-1 flex items-center justify-between gap-2">
          <PageHeader
            title={t('transactions.recentlyDeleted', 'Recently deleted')}
            subtitle={t(
              'transactions.trashRetentionSubtitle',
              'Items stay in Trash for 90 days before automatic local cleanup.',
            )}
            className="mb-0 min-w-0"
          />
          {totalCount !== null && totalCount > 0 && (
            <Badge
              variant="neutral"
              data-testid="trash-total-badge"
              className="shrink-0 tabular-nums"
            >
              {totalCount.toLocaleString(i18n.language)}
            </Badge>
          )}
        </div>
      </div>

      {/* Clear local-vs-sync explanation */}
      <div className="flex items-start gap-2.5 p-3 sm:p-3.5 rounded-2xl bg-surface-elevated border border-border text-xs text-text-muted leading-relaxed">
        <Info size={16} className="text-primary shrink-0 mt-0.5" aria-hidden="true" />
        <p>
          {t(
            'transactions.trashLocalExplain',
            'Removes permanently from this device; if synced, another device’s tombstone may still exist in cloud history until server retention clears.',
          )}
        </p>
      </div>

      {/* Cancellable bulk progress banner */}
      {bulkProgress && (
        <Card
          data-testid="trash-progress-banner"
          className="p-3.5 sm:p-4 rounded-2xl border border-primary/30 bg-primary/5 space-y-2"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs sm:text-sm font-semibold text-text tabular-nums">
              {bulkProgress.action === 'restore'
                ? t('transactions.restoringProgress', {
                    processed: bulkProgress.processed.toLocaleString(),
                    total: bulkProgress.total.toLocaleString(),
                    defaultValue: `Restoring ${bulkProgress.processed.toLocaleString()} of ${bulkProgress.total.toLocaleString()}`,
                  })
                : t('transactions.deletingProgress', {
                    processed: bulkProgress.processed.toLocaleString(),
                    total: bulkProgress.total.toLocaleString(),
                    defaultValue: `Deleting ${bulkProgress.processed.toLocaleString()} of ${bulkProgress.total.toLocaleString()}`,
                  })}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => abortControllerRef.current?.abort()}
              className="min-h-[36px] text-xs"
            >
              {t('common.cancel', 'Cancel')}
            </Button>
          </div>
          <div className="w-full h-2 bg-surface-overlay rounded-full overflow-hidden">
            <div
              className="h-full bg-primary transition-all duration-150"
              style={{
                width: `${Math.min(100, Math.round((bulkProgress.processed / Math.max(1, bulkProgress.total)) * 100))}%`,
              }}
            />
          </div>
        </Card>
      )}

      {isInitialLoading ? (
        <Card className="p-0 overflow-hidden divide-y divide-border/60 rounded-2xl border border-border">
          <TransactionRowSkeleton />
          <TransactionRowSkeleton />
          <TransactionRowSkeleton />
        </Card>
      ) : resolvedTotal === 0 || items.length === 0 ? (
        <EmptyState
          icon={<Trash2 size={28} className="text-text-muted" aria-hidden="true" />}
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
                disabled={isBusy}
                onClick={toggleSelectAll}
                className="min-h-[44px] inline-flex items-center gap-2 px-2 rounded-lg hover:bg-surface-overlay text-xs sm:text-sm font-semibold text-text disabled:opacity-50"
              >
                {allSelected ? (
                  <CheckSquare size={17} className="text-primary" aria-hidden="true" />
                ) : (
                  <Square size={17} className="text-text-muted" aria-hidden="true" />
                )}
                <span>
                  {allSelected
                    ? t('common.deselectAll', 'Deselect all')
                    : t('transactions.selectAllCount', {
                        count: resolvedTotal,
                        defaultValue: `Select all ${resolvedTotal.toLocaleString()}`,
                      })}
                </span>
              </button>
              {selectedCount > 0 && (
                <Badge variant="neutral" className="text-xs tabular-nums">
                  {t('common.selectedCount', {
                    count: selectedCount,
                    defaultValue: `${selectedCount.toLocaleString()} selected`,
                  })}
                </Badge>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {selectedCount > 0 && (
                <>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={isBusy}
                    leftIcon={<RotateCcw size={14} aria-hidden="true" />}
                    onClick={handleBulkRestore}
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
                    onClick={() =>
                      void performPurge(
                        selectAllMatching ? [] : Array.from(selectedIds),
                        selectAllMatching,
                        false,
                      )
                    }
                    className="min-h-[40px]"
                  >
                    {t('transactions.deleteForever', 'Delete forever')}
                  </Button>
                  {hasCloudSession && (
                    <Button
                      type="button"
                      variant="danger"
                      size="sm"
                      data-testid="purge-selected-everywhere"
                      disabled={isBusy}
                      leftIcon={<Trash2 size={14} aria-hidden="true" />}
                      onClick={() =>
                        void performPurgeEverywhere(
                          selectAllMatching ? [] : Array.from(selectedIds),
                          selectAllMatching,
                          false,
                        )
                      }
                      className="min-h-[40px]"
                    >
                      {t('transactions.purgeEverywhere', 'Delete permanently everywhere')}
                    </Button>
                  )}
                </>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isBusy}
                leftIcon={<Trash2 size={14} aria-hidden="true" />}
                onClick={() => void performPurge([], true, true)}
                className="min-h-[40px] text-danger border-danger/30 hover:bg-danger/10"
              >
                {t('transactions.emptyTrash', 'Empty Trash')}
              </Button>
              {hasCloudSession && (
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  data-testid="empty-trash-everywhere"
                  disabled={isBusy}
                  leftIcon={<Trash2 size={14} aria-hidden="true" />}
                  onClick={() => void performPurgeEverywhere([], true, true)}
                  className="min-h-[40px]"
                >
                  {t('transactions.emptyTrashEverywhere', 'Empty trash everywhere')}
                </Button>
              )}
            </div>
          </Card>

          {/* Virtualized deleted items list */}
          <Card className="p-0 overflow-hidden rounded-2xl border border-border">
            <div
              ref={listContainerRef}
              style={{ paddingTop: `${paddingTop}px`, paddingBottom: `${paddingBottom}px` }}
              className="relative"
            >
              {virtualItems.map((virtualRow) => {
                const entry = displayEntries[virtualRow.index]
                if (!entry) return null
                if (entry.kind === 'batch') {
                  const isCollapsed = collapsedBatches.has(entry.key)
                  return (
                    <div
                      key={entry.key}
                      ref={virtualizer.measureElement}
                      data-index={virtualRow.index}
                      data-testid="trash-batch-header"
                      className="flex flex-wrap items-center justify-between gap-2 px-3.5 sm:px-4 py-2.5 bg-surface-overlay/70 border-b border-border/70 text-xs"
                    >
                      <button
                        type="button"
                        aria-expanded={!isCollapsed}
                        onClick={() =>
                          setCollapsedBatches((prev) => {
                            const next = new Set(prev)
                            if (next.has(entry.key)) next.delete(entry.key)
                            else next.add(entry.key)
                            return next
                          })
                        }
                        className="inline-flex items-center gap-1.5 font-semibold text-text hover:text-primary text-left min-h-[36px]"
                      >
                        {isCollapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
                        <span>
                          {t('transactions.trashBatchSummary', 'Deleted {{countLabel}} items · {{time}} ({{source}})', {
                            countLabel: `${entry.ids.length}${entry.isPartial ? '+' : ''}`,
                            time: entry.timeLabel,
                            source: entry.sourceLabel,
                          })}
                        </span>
                      </button>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => void performRestore(entry.ids, false)}
                          className="h-8 px-2 text-xs"
                        >
                          {t('transactions.restoreBatch', 'Restore batch')}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => void performPurge(entry.ids, false, false)}
                          className="h-8 px-2 text-xs text-danger hover:bg-danger/10"
                        >
                          {t('transactions.deleteBatch', 'Delete batch')}
                        </Button>
                      </div>
                    </div>
                  )
                }

                const tx = entry.tx
                const cat = tx.categoryId ? categoryMap.get(tx.categoryId) : undefined
                const acc = accountMap.get(tx.accountId)
                const toAcc = tx.toAccountId ? accountMap.get(tx.toAccountId) : undefined
                const accMissing = hasMissingAccount(tx)
                const catMissing = Boolean(tx.categoryId && !cat)
                const isChecked = selectAllMatching
                  ? !excludedIds.has(tx.id)
                  : selectedIds.has(tx.id)

                const accountLabel =
                  acc && !acc.deletedAt
                    ? toAcc
                      ? `${acc.name} -> ${toAcc.deletedAt ? labels.deletedAccount : toAcc.name}`
                      : acc.name
                    : labels.deletedAccount

                return (
                  <TrashRow
                    key={tx.id}
                    tx={tx}
                    title={tx.payee || tx.note || cat?.name || labels.untitled}
                    dayLabel={dayLabelCache.get(tx.occurredOn) ?? tx.occurredOn}
                    accountLabel={accountLabel}
                    currency={acc?.currency ?? baseCurrency}
                    daysLeft={daysRemaining(tx.deletedAt, nowMsRef.current)}
                    accountMissing={accMissing}
                    categoryMissing={catMissing}
                    isChecked={isChecked}
                    isBusy={isBusy}
                    locale={i18n.language}
                    restoreLabel={labels.restore}
                    deleteForeverLabel={labels.deleteForever}
                    selectItemLabel={labels.selectItem}
                    categoryRemovedLabel={labels.categoryRemoved}
                    accountDeletedBadgeLabel={labels.accountDeletedBadge}
                    deletesInDaysLabel={labels.deletesInDays}
                    onToggleSelect={handleToggleSelect}
                    onRestoreOne={handleRestoreOne}
                    onPurgeOne={handlePurgeOne}
                    measureRef={virtualizer.measureElement}
                    dataIndex={virtualRow.index}
                  />
                )
              })}
            </div>

            {hasMore && (
              <div className="px-4 py-3 border-t border-border/60 flex items-center justify-center">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={isLoadingMore}
                  onClick={() => void loadNextPage()}
                  className="text-xs text-text-muted"
                >
                  {isLoadingMore
                    ? t('transactions.loadingMore', 'Loading more…')
                    : t('transactions.loadMore', 'Load more')}
                </Button>
              </div>
            )}
          </Card>
        </>
      )}

      {/* Fallback account picker modal */}
      <Modal
        isOpen={Boolean(fallbackModalState)}
        onClose={() => setFallbackModalState(null)}
        title={t('transactions.chooseRestoreAccountTitle', 'Choose an active account')}
      >
        <div className="space-y-4">
          <p className="text-xs text-text-muted leading-relaxed">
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
            <Button type="button" variant="outline" onClick={() => setFallbackModalState(null)}>
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={
                !fallbackModalState?.selectedAccountId || activeAccounts.length === 0 || isBusy
              }
              onClick={() => {
                if (!fallbackModalState?.selectedAccountId) return
                void performRestore(
                  fallbackModalState.ids,
                  fallbackModalState.useSelectAll,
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
