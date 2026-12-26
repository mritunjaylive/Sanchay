import { useState, useEffect, useMemo, useRef } from 'react'
import { useNavigate, useSearchParams, useLocation } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { useTranslation } from 'react-i18next'
import { db } from '../../../db/db'
import { useAllTransactions } from '../../../db/transactionStore'
import { accountRepo } from '../../../db/repositories/accountRepo'
import { transactionRepo } from '../../../db/repositories/transactionRepo'
import { categoryRepo } from '../../../db/repositories/categoryRepo'
import { useAuthStore } from '../../auth/stores/authStore'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import {
  evaluateExpression,
  parseAmountToMinor,
  formatMoney,
  minorToDecimalString,
} from '../../../lib/money'
import { lightTap, errorVibrate } from '../../../lib/haptics'
import { parseSmsOrUpiText } from '../../../domain/smsParser'
import { applyCategorizationRules } from '../../../domain/rules'
import { consumePendingShare } from '../../../lib/shareHandoff'
import type { ReceiptSuggestions } from '../services/ocrService'
import {
  suggestPayees,
  suggestCategoryForPayee,
  suggestCategoryForTimeOfDay,
  rankQuickCategories,
  rankQuickAccounts,
} from '../../../domain/suggestions'
import { accountBalance } from '../../../domain/balance'
import {
  checkBudgetThreshold,
  getEffectiveBudget,
  calculateSpentForCategories,
  coveredCategoryIds,
} from '../../../domain/budgets'
import { groupActiveSplitsByTransaction } from '../../../domain/splits'
import { periodFor, subtractOneDay, todayLocal } from '../../../domain/dates'
import { fxService } from '../../fx/services/fxService'
import { useFxRatesMap } from '../../fx/hooks/useFxRatesMap'
import { confirmDialog, toast } from '../../../ui'
import {
  loadBookmarks,
  addBookmark,
  removeBookmark,
  getLastUsedAccountId,
  setLastUsedAccountId,
  getLastUsedCategoryId,
  setLastUsedCategoryId,
  type TransactionBookmark,
} from '../lib/bookmarks'
import {
  clearTransactionDraft,
  loadTransactionDraft,
  saveTransactionDraft,
} from '../lib/transactionDraft'
import type { TransactionType, Category, IouDirection } from '@sanchay/shared'

export type EditorField = 'date' | 'amount' | 'category' | 'account' | 'toAccount' | 'payee' | 'note'

export interface SplitDraftRow {
  id: string
  categoryId: string
  amountExpr: string
  note: string
}

export function useTransactionForm(id: string | undefined) {
  const isEditing = Boolean(id && id !== 'new')
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.session?.user)
  const {
    baseCurrency,
    locale,
    inputOrder,
    autocompleteEnabled,
    timeInputMode,
    quickAddShowDetails,
    setQuickAddShowDetails,
  } = useSettingsStore()
  const monthStartDay = useAuthStore((s) => s.profile?.monthStartDay) ?? 1

  const rawReturnTo =
    searchParams.get('returnTo') ||
    (typeof (location.state as { returnTo?: unknown } | null)?.returnTo === 'string'
      ? (location.state as { returnTo: string }).returnTo
      : null)
  const safeReturnTo =
    rawReturnTo && rawReturnTo.startsWith('/') && !rawReturnTo.startsWith('//') ? rawReturnTo : null
  const exitDestination = safeReturnTo ?? '/transactions'

  const [activeField, setActiveField] = useState<EditorField>('amount')
  const [isBookmarksOpen, setIsBookmarksOpen] = useState(false)
  const [bookmarks, setBookmarks] = useState<TransactionBookmark[]>(() => loadBookmarks(user?.id))
  const [isCategoryGridOpen, setIsCategoryGridOpen] = useState(false)
  const [isAccountGridOpen, setIsAccountGridOpen] = useState(false)
  const [activeTransferSlot, setActiveTransferSlot] = useState<'from' | 'to' | null>('from')
  const initialDraftRef = useRef(
    !isEditing ? loadTransactionDraft(user?.id) : null,
  )
  const skipNextDraftSaveRef = useRef(false)
  const [isMoreOptionsOpen, setIsMoreOptionsOpen] = useState(() => {
    const d = initialDraftRef.current
    return Boolean(
      quickAddShowDetails ||
        (d && (d.payee || d.note || d.personId || d.selectedTagIds.length > 0 || d.isSplitMode)),
    )
  })
  const userTouchedAccountRef = useRef(
    Boolean(searchParams.get('accountId') || initialDraftRef.current?.accountId),
  )
  const userTouchedCategoryRef = useRef(Boolean(initialDraftRef.current?.categoryId))
  const amountInputRef = useRef<HTMLInputElement>(null)

  const [type, setType] = useState<TransactionType>(() => {
    const d = initialDraftRef.current
    if (d) return d.type
    const q = searchParams.get('type')
    return q === 'income' || q === 'transfer' || q === 'adjustment' ? q : 'expense'
  })

  useEffect(() => {
    if (isEditing || initialDraftRef.current) return
    const q = searchParams.get('type')
    if (q === 'expense' || q === 'income' || q === 'transfer' || q === 'adjustment') {
      setType(q)
    }
  }, [isEditing, searchParams])
  const [amountExpr, setAmountExpr] = useState(() => initialDraftRef.current?.amountExpr ?? '0')
  const [toAmountExpr, setToAmountExpr] = useState(() => initialDraftRef.current?.toAmountExpr ?? '')
  const [customFxRate, setCustomFxRateState] = useState(
    () => initialDraftRef.current?.customFxRate ?? '1',
  )
  const [customFxRateTouched, setCustomFxRateTouched] = useState(
    () => initialDraftRef.current?.customFxRateTouched ?? false,
  )
  const [fxStatus, setFxStatus] = useState<'same_currency' | 'ok' | 'unavailable'>('same_currency')
  const setCustomFxRate = (val: string) => {
    setCustomFxRateTouched(true)
    setCustomFxRateState(val)
  }
  const [accountId, setAccountId] = useState(
    () => initialDraftRef.current?.accountId || searchParams.get('accountId') || '',
  )
  const [toAccountId, setToAccountId] = useState(() => initialDraftRef.current?.toAccountId ?? '')
  const [categoryId, setCategoryId] = useState(() => initialDraftRef.current?.categoryId ?? '')
  const [occurredOn, setOccurredOn] = useState(() => {
    const dDate = initialDraftRef.current?.occurredOn
    if (dDate && /^\d{4}-\d{2}-\d{2}$/.test(dDate)) return dDate
    const qDate = searchParams.get('date')
    return qDate && /^\d{4}-\d{2}-\d{2}$/.test(qDate) ? qDate : todayLocal()
  })
  const [occurredTime, setOccurredTime] = useState(() => {
    if (isEditing) return ''
    if (initialDraftRef.current?.occurredTime) return initialDraftRef.current.occurredTime
    const now = new Date()
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
  })
  const [payee, setPayee] = useState(() => initialDraftRef.current?.payee ?? '')
  const [note, setNote] = useState(() => initialDraftRef.current?.note ?? '')
  const [adjustmentSign, setAdjustmentSign] = useState<'+' | '-'>(
    () => initialDraftRef.current?.adjustmentSign ?? '+',
  )
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>(
    () => initialDraftRef.current?.selectedTagIds ?? [],
  )
  const [personId, setPersonId] = useState(() => initialDraftRef.current?.personId ?? '')
  const [iouDirection, setIouDirection] = useState<IouDirection | null>(
    () => initialDraftRef.current?.iouDirection ?? null,
  )
  const [showKeypad, setShowKeypad] = useState(false)
  const [budgetWarning, setBudgetWarning] = useState<string | null>(null)

  // Split transactions state
  const [isSplitMode, setIsSplitMode] = useState(
    () => initialDraftRef.current?.isSplitMode ?? false,
  )
  const [splitRows, setSplitRows] = useState<SplitDraftRow[]>(
    () => initialDraftRef.current?.splitRows ?? [],
  )

  // Auto-persist new transaction drafts across Full Editor & Manage People navigation
  useEffect(() => {
    if (isEditing) return
    if (skipNextDraftSaveRef.current) {
      skipNextDraftSaveRef.current = false
      return
    }
    saveTransactionDraft(user?.id, {
      type,
      amountExpr,
      toAmountExpr,
      accountId,
      toAccountId,
      categoryId,
      occurredOn,
      occurredTime,
      payee,
      note,
      adjustmentSign,
      selectedTagIds,
      personId,
      iouDirection,
      isSplitMode,
      splitRows,
      customFxRate,
      customFxRateTouched,
    })
  }, [
    isEditing,
    user?.id,
    type,
    amountExpr,
    toAmountExpr,
    accountId,
    toAccountId,
    categoryId,
    occurredOn,
    occurredTime,
    payee,
    note,
    adjustmentSign,
    selectedTagIds,
    personId,
    iouDirection,
    isSplitMode,
    splitRows,
    customFxRate,
    customFxRateTouched,
  ])

  // SMS/UPI paste modal fallback state
  const [isSmsModalOpen, setIsSmsModalOpen] = useState(false)
  const [smsTextInput, setSmsTextInput] = useState('')
  const [isNewCatModalOpen, setIsNewCatModalOpen] = useState(false)

  // Receipt capture & local attachment state
  const [isScanningReceipt, setIsScanningReceipt] = useState(false)
  const [receiptPreviewUrl, setReceiptPreviewUrl] = useState<string | null>(null)
  const [receiptSuggestions, setReceiptSuggestions] = useState<ReceiptSuggestions | null>(null)
  const [pendingReceiptFile, setPendingReceiptFile] = useState<File | null>(null)

  const todayStr = useMemo(() => todayLocal(), [])
  const yesterdayStr = useMemo(() => subtractOneDay(todayStr), [todayStr])

  const existingTx = useLiveQuery(() => (isEditing && id ? db.transactions.get(id) : undefined), [
    isEditing,
    id,
  ])
  const existingTags = useLiveQuery(
    () => (isEditing && id ? transactionRepo.getTagsForTransaction(id) : []),
    [isEditing, id],
  )
  const existingSplits = useLiveQuery(
    () => (isEditing && id ? transactionRepo.getSplitsForTransaction(id) : []),
    [isEditing, id],
  )
  const accounts = useLiveQuery(() => db.accounts.filter((a) => !a.deletedAt).sortBy('sortOrder'), [])
  const categories = useLiveQuery(() => db.categories.filter((c) => !c.deletedAt).sortBy('sortOrder'), [])
  const tags = useLiveQuery(() => db.tags.filter((t) => !t.deletedAt).toArray(), [])
  const people = useLiveQuery(() => db.people.filter((p) => !p.deletedAt).sortBy('name'), [])
  const categorizationRules = useLiveQuery(
    () => db.categorizationRules.filter((r) => !r.deletedAt && r.enabled).toArray(),
    [],
  )
  const allTxs = useAllTransactions()
  const allSplits = useLiveQuery(() => db.transactionSplits.filter((s) => !s.deletedAt).toArray(), [])
  const allBudgets = useLiveQuery(() => db.budgets.filter((b) => !b.deletedAt).toArray(), [])

  // Auto-focus amount input cleanly when adding a new transaction
  useEffect(() => {
    if (isEditing) return
    const timer = window.setTimeout(() => {
      amountInputRef.current?.focus()
      amountInputRef.current?.select()
    }, 60)
    return () => window.clearTimeout(timer)
  }, [isEditing])

  useEffect(() => {
    if (existingTx) {
      setType(existingTx.type)
      const txAccount = accounts?.find((a) => a.id === existingTx.accountId)
      const txCurr = txAccount?.currency ?? baseCurrency
      const destAcc = accounts?.find((a) => a.id === existingTx.toAccountId)
      const destCurr = destAcc?.currency ?? baseCurrency
      setAmountExpr(minorToDecimalString(existingTx.amountMinor, txCurr))
      setToAmountExpr(
        existingTx.toAmountMinor !== null ? minorToDecimalString(existingTx.toAmountMinor, destCurr) : '',
      )
      setCustomFxRateState(existingTx.fxRate || '1')
      setCustomFxRateTouched(Boolean(existingTx.fxRate && existingTx.fxRate !== '1'))
      if (existingTx.fxRate && existingTx.fxRate !== '1') setIsMoreOptionsOpen(true)
      setAccountId(existingTx.accountId)
      setToAccountId(existingTx.toAccountId ?? '')
      setCategoryId(existingTx.categoryId ?? '')
      setOccurredOn(existingTx.occurredOn)
      setOccurredTime(existingTx.occurredTime ?? '')
      setPayee(existingTx.payee ?? '')
      setNote(existingTx.note ?? '')
      setAdjustmentSign(existingTx.adjustmentSign === '-' ? '-' : '+')
      setPersonId(existingTx.personId ?? '')
      setIouDirection(existingTx.iouDirection ?? null)
      if (
        existingTx.payee ||
        existingTx.note ||
        existingTx.occurredOn !== todayStr ||
        existingTx.personId
      ) {
        setIsMoreOptionsOpen(true)
      }
    }
  }, [existingTx, accounts, baseCurrency, todayStr])

  useEffect(() => {
    if (existingTags) {
      setSelectedTagIds(existingTags)
      if (existingTags.length > 0) setIsMoreOptionsOpen(true)
    }
  }, [existingTags])

  useEffect(() => {
    if (existingSplits && existingSplits.length > 0 && accounts) {
      const txAccount = accounts.find((a) => a.id === existingTx?.accountId)
      const txCurr = txAccount?.currency ?? baseCurrency
      setIsSplitMode(true)
      setIsMoreOptionsOpen(true)
      setSplitRows(
        existingSplits.map((s) => ({
          id: s.id,
          categoryId: s.categoryId ?? '',
          amountExpr: minorToDecimalString(s.amountMinor, txCurr),
          note: s.note ?? '',
        })),
      )
    }
  }, [existingSplits, existingTx?.accountId, accounts, baseCurrency])

  useEffect(() => {
    if (!isEditing || !id) return
    let active = true
    void import('../services/receiptSyncService').then(({ resolveReceiptDisplayUrl }) =>
      resolveReceiptDisplayUrl(id).then((res) => {
        if (!active || !res?.url) return
        setIsMoreOptionsOpen(true)
        setReceiptPreviewUrl((prev) => {
          if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev)
          return res.url
        })
      }),
    )
    return () => {
      active = false
    }
  }, [isEditing, id])

  useEffect(() => {
    return () => {
      if (receiptPreviewUrl && receiptPreviewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(receiptPreviewUrl)
      }
    }
  }, [receiptPreviewUrl])

  const relevantCategories = useMemo(() => {
    if (!categories || type === 'adjustment') return []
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
  }, [categories, user?.id, type])

  const quickCategories = useMemo(
    () => rankQuickCategories(allTxs ?? [], relevantCategories, type, todayStr, 8),
    [allTxs, relevantCategories, type, todayStr],
  )

  const accountBalances = useMemo(() => {
    const map = new Map<string, number>()
    if (!accounts || !allTxs) return map
    for (const a of accounts) {
      map.set(a.id, accountBalance(a, allTxs))
    }
    return map
  }, [accounts, allTxs])

  const quickAccounts = useMemo(
    () => rankQuickAccounts(allTxs ?? [], accounts ?? [], todayStr, 4, accountId),
    [allTxs, accounts, todayStr, accountId],
  )

  // Smart default account & smart category suggestion (time-of-day -> last-used)
  useEffect(() => {
    if (!isEditing && accounts && accounts.length > 0) {
      const memType = type === 'income' || type === 'transfer' ? type : 'expense'
      const remembered = !userTouchedAccountRef.current ? getLastUsedAccountId(memType, user?.id) : null
      const exists = accountId && accounts.some((a) => a.id === accountId)
      if (!exists) {
        if (remembered && accounts.some((a) => a.id === remembered)) {
          setAccountId(remembered)
        } else {
          setAccountId(accounts[0]!.id)
        }
      } else if (
        remembered &&
        !userTouchedAccountRef.current &&
        accounts.some((a) => a.id === remembered) &&
        accountId !== remembered
      ) {
        setAccountId(remembered)
      }
    }
  }, [isEditing, accounts, accountId, type, user?.id])

  useEffect(() => {
    if (isEditing || userTouchedCategoryRef.current || categoryId || relevantCategories.length === 0) return
    if (type !== 'expense' && type !== 'income' && type !== 'transfer') return
    const validIds = new Set(relevantCategories.map((c) => c.id))

    if (allTxs && type === 'expense') {
      const todSuggested = suggestCategoryForTimeOfDay(allTxs, occurredTime, validIds, 'expense')
      if (todSuggested) {
        setCategoryId(todSuggested)
        return
      }
    }

    const lastCat = getLastUsedCategoryId(type, user?.id)
    if (lastCat && validIds.has(lastCat)) {
      setCategoryId(lastCat)
    }
  }, [isEditing, categoryId, relevantCategories, type, allTxs, occurredTime, user?.id])

  useEffect(() => {
    if (user?.id && categories !== undefined && !categories.some((c) => c.kind === 'transfer')) {
      void categoryRepo.ensureTransferCategories(user.id)
    }
  }, [user?.id, categories])

  useEffect(() => {
    if (type !== 'transfer' || categoryId || !toAccountId || !accounts || !categories) return
    const dest = accounts.find((a) => a.id === toAccountId)
    if (dest && (dest.kind === 'credit_card' || dest.kind === 'pay_later')) {
      const ccBill = categories.find(
        (c) => !c.deletedAt && c.kind === 'transfer' && c.name.trim().toLowerCase() === 'cc bill',
      )
      if (ccBill) {
        setCategoryId(ccBill.id)
      }
    }
  }, [type, toAccountId, categoryId, accounts, categories])

  const payeeSuggestions = useMemo(() => {
    if (!autocompleteEnabled || !allTxs || !payee.trim() || payee.length < 2) return []
    return suggestPayees(allTxs, payee, 4)
  }, [autocompleteEnabled, allTxs, payee])

  const applyRulesForDraft = (nextPayee: string, nextNote: string, nextType: TransactionType) => {
    if (isEditing || !categorizationRules || categorizationRules.length === 0) return false
    const match = applyCategorizationRules(
      { payee: nextPayee, note: nextNote, type: nextType },
      categorizationRules,
    )
    if (!match.matchedRule) return false

    if (match.categoryId && !userTouchedCategoryRef.current) {
      const matchedCat = categories?.find(
        (c) => c.id === match.categoryId && !c.deletedAt && c.kind === nextType,
      )
      if (matchedCat) setCategoryId(matchedCat.id)
    }
    if (match.accountId && !userTouchedAccountRef.current) {
      const matchedAcc = accounts?.find((a) => a.id === match.accountId && !a.deletedAt && !a.archivedAt)
      if (matchedAcc) setAccountId(matchedAcc.id)
    }
    if (match.tagIds.length > 0) {
      setSelectedTagIds((prev) => Array.from(new Set([...prev, ...match.tagIds])))
    }
    return true
  }

  const handlePayeeChange = (value: string) => {
    setPayee(value)
    if (applyRulesForDraft(value, note, type)) return
    if (autocompleteEnabled && allTxs && value.trim().length >= 2 && !userTouchedCategoryRef.current) {
      const suggestions = suggestCategoryForPayee(allTxs, value)
      const matched = suggestions
        .map((s) => categories?.find((c) => c.id === s.categoryId))
        .find((c) => c && !c.deletedAt && c.kind === type)
      if (matched) {
        setCategoryId(matched.id)
      }
    }
  }

  const handleNoteChange = (value: string) => {
    setNote(value)
    applyRulesForDraft(payee, value, type)
  }

  const activeAccount = accounts?.find((a) => a.id === accountId)
  const toAccount = accounts?.find((a) => a.id === toAccountId)
  const swapTransferAccounts = () => {
    setAccountId(toAccountId)
    setToAccountId(accountId)
  }
  const txCurrency = activeAccount?.currency ?? baseCurrency
  const { convertToSync } = useFxRatesMap()
  const collapseKeypad = () => setShowKeypad(false)

  useEffect(() => {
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
  }, [txCurrency, baseCurrency, occurredOn])

  const isFxUnavailable =
    txCurrency.toUpperCase() !== baseCurrency.toUpperCase() &&
    fxStatus === 'unavailable' &&
    (!customFxRateTouched || !customFxRate.trim())

  const applyParsedSms = (rawText: string) => {
    const parsed = parseSmsOrUpiText(rawText, txCurrency, categorizationRules ?? undefined)
    if (!parsed.amountDecimal && !parsed.payee && !parsed.occurredOn && !parsed.accountLast4) {
      toast.error(t('transactions.smsNoDetails', 'Could not detect transaction details in text'))
      return false
    }
    if (parsed.type) setType(parsed.type)
    if (parsed.amountDecimal) setAmountExpr(parsed.amountDecimal)
    if (parsed.occurredOn) setOccurredOn(parsed.occurredOn)
    if (parsed.payee) handlePayeeChange(parsed.payee)
    if (parsed.accountLast4 && accounts && accounts.length > 0) {
      const matchedAcc = accounts.find((a) => a.name.includes(parsed.accountLast4!))
      if (matchedAcc) {
        userTouchedAccountRef.current = true
        setAccountId(matchedAcc.id)
      }
    } else if (parsed.matchedAccountId && !userTouchedAccountRef.current) {
      const matchedAcc = accounts?.find((a) => a.id === parsed.matchedAccountId && !a.deletedAt)
      if (matchedAcc) setAccountId(matchedAcc.id)
    }
    if (parsed.matchedCategoryId && !userTouchedCategoryRef.current) {
      const matchedCat = categories?.find(
        (c) => c.id === parsed.matchedCategoryId && !c.deletedAt && c.kind === parsed.type,
      )
      if (matchedCat) setCategoryId(matchedCat.id)
    }
    if (parsed.matchedTagIds && parsed.matchedTagIds.length > 0) {
      setSelectedTagIds((prev) => Array.from(new Set([...prev, ...parsed.matchedTagIds!])))
    }
    if (
      parsed.payee ||
      (parsed.occurredOn && parsed.occurredOn !== todayStr) ||
      (parsed.matchedTagIds && parsed.matchedTagIds.length > 0)
    ) {
      setIsMoreOptionsOpen(true)
    }
    toast.success(t('transactions.smsApplied', 'Prefilled details from SMS/UPI message'))
    return true
  }

  const handlePasteSms = async () => {
    lightTap()
    if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
      try {
        const clipText = await navigator.clipboard.readText()
        if (clipText.trim() && applyParsedSms(clipText)) return
      } catch {
        // Fallback to modal
      }
    }
    setSmsTextInput('')
    setIsSmsModalOpen(true)
  }

  const handleReceiptCapture = async (file: File) => {
    lightTap()
    setIsMoreOptionsOpen(true)
    setPendingReceiptFile(file)
    setReceiptPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev)
      return URL.createObjectURL(file)
    })
    setIsScanningReceipt(true)
    try {
      const { scanReceiptImage } = await import('../services/ocrService')
      const suggestions = await scanReceiptImage(file)
      setReceiptSuggestions(suggestions)
    } catch {
      toast.error(t('transactions.ocrFailed', 'Could not scan receipt image'))
    } finally {
      setIsScanningReceipt(false)
    }
  }

  const shareHandlersRef = useRef({ applyParsedSms, handleReceiptCapture })
  shareHandlersRef.current = { applyParsedSms, handleReceiptCapture }

  useEffect(() => {
    if (isEditing) return
    const shared = consumePendingShare()
    if (!shared) return
    if (shared.text) shareHandlersRef.current.applyParsedSms(shared.text)
    if (shared.file && shared.file.type.startsWith('image/')) {
      void shareHandlersRef.current.handleReceiptCapture(shared.file)
    }
  }, [isEditing])

  const toggleSplitMode = () => {
    lightTap()
    if (!isSplitMode) {
      setIsMoreOptionsOpen(true)
      const initialCat = categoryId || relevantCategories[0]?.id || ''
      const secondCat = relevantCategories.find((c) => c.id !== initialCat)?.id || initialCat
      setSplitRows([
        { id: crypto.randomUUID(), categoryId: initialCat, amountExpr: amountExpr !== '0' ? amountExpr : '', note: '' },
        { id: crypto.randomUUID(), categoryId: secondCat, amountExpr: '', note: '' },
      ])
      setIsSplitMode(true)
    } else {
      setIsSplitMode(false)
    }
  }

  const splitSummary = useMemo(() => {
    let parentMinor = 0
    try {
      parentMinor = parseAmountToMinor(amountExpr, txCurrency)
    } catch {
      parentMinor = 0
    }
    let allocatedMinor = 0
    for (const row of splitRows) {
      if (!row.amountExpr.trim()) continue
      try {
        allocatedMinor += parseAmountToMinor(row.amountExpr, txCurrency)
      } catch {
        // Ignore partial expression
      }
    }
    return {
      parentMinor,
      allocatedMinor,
      remainingMinor: parentMinor - allocatedMinor,
    }
  }, [amountExpr, splitRows, txCurrency])

  useEffect(() => {
    if (type !== 'expense' || !allBudgets || !allTxs) {
      setBudgetWarning(null)
      return
    }
    try {
      const newExpenseMinor = parseAmountToMinor(amountExpr, txCurrency)
      if (newExpenseMinor <= 0) {
        setBudgetWarning(null)
        return
      }
      const newExpenseInBase = convertToSync(newExpenseMinor, txCurrency, baseCurrency)
      if (newExpenseInBase === null) {
        setBudgetWarning(null)
        return
      }
      const { label: targetMonth, start, end } = periodFor(occurredOn, monthStartDay)
      const effective = getEffectiveBudget(allBudgets, categoryId || null, targetMonth)
      if (effective && effective.amountMinor > 0) {
        const otherTxs = isEditing && id ? allTxs.filter((tx) => tx.id !== id) : allTxs
        const covered = coveredCategoryIds(effective.categoryId, categories ?? undefined)
        const splitsByTx = groupActiveSplitsByTransaction(allSplits)
        const spentBeforeMinor = calculateSpentForCategories(otherTxs, start, end, covered, splitsByTx)
        const threshold = checkBudgetThreshold(
          spentBeforeMinor,
          newExpenseInBase,
          effective.amountMinor,
          effective.alertThresholds ?? [80, 100],
        )
        if (threshold) {
          setBudgetWarning(
            `This expense crosses your ${threshold}% budget limit (${formatMoney(
              effective.amountMinor,
              baseCurrency,
              locale,
            )})!`,
          )
        } else {
          setBudgetWarning(null)
        }
      } else {
        setBudgetWarning(null)
      }
    } catch {
      setBudgetWarning(null)
    }
  }, [type, amountExpr, categoryId, occurredOn, allBudgets, allTxs, allSplits, categories, isEditing, id, txCurrency, baseCurrency, locale, monthStartDay, convertToSync])

  const handleSave = async (andAddAnother = false) => {
    if (!user) return
    const targetAccountId = accountId || (!isEditing ? accounts?.[0]?.id ?? '' : '')
    if (!targetAccountId) {
      toast.error(t('transactions.selectAccount', 'Please select an account'))
      return
    }
    const effectiveCurrency = accounts?.find((a) => a.id === targetAccountId)?.currency ?? txCurrency

    let amountMinor = 0
    try {
      amountMinor = parseAmountToMinor(amountExpr, effectiveCurrency)
    } catch {
      toast.error(t('transactions.invalidAmount', 'Invalid amount expression'))
      return
    }

    if (amountMinor <= 0) {
      toast.error(t('transactions.amountGreaterThanZero', 'Amount must be greater than zero'))
      return
    }

    if (type === 'transfer' && (!toAccountId || toAccountId === targetAccountId)) {
      errorVibrate()
      toast.error(t('transactions.selectDestinationAccount', 'Please select a different destination account'))
      return
    }

    const parsedSplits: Array<{ categoryId: string | null; amountMinor: number; note: string | null }> = []
    if ((type === 'expense' || type === 'income') && isSplitMode) {
      if (splitRows.length < 2) {
        errorVibrate()
        toast.error(t('transactions.splitMinRows', 'Add at least 2 split lines'))
        return
      }
      let splitSum = 0
      for (const row of splitRows) {
        let rowMinor = 0
        try {
          rowMinor = parseAmountToMinor(row.amountExpr || '0', effectiveCurrency)
        } catch {
          rowMinor = 0
        }
        if (rowMinor <= 0 || !row.categoryId) {
          errorVibrate()
          toast.error(t('transactions.splitInvalidRow', 'Each split needs a category and amount > 0'))
          return
        }
        splitSum += rowMinor
        parsedSplits.push({
          categoryId: row.categoryId,
          amountMinor: rowMinor,
          note: row.note.trim() || null,
        })
      }
      if (splitSum !== amountMinor) {
        errorVibrate()
        toast.error(t('transactions.splitRemainingMustBeZero', 'Split amounts must equal total transaction amount'))
        return
      }
    }

    const currency = effectiveCurrency
    const destAccount = accounts?.find((a) => a.id === toAccountId)

    const manualOverride =
      customFxRateTouched && customFxRate.trim() !== '' ? customFxRate.trim() : undefined

    const fxConv = await fxService.convert(
      amountMinor,
      currency,
      baseCurrency,
      occurredOn,
      manualOverride,
    )
    if (fxConv.status === 'unavailable' || fxConv.baseAmountMinor === null || fxConv.rate === null) {
      errorVibrate()
      setIsMoreOptionsOpen(true)
      toast.error(
        t('transactions.fxRateUnavailable', {
          from: currency,
          to: baseCurrency,
          defaultValue: `Exchange rate unavailable for ${currency} → ${baseCurrency} on ${occurredOn}. Enter a rate manually under More options.`,
        }),
      )
      return
    }
    const { baseAmountMinor, rate: rateUsed } = fxConv

    let finalToAmountMinor: number | null = null
    if (type === 'transfer' && destAccount) {
      if (toAmountExpr.trim()) {
        finalToAmountMinor = parseAmountToMinor(toAmountExpr, destAccount.currency)
      } else if (destAccount.currency !== currency) {
        const converted = await fxService.convert(amountMinor, currency, destAccount.currency, occurredOn)
        if (converted.status === 'unavailable' || converted.baseAmountMinor === null) {
          errorVibrate()
          toast.error(
            t('transactions.toAmountRequiredForFx', {
              from: currency,
              to: destAccount.currency,
              defaultValue: `Exchange rate unavailable for ${currency} → ${destAccount.currency}. Enter the destination amount directly.`,
            }),
          )
          return
        }
        finalToAmountMinor = converted.baseAmountMinor
      } else {
        finalToAmountMinor = amountMinor
      }
    }

    let savedTxId = id ?? ''
    if (isEditing && id) {
      await transactionRepo.update(
        id,
        {
          type,
          accountId: targetAccountId,
          toAccountId: type === 'transfer' ? toAccountId || null : null,
          amountMinor,
          toAmountMinor: finalToAmountMinor,
          baseAmountMinor,
          fxRate: rateUsed,
          occurredOn,
          occurredTime: occurredTime || null,
          categoryId: type === 'expense' || type === 'income' || type === 'transfer' ? categoryId || null : null,
          adjustmentSign: type === 'adjustment' ? adjustmentSign : null,
          payee: payee.trim() || null,
          note: note.trim() || null,
          personId: personId || null,
          iouDirection: personId ? (iouDirection ?? (type === 'income' ? 'borrowed' : 'lent')) : null,
        },
        selectedTagIds,
        isSplitMode ? parsedSplits : [],
      )
      if (existingTx?.source === 'loan_schedule') {
        const linkedLoanIds = [targetAccountId, type === 'transfer' ? toAccountId : null].filter(
          (aid): aid is string => Boolean(aid),
        )
        for (const lid of linkedLoanIds) {
          const acc = accounts?.find((a) => a.id === lid)
          if (acc && acc.kind === 'loan' && occurredOn < acc.openingDate) {
            await accountRepo.update(acc.id, { openingDate: occurredOn })
          }
        }
      }
    } else {
      const created = await transactionRepo.create({
        userId: user.id,
        type,
        accountId: targetAccountId,
        toAccountId: type === 'transfer' ? toAccountId || null : null,
        amountMinor,
        toAmountMinor: finalToAmountMinor,
        baseAmountMinor,
        fxRate: rateUsed,
        occurredOn,
        occurredTime: timeInputMode === 'off' ? null : occurredTime || null,
        categoryId: type === 'expense' || type === 'income' || type === 'transfer' ? categoryId || null : null,
        payee: payee.trim() || null,
        note: note.trim() || null,
        paymentMethod: null,
        adjustmentSign: null,
        recurringRuleId: null,
        recurringOccurrenceDate: null,
        personId: personId || null,
        iouDirection: personId ? (iouDirection ?? (type === 'income' ? 'borrowed' : 'lent')) : null,
        source: 'manual',
        tagIds: selectedTagIds,
        ...(isSplitMode && parsedSplits.length > 0 ? { splits: parsedSplits } : {}),
      })
      savedTxId = created.id

      if (type === 'income' || type === 'expense' || type === 'transfer') {
        setLastUsedAccountId(type, targetAccountId, user.id)
        if (categoryId) setLastUsedCategoryId(type, categoryId, user.id)
      }
    }

    if (pendingReceiptFile && savedTxId) {
      try {
        const { saveCompressedReceiptAttachment } = await import('../lib/receiptAttachments')
        await saveCompressedReceiptAttachment(savedTxId, pendingReceiptFile, user.id)
      } catch (err) {
        console.warn('Local receipt save failed:', err)
      }
    }

    if (!isEditing) {
      skipNextDraftSaveRef.current = true
      clearTransactionDraft(user?.id)
    }

    if (!isEditing && andAddAnother) {
      const now = new Date()
      setAmountExpr('0')
      setToAmountExpr('')
      setPayee('')
      setNote('')
      setOccurredTime(`${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`)
      setBudgetWarning(null)
      setPersonId('')
      setIouDirection(null)
      setIsSplitMode(false)
      setSplitRows([])
      setReceiptSuggestions(null)
      setPendingReceiptFile(null)
      setReceiptPreviewUrl(null)
      setActiveField(inputOrder === 'category_first' ? 'category' : 'amount')
      window.setTimeout(() => {
        amountInputRef.current?.focus()
        amountInputRef.current?.select()
      }, 40)
    } else {
      navigate(exitDestination)
    }
  }

  const handleClearReceipt = async () => {
    if (isEditing && id) {
      const confirmed = await confirmDialog({
        title: t('transactions.removeReceiptTitle', 'Remove Receipt'),
        message: t(
          'transactions.removeReceiptConfirm',
          'Remove the attached receipt photo from this transaction?',
        ),
        confirmLabel: t('common.delete', 'Delete'),
        variant: 'danger',
      })
      if (!confirmed) return
      const { deleteReceiptForTransaction } = await import('../lib/receiptAttachments')
      await deleteReceiptForTransaction(id)
    }
    setReceiptSuggestions(null)
    setPendingReceiptFile(null)
    setReceiptPreviewUrl(null)
  }

  const handleSaveRef = useRef(handleSave)
  handleSaveRef.current = handleSave

  // Desktop keyboard shortcuts: Ctrl+Enter = Save, Ctrl+Shift+Enter = Save & Add Another
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault()
        void handleSaveRef.current(!isEditing && e.shiftKey)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isEditing])

  const handleDelete = async () => {
    if (!id) return
    const confirmed = await confirmDialog({
      title: t('transactions.delete', 'Delete transaction'),
      message: t('transactions.deleteConfirm', 'Delete this transaction?'),
      confirmLabel: t('common.delete', 'Delete'),
      variant: 'danger',
    })
    if (confirmed) {
      await transactionRepo.delete(id)
      navigate(exitDestination)
    }
  }

  const handleDuplicate = async () => {
    if (id) {
      await transactionRepo.duplicate(id)
      navigate(exitDestination)
    }
  }

  const handleCancel = () => {
    if (!isEditing) {
      skipNextDraftSaveRef.current = true
      clearTransactionDraft(user?.id)
    }
    if (safeReturnTo) {
      navigate(safeReturnTo, { replace: true })
    } else if (
      location.key === 'default' ||
      (window.history.state && window.history.state.idx === 0)
    ) {
      navigate('/transactions', { replace: true })
    } else {
      navigate(-1)
    }
  }

  const currencySymbol = useMemo(() => {
    try {
      const parts = new Intl.NumberFormat(locale || 'en-IN', {
        style: 'currency',
        currency: txCurrency,
        currencyDisplay: 'narrowSymbol',
      }).formatToParts(0)
      return parts.find((p) => p.type === 'currency')?.value || txCurrency
    } catch {
      return txCurrency
    }
  }, [txCurrency, locale])

  const approxBaseAmountMinor = useMemo(() => {
    if (txCurrency === baseCurrency || !amountExpr) return null
    try {
      const minor = parseAmountToMinor(amountExpr, txCurrency)
      return convertToSync(minor, txCurrency, baseCurrency)
    } catch {
      return null
    }
  }, [amountExpr, txCurrency, baseCurrency, convertToSync])

  const hasMathInAmount = useMemo(
    () => /[+\-*/()]/.test(amountExpr.trim().replace(/^-/, '')),
    [amountExpr],
  )

  const liveEvaluatedMinor = useMemo(() => {
    if (!hasMathInAmount) return null
    const cleaned = amountExpr.trim().replace(/[+\-*/\s]+$/, '')
    if (!cleaned) return null
    try {
      const m = evaluateExpression(cleaned, txCurrency)
      return Number.isFinite(m) && m > 0 ? m : null
    } catch {
      return null
    }
  }, [hasMathInAmount, amountExpr, txCurrency])

  const commitInlineAmountMath = () => {
    if (!hasMathInAmount) return
    const cleaned = amountExpr.trim().replace(/[+\-*/\s]+$/, '')
    if (!cleaned) return
    try {
      const minor = evaluateExpression(cleaned, txCurrency)
      if (Number.isFinite(minor) && minor >= 0) {
        const dec = minorToDecimalString(minor, txCurrency)
          .replace(/\.0+$/, '')
          .replace(/(\.\d*?[1-9])0+$/, '$1')
        setAmountExpr(dec)
      }
    } catch {
      // Leave incomplete expression untouched
    }
  }

  const addQuickAmount = (delta: number) => {
    lightTap()
    let baseMinor = 0
    try {
      baseMinor = amountExpr.trim() ? evaluateExpression(amountExpr.trim().replace(/[+\-*/\s]+$/, '') || '0', txCurrency) : 0
    } catch {
      baseMinor = 0
    }
    const factor = txCurrency === 'JPY' || txCurrency === 'KRW' ? 1 : 100
    const nextMinor = Math.max(0, baseMinor + delta * factor)
    const dec = minorToDecimalString(nextMinor, txCurrency)
      .replace(/\.0+$/, '')
      .replace(/(\.\d*?[1-9])0+$/, '$1')
    setAmountExpr(dec)
  }

  const handleSaveBookmark = () => {
    const bmType = type === 'income' || type === 'transfer' ? type : 'expense'
    let minor = 0
    try {
      minor = parseAmountToMinor(amountExpr || '0', txCurrency)
    } catch {
      minor = 0
    }
    const catName = relevantCategories.find((c) => c.id === categoryId)?.name
    const label = payee.trim() || catName || t('transactions.bookmarkDefault', 'Quick Template')
    const next = addBookmark(
      {
        label,
        type: bmType,
        amountMinor: minor,
        accountId,
        toAccountId: bmType === 'transfer' ? toAccountId || null : null,
        categoryId: categoryId || null,
        payee: payee.trim() || null,
        note: note.trim() || null,
      },
      user?.id,
    )
    setBookmarks(next)
    toast.success(t('transactions.bookmarkSaved', 'Saved to bookmarks'))
  }

  const handleApplyBookmark = (bm: TransactionBookmark) => {
    const bmCurr =
      (bm.accountId ? accounts?.find((a) => a.id === bm.accountId)?.currency : undefined) ??
      txCurrency
    setType(bm.type)
    if (bm.amountMinor > 0) {
      setAmountExpr(minorToDecimalString(bm.amountMinor, bmCurr))
    }
    if (bm.accountId) {
      userTouchedAccountRef.current = true
      setAccountId(bm.accountId)
    }
    if (bm.toAccountId) setToAccountId(bm.toAccountId)
    if (bm.categoryId) {
      userTouchedCategoryRef.current = true
      setCategoryId(bm.categoryId)
    }
    setPayee(bm.payee ?? '')
    setNote(bm.note ?? '')
    if (bm.payee || bm.note) {
      setIsMoreOptionsOpen(true)
    }
    setIsBookmarksOpen(false)
  }

  const toggleMoreOptions = () => {
    setIsMoreOptionsOpen((prev) => {
      const next = !prev
      setQuickAddShowDetails(next)
      return next
    })
  }

  const handleSwapAccounts = () => {
    if (!accountId || !toAccountId) return
    userTouchedAccountRef.current = true
    const prevFrom = accountId
    setAccountId(toAccountId)
    setToAccountId(prevFrom)
  }

  return {
    isEditing,
    user,
    baseCurrency,
    locale,
    inputOrder,
    timeInputMode,
    exitDestination,
    activeField,
    setActiveField,
    isBookmarksOpen,
    setIsBookmarksOpen,
    bookmarks,
    setBookmarks,
    isCategoryGridOpen,
    setIsCategoryGridOpen,
    isAccountGridOpen,
    setIsAccountGridOpen,
    activeTransferSlot,
    setActiveTransferSlot,
    swapTransferAccounts,
    isMoreOptionsOpen,
    setIsMoreOptionsOpen,
    toggleMoreOptions,
    quickCategories,
    userTouchedAccountRef,
    userTouchedCategoryRef,
    amountInputRef,
    type,
    setType,
    amountExpr,
    setAmountExpr,
    toAmountExpr,
    setToAmountExpr,
    customFxRate,
    setCustomFxRate,
    fxStatus,
    isFxUnavailable,
    accountId,
    setAccountId,
    toAccountId,
    setToAccountId,
    categoryId,
    setCategoryId,
    occurredOn,
    setOccurredOn,
    occurredTime,
    setOccurredTime,
    payee,
    setPayee,
    note,
    setNote,
    adjustmentSign,
    setAdjustmentSign,
    selectedTagIds,
    setSelectedTagIds,
    people,
    personId,
    setPersonId,
    iouDirection,
    setIouDirection,
    showKeypad,
    setShowKeypad,
    collapseKeypad,
    budgetWarning,
    isSplitMode,
    splitRows,
    setSplitRows,
    toggleSplitMode,
    splitSummary,
    isSmsModalOpen,
    setIsSmsModalOpen,
    smsTextInput,
    setSmsTextInput,
    isNewCatModalOpen,
    setIsNewCatModalOpen,
    isScanningReceipt,
    receiptPreviewUrl,
    setReceiptPreviewUrl,
    receiptSuggestions,
    setReceiptSuggestions,
    setPendingReceiptFile,
    handleClearReceipt,
    todayStr,
    yesterdayStr,
    accounts,
    quickAccounts,
    accountBalances,
    categories,
    tags,
    relevantCategories,
    activeAccount,
    toAccount,
    txCurrency,
    currencySymbol,
    approxBaseAmountMinor,
    hasMathInAmount,
    liveEvaluatedMinor,
    commitInlineAmountMath,
    addQuickAmount,
    payeeSuggestions,
    handlePayeeChange,
    handleNoteChange,
    applyParsedSms,
    handlePasteSms,
    handleReceiptCapture,
    handleSave,
    handleDelete,
    handleDuplicate,
    handleCancel,
    handleSaveBookmark,
    handleApplyBookmark,
    handleSwapAccounts,
  }
}
