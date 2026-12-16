import React from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Camera, ChevronDown, ChevronUp, Plus, Repeat, Split, X } from 'lucide-react'
import type { Category, IouDirection, Person, Tag, TransactionType } from '@sanchay/shared'
import { Button, Card, Input, Select } from '../../../ui'
import { formatMoney, minorToDecimalString } from '../../../lib/money'
import { lightTap } from '../../../lib/haptics'
import { cn } from '../../../lib/cn'
import type { SplitDraftRow } from '../hooks/useTransactionForm'
import type { ReceiptSuggestions } from '../services/ocrService'

export interface MoreOptionsPanelProps {
  isOpen: boolean
  onToggleOpen: () => void
  type: TransactionType
  tags?: Tag[] | undefined
  selectedTagIds: string[]
  setSelectedTagIds: (ids: string[]) => void
  people?: Person[] | undefined
  personId?: string | undefined
  setPersonId?: ((id: string) => void) | undefined
  iouDirection?: IouDirection | null | undefined
  setIouDirection?: ((dir: IouDirection | null) => void) | undefined
  isSplitMode: boolean
  onToggleSplitMode: () => void
  splitRows: SplitDraftRow[]
  setSplitRows: (rows: SplitDraftRow[]) => void
  splitSummary: { parentMinor: number; allocatedMinor: number; remainingMinor: number }
  relevantCategories: Category[]
  txCurrency: string
  baseCurrency: string
  locale: string
  customFxRate: string
  setCustomFxRate: (rate: string) => void
  isFxUnavailable?: boolean | undefined
  isScanningReceipt: boolean
  receiptPreviewUrl: string | null
  receiptSuggestions: ReceiptSuggestions | null
  onReceiptCapture: (file: File) => void
  onClearReceipt: () => void
  onApplyReceiptAmount: (dec: string) => void
  onApplyReceiptDate: (d: string) => void
  onApplyReceiptPayee: (p: string) => void
  onCollapseKeypad: () => void
  topSlot?: React.ReactNode
  toggleLabel?: string | undefined
  toggleHint?: string | undefined
  toggleTestId?: string | undefined
  activeCountExtra?: number | undefined
}

export function MoreOptionsPanel({
  isOpen,
  onToggleOpen,
  type,
  tags,
  selectedTagIds,
  setSelectedTagIds,
  people,
  personId = '',
  setPersonId,
  iouDirection,
  setIouDirection,
  isSplitMode,
  onToggleSplitMode,
  splitRows,
  setSplitRows,
  splitSummary,
  relevantCategories,
  txCurrency,
  baseCurrency,
  locale,
  customFxRate,
  setCustomFxRate,
  isFxUnavailable = false,
  isScanningReceipt,
  receiptPreviewUrl,
  receiptSuggestions,
  onReceiptCapture,
  onClearReceipt,
  onApplyReceiptAmount,
  onApplyReceiptDate,
  onApplyReceiptPayee,
  onCollapseKeypad,
  topSlot,
  toggleLabel,
  toggleHint,
  toggleTestId,
  activeCountExtra = 0,
}: MoreOptionsPanelProps) {
  const { t } = useTranslation()

  const activeBadgeCount =
    activeCountExtra +
    selectedTagIds.length +
    (isSplitMode ? 1 : 0) +
    (receiptPreviewUrl ? 1 : 0) +
    (personId ? 1 : 0) +
    (customFxRate && customFxRate !== '1' ? 1 : 0)

  return (
    <Card className="p-0 overflow-hidden">
      <button
        type="button"
        data-testid={toggleTestId ?? 'more-details-toggle'}
        onClick={onToggleOpen}
        aria-expanded={isOpen}
        className="w-full min-h-[44px] px-4 py-3 flex items-center justify-between text-xs font-semibold text-text hover:bg-surface-overlay/60 transition-colors"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span>{toggleLabel ?? t('transactions.moreDetails', 'More details')}</span>
          <span className="text-xs font-normal text-text-muted truncate">
            {toggleHint ?? t('transactions.moreDetailsHint', 'Date · Payee · Note · Details')}
          </span>
          {activeBadgeCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-primary/15 text-primary text-xs font-bold">
              {activeBadgeCount}
            </span>
          )}
        </div>
        {isOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
      </button>

      {isOpen && (
        <div className="p-4 pt-2 border-t border-border/50 space-y-4">
          {topSlot}
          {/* Action Chips Row: Split + Attach Receipt + Recurrence */}
          <div className="flex flex-wrap items-center gap-2">
            {(type === 'expense' || type === 'income') && (
              <button
                type="button"
                onClick={onToggleSplitMode}
                className={cn(
                  'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors',
                  isSplitMode
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'border-border bg-surface text-text-muted hover:text-text',
                )}
              >
                <Split size={13} />
                <span>{t('transactions.split', 'Split')}</span>
              </button>
            )}

            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-border bg-surface hover:bg-surface-overlay text-xs font-semibold text-text cursor-pointer transition-colors">
              <Camera size={13} className="text-primary" />
              <span>
                {isScanningReceipt
                  ? t('transactions.scanningReceipt', 'Scanning…')
                  : t('transactions.attachReceipt', 'Attach Receipt')}
              </span>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) onReceiptCapture(file)
                  e.target.value = ''
                }}
              />
            </label>

            <Link
              to="/bills"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border border-border bg-surface text-text-muted hover:border-primary hover:text-primary"
              title={t('transactions.repInstHint', 'Repeat or Installment rule')}
            >
              <Repeat size={13} />
              <span>{t('transactions.repInst', 'Rep/Inst.')}</span>
            </Link>
          </div>

          {/* Receipt Preview & Suggestion Chips */}
          {(receiptPreviewUrl || receiptSuggestions) && (
            <div className="p-3 rounded-xl border border-primary/25 bg-surface space-y-2">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  {receiptPreviewUrl && (
                    <img
                      src={receiptPreviewUrl}
                      alt={t('transactions.receiptPreview', 'Receipt preview')}
                      className="w-12 h-12 rounded-lg object-cover border border-border shrink-0"
                    />
                  )}
                  <div className="text-xs min-w-0">
                    <p className="font-semibold text-text truncate">
                      {t('transactions.receiptLocalOnly', 'Receipt saved locally (not synced)')}
                    </p>
                    {receiptSuggestions?.engine === 'unavailable' && (
                      <p className="text-xs text-text-muted">
                        {t(
                          'transactions.ocrUnavailableNote',
                          'On-device TextDetector unavailable in this browser; enter total manually.',
                        )}
                      </p>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onClearReceipt}
                  aria-label={t('common.remove', 'Remove receipt')}
                  className="p-1 text-text-muted hover:text-danger"
                >
                  <X size={15} />
                </button>
              </div>

              {receiptSuggestions &&
                (receiptSuggestions.amountDecimal ||
                  receiptSuggestions.occurredOn ||
                  receiptSuggestions.payee) && (
                  <div className="flex flex-wrap gap-1.5 pt-1 border-t border-border/40">
                    {receiptSuggestions.amountDecimal && (
                      <button
                        type="button"
                        onClick={() => {
                          lightTap()
                          onApplyReceiptAmount(receiptSuggestions.amountDecimal!)
                        }}
                        className="text-xs px-2.5 py-1 rounded-full bg-primary/10 text-primary font-semibold hover:bg-primary/20"
                      >
                        + {t('transaction.amount', 'Amount')}: {receiptSuggestions.amountDecimal}
                      </button>
                    )}
                    {receiptSuggestions.occurredOn && (
                      <button
                        type="button"
                        onClick={() => {
                          lightTap()
                          onApplyReceiptDate(receiptSuggestions.occurredOn!)
                        }}
                        className="text-xs px-2.5 py-1 rounded-full bg-primary/10 text-primary font-semibold hover:bg-primary/20"
                      >
                        + {t('transaction.date', 'Date')}: {receiptSuggestions.occurredOn}
                      </button>
                    )}
                    {receiptSuggestions.payee && (
                      <button
                        type="button"
                        onClick={() => {
                          lightTap()
                          onApplyReceiptPayee(receiptSuggestions.payee!)
                        }}
                        className="text-xs px-2.5 py-1 rounded-full bg-primary/10 text-primary font-semibold hover:bg-primary/20"
                      >
                        + {t('transaction.payee', 'Payee')}: {receiptSuggestions.payee}
                      </button>
                    )}
                  </div>
                )}
            </div>
          )}

          {/* Split Transaction Editor */}
          {isSplitMode && (type === 'expense' || type === 'income') && (
            <div className="p-3 rounded-xl border border-border/70 bg-surface space-y-3">
              <div
                className={cn(
                  'flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold border',
                  splitSummary.remainingMinor === 0
                    ? 'bg-success/10 border-success/30 text-success'
                    : 'bg-amber-500/10 border-amber-500/30 text-amber-600 dark:text-amber-400',
                )}
              >
                <span>{t('transactions.splitRemaining', 'Remaining to allocate')}</span>
                <span className="font-bold">
                  {formatMoney(splitSummary.remainingMinor, txCurrency, locale)}
                </span>
              </div>

              <div className="space-y-2.5">
                {splitRows.map((row, idx) => (
                  <div
                    key={row.id}
                    className="p-2.5 rounded-xl border border-border/70 bg-surface-overlay/30 space-y-2"
                  >
                    <div className="flex items-center gap-2">
                      <Select
                        aria-label={`Split category ${idx + 1}`}
                        value={row.categoryId}
                        onChange={(e) => {
                          const next = [...splitRows]
                          next[idx] = { ...row, categoryId: e.target.value }
                          setSplitRows(next)
                        }}
                        options={relevantCategories.map((c) => ({
                          value: c.id,
                          label: c.name,
                        }))}
                        className="flex-1"
                      />
                      <Input
                        type="text"
                        inputMode="decimal"
                        placeholder="0.00"
                        aria-label={`Split amount ${idx + 1}`}
                        value={row.amountExpr}
                        onFocus={onCollapseKeypad}
                        onChange={(e) => {
                          const next = [...splitRows]
                          next[idx] = { ...row, amountExpr: e.target.value }
                          setSplitRows(next)
                        }}
                        className="w-28 h-10 text-sm text-right tabular-nums"
                      />
                      {splitRows.length > 2 && (
                        <button
                          type="button"
                          aria-label={t('common.remove', 'Remove')}
                          onClick={() => setSplitRows(splitRows.filter((s) => s.id !== row.id))}
                          className="p-1.5 text-text-muted hover:text-danger"
                        >
                          <X size={15} />
                        </button>
                      )}
                    </div>
                    <Input
                      type="text"
                      placeholder={t('common.note', 'Note (Optional)')}
                      value={row.note}
                      onFocus={onCollapseKeypad}
                      onChange={(e) => {
                        const next = [...splitRows]
                        next[idx] = { ...row, note: e.target.value }
                        setSplitRows(next)
                      }}
                      className="h-8 text-xs"
                    />
                  </div>
                ))}
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                leftIcon={<Plus size={14} />}
                onClick={() => {
                  const remainingDec =
                    splitSummary.remainingMinor > 0
                      ? minorToDecimalString(splitSummary.remainingMinor, txCurrency)
                      : ''
                  setSplitRows([
                    ...splitRows,
                    {
                      id: crypto.randomUUID(),
                      categoryId: relevantCategories[0]?.id ?? '',
                      amountExpr: remainingDec,
                      note: '',
                    },
                  ])
                }}
                className="w-full text-xs"
              >
                {t('transactions.addSplitLine', 'Add Split Category')}
              </Button>
            </div>
          )}

          {/* Custom FX Rate Override */}
          {txCurrency !== baseCurrency && (
            <div className="space-y-2">
              {isFxUnavailable && (
                <div className="p-2.5 rounded-xl border border-warning/30 bg-warning/10 text-xs text-warning flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {t('transactions.fxMissingInline', {
                      from: txCurrency,
                      to: baseCurrency,
                      defaultValue: `No FX rate found for ${txCurrency} → ${baseCurrency} on this date. Enter a rate below before saving.`,
                    })}
                  </span>
                  <button
                    type="button"
                    onClick={() => setCustomFxRate('1')}
                    className="px-2 py-0.5 rounded-md bg-warning/20 text-warning font-semibold hover:bg-warning/30"
                  >
                    {t('transactions.approveOneToOne', 'Use 1:1')}
                  </button>
                </div>
              )}
              <Input
                type="text"
                inputMode="decimal"
                label={t('transactions.customFxRate', {
                  from: txCurrency,
                  to: baseCurrency,
                  defaultValue: `Custom FX Rate (${txCurrency} → ${baseCurrency})`,
                })}
                value={customFxRate}
                onFocus={onCollapseKeypad}
                onChange={(e) => setCustomFxRate(e.target.value)}
                helperText={t('transactions.fxRateHelper', 'Enter manual rate to override automatic historical lookup')}
                className="h-9 text-xs sm:max-w-xs"
              />
            </div>
          )}

          {/* Tags */}
          {tags && tags.length > 0 && (
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-text-muted block">
                {t('transaction.tags', 'Tags')}
              </label>
              <div className="flex flex-wrap gap-1.5">
                {tags.map((tg) => {
                  const isSelected = selectedTagIds.includes(tg.id)
                  return (
                    <button
                      key={tg.id}
                      type="button"
                      onClick={() => {
                        if (isSelected) {
                          setSelectedTagIds(selectedTagIds.filter((tid) => tid !== tg.id))
                        } else {
                          setSelectedTagIds([...selectedTagIds, tg.id])
                        }
                      }}
                      className={cn(
                        'text-xs px-2.5 py-0.5 rounded-full border transition-all',
                        isSelected
                          ? 'border-primary bg-primary/10 text-primary font-semibold'
                          : 'border-border bg-surface-elevated text-text-muted hover:text-text',
                      )}
                    >
                      #{tg.name}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {/* Person / IOU Ledger */}
          {setPersonId && (
            <div className="space-y-2 pt-1 border-t border-border/40">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-text-muted">
                  {t('people.iouLabel', 'Split / IOU with Person')}
                </label>
                <Link
                  to="/people"
                  className="text-xs font-semibold text-primary hover:underline"
                >
                  {t('people.managePeople', 'Manage People')}
                </Link>
              </div>
              <Select
                value={personId}
                onChange={(e) => {
                  const nextId = e.target.value
                  setPersonId(nextId)
                  if (nextId && !iouDirection && setIouDirection) {
                    setIouDirection(type === 'income' ? 'borrowed' : 'lent')
                  } else if (!nextId && setIouDirection) {
                    setIouDirection(null)
                  }
                }}
                options={[
                  { value: '', label: t('people.none', 'None (Personal transaction)') },
                  ...(people ?? []).map((p) => ({ value: p.id, label: p.name })),
                ]}
              />
              {personId && setIouDirection && (
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      ['lent', t('people.dirLent', 'I Lent')],
                      ['borrowed', t('people.dirBorrowed', 'I Borrowed')],
                      ['settled', t('people.dirSettled', 'Settlement')],
                    ] as const
                  ).map(([dir, label]) => (
                    <button
                      key={dir}
                      type="button"
                      onClick={() => setIouDirection(dir)}
                      className={cn(
                        'px-2 py-1.5 rounded-lg border text-xs font-semibold transition-colors',
                        (iouDirection ?? (type === 'income' ? 'borrowed' : 'lent')) === dir
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'border-border bg-surface text-text-muted hover:text-text',
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </Card>
  )
}
