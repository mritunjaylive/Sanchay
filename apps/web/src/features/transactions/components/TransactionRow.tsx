import React, { useEffect, useRef, useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { useTranslation } from 'react-i18next'
import type { Transaction, Category, Account } from '@sanchay/shared'
import { CategoryIcon, Amount } from '../../../ui'
import { db } from '../../../db/db'
import { formatDayLabel } from '../../../lib/formatDayLabel'
import { formatTimeDisplay } from '../../../domain/dates'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { ArrowRight, Check, Pencil, Copy, Trash2, Paperclip } from 'lucide-react'
import { cn } from '../../../lib/cn'
import { lightTap, mediumTap } from '../../../lib/haptics'
import { resolveReceiptDisplayUrl } from '../services/receiptSyncService'
import { ReceiptLightboxModal } from './ReceiptLightboxModal'

export interface TransactionRowProps {
  transaction: Transaction
  category?: Category | undefined
  account?: Account | undefined
  toAccount?: Account | undefined
  perspectiveAccountId?: string | undefined
  selected?: boolean | undefined
  isSelectMode?: boolean | undefined
  onSelect?: ((id: string, selected: boolean) => void) | undefined
  onClick?: (() => void) | undefined
  onDelete?: ((transaction: Transaction) => void | Promise<unknown>) | undefined
  onDuplicate?: ((transaction: Transaction) => void) | undefined
  showDate?: boolean | undefined
  className?: string | undefined
}

const LEFT_ACTIONS_WIDTH = 132
const RIGHT_ACTION_WIDTH = 88
const SWIPE_FULL_DELETE_THRESHOLD = -(RIGHT_ACTION_WIDTH + 36)

export function TransactionRow({
  transaction,
  category,
  account,
  toAccount,
  perspectiveAccountId,
  selected = false,
  isSelectMode = false,
  onSelect,
  onClick,
  onDelete,
  onDuplicate,
  showDate = false,
  className,
}: TransactionRowProps) {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const detailNavOptions = perspectiveAccountId
    ? { state: { returnTo: location.pathname + location.search } }
    : undefined
  const { showDescriptionInList, timeInputMode, swipeActionsEnabled } = useSettingsStore()
  const [swipeOffset, setSwipeOffset] = useState(0)
  const [isSwiping, setIsSwiping] = useState(false)
  const [lightboxState, setLightboxState] = useState<{ url: string; isObjectUrl: boolean } | null>(null)
  const touchStartRef = useRef<{ x: number; y: number; startOffset: number } | null>(null)
  const swipeAxisRef = useRef<'horizontal' | 'vertical' | null>(null)
  const swipeOffsetRef = useRef(0)
  const didSwipeRef = useRef(false)

  const hasReceipt = useLiveQuery(
    async () => {
      const atts = await db.attachments
        .where('transactionId')
        .equals(transaction.id)
        .filter((a) => !a.deletedAt)
        .toArray()
      for (const att of atts) {
        const hasBlob =
          (await db.pendingUploads.where('attachmentId').equals(att.id).count()) > 0
        if (hasBlob) return true
        if (att.storagePath && !att.storagePath.startsWith('local-only/')) return true
      }
      return false
    },
    [transaction.id],
    false,
  )

  useEffect(() => {
    return () => {
      if (lightboxState?.isObjectUrl && lightboxState.url) {
        URL.revokeObjectURL(lightboxState.url)
      }
    }
  }, [lightboxState])

  const openReceiptLightbox = async (e: React.MouseEvent) => {
    e.stopPropagation()
    lightTap()
    const res = await resolveReceiptDisplayUrl(transaction.id)
    if (res?.url) {
      setLightboxState((prev) => {
        if (prev?.isObjectUrl && prev.url) URL.revokeObjectURL(prev.url)
        return res
      })
    }
  }

  const isIncome = transaction.type === 'income'
  const isExpense = transaction.type === 'expense'
  const isTransfer = transaction.type === 'transfer'
  const isAdjustment = transaction.type === 'adjustment'
  const isIncomingTransfer = Boolean(
    isTransfer && perspectiveAccountId && transaction.toAccountId === perspectiveAccountId,
  )
  const isOutgoingTransfer = Boolean(
    isTransfer && perspectiveAccountId && transaction.accountId === perspectiveAccountId,
  )

  const tone = isIncome
    ? 'income'
    : isExpense
    ? 'expense'
    : isTransfer
    ? isIncomingTransfer
      ? 'income'
      : isOutgoingTransfer
        ? 'expense'
        : 'muted'
    : transaction.adjustmentSign === '+'
    ? 'income'
    : 'expense'

  const displayAmountMinor = isIncomingTransfer
    ? (transaction.toAmountMinor ?? transaction.amountMinor)
    : transaction.amountMinor
  const displayCurrency = isIncomingTransfer ? (toAccount?.currency ?? account?.currency) : account?.currency

  const title =
    transaction.payee?.trim() ||
    category?.name ||
    (isTransfer
      ? t('transaction.transfer', 'Transfer')
      : isAdjustment
      ? t('transaction.adjustment', 'Adjustment')
      : t('common.unspecified', 'Unspecified'))

  const subtitleParts: string[] = []
  if (showDate) {
    subtitleParts.push(formatDayLabel(transaction.occurredOn, i18n.language))
  }
  if (isTransfer) {
    const fromName = account?.name || t('common.unspecified', 'Account')
    const toName = toAccount?.name || t('common.unspecified', 'Account')
    subtitleParts.push(`${fromName} → ${toName}`)
  } else if (account?.name) {
    subtitleParts.push(account.name)
  }

  if (category?.name && transaction.payee?.trim()) {
    subtitleParts.push(category.name)
  }

  if (showDescriptionInList && transaction.note?.trim()) {
    subtitleParts.push(transaction.note.trim())
  }

  const showTimestamp = Boolean(
    transaction.occurredTime &&
      (timeInputMode === 'always_show' ||
        (timeInputMode === 'input_only_desc' && Boolean(transaction.note?.trim()))),
  )

  const handleClick = (e: React.MouseEvent) => {
    if (didSwipeRef.current) {
      didSwipeRef.current = false
      e.preventDefault()
      return
    }
    if (swipeOffset !== 0) {
      e.preventDefault()
      setSwipeOffset(0)
      return
    }
    if (isSelectMode) {
      e.preventDefault()
      onSelect?.(transaction.id, !selected)
      return
    }
    if (onClick) {
      onClick()
    } else {
      navigate(`/transactions/${transaction.id}`, detailNavOptions)
    }
  }

  const swipeEnabled =
    swipeActionsEnabled && !isSelectMode && (Boolean(onDelete) || Boolean(onDuplicate))

  useEffect(() => {
    if (!swipeEnabled && swipeOffsetRef.current !== 0) {
      swipeOffsetRef.current = 0
      setSwipeOffset(0)
      setIsSwiping(false)
    }
  }, [swipeEnabled])

  const handleTouchStart = (e: React.TouchEvent) => {
    if (!swipeEnabled || e.touches.length !== 1) return
    const touch = e.touches[0]
    if (!touch) return
    touchStartRef.current = { x: touch.clientX, y: touch.clientY, startOffset: swipeOffset }
    swipeAxisRef.current = null
    didSwipeRef.current = false
  }

  const handleTouchMove = (e: React.TouchEvent) => {
    const start = touchStartRef.current
    if (!swipeEnabled || !start || e.touches.length !== 1) return
    const touch = e.touches[0]
    if (!touch) return

    const dx = touch.clientX - start.x
    const dy = touch.clientY - start.y

    if (!swipeAxisRef.current) {
      if (Math.hypot(dx, dy) < 12) return
      // Require clear horizontal intent so vertical scrolling stays uninterrupted
      if (Math.abs(dx) > Math.abs(dy) * 1.35 && Math.abs(dx) >= 14) {
        swipeAxisRef.current = 'horizontal'
        setIsSwiping(true)
        didSwipeRef.current = true
      } else {
        swipeAxisRef.current = 'vertical'
        touchStartRef.current = null
        return
      }
    }

    if (swipeAxisRef.current === 'horizontal') {
      const nextRaw = start.startOffset + dx
      const minBound = onDelete ? -(RIGHT_ACTION_WIDTH + 60) : 0
      const maxBound = LEFT_ACTIONS_WIDTH + 16
      const clamped = Math.max(minBound, Math.min(maxBound, nextRaw))
      swipeOffsetRef.current = clamped
      setSwipeOffset(clamped)
    }
  }

  const resetSwipePosition = () => {
    swipeOffsetRef.current = 0
    setSwipeOffset(0)
  }

  const handleTouchEnd = () => {
    if (!touchStartRef.current) return
    const axis = swipeAxisRef.current
    const latestOffset = swipeOffsetRef.current
    touchStartRef.current = null
    swipeAxisRef.current = null
    setIsSwiping(false)

    if (axis !== 'horizontal') return

    if (onDelete && latestOffset <= SWIPE_FULL_DELETE_THRESHOLD) {
      mediumTap()
      void Promise.resolve(onDelete(transaction)).finally(resetSwipePosition)
    } else if (onDelete && latestOffset <= -(RIGHT_ACTION_WIDTH * 0.55)) {
      lightTap()
      swipeOffsetRef.current = -RIGHT_ACTION_WIDTH
      setSwipeOffset(-RIGHT_ACTION_WIDTH)
    } else if (latestOffset >= LEFT_ACTIONS_WIDTH * 0.45) {
      lightTap()
      swipeOffsetRef.current = LEFT_ACTIONS_WIDTH
      setSwipeOffset(LEFT_ACTIONS_WIDTH)
    } else {
      resetSwipePosition()
    }
  }

  const triggerEdit = (e: React.MouseEvent) => {
    e.stopPropagation()
    lightTap()
    resetSwipePosition()
    navigate(`/transactions/${transaction.id}`)
  }

  const triggerDuplicate = (e: React.MouseEvent) => {
    e.stopPropagation()
    lightTap()
    resetSwipePosition()
    onDuplicate?.(transaction)
  }

  const triggerDelete = (e: React.MouseEvent) => {
    e.stopPropagation()
    mediumTap()
    void Promise.resolve(onDelete?.(transaction)).finally(resetSwipePosition)
  }

  return (
    <div
      data-swipe-row={swipeEnabled ? 'true' : undefined}
      className={cn('relative overflow-hidden rounded-none sm:rounded-xl', className)}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
    >
      {/* Revealed Left Actions (on swipe right): Edit & Duplicate */}
      {swipeEnabled && swipeOffset > 0 && (
        <div
          className="absolute inset-y-0 left-0 flex items-stretch"
          style={{ width: `${LEFT_ACTIONS_WIDTH}px` }}
        >
          <button
            type="button"
            onClick={triggerEdit}
            aria-label={t('common.edit', 'Edit')}
            className="flex-1 flex flex-col items-center justify-center gap-0.5 bg-primary text-primary-foreground text-xs font-semibold px-2 touch-target"
          >
            <Pencil size={15} />
            <span>{t('common.edit', 'Edit')}</span>
          </button>
          {onDuplicate && (
            <button
              type="button"
              onClick={triggerDuplicate}
              aria-label={t('transaction.duplicate', 'Duplicate')}
              className="flex-1 flex flex-col items-center justify-center gap-0.5 bg-amber-500 text-white text-xs font-semibold px-2 touch-target"
            >
              <Copy size={15} />
              <span>{t('transaction.duplicate', 'Duplicate')}</span>
            </button>
          )}
        </div>
      )}

      {/* Revealed Right Action (on swipe left): Delete */}
      {swipeEnabled && swipeOffset < 0 && onDelete && (
        <div
          className="absolute inset-y-0 right-0 flex items-stretch"
          style={{ width: `${RIGHT_ACTION_WIDTH}px` }}
        >
          <button
            type="button"
            onClick={triggerDelete}
            aria-label={t('common.delete', 'Delete')}
            className="w-full flex flex-col items-center justify-center gap-0.5 bg-danger text-white text-xs font-semibold px-2 touch-target"
          >
            <Trash2 size={15} />
            <span>{t('common.delete', 'Delete')}</span>
          </button>
        </div>
      )}

      <div
        role="button"
        tabIndex={0}
        onClick={handleClick}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            handleClick(e as unknown as React.MouseEvent)
          }
        }}
        style={{
          transform: swipeEnabled && swipeOffset !== 0 ? `translateX(${swipeOffset}px)` : undefined,
        }}
        className={cn(
          'relative group flex items-center justify-between gap-3.5 px-4 py-3.5 min-h-[72px] bg-surface',
          !isSwiping && 'transition-transform duration-200 ease-out',
          'hover:bg-surface-overlay/70 active:scale-[0.98] cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary/40',
          selected && 'bg-primary/10 hover:bg-primary/15',
        )}
      >
        <div className="flex items-center gap-3.5 min-w-0 flex-1">
          {isSelectMode && (
            <button
              type="button"
              aria-label={selected ? 'Deselect transaction' : 'Select transaction'}
              onClick={(e) => {
                e.stopPropagation()
                onSelect?.(transaction.id, !selected)
              }}
              className={cn(
                'w-5 h-5 rounded border flex items-center justify-center shrink-0 transition-colors focus:outline-none focus:ring-1 focus:ring-primary',
                selected
                  ? 'bg-primary border-primary text-white'
                  : 'border-border bg-surface hover:border-primary',
              )}
            >
              {selected && <Check size={13} className="stroke-[3]" />}
            </button>
          )}

          {isTransfer ? (
            <div className="w-11 h-11 rounded-2xl bg-amber-500/12 text-amber-500 border border-amber-500/20 flex items-center justify-center shrink-0">
              <ArrowRight size={20} />
            </div>
          ) : (
            <CategoryIcon
              icon={category?.icon}
              name={category?.name}
              color={category?.color}
              kind={category?.kind}
              size="md"
              className="w-11 h-11 rounded-2xl"
            />
          )}

          <div className="min-w-0 flex-1 space-y-1">
            {/* Line 1: Payee / Title + Amount */}
            <div className="flex items-center justify-between gap-2.5 min-w-0">
              <p className="text-[15px] sm:text-base font-semibold text-text truncate leading-snug min-w-0">
                {title}
              </p>
              <div className="flex items-center gap-1.5 shrink-0">
                {hasReceipt && (
                  <button
                    type="button"
                    onClick={(e) => void openReceiptLightbox(e)}
                    aria-label={t('transactions.viewReceipt', 'View receipt photo')}
                    title={t('transactions.viewReceipt', 'View receipt photo')}
                    className="p-1.5 rounded-lg border border-border/70 bg-surface-overlay/70 text-primary hover:bg-primary/15 transition-colors"
                  >
                    <Paperclip size={13} />
                  </button>
                )}
                <Amount
                  minor={displayAmountMinor}
                  currency={displayCurrency}
                  tone={tone}
                  showSign={true}
                  className="text-[15px] sm:text-base font-bold tabular-nums shrink-0"
                />
              </div>
            </div>

            {/* Line 2: Account + Category / Note on left; Timestamp on right */}
            {(subtitleParts.length > 0 || showTimestamp) && (
              <div className="flex items-center justify-between gap-2.5 min-w-0">
                <span className="text-[13px] text-text-muted truncate min-w-0 leading-snug">
                  {subtitleParts.join(' · ')}
                </span>
                {showTimestamp && (
                  <span className="text-xs text-text-muted shrink-0 tabular-nums leading-snug">
                    {formatTimeDisplay(transaction.occurredTime)}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

    <ReceiptLightboxModal
      isOpen={Boolean(lightboxState?.url)}
      imageUrl={lightboxState?.url ?? null}
      title={title}
      onClose={() => setLightboxState(null)}
    />
    </div>
  )
}
