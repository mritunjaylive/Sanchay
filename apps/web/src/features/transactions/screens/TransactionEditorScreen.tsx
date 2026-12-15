import React from 'react'
import { useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { CategoryFormModal } from '../../categories/components/CategoryFormModal'
import { formatMoney } from '../../../lib/money'
import { removeBookmark } from '../lib/bookmarks'
import { Page, PageHeader, Button, Input, Card, Modal, confirmDialog } from '../../../ui'
import { AmountSection } from '../components/AmountSection'
import { BookmarkPillsBar } from '../components/BookmarkPillsBar'
import { CategoryGridPicker } from '../components/CategoryGridPicker'
import { AccountGridPicker } from '../components/AccountGridPicker'
import { MoreOptionsPanel } from '../components/MoreOptionsPanel'
import { useTransactionForm } from '../hooks/useTransactionForm'
import {
  Trash2,
  Copy,
  Sparkles,
  ClipboardPaste,
  Plus,
  Bookmark,
} from 'lucide-react'
import type { TransactionType } from '@sanchay/shared'
import { cn } from '../../../lib/cn'

export default function TransactionEditorScreen() {
  const { id } = useParams<{ id: string }>()
  const { t } = useTranslation()
  const form = useTransactionForm(id)

  const headerTypeTitle = form.isEditing
    ? t('nav.editTransaction', 'Edit Transaction')
    : form.type === 'income'
      ? t('transaction.income', 'Income')
      : form.type === 'transfer'
        ? t('transaction.transfer', 'Transfer')
        : t('transaction.expense', 'Expense')

  const typeAccentColor =
    form.type === 'income'
      ? 'border-blue-500 text-blue-500'
      : form.type === 'transfer'
        ? 'border-amber-500 text-amber-500'
        : 'border-rose-500 text-rose-500'

  return (
    <Page width="narrow" className="max-w-4xl space-y-4 pb-24 md:pb-6">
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
              className="text-xs h-8"
            >
              <span className="hidden sm:inline">{t('transactions.pasteSmsUpi', 'Paste SMS / UPI')}</span>
              <span className="sm:hidden">SMS</span>
            </Button>

            <button
              type="button"
              onClick={() => form.setIsBookmarksOpen((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface-elevated px-2.5 py-1.5 text-xs font-semibold text-text-secondary hover:text-text hover:bg-surface-overlay"
              aria-label={t('transactions.bookmarks', 'Bookmarks')}
              title={t('transactions.bookmarks', 'Bookmarks')}
            >
              <Bookmark
                size={14}
                className={form.bookmarks.length > 0 ? 'text-amber-500 fill-amber-500/20' : ''}
              />
              {form.bookmarks.length > 0 && (
                <span className="rounded-full bg-surface-overlay px-1.5 text-xs tabular-nums">
                  {form.bookmarks.length}
                </span>
              )}
            </button>

            {!form.isEditing && (
              <button
                type="button"
                onClick={form.handleSaveBookmark}
                className="rounded-lg border border-border bg-surface-elevated p-1.5 text-text-secondary hover:text-amber-500 hover:bg-surface-overlay"
                title={t('transactions.saveBookmark', 'Save as template')}
                aria-label={t('transactions.saveBookmark', 'Save as template')}
              >
                <Plus size={14} />
              </button>
            )}

            {form.isEditing && (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void form.handleDuplicate()}
                  title={t('transaction.duplicate', 'Duplicate')}
                >
                  <Copy size={16} />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void form.handleDelete()}
                  title={t('transaction.delete', 'Delete')}
                >
                  <Trash2 size={16} className="text-danger" />
                </Button>
              </>
            )}

            {form.isBookmarksOpen && (
              <div className="absolute right-0 top-10 z-50 w-64 rounded-xl border border-border bg-surface-elevated p-2 shadow-xl">
                <div className="flex items-center justify-between px-2 py-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                    {t('transactions.bookmarks', 'Bookmarks')}
                  </span>
                  <button
                    type="button"
                    onClick={form.handleSaveBookmark}
                    className="text-[11px] font-semibold text-primary hover:underline"
                  >
                    + {t('transactions.saveBookmark', 'Save')}
                  </button>
                </div>
                {form.bookmarks.length === 0 ? (
                  <p className="px-2 py-3 text-center text-xs text-text-muted">
                    {t('transactions.noBookmarks', 'No saved templates yet')}
                  </p>
                ) : (
                  <div className="mt-1 max-h-52 space-y-1 overflow-y-auto">
                    {form.bookmarks.map((bm) => (
                      <div
                        key={bm.id}
                        className="flex items-center justify-between gap-1 rounded-lg px-2 py-1.5 hover:bg-surface-overlay"
                      >
                        <button
                          type="button"
                          onClick={() => form.handleApplyBookmark(bm)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="truncate text-xs font-semibold text-text">{bm.label}</div>
                          <div className="text-[10px] capitalize text-text-muted">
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
                          className="p-1 text-text-muted hover:text-danger"
                          aria-label={t('common.delete', 'Delete')}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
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
            activeCls: 'border-blue-500 bg-blue-500/10 text-blue-500',
          },
          {
            value: 'expense',
            label: t('transaction.expense', 'Expense'),
            activeCls: 'border-rose-500 bg-rose-500/10 text-rose-500',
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
                  : 'border-border bg-surface text-text-secondary hover:bg-surface-overlay hover:text-text',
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

      {/* Main Editor Grid: Fast Core Fields in Exact Ergonomic Order */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-6 space-y-4">
          {/* 2. Date & Time + 3. Amount */}
          <AmountSection
            type={form.type}
            typeAccentColor={typeAccentColor}
            activeField={form.activeField}
            setActiveField={form.setActiveField}
            occurredOn={form.occurredOn}
            setOccurredOn={form.setOccurredOn}
            occurredTime={form.occurredTime}
            setOccurredTime={form.setOccurredTime}
            todayStr={form.todayStr}
            yesterdayStr={form.yesterdayStr}
            timeInputMode={form.timeInputMode}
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
              else form.setIsAccountGridOpen(true)
            }}
          />

          {/* Payee & Note (Core Text Fields) */}
          <Card className="p-4 sm:p-5 space-y-3">
            {form.type === 'adjustment' && (
              <div className="pb-2.5 border-b border-border/50 flex items-center justify-between gap-2">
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
                            ? 'bg-blue-500/15 text-blue-500'
                            : 'bg-rose-500/15 text-rose-500'
                          : 'text-text-muted hover:text-text',
                      )}
                    >
                      {signVal === '+'
                        ? t('accounts.modeAddMoney', '+ Add')
                        : t('accounts.modeDeductMoney', '- Deduct')}
                    </button>
                  ))}
                </div>
              </div>
            )}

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
                  <span className="text-[11px] text-text-muted flex items-center gap-1">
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
          </Card>
        </div>

        {/* 4. Category Grid & 5. Grouped Account Grid */}
        <div className="lg:col-span-6 space-y-4">
          <CategoryGridPicker
            type={form.type}
            categories={form.relevantCategories}
            selectedCategoryId={form.categoryId}
            isOpen={form.isCategoryGridOpen}
            onToggleOpen={() => form.setIsCategoryGridOpen((v) => !v)}
            onSelectCategory={(catId) => {
              form.userTouchedCategoryRef.current = true
              form.setCategoryId(catId)
              if (!form.isEditing) {
                form.setActiveField('account')
                form.setIsAccountGridOpen(true)
              }
            }}
            onOpenNewCategory={() => form.setIsNewCatModalOpen(true)}
          />

          <AccountGridPicker
            type={form.type}
            accounts={form.accounts ?? []}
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

          {/* 6. Collapsible More Options (Tags, Split, Custom FX, Receipt, Recurrence) */}
          <MoreOptionsPanel
            isOpen={form.isMoreOptionsOpen}
            onToggleOpen={() => form.setIsMoreOptionsOpen((v) => !v)}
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

      {/* Bottom Action Bar: fixed on mobile, sticky inside container on desktop so it never overlaps sidebars */}
      <div className="fixed bottom-0 inset-x-0 md:sticky md:bottom-0 bg-surface/95 backdrop-blur-md border-t border-border/60 p-3.5 pb-[max(env(safe-area-inset-bottom),0.875rem)] z-30 md:rounded-2xl md:border md:shadow-md">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-2.5">
          <span className="hidden lg:inline text-[11px] text-text-muted shrink-0">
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
