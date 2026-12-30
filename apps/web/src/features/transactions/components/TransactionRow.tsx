import React, { useEffect, useRef, useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import type { Transaction, Category, Account } from '@sanchay/shared'
import { CategoryIcon, Amount, BottomSheet } from '../../../ui'
import { formatDayLabel } from '../../../lib/formatDayLabel'
import { formatTimeDisplay } from '../../../domain/dates'
import { formatMoney } from '../../../lib/money'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { ArrowRight, Check, Pencil, Copy, Trash2, Paperclip, MoreVertical } from 'lucide-react'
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
  hasReceipt?: boolean | undefined
  selected?: boolean | undefined
  isSelectMode?: boolean | undefined
  onSelect?: ((id: string, selected: boolean) => void) | undefined
  onClick?: (() => void) | undefined
  onDelete?: ((transaction: Transaction) => void | Promise<unknown>) | undefined
  onDuplicate?: ((transaction: Transaction) => void) | undefined
  /** Show Edit/Delete icons on desktop and a ⋮ action sheet button on phone (used on Daily). */
  showActions?: boolean | undefined
  /** Use solid category-colour squares with white icons (revamp Home & Daily rows). */
  solidCategoryIcon?: boolean | undefined
  /** Align title, category, account, and amount into columns on md+ viewports. */
  desktopColumns?: boolean | undefined
  showDate?: boolean | undefined
  className?: string | undefined
}

const LEFT_ACTIONS_WIDTH = 132
const RIGHT_ACTION_WIDTH = 88
const SWIPE_FULL_DELETE_THRESHOLD = -(RIGHT_ACTION_WIDTH + 36)

function TransactionRowInner({
  transaction,
  category,
  account,
  toAccount,
  perspectiveAccountId,
  hasReceipt = false,
  selected = false,
  isSelectMode = false,
  onSelect,
  onClick,
  onDelete,
  onDuplicate,
  showActions = false,
  solidCategoryIcon = true,
  desktopColumns = false,
  showDate = false,
  className,
}: TransactionRowProps) {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const detailNavOptions = perspectiveAccountId
    ? { state: { returnTo: location.pathname + location.search } }
    : undefined
  const { showDescriptionInList, timeInputMode, swipeActionsEnabled, baseCurrency } =
    useSettingsStore()
  const [swipeOffset, setSwipeOffset] = useState(0)
  const [isSwiping, setIsSwiping] = useState(false)
  const [isActionSheetOpen, setIsActionSheetOpen] = useState(false)
  const [lightboxState, setLightboxState] = useState<{ url: string; isObjectUrl: boolean } | null>(
    null,
  )
  const touchStartRef = useRef<{ x: number; y: number; startOffset: number } | null>(null)
  const swipeAxisRef = useRef<'horizontal' | 'vertical' | null>(null)
  const swipeOffsetRef = useRef(0)
  const didSwipeRef = useRef(false)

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
  const displayCurrency = isIncomingTransfer
    ? (toAccount?.currency ?? account?.currency)
    : account?.currency

  const title =
    transaction.payee?.trim() ||
    category?.name ||
    (isTransfer
      ? t('transaction.transfer', 'Transfer')
      : isAdjustment
        ? t('transaction.adjustment', 'Adjustment')
        : t('common.unspecified', 'Unspecified'))

  const accountLabel = isTransfer
    ? `${account?.name || t('common.unspecified', 'Account')} → ${toAccount?.name || t('common.unspecified', 'Account')}`
    : (account?.name ?? '')

  const categoryLabel =
    category?.name ||
    (isTransfer
      ? t('transaction.transfer', 'Transfer')
      : isAdjustment
        ? t('transaction.adjustment', 'Adjustment')
        : '')

  const subtitleParts: string[] = []
  if (showDate) {
    subtitleParts.push(formatDayLabel(transaction.occurredOn, i18n.language))
  }
  if (accountLabel) {
    subtitleParts.push(accountLabel)
  }
  if (category?.name && transaction.payee?.trim()) {
    subtitleParts.push(category.name)
  }
  if (showDescriptionInList && transaction.note?.trim()) {
    subtitleParts.push(transaction.note.trim())
  }

  const desktopExtraParts: string[] = []
  if (showDate) {
    desktopExtraParts.push(formatDayLabel(transaction.occurredOn, i18n.language))
  }
  if (showDescriptionInList && transaction.note?.trim()) {
    desktopExtraParts.push(transaction.note.trim())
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
    navigate(`/transactions/${transaction.id}`, detailNavOptions)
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

  const showRowActionControls = showActions && !isSelectMode

  return (
    <div
      data-swipe-row={swipeEnabled ? 'true' : undefined}
      className={cn('relative overflow-hidden', className)}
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
        data-swipe-surface="true"
        style={{
          transform: swipeEnabled && swipeOffset !== 0 ? `translateX(${swipeOffset}px)` : undefined,
        }}
        className={cn(
          'relative flex items-center gap-1 md:gap-2 px-3 sm:px-4 min-h-[58px] bg-surface',
          !isSwiping && 'transition-transform duration-200 ease-out',
          'hover:bg-surface-overlay/60',
          selected && 'bg-primary/10 hover:bg-primary/15',
        )}
      >
        {/* Main clickable row region (kept separate from sibling action buttons for valid a11y) */}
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
          className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1 py-2.5 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 rounded-lg active:scale-[0.99] transition-transform"
        >
          {isSelectMode && (
            <span
              aria-hidden="true"
              className={cn(
                'w-5 h-5 rounded border flex items-center justify-center shrink-0 transition-colors',
                selected
                  ? 'bg-primary border-primary text-white'
                  : 'border-border bg-surface',
              )}
            >
              {selected && <Check size={13} className="stroke-[3]" />}
            </span>
          )}

          {isTransfer ? (
            <div
              data-testid="transaction-transfer-icon"
              className="w-9 h-9 rounded-[12px] bg-slate-500/12 text-slate-600 dark:text-slate-300 border border-slate-500/25 flex items-center justify-center shrink-0"
            >
              <ArrowRight size={17} aria-hidden="true" />
            </div>
          ) : (
            <CategoryIcon
              icon={category?.icon}
              name={category?.name}
              color={category?.color}
              colorSeed={category?.id ?? category?.name}
              kind={category?.kind}
              size="md"
              variant={solidCategoryIcon ? 'solid' : 'tinted'}
              className="w-9 h-9 rounded-[12px]"
            />
          )}

          {desktopColumns ? (
            <div className="min-w-0 flex-1 md:grid md:grid-cols-[minmax(0,1.5fr)_minmax(0,0.85fr)_minmax(0,1fr)_auto] md:items-center md:gap-3">
              {/* Title + mobile subtitle */}
              <div className="min-w-0">
                <p className="text-[14px] sm:text-[15px] font-semibold text-text truncate leading-snug">
                  {title}
                </p>
                {(subtitleParts.length > 0 || showTimestamp) && (
                  <div className="flex items-center gap-2 min-w-0 md:hidden">
                    <span className="text-xs text-text-muted truncate min-w-0 leading-snug">
                      {subtitleParts.join(' · ')}
                    </span>
                    {showTimestamp && (
                      <span className="text-xs text-text-muted shrink-0 tabular-nums leading-snug">
                        {formatTimeDisplay(transaction.occurredTime)}
                      </span>
                    )}
                  </div>
                )}
                {(desktopExtraParts.length > 0 || showTimestamp) && (
                  <div className="hidden md:flex items-center gap-2 min-w-0">
                    <span className="text-xs text-text-muted truncate min-w-0 leading-snug">
                      {desktopExtraParts.join(' · ')}
                    </span>
                    {showTimestamp && (
                      <span className="text-xs text-text-muted shrink-0 tabular-nums leading-snug">
                        {formatTimeDisplay(transaction.occurredTime)}
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Desktop Category column */}
              <span className="hidden md:block text-xs sm:text-[13px] text-text-muted truncate">
                {categoryLabel}
              </span>

              {/* Desktop Account column */}
              <span className="hidden md:block text-xs sm:text-[13px] text-text-muted truncate">
                {accountLabel}
              </span>

              {/* Desktop Amount (mobile renders inline on right below) */}
              <div className="hidden md:flex items-center justify-end gap-1.5 min-w-[6.25rem]">
                <Amount
                  minor={displayAmountMinor}
                  currency={displayCurrency}
                  tone={tone}
                  showSign={true}
                  className="text-[14px] sm:text-[15px] font-bold tabular-nums whitespace-nowrap"
                />
              </div>
            </div>
          ) : (
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex items-center justify-between gap-2 min-w-0">
                <p className="text-[14px] sm:text-[15px] font-semibold text-text truncate leading-snug min-w-0">
                  {title}
                </p>
                <Amount
                  minor={displayAmountMinor}
                  currency={displayCurrency}
                  tone={tone}
                  showSign={true}
                  className="text-[14px] sm:text-[15px] font-bold tabular-nums shrink-0 whitespace-nowrap"
                />
              </div>
              {(subtitleParts.length > 0 || showTimestamp) && (
                <div className="flex items-center justify-between gap-2 min-w-0">
                  <span className="text-xs sm:text-[13px] text-text-muted truncate min-w-0 leading-snug">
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
          )}

          {/* Mobile Amount slot when desktopColumns is active */}
          {desktopColumns && (
            <Amount
              minor={displayAmountMinor}
              currency={displayCurrency}
              tone={tone}
              showSign={true}
              className="md:hidden text-[14px] font-bold tabular-nums shrink-0 whitespace-nowrap"
            />
          )}
        </div>

        {/* Receipt lightbox trigger (sibling for valid a11y) */}
        {hasReceipt && (
          <button
            type="button"
            onClick={(e) => void openReceiptLightbox(e)}
            aria-label={t('transactions.viewReceipt', 'View receipt photo')}
            title={t('transactions.viewReceipt', 'View receipt photo')}
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg border border-border/70 bg-surface-overlay/70 text-primary hover:bg-primary/15 transition-colors shrink-0"
          >
            <Paperclip size={13} aria-hidden="true" />
          </button>
        )}

        {/* Row actions: desktop always-visible Edit + Delete icons; phone ⋮ menu button */}
        {showRowActionControls && (
          <>
            <div className="hidden md:flex items-center gap-0.5 shrink-0 pl-1">
              <button
                type="button"
                onClick={triggerEdit}
                aria-label={t('common.edit', 'Edit')}
                title={t('common.edit', 'Edit')}
                data-testid="tx-row-edit-btn"
                className="w-9 h-9 flex items-center justify-center rounded-lg text-text-muted hover:text-text hover:bg-surface-overlay transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <Pencil size={15} aria-hidden="true" />
              </button>
              {onDelete && (
                <button
                  type="button"
                  onClick={triggerDelete}
                  aria-label={t('common.delete', 'Delete')}
                  title={t('common.delete', 'Delete')}
                  data-testid="tx-row-delete-btn"
                  className="w-9 h-9 flex items-center justify-center rounded-lg text-expense hover:bg-expense/10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <Trash2 size={15} aria-hidden="true" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                lightTap()
                setIsActionSheetOpen(true)
              }}
              aria-label={t('transactions.rowActions', 'Entry actions')}
              data-testid="tx-row-more-btn"
              className="md:hidden w-11 h-11 -mr-2 flex items-center justify-center rounded-lg text-text-muted hover:text-text hover:bg-surface-overlay transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <MoreVertical size={17} aria-hidden="true" />
            </button>
          </>
        )}
      </div>

      {/* Phone row action sheet (matches entry-actions-phone mockup) */}
      {showRowActionControls && (
        <BottomSheet
          isOpen={isActionSheetOpen}
          onClose={() => setIsActionSheetOpen(false)}
          title={`${title} · ${formatMoney(displayAmountMinor, displayCurrency ?? baseCurrency, i18n.language)}`}
        >
          <div className="divide-y divide-border/70 -mx-1">
            <button
              type="button"
              onClick={(e) => {
                setIsActionSheetOpen(false)
                triggerEdit(e)
              }}
              className="w-full min-h-[48px] flex items-center gap-3 px-2 py-3 text-left text-[15px] font-medium text-text hover:bg-surface-overlay rounded-lg transition-colors"
            >
              <Pencil size={18} className="text-text-muted shrink-0" aria-hidden="true" />
              <span>{t('transactions.edit', 'Edit transaction')}</span>
            </button>

            {onDuplicate && (
              <button
                type="button"
                onClick={(e) => {
                  setIsActionSheetOpen(false)
                  triggerDuplicate(e)
                }}
                className="w-full min-h-[48px] flex items-center gap-3 px-2 py-3 text-left text-[15px] font-medium text-text hover:bg-surface-overlay rounded-lg transition-colors"
              >
                <Copy size={18} className="text-text-muted shrink-0" aria-hidden="true" />
                <span>{t('transactions.duplicate', 'Duplicate')}</span>
              </button>
            )}

            {onDelete && (
              <button
                type="button"
                onClick={(e) => {
                  setIsActionSheetOpen(false)
                  triggerDelete(e)
                }}
                className="w-full min-h-[48px] flex items-center gap-3 px-2 py-3 text-left text-[15px] font-medium text-expense hover:bg-expense/10 rounded-lg transition-colors"
              >
                <Trash2 size={18} className="text-expense shrink-0" aria-hidden="true" />
                <span>{t('transactions.delete', 'Delete transaction')}</span>
              </button>
            )}
          </div>
        </BottomSheet>
      )}

      <ReceiptLightboxModal
        isOpen={Boolean(lightboxState?.url)}
        imageUrl={lightboxState?.url ?? null}
        title={title}
        onClose={() => setLightboxState(null)}
      />
    </div>
  )
}

export const TransactionRow = React.memo(TransactionRowInner)
