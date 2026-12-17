import React, { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { CategoryFormModal } from '../../categories/components/CategoryFormModal'
import { formatMoney } from '../../../lib/money'
import { removeBookmark } from '../lib/bookmarks'
import { Page, PageHeader, Button, Input, Card, Modal, TimeInput, confirmDialog } from '../../../ui'
import { AmountSection } from '../components/AmountSection'
import { BookmarkPillsBar } from '../components/BookmarkPillsBar'
import { CategoryGridPicker } from '../components/CategoryGridPicker'
import { QuickCategoryChips } from '../components/QuickCategoryChips'
import { AccountGridPicker } from '../components/AccountGridPicker'
import { MoreOptionsPanel } from '../components/MoreOptionsPanel'
import { useTransactionForm } from '../hooks/useTransactionForm'
import {
  Trash2,
  Copy,
  Sparkles,
  ClipboardPaste,
  MoreVertical,
  Plus,
  Bookmark,
} from 'lucide-react'
import type { TransactionType } from '@sanchay/shared'
import { cn } from '../../../lib/cn'

export default function TransactionEditorScreen() {
  const { id } = useParams<{ id: string }>()
  const { t } = useTranslation()
  const form = useTransactionForm(id)
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState(false)
  const [vvBottomInsetPx, setVvBottomInsetPx] = useState(0)

  useEffect(() => {
    if (typeof window === 'undefined' || !window.visualViewport) return
    const vv = window.visualViewport
    const update = () => {
      setVvBottomInsetPx(Math.max(0, Math.round(window.innerHeight - (vv.height + vv.offsetTop))))
    }
    update()
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    return () => {
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
    }
  }, [])

  const headerTypeTitle = form.isEditing
    ? t('nav.editTransaction', 'Edit Transaction')
    : form.type === 'income'
      ? t('transaction.income', 'Income')
      : form.type === 'transfer'
        ? t('transaction.transfer', 'Transfer')
        : t('transaction.expense', 'Expense')

  const typeAccentColor =
    form.type === 'income'
      ? 'border-income text-income'
      : form.type === 'transfer'
        ? 'border-amber-500 text-amber-500'
        : 'border-expense text-expense'

  const dateHintLabel =
    form.occurredOn === form.todayStr
      ? t('common.today', 'Today')
      : form.occurredOn === form.yesterdayStr
        ? t('common.yesterday', 'Yesterday')
        : form.occurredOn
  const detailsHint = [dateHintLabel, form.payee.trim() || null].filter(Boolean).join(' · ')
  const detailsExtraCount =
    (form.occurredOn !== form.todayStr ? 1 : 0) +
    (form.payee.trim() ? 1 : 0) +
    (form.note.trim() ? 1 : 0)

  return (
    <Page width="narrow" className="max-w-4xl space-y-3 sm:space-y-4 pb-24 md:pb-6">
      <PageHeader
        title={headerTypeTitle}
        backTo={form.exitDestination}
        actions={
          <div className="relative flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              leftIcon={<ClipboardPaste size={13} />}
              onClick={() => void form.handlePasteSms()}
              aria-label={t('transactions.pasteSmsUpi', 'Paste SMS / UPI')}
              className="text-xs min-h-[44px] sm:min-h-[36px]"
            >
              <span className="hidden sm:inline">{t('transactions.pasteSmsUpi', 'Paste SMS / UPI')}</span>
              <span className="sm:hidden">SMS</span>
            </Button>

            <button
              type="button"
              data-testid="editor-more-menu"
              aria-expanded={isMoreMenuOpen}
              aria-haspopup="menu"
              onClick={() => {
                setIsMoreMenuOpen((v) => !v)
                form.setIsBookmarksOpen(false)
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-border bg-surface-elevated px-3 py-1.5 min-h-[44px] sm:min-h-[36px] text-xs font-semibold text-text hover:bg-surface-overlay transition-colors"
            >
              <MoreVertical size={14} />
              <span>{t('transactions.more', 'More')}</span>
            </button>

            {isMoreMenuOpen && (
              <>
                <button
                  type="button"
                  aria-label={t('common.close', 'Close')}
                  onClick={() => {
                    setIsMoreMenuOpen(false)
                    form.setIsBookmarksOpen(false)
                  }}
                  className="fixed inset-0 z-40 cursor-default bg-transparent"
                  tabIndex={-1}
                />
                <div
                  role="menu"
                  className="absolute right-0 top-12 sm:top-10 z-50 w-64 rounded-xl border border-border bg-surface-elevated p-1.5 shadow-xl space-y-1"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => form.setIsBookmarksOpen(!form.isBookmarksOpen)}
                    className="w-full min-h-[44px] flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-text hover:bg-surface-overlay text-left"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Bookmark
                        size={14}
                        className={form.bookmarks.length > 0 ? 'text-amber-500 fill-amber-500/20' : 'text-text-muted'}
                      />
                      <span>{t('transactions.bookmarks', 'Bookmarks')}</span>
                    </span>
                    <span className="text-xs text-text-muted tabular-nums">
                      {form.bookmarks.length}
                    </span>
                  </button>

                  {form.isBookmarksOpen && (
                    <div className="mx-1 mb-1 rounded-lg border border-border/60 bg-surface p-1.5 max-h-48 overflow-y-auto space-y-1">
                      {form.bookmarks.length === 0 ? (
                        <p className="px-2 py-2 text-center text-xs text-text-muted">
                          {t('transactions.noBookmarks', 'No saved templates yet')}
                        </p>
                      ) : (
                        form.bookmarks.map((bm) => (
                          <div
                            key={bm.id}
                            className="flex items-center justify-between gap-1 rounded-lg px-2 py-1 hover:bg-surface-overlay"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                form.handleApplyBookmark(bm)
                                setIsMoreMenuOpen(false)
                              }}
                              className="min-w-0 flex-1 text-left"
                            >
                              <div className="truncate text-xs font-semibold text-text">{bm.label}</div>
                              <div className="text-xs capitalize text-text-muted">
                                {bm.type} ·{' '}
                                {bm.amountMinor > 0
                                  ? formatMoney(bm.amountMinor, form.txCurrency, form.locale)
                                  : '--'}
                              </div>
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                const confirmed = await confirmDialog({
                                  title: t('transactions.deleteBookmarkTitle', 'Delete Saved Template'),
                                  message: t('transactions.deleteBookmarkConfirm', {
                                    label: bm.label,
                                    defaultValue: `Delete saved template "${bm.label}"?`,
                                  }),
                                  confirmLabel: t('common.delete', 'Delete'),
                                  variant: 'danger',
                                })
                                if (!confirmed) return
                                form.setBookmarks(removeBookmark(bm.id, form.user?.id))
                              }}
                              className="p-1.5 text-text-muted hover:text-danger"
                              aria-label={t('common.delete', 'Delete')}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {!form.isEditing && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        form.handleSaveBookmark()
                        setIsMoreMenuOpen(false)
                      }}
                      className="w-full min-h-[44px] flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-text hover:bg-surface-overlay text-left"
                    >
                      <Plus size={14} className="text-primary" />
                      <span>{t('transactions.saveTemplate', 'Save as template')}</span>
                    </button>
                  )}

                  {form.isEditing && (
                    <>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setIsMoreMenuOpen(false)
                          void form.handleDuplicate()
                        }}
                        className="w-full min-h-[44px] flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-text hover:bg-surface-overlay text-left"
                      >
                        <Copy size={14} className="text-text-muted" />
                        <span>{t('transaction.duplicate', 'Duplicate')}</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setIsMoreMenuOpen(false)
                          void form.handleDelete()
                        }}
                        className="w-full min-h-[44px] flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-danger hover:bg-danger/10 text-left"
                      >
                        <Trash2 size={14} />
                        <span>{t('transaction.delete', 'Delete')}</span>
                      </button>
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        }
      />

      {/* 1. Type Switcher: Income | Expense | Transfer */}
      <div
        role="tablist"
        aria-label={t('transaction.type', 'Transaction Type')}
        className="grid grid-cols-3 gap-2"
      >
        {([
          {
            value: 'income',
            label: t('transaction.income', 'Income'),
            activeCls: 'border-income bg-income/10 text-income',
          },
          {
            value: 'expense',
            label: t('transaction.expense', 'Expense'),
            activeCls: 'border-expense bg-expense/10 text-expense',
          },
          {
            value: 'transfer',
            label: t('transaction.transfer', 'Transfer'),
            activeCls: 'border-amber-500 bg-amber-500/10 text-amber-500',
          },
        ] as const).map((tab) => {
          const isSelected = form.type === tab.value
          return (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => {
                const nextType = tab.value as TransactionType
                form.setType(nextType)
                if (nextType === 'transfer') {
                  if (form.accounts && (!form.toAccountId || form.toAccountId === form.accountId)) {
                    const other = form.accounts.find((a) => a.id !== form.accountId)
                    form.setToAccountId(other?.id ?? '')
                  }
                }
                const currentCat = form.categories?.find((c) => c.id === form.categoryId)
                if (currentCat && currentCat.kind !== nextType) {
                  form.userTouchedCategoryRef.current = false
                  form.setCategoryId('')
                }
              }}
              className={cn(
                'h-10 rounded-xl border text-xs sm:text-sm font-semibold transition-all',
                isSelected
                  ? tab.activeCls
                  : 'border-border bg-surface text-text-muted hover:bg-surface-overlay hover:text-text',
              )}
            >
              {tab.label}
            </button>
          )
        })}
      </div>

      {/* 1-tap top bookmark pills (new transactions only) */}
      {!form.isEditing && form.bookmarks.length > 0 && (
        <BookmarkPillsBar
          bookmarks={form.bookmarks}
          accounts={form.accounts}
          fallbackCurrency={form.txCurrency}
          locale={form.locale}
          onSelect={form.handleApplyBookmark}
        />
      )}

      {/* Main Editor Grid: Amount -> Category -> Account -> More Details (matching Quick Add) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4 items-start">
        <div className="lg:col-span-6 space-y-3 sm:space-y-4">
          {/* 2. Amount first (matches Quick Add) */}
          <AmountSection
            type={form.type}
            typeAccentColor={typeAccentColor}
            activeField={form.activeField}
            setActiveField={form.setActiveField}
            amountExpr={form.amountExpr}
            setAmountExpr={form.setAmountExpr}
            addQuickAmount={form.addQuickAmount}
            commitInlineAmountMath={form.commitInlineAmountMath}
            hasMathInAmount={form.hasMathInAmount}
            liveEvaluatedMinor={form.liveEvaluatedMinor}
            amountInputRef={form.amountInputRef}
            currencySymbol={form.currencySymbol}
            txCurrency={form.txCurrency}
            baseCurrency={form.baseCurrency}
            locale={form.locale}
            approxBaseAmountMinor={form.approxBaseAmountMinor}
            budgetWarning={form.budgetWarning}
            showKeypad={form.showKeypad}
            setShowKeypad={form.setShowKeypad}
            onKeypadDone={() => {
              form.setShowKeypad(false)
              const nextStep = form.inputOrder === 'category_first' ? 'account' : 'category'
              form.setActiveField(nextStep)
              if (nextStep === 'category') form.setIsCategoryGridOpen(true)
            }}
          />

          {form.type === 'adjustment' && (
            <Card className="p-4 flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-text-muted">
                {t('transactions.adjustmentDirection', 'Adjustment Type')}
              </span>
              <div className="inline-flex rounded-lg border border-border bg-surface p-0.5">
                {(['+', '-'] as const).map((signVal) => (
                  <button
                    key={signVal}
                    type="button"
                    onClick={() => form.setAdjustmentSign(signVal)}
                    className={cn(
                      'px-3 py-1 rounded-md text-xs font-semibold transition-colors',
                      form.adjustmentSign === signVal
                        ? signVal === '+'
                          ? 'bg-income/15 text-income'
                          : 'bg-expense/15 text-expense'
                        : 'text-text-muted hover:text-text',
                    )}
                  >
                    {signVal === '+'
                      ? t('accounts.modeAddMoney', '+ Add')
                      : t('accounts.modeDeductMoney', '- Deduct')}
                  </button>
                ))}
              </div>
            </Card>
          )}

          {/* 3. Category: 6-8 ranked one-tap chips + All -> CategoryGridPicker */}
          {form.type !== 'adjustment' && (
            <div className="space-y-2.5">
              <Card className="p-3.5 sm:p-4">
                <QuickCategoryChips
                  type={form.type}
                  rankedCategories={form.quickCategories}
                  allCategories={form.relevantCategories}
                  selectedCategoryId={form.categoryId}
                  isAllOpen={form.isCategoryGridOpen}
                  onToggleAll={() => form.setIsCategoryGridOpen((v) => !v)}
                  onSelectCategory={(catId) => {
                    form.userTouchedCategoryRef.current = true
                    form.setCategoryId(catId)
                    form.setIsCategoryGridOpen(false)
                    if (!form.isEditing) {
                      form.setActiveField('account')
                    }
                  }}
                  testIdPrefix="editor-category"
                />
              </Card>

              {form.isCategoryGridOpen && (
                <CategoryGridPicker
                  type={form.type}
                  categories={form.relevantCategories}
                  selectedCategoryId={form.categoryId}
                  isOpen={form.isCategoryGridOpen}
                  onToggleOpen={() => form.setIsCategoryGridOpen((v) => !v)}
                  onSelectCategory={(catId) => {
                    form.userTouchedCategoryRef.current = true
                    form.setCategoryId(catId)
                    form.setIsCategoryGridOpen(false)
                    if (!form.isEditing) {
                      form.setActiveField('account')
                    }
                  }}
                  onOpenNewCategory={() => form.setIsNewCatModalOpen(true)}
                />
              )}
            </div>
          )}
        </div>

        {/* 4. Account & 5. More Details (Date, Time, Payee, Note, Tags, Split, Receipt, FX) */}
        <div className="lg:col-span-6 space-y-3 sm:space-y-4">
          <AccountGridPicker
            type={form.type}
            accounts={form.accounts ?? []}
            quickAccounts={form.quickAccounts}
            accountBalances={form.accountBalances}
            locale={form.locale}
            accountId={form.accountId}
            toAccountId={form.toAccountId}
            toAmountExpr={form.toAmountExpr}
            activeAccountCurrency={form.activeAccount?.currency}
            toAccountCurrency={form.toAccount?.currency}
            isOpen={form.isAccountGridOpen}
            onToggleOpen={() => form.setIsAccountGridOpen((v) => !v)}
            activeTransferSlot={form.activeTransferSlot}
            onSelectTransferSlot={form.setActiveTransferSlot}
            onSwapTransferAccounts={form.swapTransferAccounts}
            onSelectAccount={(accId) => {
              form.userTouchedAccountRef.current = true
              form.setAccountId(accId)
              if (form.type === 'transfer') {
                if (form.toAccountId === accId) form.setToAccountId('')
                form.setActiveField('toAccount')
                form.setActiveTransferSlot('to')
              }
            }}
            onSelectToAccount={(accId) => {
              form.setToAccountId(accId)
              if (form.type === 'transfer') {
                form.setActiveTransferSlot(null)
                form.setActiveField('amount')
              }
            }}
            onToAmountChange={form.setToAmountExpr}
            onCollapseKeypad={form.collapseKeypad}
          />

          <MoreOptionsPanel
            isOpen={form.isMoreOptionsOpen}
            onToggleOpen={form.toggleMoreOptions}
            toggleTestId="more-details-toggle"
            toggleLabel={t('transactions.moreDetails', 'More details')}
            toggleHint={detailsHint}
            activeCountExtra={detailsExtraCount}
            topSlot={
              <div className="space-y-3 pb-3 border-b border-border/50">
                {/* Date & Time */}
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="text-xs font-medium text-text-muted">
                      {t('transaction.date', 'Date')}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => form.setOccurredOn(form.todayStr)}
                        className={cn(
                          'px-2 py-0.5 rounded text-xs font-medium border',
                          form.occurredOn === form.todayStr
                            ? 'border-primary bg-primary/10 text-primary'
                            : 'border-border text-text-muted hover:text-text',
                        )}
                      >
                        {t('common.today', 'Today')}
                      </button>
                      <button
                        type="button"
                        onClick={() => form.setOccurredOn(form.yesterdayStr)}
                        className={cn(
                          'px-2 py-0.5 rounded text-xs font-medium border',
                          form.occurredOn === form.yesterdayStr
                            ? 'border-primary bg-primary/10 text-primary'
                            : 'border-border text-text-muted hover:text-text',
                        )}
                      >
                        {t('common.yesterday', 'Yesterday')}
                      </button>
                    </div>
                  </div>

                  <div
                    className={cn(
                      'grid gap-2',
                      form.timeInputMode === 'off' ? 'grid-cols-1' : 'grid-cols-2',
                    )}
                  >
                    <Input
                      type="date"
                      aria-label={t('transaction.date', 'Date')}
                      value={form.occurredOn}
                      onFocus={() => form.setActiveField('date')}
                      onChange={(e) => form.setOccurredOn(e.target.value)}
                      className="h-9 text-xs"
                      required
                    />
                    {form.timeInputMode !== 'off' && (
                      <TimeInput
                        aria-label={t('transaction.time', 'Time')}
                        value={form.occurredTime}
                        onFocus={() => form.setActiveField('date')}
                        onChange={form.setOccurredTime}
                        className="h-9 text-xs"
                      />
                    )}
                  </div>
                </div>

                {/* Payee & Note */}
                <div>
                  <Input
                    label={
                      form.type === 'income'
                        ? t('transactions.payer', 'Payer / Source')
                        : t('transaction.payee', 'Payee / Merchant')
                    }
                    placeholder="e.g. Swiggy, Amazon, Salary"
                    value={form.payee}
                    onFocus={() => {
                      form.setActiveField('payee')
                      form.collapseKeypad()
                    }}
                    onChange={(e) => form.handlePayeeChange(e.target.value)}
                    className="h-9 text-sm"
                  />
                  {form.payeeSuggestions.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1.5">
                      <span className="text-xs text-text-muted flex items-center gap-1">
                        <Sparkles size={12} /> {t('common.suggested', 'Suggested:')}
                      </span>
                      {form.payeeSuggestions.map((sug) => (
                        <button
                          key={sug}
                          type="button"
                          onClick={() => form.handlePayeeChange(sug)}
                          className="text-xs px-2.5 py-0.5 rounded-full bg-surface-overlay text-text hover:bg-primary/20 hover:text-primary transition-colors font-medium"
                        >
                          {sug}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <Input
                  label={t('common.note', 'Note (Optional)')}
                  placeholder={t('transactions.notePlaceholder', 'Add remarks or details…')}
                  value={form.note}
                  onFocus={() => {
                    form.setActiveField('note')
                    form.collapseKeypad()
                  }}
                  onChange={(e) => form.handleNoteChange(e.target.value)}
                  className="h-9 text-sm"
                />
              </div>
            }
            type={form.type}
            tags={form.tags}
            selectedTagIds={form.selectedTagIds}
            setSelectedTagIds={form.setSelectedTagIds}
            people={form.people}
            personId={form.personId}
            setPersonId={form.setPersonId}
            iouDirection={form.iouDirection}
            setIouDirection={form.setIouDirection}
            isSplitMode={form.isSplitMode}
            onToggleSplitMode={form.toggleSplitMode}
            splitRows={form.splitRows}
            setSplitRows={form.setSplitRows}
            splitSummary={form.splitSummary}
            relevantCategories={form.relevantCategories}
            txCurrency={form.txCurrency}
            baseCurrency={form.baseCurrency}
            locale={form.locale}
            customFxRate={form.customFxRate}
            setCustomFxRate={form.setCustomFxRate}
            isFxUnavailable={form.isFxUnavailable}
            isScanningReceipt={form.isScanningReceipt}
            receiptPreviewUrl={form.receiptPreviewUrl}
            receiptSuggestions={form.receiptSuggestions}
            onReceiptCapture={(f) => void form.handleReceiptCapture(f)}
            onClearReceipt={() => void form.handleClearReceipt()}
            onApplyReceiptAmount={form.setAmountExpr}
            onApplyReceiptDate={form.setOccurredOn}
            onApplyReceiptPayee={form.handlePayeeChange}
            onCollapseKeypad={form.collapseKeypad}
          />
        </div>
      </div>

      {/* Bottom Action Bar: fixed above keyboard on mobile, sticky inside container on desktop */}
      <div
        style={vvBottomInsetPx > 0 ? { bottom: `${vvBottomInsetPx}px` } : undefined}
        className="fixed bottom-0 inset-x-0 md:sticky md:bottom-0 glass border-x-0 border-b-0 border-t border-border/60 px-3.5 py-2 sm:py-3 pb-[max(env(safe-area-inset-bottom),0.5rem)] z-30 md:rounded-2xl md:border md:shadow-md"
      >
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-2.5">
          <span className="hidden lg:inline text-xs text-text-muted shrink-0">
            Ctrl+Enter {t('common.save', 'Save')} · Ctrl+Shift+Enter{' '}
            {t('transaction.saveAndNew', 'Save & New')}
          </span>
          <div className="flex flex-1 items-center gap-2.5 justify-end">
            <Button
              type="button"
              variant="outline"
              className="flex-1 sm:flex-none sm:w-28 whitespace-nowrap h-11"
              onClick={form.handleCancel}
            >
              {t('common.cancel', 'Cancel')}
            </Button>

            {!form.isEditing && (
              <Button
                type="button"
                variant="secondary"
                className="flex-1 text-xs sm:text-sm whitespace-nowrap h-11"
                onClick={() => void form.handleSave(true)}
              >
                {t('transaction.saveAndNew', 'Save & New')}
              </Button>
            )}

            <Button
              type="button"
              variant="primary"
              data-testid="tx-save"
              className="flex-[1.4] sm:flex-none sm:min-w-[140px] whitespace-nowrap h-11"
              onClick={() => void form.handleSave(false)}
            >
              {form.isEditing ? t('common.saveChanges', 'Save Changes') : t('common.save', 'Save')}
            </Button>
          </div>
        </div>
      </div>

      {/* Paste SMS / UPI Modal */}
      <Modal
        isOpen={form.isSmsModalOpen}
        onClose={() => form.setIsSmsModalOpen(false)}
        title={t('transactions.pasteSmsTitle', 'Parse Bank SMS / UPI Message')}
      >
        <div className="space-y-4">
          <p className="text-xs text-text-muted">
            {t(
              'transactions.pasteSmsDesc',
              'Paste a bank debit/credit SMS or UPI alert to auto-fill amount, merchant, account, and date offline.',
            )}
          </p>
          <textarea
            rows={4}
            value={form.smsTextInput}
            onChange={(e) => form.setSmsTextInput(e.target.value)}
            placeholder="e.g. Amt Sent Rs.450.50 From HDFC Bank A/C *1234 To Swiggy On 03-12-26"
            className="w-full rounded-xl border border-border bg-surface p-3 text-base sm:text-sm text-text focus:outline-none focus:ring-2 focus:ring-primary/40"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => form.setIsSmsModalOpen(false)}>
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button
              type="button"
              variant="primary"
              onClick={() => {
                if (form.applyParsedSms(form.smsTextInput)) {
                  form.setIsSmsModalOpen(false)
                }
              }}
            >
              {t('transactions.applySms', 'Parse & Fill')}
            </Button>
          </div>
        </div>
      </Modal>

      {form.user && (
        <CategoryFormModal
          isOpen={form.isNewCatModalOpen}
          onClose={() => form.setIsNewCatModalOpen(false)}
          userId={form.user.id}
          categories={form.categories ?? []}
          initialKind={
            form.type === 'income'
              ? 'income'
              : form.type === 'transfer'
                ? 'transfer'
                : 'expense'
          }
          onSaved={(saved) => {
            form.userTouchedCategoryRef.current = true
            form.setCategoryId(saved.id)
          }}
        />
      )}
    </Page>
  )
}
