import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useNavigate, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  ArrowLeftRight,
  Bookmark,
  Calculator,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Maximize2,
  MoreVertical,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react'
import type { Account, AccountKind, Category } from '@sanchay/shared'
import { db } from '../../../db/db'
import { useAllTransactions } from '../../../db/transactionStore'
import { transactionRepo } from '../../../db/repositories/transactionRepo'
import { useAuthStore } from '../../auth/stores/authStore'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { fxService } from '../../fx/services/fxService'
import { accountBalance } from '../../../domain/balance'
import { getCreditCardSummary } from '../../../domain/creditCards'
import { subtractOneDay, todayLocal } from '../../../domain/dates'
import {
  rankQuickCategories,
  rankQuickAccounts,
  suggestCategoryForPayee,
  suggestPayees,
} from '../../../domain/suggestions'
import { applyCategorizationRules } from '../../../domain/rules'
import {
  evaluateExpression,
  formatMoney,
  minorToDecimalString,
  parseAmountToMinor,
} from '../../../lib/money'
import { cn } from '../../../lib/cn'
import { lightTap } from '../../../lib/haptics'
import {
  Button,
  CategoryIcon,
  Keypad,
  Modal,
  SearchableSelect,
  TimeInput,
  confirmDialog,
  toast,
  useHorizontalScroll,
  type SearchableSelectOption,
} from '../../../ui'
import {
  clearTransactionDraft,
  saveTransactionDraft,
} from '../lib/transactionDraft'
import {
  addBookmark,
  getLastUsedAccountId,
  loadBookmarks,
  removeBookmark,
  setLastUsedAccountId,
  type BookmarkTransactionType,
  type TransactionBookmark,
} from '../lib/bookmarks'
import { BookmarkPillsBar } from './BookmarkPillsBar'
import { CategoryGridPicker } from './CategoryGridPicker'
import { QuickCategoryChips } from './QuickCategoryChips'

const ACCOUNT_KIND_GROUPS: Record<AccountKind, string> = {
  cash: 'Cash',
  bank: 'Bank Accounts',
  credit_card: 'Card',
  pay_later: 'PayLater',
  investment: 'Investments & Savings',
  savings: 'Investments & Savings',
  other_asset: 'Other Assets',
  wallet: 'Wallets / Prepaid',
  loan: 'Loans & Other Debt',
  other_liability: 'Loans & Other Debt',
}

interface QuickAddModalProps {
  isOpen: boolean
  onClose: () => void
  initialType?: BookmarkTransactionType
  initialDate?: string
}

export function QuickAddModal({
  isOpen,
  onClose,
  initialType = 'expense',
  initialDate,
}: QuickAddModalProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const user = useAuthStore((s) => s.session?.user)
  const {
    baseCurrency,
    locale,
    autocompleteEnabled,
    timeInputMode,
    quickAddShowDetails,
    setQuickAddShowDetails,
  } = useSettingsStore()

  const amountInputRef = useRef<HTMLInputElement>(null)
  const quickAccountScrollRef = useRef<HTMLDivElement>(null)
  const skipAutoAccountRef = useRef(false)
  const userTouchedCategoryRef = useRef(false)

  const [type, setType] = useState<BookmarkTransactionType>(initialType)
  const [amountExpr, setAmountExpr] = useState('')
  const [accountId, setAccountId] = useState('')
  const [toAccountId, setToAccountId] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [occurredOn, setOccurredOn] = useState(() => initialDate || todayLocal())
  const [occurredTime, setOccurredTime] = useState(() => {
    const now = new Date()
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
  })
  const [payee, setPayee] = useState('')
  const [note, setNote] = useState('')
  const [isCalcOpen, setIsCalcOpen] = useState(false)
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState(false)
  const [isBookmarksOpen, setIsBookmarksOpen] = useState(false)
  const [isCategoryAllOpen, setIsCategoryAllOpen] = useState(false)
  const [isAccountAllOpen, setIsAccountAllOpen] = useState(false)
  const [showDetails, setShowDetails] = useState(() => quickAddShowDetails)
  const [bookmarks, setBookmarks] = useState<TransactionBookmark[]>(() => loadBookmarks(user?.id))
  const [isSaving, setIsSaving] = useState(false)
  const [fxStatus, setFxStatus] = useState<'same_currency' | 'ok' | 'unavailable'>('same_currency')
  const [manualFxRate, setManualFxRate] = useState('')
  const [manualFxTouched, setManualFxTouched] = useState(false)

  const accounts = useLiveQuery(
    () =>
      db.accounts
        .filter((a) => !a.deletedAt && !a.archivedAt)
        .sortBy('sortOrder'),
    [],
  )
  const categories = useLiveQuery(
    () => db.categories.filter((c) => !c.deletedAt).sortBy('sortOrder'),
    [],
  )
  const allTransactions = useAllTransactions(isOpen)
  const categorizationRules = useLiveQuery(
    () => db.categorizationRules.filter((r) => !r.deletedAt && r.enabled).toArray(),
    [],
  )

  useEffect(() => {
    if (!isOpen) return
    const todayStr = todayLocal()
    setBookmarks(loadBookmarks(user?.id))
    setType(initialType)
    if (initialDate) setOccurredOn(initialDate)
    const now = new Date()
    setOccurredTime(
      `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
    )
    setIsCalcOpen(false)
    setIsMoreMenuOpen(false)
    setIsBookmarksOpen(false)
    setIsCategoryAllOpen(false)
    setIsAccountAllOpen(false)
    setShowDetails(Boolean(quickAddShowDetails || (initialDate && initialDate !== todayStr)))
    setManualFxRate('')
    setManualFxTouched(false)
    skipAutoAccountRef.current = false
    userTouchedCategoryRef.current = false
    const timer = window.setTimeout(() => {
      amountInputRef.current?.focus()
      amountInputRef.current?.select()
    }, 80)
    return () => window.clearTimeout(timer)
  }, [isOpen, initialType, initialDate, user?.id, quickAddShowDetails])

  const activeAccount = useMemo(
    () => accounts?.find((a) => a.id === accountId) ?? accounts?.[0],
    [accounts, accountId],
  )
  const txCurrency = activeAccount?.currency || baseCurrency

  useEffect(() => {
    if (!isOpen) return
    let active = true
    if (txCurrency.toUpperCase() === baseCurrency.toUpperCase()) {
      setFxStatus('same_currency')
      return
    }
    void fxService.lookupRate(txCurrency, baseCurrency, occurredOn).then((res) => {
      if (active) setFxStatus(res.status)
    })
    return () => {
      active = false
    }
  }, [isOpen, txCurrency, baseCurrency, occurredOn])

  // Smart default account: current account route takes priority over last-used memory
  useEffect(() => {
    if (!isOpen || !accounts || accounts.length === 0) return
    const firstId = accounts[0]!.id
    const accountMatch = location.pathname.match(/^\/accounts\/([^/]+)$/)
    const routeAccountId = accountMatch?.[1]
    const routeAccountValid = routeAccountId && accounts.some((a) => a.id === routeAccountId)
    const remembered = getLastUsedAccountId(type, user?.id)
    const fallbackId = routeAccountValid
      ? routeAccountId!
      : remembered && accounts.some((a) => a.id === remembered)
        ? remembered
        : firstId
    setAccountId((prev) =>
      skipAutoAccountRef.current && prev && accounts.some((a) => a.id === prev)
        ? prev
        : routeAccountValid
          ? routeAccountId!
          : remembered && accounts.some((a) => a.id === remembered)
            ? remembered
            : prev && accounts.some((a) => a.id === prev)
              ? prev
              : firstId,
    )
    if (type === 'transfer') {
      const other = accounts.find((a) => a.id !== fallbackId)
      setToAccountId((prev) =>
        skipAutoAccountRef.current && prev && accounts.some((a) => a.id === prev)
          ? prev
          : prev && prev !== fallbackId && accounts.some((a) => a.id === prev)
            ? prev
            : other?.id ?? '',
      )
    }
  }, [isOpen, type, accounts, user?.id, location.pathname])

  const relevantCategories = useMemo(() => {
    if (!categories) return []
    const seen = new Set<string>()
    const list: Category[] = []
    for (const c of categories) {
      if (user?.id && c.userId && c.userId !== user.id) continue
      if (c.kind !== type) continue
      const norm = c.name.trim().toLowerCase()
      if (!seen.has(norm)) {
        seen.add(norm)
        list.push(c)
      }
    }
    return list
  }, [categories, type, user?.id])

  const quickCategories = useMemo(
    () => rankQuickCategories(allTransactions ?? [], relevantCategories, type, occurredOn || todayLocal(), 8),
    [allTransactions, relevantCategories, type, occurredOn],
  )

  const quickAccounts = useMemo(
    () => rankQuickAccounts(allTransactions ?? [], accounts ?? [], occurredOn || todayLocal(), 4, accountId),
    [allTransactions, accounts, occurredOn, accountId],
  )

  const {
    canScrollLeft: canScrollAccountsLeft,
    canScrollRight: canScrollAccountsRight,
    scrollByAmount: scrollAccountsBy,
  } = useHorizontalScroll(quickAccountScrollRef, [quickAccounts.length, type, isOpen])

  // Ensure a valid category for current type or auto-select CC Bill for transfer to credit line
  useEffect(() => {
    if (!isOpen || relevantCategories.length === 0) return
    if (userTouchedCategoryRef.current && relevantCategories.some((c) => c.id === categoryId)) {
      return
    }
    if (type === 'transfer' && toAccountId && accounts) {
      const dest = accounts.find((a) => a.id === toAccountId)
      if (dest && (dest.kind === 'credit_card' || dest.kind === 'pay_later')) {
        const ccBill = relevantCategories.find((c) => /cc\s*bill|card\s*bill|repay/i.test(c.name))
        if (ccBill) {
          setCategoryId(ccBill.id)
          return
        }
      }
    }
    if (!categoryId || !relevantCategories.some((c) => c.id === categoryId)) {
      setCategoryId(relevantCategories[0]?.id ?? '')
    }
  }, [isOpen, type, relevantCategories, categoryId, toAccountId, accounts])

  // Autocomplete payee & category inference
  const payeeSuggestions = useMemo(() => {
    if (!autocompleteEnabled || !allTransactions || !payee.trim()) return []
    return suggestPayees(allTransactions, payee, 5)
  }, [autocompleteEnabled, allTransactions, payee])

  useEffect(() => {
    if (!isOpen || (!payee.trim() && !note.trim())) return

    const ruleMatch =
      categorizationRules && categorizationRules.length > 0
        ? applyCategorizationRules({ payee, note, type }, categorizationRules)
        : null

    if (ruleMatch?.matchedRule) {
      if (
        ruleMatch.categoryId &&
        !userTouchedCategoryRef.current &&
        relevantCategories.some((c) => c.id === ruleMatch.categoryId)
      ) {
        setCategoryId(ruleMatch.categoryId)
      }
      if (
        ruleMatch.accountId &&
        !skipAutoAccountRef.current &&
        accounts?.some((a) => a.id === ruleMatch.accountId)
      ) {
        setAccountId(ruleMatch.accountId)
      }
      return
    }

    if (
      !autocompleteEnabled ||
      payee.trim().length < 2 ||
      !allTransactions ||
      relevantCategories.length === 0 ||
      userTouchedCategoryRef.current
    ) {
      return
    }
    const inferred = suggestCategoryForPayee(allTransactions, payee)
    const matched = inferred.find((s) => relevantCategories.some((c) => c.id === s.categoryId))
    if (matched) {
      setCategoryId(matched.categoryId)
    }
  }, [
    isOpen,
    autocompleteEnabled,
    payee,
    note,
    type,
    allTransactions,
    relevantCategories,
    categorizationRules,
    accounts,
  ])

  const accountBalances = useMemo(() => {
    const map = new Map<string, number>()
    if (!accounts || !allTransactions) return map
    for (const a of accounts) {
      map.set(a.id, accountBalance(a, allTransactions))
    }
    return map
  }, [accounts, allTransactions])

  const accountOptions: SearchableSelectOption[] = useMemo(() => {
    if (!accounts) return []
    return accounts.map((acc: Account) => {
      const bal = accountBalances.get(acc.id) ?? acc.openingBalanceMinor
      return {
        value: acc.id,
        label: acc.name,
        group: ACCOUNT_KIND_GROUPS[acc.kind as AccountKind] ?? 'Accounts',
        rightLabel: formatMoney(bal, acc.currency, locale),
        keywords: `${acc.kind} ${acc.currency}`,
      }
    })
  }, [accounts, accountBalances, locale])

  const categoryOptions: SearchableSelectOption[] = useMemo(() => {
    const byId = new Map<string, Category>()
    for (const c of relevantCategories) byId.set(c.id, c)
    return relevantCategories.map((c) => {
      const parent = c.parentId ? byId.get(c.parentId) : undefined
      return {
        value: c.id,
        label: c.name,
        group: parent ? parent.name : undefined,
        colorDot: c.color ?? undefined,
        icon: (
          <CategoryIcon
            icon={c.icon}
            name={c.name}
            color={c.color}
            kind={c.kind}
            size="xs"
          />
        ),
        keywords: parent?.name ?? '',
      }
    })
  }, [relevantCategories])

  const creditTransferDest = useMemo(() => {
    if (type !== 'transfer' || !toAccountId || !accounts || !allTransactions) return null
    const acc = accounts.find((a) => a.id === toAccountId)
    if (!acc || (acc.kind !== 'credit_card' && acc.kind !== 'pay_later')) return null
    const summary = getCreditCardSummary(acc, allTransactions)
    return { acc, summary }
  }, [type, toAccountId, accounts, allTransactions])

  const evaluatedMinor = useMemo(() => {
    const trimmed = amountExpr.trim()
    if (!trimmed) return 0
    if (/[+\-*/()]/.test(trimmed.replace(/^-/, ''))) {
      try {
        return evaluateExpression(trimmed, txCurrency)
      } catch {
        return 0
      }
    }
    return parseAmountToMinor(trimmed, txCurrency)
  }, [amountExpr, txCurrency])

  const hasMathOperator = useMemo(
    () => /[+\-*/()]/.test(amountExpr.trim().replace(/^-/, '')),
    [amountExpr],
  )

  const handleEvaluateInline = () => {
    if (!hasMathOperator) return
    try {
      const minor = evaluateExpression(amountExpr, txCurrency)
      if (minor > 0) {
        setAmountExpr(minorToDecimalString(minor, txCurrency))
      }
    } catch {
      // Leave user text untouched while incomplete
    }
  }

  const handleSwapTransferAccounts = () => {
    if (!accountId || !toAccountId) return
    setAccountId(toAccountId)
    setToAccountId(accountId)
  }

  const handleSave = async (andAddAnother = false) => {
    if (!user || isSaving) return
    const amountMinor = evaluatedMinor
    if (amountMinor <= 0) {
      toast.error(t('transactions.invalidAmount', 'Enter a valid amount greater than zero'))
      amountInputRef.current?.focus()
      return
    }
    if (!accountId) {
      toast.error(t('transactions.selectAccount', 'Select an account'))
      return
    }
    if (type === 'transfer' && (!toAccountId || toAccountId === accountId)) {
      toast.error(t('transactions.selectDestinationAccount', 'Select a different destination account'))
      return
    }

    setIsSaving(true)
    try {
      const fromAccount = accounts?.find((a) => a.id === accountId)
      const toAccount = accounts?.find((a) => a.id === toAccountId)
      const fromCurrency = fromAccount?.currency ?? baseCurrency

      let baseAmountMinor = amountMinor
      let fxRate: string | null = '1'
      if (fromCurrency.toUpperCase() !== baseCurrency.toUpperCase()) {
        const res = await fxService.convert(
          amountMinor,
          fromCurrency,
          baseCurrency,
          occurredOn,
          manualFxTouched && manualFxRate.trim() !== '' ? manualFxRate.trim() : undefined,
        )
        if (res.status === 'unavailable' || res.baseAmountMinor === null || res.rate === null) {
          toast.error(
            t('transactions.fxRateUnavailable', {
              from: fromCurrency,
              to: baseCurrency,
              defaultValue: `Exchange rate unavailable for ${fromCurrency} → ${baseCurrency} on ${occurredOn}. Enter a manual rate below before saving.`,
            }),
          )
          return
        }
        baseAmountMinor = res.baseAmountMinor
        fxRate = res.rate
      }

      let toAmountMinor: number | null = null
      if (type === 'transfer' && toAccount) {
        if (toAccount.currency.toUpperCase() === fromCurrency.toUpperCase()) {
          toAmountMinor = amountMinor
        } else {
          const res = await fxService.convert(amountMinor, fromCurrency, toAccount.currency, occurredOn)
          if (res.status === 'unavailable' || res.baseAmountMinor === null) {
            toast.error(
              t('transactions.fxRateUnavailable', {
                from: fromCurrency,
                to: toAccount.currency,
                defaultValue: `Exchange rate unavailable for ${fromCurrency} → ${toAccount.currency} on ${occurredOn}. Use the full editor to enter destination amount.`,
              }),
            )
            return
          }
          toAmountMinor = res.baseAmountMinor
        }
      }

      const resolvedTime =
        timeInputMode === 'off' ? null : occurredTime || null

      await transactionRepo.create({
        userId: user.id,
        type,
        accountId,
        toAccountId: type === 'transfer' ? toAccountId || null : null,
        amountMinor,
        toAmountMinor,
        baseAmountMinor,
        fxRate,
        occurredOn,
        occurredTime: resolvedTime,
        categoryId: categoryId || null,
        payee: payee.trim() || null,
        note: note.trim() || null,
        paymentMethod: null,
        adjustmentSign: null,
        recurringRuleId: null,
        recurringOccurrenceDate: null,
        source: 'manual',
        tagIds: [],
      })

      setLastUsedAccountId(type, accountId, user.id)
      clearTransactionDraft(user.id)
      toast.success(t('transactions.savedSuccess', 'Transaction saved'))

      if (andAddAnother) {
        const now = new Date()
        setAmountExpr('')
        setPayee('')
        setNote('')
        setOccurredTime(
          `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
        )
        setIsCalcOpen(false)
        window.setTimeout(() => amountInputRef.current?.focus(), 40)
      } else {
        onClose()
      }
    } finally {
      setIsSaving(false)
    }
  }

  const handleSaveBookmark = () => {
    const labelParts = [
      payee.trim(),
      relevantCategories.find((c) => c.id === categoryId)?.name,
    ].filter(Boolean)
    const defaultLabel = labelParts[0] || t('transactions.bookmarkDefault', 'Quick Template')
    const next = addBookmark(
      {
        label: defaultLabel,
        type,
        amountMinor: evaluatedMinor,
        accountId,
        toAccountId: type === 'transfer' ? toAccountId || null : null,
        categoryId: categoryId || null,
        payee: payee.trim() || null,
        note: note.trim() || null,
      },
      user?.id,
    )
    setBookmarks(next)
    toast.success(t('transactions.bookmarkSaved', 'Saved to bookmarks'))
  }

  const applyBookmark = (bm: TransactionBookmark) => {
    skipAutoAccountRef.current = Boolean(bm.accountId)
    userTouchedCategoryRef.current = Boolean(bm.categoryId)
    const bmCurr =
      (bm.accountId ? accounts?.find((a) => a.id === bm.accountId)?.currency : undefined) ??
      txCurrency
    setType(bm.type)
    if (bm.amountMinor > 0) {
      setAmountExpr(minorToDecimalString(bm.amountMinor, bmCurr))
    }
    if (bm.accountId) setAccountId(bm.accountId)
    if (bm.toAccountId) setToAccountId(bm.toAccountId)
    if (bm.categoryId) setCategoryId(bm.categoryId)
    setPayee(bm.payee ?? '')
    setNote(bm.note ?? '')
    if (bm.payee || bm.note) {
      setShowDetails(true)
    }
    setIsBookmarksOpen(false)
    setIsMoreMenuOpen(false)
    amountInputRef.current?.focus()
  }

  const handleSaveRef = useRef(handleSave)
  handleSaveRef.current = handleSave

  useEffect(() => {
    if (!isOpen) return
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault()
        void handleSaveRef.current(e.shiftKey)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isOpen])

  const typeAccent =
    type === 'income'
      ? 'text-income'
      : type === 'transfer'
        ? 'text-amber-500'
        : 'text-expense'

  const todayStr = todayLocal()
  const yesterdayStr = subtractOneDay(todayStr)
  const dateBadgeLabel =
    occurredOn === todayStr
      ? t('common.today', 'Today')
      : occurredOn === yesterdayStr
        ? t('common.yesterday', 'Yesterday')
        : occurredOn
  const needsFxPrompt =
    txCurrency.toUpperCase() !== baseCurrency.toUpperCase() &&
    (fxStatus === 'unavailable' || manualFxTouched)

  const openFullEditor = () => {
    setIsMoreMenuOpen(false)
    saveTransactionDraft(user?.id, {
      type,
      amountExpr: amountExpr || '0',
      toAmountExpr: '',
      accountId,
      toAccountId,
      categoryId,
      occurredOn,
      occurredTime,
      payee,
      note,
      adjustmentSign: '+',
      selectedTagIds: [],
      personId: '',
      iouDirection: null,
      isSplitMode: false,
      splitRows: [],
      customFxRate: manualFxRate || '1',
      customFxRateTouched: manualFxTouched,
    })
    onClose()
    const params = new URLSearchParams({ type })
    if (accountId) params.set('accountId', accountId)
    const currentPath = location.pathname + location.search
    if (currentPath.startsWith('/accounts')) {
      params.set('returnTo', currentPath)
    }
    navigate(`/transactions/new?${params.toString()}`)
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t('transactions.quickEntry', 'Quick Transaction')}
      size="md"
      className="max-w-lg"
      headerClassName="py-2.5 sm:py-3.5"
      bodyClassName="p-3 sm:p-5"
      footerClassName="py-2 sm:py-3 pb-[max(env(safe-area-inset-bottom),0.5rem)]"
      footer={
        <div className="flex items-center justify-between gap-2">
          <span className="hidden text-xs text-text-muted sm:inline">
            Ctrl+Enter {t('common.save', 'Save')} · Ctrl+Shift+Enter{' '}
            {t('transactions.continueShort', 'Next')}
          </span>
          <div className="flex flex-1 sm:flex-none sm:ml-auto items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="flex-1 sm:flex-none whitespace-nowrap h-11"
              disabled={isSaving}
              onClick={() => void handleSave(true)}
            >
              {t('transactions.saveAndNew', 'Save & New')}
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              data-testid="quick-add-save"
              className="flex-[1.3] sm:flex-none whitespace-nowrap h-11 px-5"
              disabled={isSaving}
              onClick={() => void handleSave(false)}
            >
              <Check size={15} className="mr-1" />
              {t('common.save', 'Save')}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-2.5 sm:space-y-3.5">
        {/* Top bar: Type tabs + Labelled More menu */}
        <div className="flex items-center justify-between gap-2">
          <div
            role="tablist"
            className="inline-flex rounded-xl border border-border bg-surface p-0.5"
          >
            {(['expense', 'income', 'transfer'] as const).map((tabType) => {
              const active = type === tabType
              const activeClass =
                tabType === 'expense'
                  ? 'bg-expense/15 text-expense border-expense/40'
                  : tabType === 'income'
                    ? 'bg-income/15 text-income border-income/40'
                    : 'bg-amber-500/15 text-amber-500 border-amber-500/40'
              return (
                <button
                  key={tabType}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    skipAutoAccountRef.current = false
                    userTouchedCategoryRef.current = false
                    setIsCategoryAllOpen(false)
                    setType(tabType)
                  }}
                  className={cn(
                    'rounded-lg border border-transparent px-3 py-1.5 min-h-[36px] text-xs font-semibold capitalize transition-colors',
                    active ? activeClass : 'text-text-muted hover:text-text',
                  )}
                >
                  {t(`transactions.${tabType}`, tabType)}
                </button>
              )
            })}
          </div>

          <div className="relative flex items-center gap-1.5">
            <button
              type="button"
              data-testid="quick-add-open-full-editor"
              onClick={openFullEditor}
              title={t('transactions.openFullEditor', 'Open full editor')}
              aria-label={t('transactions.openFullEditor', 'Open full editor')}
              className="hidden sm:inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1.5 rounded-xl border border-border bg-surface text-xs font-semibold text-primary hover:bg-surface-overlay transition-colors"
            >
              <Maximize2 size={13} />
              <span>{t('transactions.fullEditorShort', 'Full Editor')}</span>
            </button>

            <button
              type="button"
              data-testid="quick-add-more-menu"
              aria-expanded={isMoreMenuOpen}
              aria-haspopup="menu"
              onClick={() => {
                setIsMoreMenuOpen((v) => !v)
                setIsBookmarksOpen(false)
              }}
              className="inline-flex items-center gap-1 min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-xl border border-border bg-surface text-xs font-semibold text-text hover:bg-surface-overlay transition-colors"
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
                    setIsBookmarksOpen(false)
                  }}
                  className="fixed inset-0 z-30 cursor-default bg-transparent"
                  tabIndex={-1}
                />
                <div
                  role="menu"
                  className="absolute right-0 top-12 sm:top-10 z-40 w-64 rounded-xl border border-border bg-surface-elevated p-1.5 shadow-2xl space-y-1"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => setIsBookmarksOpen((v) => !v)}
                    className="w-full min-h-[44px] flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-text hover:bg-surface-overlay text-left"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Bookmark
                        size={14}
                        className={bookmarks.length > 0 ? 'text-amber-500 fill-amber-500/20' : 'text-text-muted'}
                      />
                      <span>{t('transactions.bookmarks', 'Bookmarks')}</span>
                    </span>
                    <span className="text-xs text-text-muted tabular-nums">
                      {bookmarks.length}
                    </span>
                  </button>

                  {isBookmarksOpen && (
                    <div className="mx-1 mb-1 rounded-lg border border-border/60 bg-surface p-1.5 max-h-40 overflow-y-auto space-y-1">
                      {bookmarks.length === 0 ? (
                        <p className="px-2 py-2 text-center text-xs text-text-muted">
                          {t('transactions.noBookmarks', 'No saved templates yet')}
                        </p>
                      ) : (
                        bookmarks.map((bm) => (
                          <div
                            key={bm.id}
                            className="flex items-center justify-between gap-1 rounded-lg px-2 py-1 hover:bg-surface-overlay"
                          >
                            <button
                              type="button"
                              onClick={() => applyBookmark(bm)}
                              className="min-w-0 flex-1 text-left"
                            >
                              <div className="truncate text-xs font-medium text-text">{bm.label}</div>
                              <div className="text-xs text-text-muted">
                                {bm.type} · {bm.amountMinor > 0 ? formatMoney(bm.amountMinor, txCurrency, locale) : '--'}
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
                                setBookmarks(removeBookmark(bm.id, user?.id))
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

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      handleSaveBookmark()
                      setIsMoreMenuOpen(false)
                    }}
                    className="w-full min-h-[44px] flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-text hover:bg-surface-overlay text-left"
                  >
                    <Plus size={14} className="text-primary" />
                    <span>{t('transactions.saveTemplate', 'Save as template')}</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={openFullEditor}
                    className="w-full min-h-[44px] flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-text hover:bg-surface-overlay text-left border-t border-border/50 pt-2"
                  >
                    <Maximize2 size={14} className="text-primary" />
                    <span>{t('transactions.openFullEditor', 'Open full editor')}</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        {/* 1-tap top bookmark pills when templates exist */}
        {bookmarks.length > 0 && (
          <BookmarkPillsBar
            bookmarks={bookmarks}
            accounts={accounts}
            fallbackCurrency={txCurrency}
            locale={locale}
            onSelect={applyBookmark}
          />
        )}

        {/* 1. Amount input with inline math + Calculator toggle */}
        <div className="relative rounded-xl border border-border bg-surface px-3.5 py-2">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="quick-add-amount-input" className="text-xs font-medium text-text-muted">
              {t('transactions.amount', 'Amount')} ({txCurrency})
            </label>
            <div className="flex items-center gap-2">
              {hasMathOperator && evaluatedMinor > 0 && (
                <span className="font-mono text-xs font-semibold text-primary">
                  = {formatMoney(evaluatedMinor, txCurrency, locale)}
                </span>
              )}
              <button
                type="button"
                onClick={() => setIsCalcOpen((v) => !v)}
                className={cn(
                  'rounded-lg p-1.5 min-h-[36px] min-w-[36px] inline-flex items-center justify-center transition-colors',
                  isCalcOpen
                    ? 'bg-primary/15 text-primary'
                    : 'text-text-muted hover:bg-surface-overlay hover:text-text',
                )}
                title={t('transactions.calculator', 'Calculator')}
                aria-label={t('transactions.calculator', 'Calculator')}
              >
                <Calculator size={15} />
              </button>
            </div>
          </div>
          <input
            id="quick-add-amount-input"
            ref={amountInputRef}
            data-testid="quick-add-amount"
            type="text"
            inputMode="decimal"
            value={amountExpr}
            onChange={(e) => setAmountExpr(e.target.value)}
            onBlur={handleEvaluateInline}
            placeholder="0.00"
            className={cn(
              'mt-1 w-full bg-transparent font-mono text-2xl font-bold tabular-nums focus:outline-none',
              typeAccent,
            )}
          />
          {isCalcOpen && (
            <div className="mt-2 border-t border-border/60 pt-2">
              <Keypad
                value={amountExpr || '0'}
                currency={txCurrency}
                onChange={setAmountExpr}
                onConfirm={() => setIsCalcOpen(false)}
              />
            </div>
          )}
        </div>

        {/* 2. Category quick chips + All grid toggle */}
        <div className="space-y-1.5">
          <QuickCategoryChips
            type={type}
            rankedCategories={quickCategories}
            allCategories={relevantCategories}
            selectedCategoryId={categoryId}
            isAllOpen={isCategoryAllOpen}
            onToggleAll={() => setIsCategoryAllOpen((v) => !v)}
            onSelectCategory={(catId) => {
              userTouchedCategoryRef.current = true
              setCategoryId(catId)
              setIsCategoryAllOpen(false)
            }}
            testIdPrefix="quick-add-category"
          />
          {isCategoryAllOpen && (
            <CategoryGridPicker
              type={type}
              categories={relevantCategories}
              selectedCategoryId={categoryId}
              isOpen={true}
              onToggleOpen={() => setIsCategoryAllOpen(false)}
              onSelectCategory={(catId) => {
                userTouchedCategoryRef.current = true
                setCategoryId(catId)
                setIsCategoryAllOpen(false)
              }}
              onOpenNewCategory={() => {
                onClose()
                navigate(`/categories?kind=${type}`)
              }}
            />
          )}
        </div>

        {/* 3. Account selector (1-tap chips for income/expense, From/To for transfer) */}
        {type === 'transfer' ? (
          <div className="space-y-2.5">
            <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
              <SearchableSelect
                label={t('transactions.fromAccount', 'From Account')}
                value={accountId}
                onChange={(val) => {
                  skipAutoAccountRef.current = true
                  setAccountId(val)
                }}
                options={accountOptions}
                searchPlaceholder={t('common.searchAccounts', 'Search account...')}
              />
              <button
                type="button"
                onClick={handleSwapTransferAccounts}
                className="mb-1 flex h-10 w-10 items-center justify-center rounded-full border border-border bg-surface text-text-muted hover:border-primary hover:text-primary"
                title={t('transactions.swapAccounts', 'Swap accounts')}
                aria-label={t('transactions.swapAccounts', 'Swap accounts')}
              >
                <ArrowLeftRight size={14} />
              </button>
              <SearchableSelect
                label={t('transactions.toAccount', 'To Account')}
                value={toAccountId}
                onChange={(val) => {
                  skipAutoAccountRef.current = true
                  setToAccountId(val)
                }}
                options={accountOptions.filter((o) => o.value !== accountId)}
                searchPlaceholder={t('common.searchAccounts', 'Search account...')}
              />
            </div>

            {creditTransferDest && creditTransferDest.summary.owedMinor > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-500/30 bg-blue-500/10 px-3 py-2 text-xs">
                <span className="inline-flex items-center gap-1.5 text-text">
                  <Sparkles size={13} className="text-blue-500" />
                  {t('accounts.billedPayableLabel', 'Billed')}:{' '}
                  <strong>
                    {formatMoney(
                      creditTransferDest.summary.statementAmountDueMinor,
                      creditTransferDest.acc.currency,
                      locale,
                    )}
                  </strong>
                </span>
                <div className="flex items-center gap-1.5">
                  {creditTransferDest.summary.statementAmountDueMinor > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setAmountExpr(
                          minorToDecimalString(
                            creditTransferDest.summary.statementAmountDueMinor,
                            creditTransferDest.acc.currency,
                          ),
                        )
                      }
                      className="rounded-lg border border-border bg-surface px-2.5 py-1 text-xs font-medium hover:border-primary"
                    >
                      {t('transactions.payBilled', 'Pay Billed')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      setAmountExpr(
                        minorToDecimalString(
                          creditTransferDest.summary.owedMinor,
                          creditTransferDest.acc.currency,
                        ),
                      )
                    }
                    className="rounded-lg border border-border bg-surface px-2.5 py-1 text-xs font-medium hover:border-primary"
                  >
                    {t('transactions.payFull', 'Pay Full')}
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0 flex items-center gap-1.5">
                <span className="text-xs font-semibold text-text-muted shrink-0">
                  {t('transactions.account', 'Account')}
                </span>
                {activeAccount && (
                  <span className="text-xs text-text-muted truncate">
                    · {activeAccount.name}{' '}
                    ({formatMoney(
                      accountBalances.get(activeAccount.id) ?? activeAccount.openingBalanceMinor,
                      activeAccount.currency,
                      locale,
                    )})
                  </span>
                )}
              </div>
              {(accounts?.length ?? 0) > 1 && (
                <button
                  type="button"
                  data-testid="quick-add-account-change"
                  aria-expanded={isAccountAllOpen}
                  onClick={() => setIsAccountAllOpen((v) => !v)}
                  className="inline-flex items-center gap-0.5 text-xs font-semibold text-primary shrink-0 px-1.5 py-0.5 rounded-md hover:bg-primary/10 transition-colors"
                >
                  <span>{isAccountAllOpen ? t('common.hide', 'Hide') : t('common.change', 'Change')}</span>
                  {isAccountAllOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                </button>
              )}
            </div>
            <div className="relative flex items-center gap-1">
              {canScrollAccountsLeft && (
                <button
                  type="button"
                  onClick={() => scrollAccountsBy(-180)}
                  aria-label={t('common.scrollLeft', 'Scroll left')}
                  className="hidden md:inline-flex items-center justify-center w-6 h-6 rounded-md border border-border bg-surface text-text-muted hover:text-text hover:bg-surface-overlay shrink-0"
                >
                  <ChevronLeft size={13} />
                </button>
              )}
              <div
                ref={quickAccountScrollRef}
                role="group"
                aria-label={t('transactions.account', 'Account')}
                className="flex flex-1 min-w-0 flex-nowrap items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5"
              >
              {quickAccounts.map((acc) => {
                const isSelected = accountId === acc.id
                return (
                  <button
                    key={acc.id}
                    type="button"
                    data-testid={`quick-add-account-${acc.id}`}
                    aria-pressed={isSelected}
                    title={acc.name}
                    onClick={() => {
                      lightTap()
                      skipAutoAccountRef.current = true
                      setAccountId(acc.id)
                      setIsAccountAllOpen(false)
                    }}
                    className={cn(
                      'inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-xl border text-xs font-medium whitespace-nowrap shrink-0 transition-colors',
                      isSelected
                        ? 'border-primary bg-primary/12 text-primary font-semibold'
                        : 'border-border bg-surface text-text hover:bg-surface-overlay',
                    )}
                  >
                    <span className="truncate max-w-[8.5rem]">{acc.name}</span>
                    {acc.currency !== baseCurrency && (
                      <span className="text-xs text-text-muted">({acc.currency})</span>
                    )}
                  </button>
                )
              })}

              {(accounts?.length ?? 0) > quickAccounts.length && (
                <button
                  type="button"
                  onClick={() => setIsAccountAllOpen((v) => !v)}
                  className={cn(
                    'inline-flex items-center gap-1 min-h-[44px] sm:min-h-[36px] px-2.5 py-1.5 rounded-xl border text-xs font-semibold whitespace-nowrap shrink-0 transition-colors',
                    isAccountAllOpen
                      ? 'border-primary bg-primary/10 text-primary'
                      : 'border-dashed border-border bg-surface-overlay/50 text-text-muted hover:text-text',
                  )}
                >
                  <span>{t('transactions.all', 'All')}</span>
                  {isAccountAllOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                </button>
              )}
              </div>
              {canScrollAccountsRight && (
                <button
                  type="button"
                  onClick={() => scrollAccountsBy(180)}
                  aria-label={t('common.scrollRight', 'Scroll right')}
                  className="hidden md:inline-flex items-center justify-center w-6 h-6 rounded-md border border-border bg-surface text-text-muted hover:text-text hover:bg-surface-overlay shrink-0"
                >
                  <ChevronRight size={13} />
                </button>
              )}
            </div>

            {isAccountAllOpen && (
              <SearchableSelect
                label={t('transactions.account', 'Account')}
                value={accountId}
                onChange={(val) => {
                  skipAutoAccountRef.current = true
                  setAccountId(val)
                  setIsAccountAllOpen(false)
                }}
                options={accountOptions}
                searchPlaceholder={t('common.searchAccounts', 'Search account...')}
              />
            )}
          </div>
        )}

        {/* Foreign FX prompt if rate missing when details are still collapsed */}
        {!showDetails && needsFxPrompt && (
          <div className="rounded-xl border border-warning/30 bg-warning/10 p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs text-warning">
              <span>
                {fxStatus === 'unavailable'
                  ? t('transactions.fxMissingInline', {
                      from: txCurrency,
                      to: baseCurrency,
                      defaultValue: `No FX rate found for ${txCurrency} → ${baseCurrency}. Enter rate to save:`,
                    })
                  : t('transactions.customFxRate', {
                      from: txCurrency,
                      to: baseCurrency,
                      defaultValue: `Custom FX Rate (${txCurrency} → ${baseCurrency})`,
                    })}
              </span>
              <button
                type="button"
                onClick={() => {
                  setManualFxTouched(true)
                  setManualFxRate('1')
                }}
                className="px-2 py-0.5 rounded bg-warning/20 font-semibold hover:bg-warning/30 shrink-0"
              >
                {t('transactions.approveOneToOne', 'Use 1:1')}
              </button>
            </div>
            <input
              type="text"
              inputMode="decimal"
              aria-label={`FX rate ${txCurrency} to ${baseCurrency}`}
              value={manualFxRate}
              onChange={(e) => {
                setManualFxTouched(true)
                setManualFxRate(e.target.value)
              }}
              placeholder="e.g. 84.50"
              className="h-9 w-full rounded-lg border border-border bg-surface px-2.5 text-base sm:text-xs text-text focus:border-primary focus:outline-none"
            />
          </div>
        )}

        {/* 4. More details expander (Date defaults to Today, Time, Payee, Note, FX) */}
        <div className="rounded-xl border border-border bg-surface overflow-hidden">
          <button
            type="button"
            data-testid="quick-add-more-details"
            aria-expanded={showDetails}
            onClick={() => {
              const next = !showDetails
              setShowDetails(next)
              setQuickAddShowDetails(next)
            }}
            className="w-full min-h-[44px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-semibold text-text hover:bg-surface-overlay/60 transition-colors"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span>{t('transactions.moreDetails', 'More details')}</span>
              <span className="text-xs font-normal text-text-muted truncate">
                {[dateBadgeLabel, payee.trim() || null].filter(Boolean).join(' · ')}
              </span>
            </div>
            {showDetails ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>

          {showDetails && (
            <div className="px-3.5 pb-3.5 pt-2 border-t border-border/60 space-y-3">
              {/* Date & Time */}
              <div
                className={cn(
                  'grid grid-cols-1 gap-2.5',
                  timeInputMode !== 'off' ? 'sm:grid-cols-[1.2fr_1fr]' : 'grid-cols-1',
                )}
              >
                <div className="min-w-0">
                  <div className="flex items-center justify-between mb-1">
                    <label
                      htmlFor="quick-add-date"
                      className="text-xs font-medium text-text-muted"
                    >
                      {t('transactions.date', 'Date')}
                    </label>
                    <button
                      type="button"
                      onClick={() => setOccurredOn(todayStr)}
                      className={cn(
                        'px-2 py-0.5 rounded text-xs font-medium border',
                        occurredOn === todayStr
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'border-border text-text-muted hover:text-text',
                      )}
                    >
                      {t('common.today', 'Today')}
                    </button>
                  </div>
                  <input
                    id="quick-add-date"
                    type="date"
                    value={occurredOn}
                    onChange={(e) => setOccurredOn(e.target.value)}
                    className="h-9 w-full min-w-0 rounded-xl border border-border bg-surface-elevated px-2.5 text-base sm:text-xs text-text focus:border-primary focus:outline-none"
                  />
                </div>

                {timeInputMode !== 'off' && (
                  <div className="min-w-0">
                    <label
                      htmlFor="quick-add-time"
                      className="mb-1 block text-xs font-medium text-text-muted"
                    >
                      {t('transactions.time', 'Time')}
                    </label>
                    <TimeInput
                      id="quick-add-time"
                      aria-label={t('transactions.time', 'Time')}
                      value={occurredTime}
                      onChange={setOccurredTime}
                      className="h-9 w-full rounded-xl bg-surface-elevated px-2.5 text-xs"
                    />
                  </div>
                )}
              </div>

              {/* Payee */}
              <div className="min-w-0">
                <label
                  htmlFor="quick-add-payee"
                  className="mb-1 block text-xs font-medium text-text-muted"
                >
                  {t('transactions.payee', 'Payee / Merchant')}
                </label>
                <input
                  id="quick-add-payee"
                  type="text"
                  list="quick-add-payees"
                  value={payee}
                  onChange={(e) => setPayee(e.target.value)}
                  placeholder={t('transactions.payeePlaceholder', 'Merchant or person')}
                  className="h-9 w-full min-w-0 rounded-xl border border-border bg-surface-elevated px-2.5 text-base sm:text-xs text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
                />
                {payeeSuggestions.length > 0 && (
                  <datalist id="quick-add-payees">
                    {payeeSuggestions.map((p) => (
                      <option key={p} value={p} />
                    ))}
                  </datalist>
                )}
              </div>

              {/* Note */}
              <div>
                <label
                  htmlFor="quick-add-note"
                  className="mb-1 block text-xs font-medium text-text-muted"
                >
                  {t('transactions.note', 'Note / Description')}
                </label>
                <input
                  id="quick-add-note"
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={t('transactions.notePlaceholder', 'Optional note')}
                  className="h-9 w-full rounded-xl border border-border bg-surface-elevated px-2.5 text-base sm:text-xs text-text placeholder:text-text-muted focus:border-primary focus:outline-none"
                />
              </div>

              {/* Inline FX Rate Prompt inside details */}
              {needsFxPrompt && (
                <div className="rounded-xl border border-warning/30 bg-warning/10 p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs text-warning">
                    <span>
                      {fxStatus === 'unavailable'
                        ? t('transactions.fxMissingInline', {
                            from: txCurrency,
                            to: baseCurrency,
                            defaultValue: `No FX rate found for ${txCurrency} → ${baseCurrency}. Enter rate to save:`,
                          })
                        : t('transactions.customFxRate', {
                            from: txCurrency,
                            to: baseCurrency,
                            defaultValue: `Custom FX Rate (${txCurrency} → ${baseCurrency})`,
                          })}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setManualFxTouched(true)
                        setManualFxRate('1')
                      }}
                      className="px-2 py-0.5 rounded bg-warning/20 font-semibold hover:bg-warning/30 shrink-0"
                    >
                      {t('transactions.approveOneToOne', 'Use 1:1')}
                    </button>
                  </div>
                  <input
                    type="text"
                    inputMode="decimal"
                    aria-label={`FX rate ${txCurrency} to ${baseCurrency}`}
                    value={manualFxRate}
                    onChange={(e) => {
                      setManualFxTouched(true)
                      setManualFxRate(e.target.value)
                    }}
                    placeholder="e.g. 84.50"
                    className="h-9 w-full rounded-lg border border-border bg-surface px-2.5 text-base sm:text-xs text-text focus:border-primary focus:outline-none"
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </Modal>
  )
}
