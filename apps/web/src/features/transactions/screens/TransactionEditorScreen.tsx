import React, { useState, useEffect, useMemo, useRef } from 'react'
import { useParams, useNavigate, useSearchParams, useLocation, Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { useTranslation } from 'react-i18next'
import { db } from '../../../db/db'
import { transactionRepo } from '../../../db/repositories/transactionRepo'
import { categoryRepo } from '../../../db/repositories/categoryRepo'
import { CategoryFormModal } from '../../categories/components/CategoryFormModal'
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
import { consumePendingShare } from '../../../lib/shareHandoff'
import type { ReceiptSuggestions } from '../services/ocrService'
import { suggestPayees, suggestCategoryForPayee } from '../../../domain/suggestions'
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
import {
  Page,
  PageHeader,
  Button,
  Input,
  Select,
  Card,
  Keypad,
  SegmentedControl,
  CategoryIcon,
  Modal,
  toast,
} from '../../../ui'
import {
  Trash2,
  Copy,
  AlertTriangle,
  Calculator,
  Sparkles,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Camera,
  Split,
  X,
  Plus,
  Bookmark,
  ArrowLeftRight,
  Repeat,
  Pencil,
} from 'lucide-react'
import {
  loadBookmarks,
  addBookmark,
  removeBookmark,
  getLastUsedAccountId,
  setLastUsedAccountId,
  type TransactionBookmark,
} from '../lib/bookmarks'
import type { TransactionType, Category, Account } from '@sanchay/shared'
import { cn } from '../../../lib/cn'

export default function TransactionEditorScreen() {
  const { id } = useParams<{ id: string }>()
  const isEditing = Boolean(id && id !== 'new')
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const { t } = useTranslation()

  const rawReturnTo =
    searchParams.get('returnTo') ||
    (typeof (location.state as { returnTo?: unknown } | null)?.returnTo === 'string'
      ? (location.state as { returnTo: string }).returnTo
      : null)
  const safeReturnTo =
    rawReturnTo && rawReturnTo.startsWith('/') && !rawReturnTo.startsWith('//') ? rawReturnTo : null
  const exitDestination = safeReturnTo ?? '/transactions'
  const user = useAuthStore((s) => s.session?.user)
  const { baseCurrency, locale, inputOrder, autocompleteEnabled, timeInputMode } = useSettingsStore()
  const monthStartDay = useAuthStore((s) => s.profile?.monthStartDay) ?? 1

  type EditorField = 'date' | 'amount' | 'category' | 'account' | 'toAccount' | 'payee' | 'note'
  const [activeField, setActiveField] = useState<EditorField>('amount')
  const [isBookmarksOpen, setIsBookmarksOpen] = useState(false)
  const [bookmarks, setBookmarks] = useState<TransactionBookmark[]>(() => loadBookmarks(user?.id))
  const [isCategoryGridOpen, setIsCategoryGridOpen] = useState(true)
  const [isAccountGridOpen, setIsAccountGridOpen] = useState(true)
  const userTouchedAccountRef = useRef(Boolean(searchParams.get('accountId')))
  const amountInputRef = useRef<HTMLInputElement>(null)

  // Form fields
  const [type, setType] = useState<TransactionType>(() => {
    const q = searchParams.get('type')
    return q === 'income' || q === 'transfer' || q === 'adjustment' ? q : 'expense'
  })
  const [amountExpr, setAmountExpr] = useState('0')
  const [toAmountExpr, setToAmountExpr] = useState('')
  const [customFxRate, setCustomFxRate] = useState('1')
  const [accountId, setAccountId] = useState(() => searchParams.get('accountId') ?? '')
  const [toAccountId, setToAccountId] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [occurredOn, setOccurredOn] = useState(() => {
    const qDate = searchParams.get('date')
    return qDate && /^\d{4}-\d{2}-\d{2}$/.test(qDate) ? qDate : todayLocal()
  })
  const [occurredTime, setOccurredTime] = useState(() => {
    if (isEditing) return ''
    const now = new Date()
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
  })
  const [payee, setPayee] = useState('')
  const [note, setNote] = useState('')
  const [adjustmentSign, setAdjustmentSign] = useState<'+' | '-'>('+')
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([])
  const [showKeypad, setShowKeypad] = useState(false)
  const [isNoteExpanded, setIsNoteExpanded] = useState(false)
  const [budgetWarning, setBudgetWarning] = useState<string | null>(null)

  // Split transactions state (4.1)
  const [isSplitMode, setIsSplitMode] = useState(false)
  const [splitRows, setSplitRows] = useState<
    Array<{ id: string; categoryId: string; amountExpr: string; note: string }>
  >([])

  // SMS/UPI paste modal fallback state (4.2)
  const [isSmsModalOpen, setIsSmsModalOpen] = useState(false)
  const [smsTextInput, setSmsTextInput] = useState('')
  const [isNewCatModalOpen, setIsNewCatModalOpen] = useState(false)

  // Receipt OCR capture & suggestion chips (4.3)
  const [isScanningReceipt, setIsScanningReceipt] = useState(false)
  const [receiptPreviewUrl, setReceiptPreviewUrl] = useState<string | null>(null)
  const [receiptSuggestions, setReceiptSuggestions] = useState<ReceiptSuggestions | null>(null)

  const todayStr = useMemo(() => todayLocal(), [])
  const yesterdayStr = useMemo(() => subtractOneDay(todayStr), [todayStr])

  // DB queries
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
  const allTxs = useLiveQuery(() => db.transactions.filter((tx) => !tx.deletedAt).toArray(), [])
  const allSplits = useLiveQuery(() => db.transactionSplits.filter((s) => !s.deletedAt).toArray(), [])
  const allBudgets = useLiveQuery(() => db.budgets.filter((b) => !b.deletedAt).toArray(), [])

  // Initialize form when editing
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
      setCustomFxRate(existingTx.fxRate || '1')
      setAccountId(existingTx.accountId)
      setToAccountId(existingTx.toAccountId ?? '')
      setCategoryId(existingTx.categoryId ?? '')
      setOccurredOn(existingTx.occurredOn)
      setOccurredTime(existingTx.occurredTime ?? '')
      setPayee(existingTx.payee ?? '')
      setNote(existingTx.note ?? '')
      setAdjustmentSign(existingTx.adjustmentSign === '-' ? '-' : '+')
      if (existingTx.note) setIsNoteExpanded(true)
    }
  }, [existingTx, accounts, baseCurrency])

  useEffect(() => {
    if (existingTags) {
      setSelectedTagIds(existingTags)
    }
  }, [existingTags])

  useEffect(() => {
    if (existingSplits && existingSplits.length > 0 && accounts) {
      const txAccount = accounts.find((a) => a.id === existingTx?.accountId)
      const txCurr = txAccount?.currency ?? baseCurrency
      setIsSplitMode(true)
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
    return () => {
      if (receiptPreviewUrl) {
        URL.revokeObjectURL(receiptPreviewUrl)
      }
    }
  }, [receiptPreviewUrl])

  // Default account selection for new transaction (honoring query param + last-used account memory)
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
      } else if (remembered && !userTouchedAccountRef.current && accounts.some((a) => a.id === remembered) && accountId !== remembered) {
        setAccountId(remembered)
      }
    }
  }, [isEditing, accounts, accountId, type, user?.id])

  // Ensure default transfer categories (such as CC Bill) exist for existing users
  useEffect(() => {
    if (user?.id && categories !== undefined && !categories.some((c) => c.kind === 'transfer')) {
      void categoryRepo.ensureTransferCategories(user.id)
    }
  }, [user?.id, categories])

  // Auto-select CC Bill when transferring to a credit card or PayLater account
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

  // Payee autocomplete suggestions
  const payeeSuggestions = useMemo(() => {
    if (!autocompleteEnabled || !allTxs || !payee.trim() || payee.length < 2) return []
    return suggestPayees(allTxs, payee, 4)
  }, [autocompleteEnabled, allTxs, payee])

  // Smart category suggestion when typing payee
  const handlePayeeChange = (value: string) => {
    setPayee(value)
    if (autocompleteEnabled && allTxs && value.trim().length >= 2 && !categoryId) {
      const suggestions = suggestCategoryForPayee(allTxs, value)
      const matched = suggestions
        .map((s) => categories?.find((c) => c.id === s.categoryId))
        .find((c) => c && !c.deletedAt && c.kind === type)
      if (matched) {
        setCategoryId(matched.id)
      }
    }
  }

  // Currency resolution: follows active account currency, falls back to baseCurrency
  const activeAccount = accounts?.find((a) => a.id === accountId)
  const toAccount = accounts?.find((a) => a.id === toAccountId)
  const txCurrency = activeAccount?.currency ?? baseCurrency
  const { convertToSync } = useFxRatesMap()
  const collapseKeypad = () => setShowKeypad(false)

  const applyParsedSms = (rawText: string) => {
    const parsed = parseSmsOrUpiText(rawText, txCurrency)
    if (!parsed.amountDecimal && !parsed.payee && !parsed.occurredOn && !parsed.accountLast4) {
      toast.error(t('transactions.smsNoDetails', 'Could not detect transaction details in text'))
      return false
    }
    if (parsed.type) setType(parsed.type)
    if (parsed.amountDecimal) setAmountExpr(parsed.amountDecimal)
    if (parsed.occurredOn) setOccurredOn(parsed.occurredOn)
    if (parsed.payee) {
      handlePayeeChange(parsed.payee)
    }
    if (parsed.accountLast4 && accounts && accounts.length > 0) {
      const matchedAcc = accounts.find((a) => a.name.includes(parsed.accountLast4!))
      if (matchedAcc) setAccountId(matchedAcc.id)
    }
    toast.success(t('transactions.smsApplied', 'Prefilled details from SMS/UPI message'))
    return true
  }

  const handlePasteSms = async () => {
    lightTap()
    if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
      try {
        const clipText = await navigator.clipboard.readText()
        if (clipText.trim() && applyParsedSms(clipText)) {
          return
        }
      } catch {
        // Clipboard permission denied — open paste modal fallback
      }
    }
    setSmsTextInput('')
    setIsSmsModalOpen(true)
  }

  const handleReceiptCapture = async (file: File) => {
    lightTap()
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

  // Consume Web Share Target payload (shared SMS text or receipt image)
  useEffect(() => {
    if (isEditing) return
    const shared = consumePendingShare()
    if (!shared) return
    if (shared.text) {
      shareHandlersRef.current.applyParsedSms(shared.text)
    }
    if (shared.file && shared.file.type.startsWith('image/')) {
      void shareHandlersRef.current.handleReceiptCapture(shared.file)
    }
  }, [isEditing])

  const toggleSplitMode = () => {
    lightTap()
    if (!isSplitMode) {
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
        // ignore invalid partial expression in preview
      }
    }
    return {
      parentMinor,
      allocatedMinor,
      remainingMinor: parentMinor - allocatedMinor,
    }
  }, [amountExpr, splitRows, txCurrency])

  // Budget threshold warning check (spec F-039)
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

      // Convert expense to baseCurrency before checking against monthly budget
      const newExpenseInBase = convertToSync(newExpenseMinor, txCurrency, baseCurrency)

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
    if (!user || !accountId) return

    let amountMinor = 0
    try {
      amountMinor = parseAmountToMinor(amountExpr, txCurrency)
    } catch {
      toast.error(t('transactions.invalidAmount', 'Invalid amount expression'))
      return
    }

    if (amountMinor <= 0) {
      toast.error(t('transactions.amountGreaterThanZero', 'Amount must be greater than zero'))
      return
    }

    if (type === 'transfer' && (!toAccountId || toAccountId === accountId)) {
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
          rowMinor = parseAmountToMinor(row.amountExpr || '0', txCurrency)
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

    const currency = txCurrency
    const destAccount = accounts?.find((a) => a.id === toAccountId)

    // Calculate baseAmountMinor and FX rate
    const { baseAmountMinor, rateUsed } = await fxService.convert(
      amountMinor,
      currency,
      baseCurrency,
      occurredOn,
      customFxRate !== '1' ? customFxRate : undefined,
    )

    let finalToAmountMinor: number | null = null
    if (type === 'transfer' && destAccount) {
      if (toAmountExpr.trim()) {
        finalToAmountMinor = parseAmountToMinor(toAmountExpr, destAccount.currency)
      } else if (destAccount.currency !== currency) {
        const converted = await fxService.convert(amountMinor, currency, destAccount.currency, occurredOn)
        finalToAmountMinor = converted.baseAmountMinor
      } else {
        finalToAmountMinor = amountMinor
      }
    }

    if (isEditing && id) {
      await transactionRepo.update(
        id,
        {
          type,
          accountId,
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
        },
        selectedTagIds,
        isSplitMode ? parsedSplits : [],
      )
      navigate(exitDestination)
    } else {
      await transactionRepo.create({
        userId: user.id,
        type,
        accountId,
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
        source: 'manual',
        tagIds: selectedTagIds,
        ...(isSplitMode && parsedSplits.length > 0 ? { splits: parsedSplits } : {}),
      })

      if (type === 'income' || type === 'expense' || type === 'transfer') {
        setLastUsedAccountId(type, accountId, user.id)
      }

      if (andAddAnother) {
        const now = new Date()
        setAmountExpr('0')
        setToAmountExpr('')
        setPayee('')
        setNote('')
        setOccurredTime(`${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`)
        setBudgetWarning(null)
        setIsSplitMode(false)
        setSplitRows([])
        setReceiptSuggestions(null)
        setActiveField(inputOrder === 'category_first' ? 'category' : 'amount')
      } else {
        navigate(exitDestination)
      }
    }
  }

  const handleDelete = async () => {
    if (id && window.confirm(t('transactions.deleteConfirm', 'Delete this transaction?'))) {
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
  }, [categories, type, user?.id])

  // Currency symbol via narrowSymbol (P1-H)
  const currencySymbol = useMemo(() => {
    try {
      const parts = new Intl.NumberFormat(locale, {
        style: 'currency',
        currency: txCurrency,
        currencyDisplay: 'narrowSymbol',
      }).formatToParts(0)
      const sym = parts.find((p) => p.type === 'currency')?.value
      return sym || txCurrency
    } catch {
      return txCurrency
    }
  }, [txCurrency, locale])

  // Approximate base amount conversion when account currency differs from base
  const approxBaseAmountMinor = useMemo(() => {
    if (txCurrency === baseCurrency || !amountExpr) return null
    try {
      const minor = parseAmountToMinor(amountExpr, txCurrency)
      return convertToSync(minor, txCurrency, baseCurrency)
    } catch {
      return null
    }
  }, [amountExpr, txCurrency, baseCurrency, convertToSync])

  const handleCancel = () => {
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
    setType(bm.type)
    if (bm.amountMinor > 0) {
      setAmountExpr(minorToDecimalString(bm.amountMinor, txCurrency))
    }
    if (bm.accountId) {
      userTouchedAccountRef.current = true
      setAccountId(bm.accountId)
    }
    if (bm.toAccountId) setToAccountId(bm.toAccountId)
    if (bm.categoryId) setCategoryId(bm.categoryId)
    setPayee(bm.payee ?? '')
    setNote(bm.note ?? '')
    setIsBookmarksOpen(false)
  }

  const handleSwapAccounts = () => {
    if (!accountId || !toAccountId) return
    userTouchedAccountRef.current = true
    const prevFrom = accountId
    setAccountId(toAccountId)
    setToAccountId(prevFrom)
  }

  const formattedDateChip = useMemo(() => {
    if (!occurredOn) return ''
    const parts = occurredOn.split('-')
    if (parts.length !== 3) return occurredOn
    const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]))
    const dayName = d.toLocaleDateString(locale || 'en', { weekday: 'short' })
    return `${parts[2]}/${parts[1]}/${parts[0]!.slice(2)} (${dayName})`
  }, [occurredOn, locale])

  const selectedCategoryObj = useMemo(
    () => categories?.find((c) => c.id === categoryId) ?? null,
    [categories, categoryId],
  )
  const toAccountObj = useMemo(
    () => accounts?.find((a) => a.id === toAccountId) ?? null,
    [accounts, toAccountId],
  )

  const headerTypeTitle = isEditing
    ? t('nav.editTransaction', 'Edit Transaction')
    : type === 'income'
      ? t('transaction.income', 'Income')
      : type === 'transfer'
        ? t('transaction.transfer', 'Transfer')
        : t('transaction.expense', 'Expense')

  const typeAccentColor =
    type === 'income'
      ? 'border-blue-500 text-blue-500'
      : type === 'transfer'
        ? 'border-amber-500 text-amber-500'
        : 'border-rose-500 text-rose-500'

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

  return (
    <Page width="narrow" className="max-w-4xl space-y-4 pb-28">
      {/* Compact Money Manager Header */}
      <PageHeader
        title={headerTypeTitle}
        backTo={exitDestination}
        actions={
          <div className="relative flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setIsBookmarksOpen((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface-elevated px-2.5 py-1.5 text-xs font-semibold text-text-secondary hover:text-text hover:bg-surface-overlay"
              aria-label={t('transactions.bookmarks', 'Bookmarks')}
              title={t('transactions.bookmarks', 'Bookmarks')}
            >
              <Bookmark size={14} className={bookmarks.length > 0 ? 'text-amber-500 fill-amber-500/20' : ''} />
              <span className="hidden sm:inline">{t('transactions.bookmarks', 'Bookmarks')}</span>
              {bookmarks.length > 0 && (
                <span className="rounded-full bg-surface-overlay px-1.5 text-[10px] tabular-nums">
                  {bookmarks.length}
                </span>
              )}
            </button>
            {!isEditing && (
              <button
                type="button"
                onClick={handleSaveBookmark}
                className="rounded-lg border border-border bg-surface-elevated p-1.5 text-text-secondary hover:text-amber-500 hover:bg-surface-overlay"
                title={t('transactions.saveBookmark', 'Save as template')}
                aria-label={t('transactions.saveBookmark', 'Save as template')}
              >
                <Plus size={14} />
              </button>
            )}
            {isEditing && (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleDuplicate}
                  title={t('transaction.duplicate', 'Duplicate')}
                >
                  <Copy size={16} />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleDelete}
                  title={t('transaction.delete', 'Delete')}
                >
                  <Trash2 size={16} className="text-danger" />
                </Button>
              </>
            )}

            {isBookmarksOpen && (
              <div className="absolute right-0 top-10 z-50 w-64 rounded-xl border border-border bg-surface p-2 shadow-xl">
                <div className="flex items-center justify-between px-2 py-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                    {t('transactions.bookmarks', 'Bookmarks')}
                  </span>
                  <button
                    type="button"
                    onClick={handleSaveBookmark}
                    className="text-[11px] font-semibold text-primary hover:underline"
                  >
                    + {t('transactions.saveBookmark', 'Save')}
                  </button>
                </div>
                {bookmarks.length === 0 ? (
                  <p className="px-2 py-3 text-center text-xs text-text-muted">
                    {t('transactions.noBookmarks', 'No saved templates yet')}
                  </p>
                ) : (
                  <div className="mt-1 max-h-52 space-y-1 overflow-y-auto">
                    {bookmarks.map((bm) => (
                      <div
                        key={bm.id}
                        className="flex items-center justify-between gap-1 rounded-lg px-2 py-1.5 hover:bg-surface-overlay"
                      >
                        <button
                          type="button"
                          onClick={() => handleApplyBookmark(bm)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="truncate text-xs font-semibold text-text">
                            {bm.label}
                          </div>
                          <div className="text-[10px] capitalize text-text-muted">
                            {bm.type} · {bm.amountMinor > 0 ? formatMoney(bm.amountMinor, txCurrency, locale) : '--'}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => setBookmarks(removeBookmark(bm.id, user?.id))}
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

      {/* Quick Entry Helpers: Paste SMS/UPI & Scan Receipt */}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          leftIcon={<ClipboardPaste size={14} />}
          onClick={() => void handlePasteSms()}
          className="text-xs"
        >
          {t('transactions.pasteSmsUpi', 'Paste SMS / UPI')}
        </Button>

        <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-border bg-surface-elevated hover:bg-surface-overlay text-xs font-medium text-text cursor-pointer transition-colors">
          <Camera size={14} className="text-primary" />
          <span>
            {isScanningReceipt
              ? t('transactions.scanningReceipt', 'Scanning…')
              : t('transactions.scanReceipt', 'Scan Receipt')}
          </span>
          <input
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) void handleReceiptCapture(file)
              e.target.value = ''
            }}
          />
        </label>
      </div>

      {/* Receipt Preview & One-Tap OCR Suggestion Chips */}
      {(receiptPreviewUrl || receiptSuggestions) && (
        <Card className="p-3.5 space-y-2.5 bg-surface-elevated border-primary/25">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              {receiptPreviewUrl && (
                <img
                  src={receiptPreviewUrl}
                  alt={t('transactions.receiptPreview', 'Receipt preview')}
                  className="w-10 h-10 rounded-lg object-cover border border-border shrink-0"
                />
              )}
              <div className="text-xs min-w-0">
                <p className="font-semibold text-text truncate">
                  {t('transactions.receiptAttached', 'Receipt captured locally')}
                </p>
                {receiptSuggestions?.engine === 'unavailable' && (
                  <p className="text-[11px] text-text-muted">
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
              onClick={() => {
                setReceiptSuggestions(null)
                setReceiptPreviewUrl(null)
              }}
              aria-label={t('common.close', 'Close')}
              className="p-1 text-text-muted hover:text-text"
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
                      setAmountExpr(receiptSuggestions.amountDecimal!)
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
                      setOccurredOn(receiptSuggestions.occurredOn!)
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
                      handlePayeeChange(receiptSuggestions.payee!)
                    }}
                    className="text-xs px-2.5 py-1 rounded-full bg-primary/10 text-primary font-semibold hover:bg-primary/20"
                  >
                    + {t('transaction.payee', 'Payee')}: {receiptSuggestions.payee}
                  </button>
                )}
              </div>
            )}
        </Card>
      )}

      {/* 3-Way Color-Coded Type Switcher (Income | Expense | Transfer) */}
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
          const isSelected = type === tab.value
          return (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => {
                const nextType = tab.value as TransactionType
                setType(nextType)
                if (nextType === 'transfer') {
                  setIsSplitMode(false)
                  if (accounts && (!toAccountId || toAccountId === accountId)) {
                    const other = accounts.find((a) => a.id !== accountId)
                    setToAccountId(other?.id ?? '')
                  }
                }
                const currentCat = categories?.find((c) => c.id === categoryId)
                if (currentCat && currentCat.kind !== nextType) {
                  setCategoryId('')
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

      {/* Main Layout: Left = Money Manager Stacked Underline Form + Keypad; Right = 3-Col Contextual Pickers */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Column: Money Manager 5-Row Form */}
        <div className="lg:col-span-6 space-y-4">
          <Card className="p-4 sm:p-5 divide-y divide-border/50 space-y-0">
            {/* Row 1: Date & Time + Rep/Inst. */}
            <div
              onFocusCapture={() => setActiveField('date')}
              className={cn(
                'pb-3 transition-colors',
                activeField === 'date' && 'border-b-2 ' + typeAccentColor.split(' ')[0],
              )}
            >
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <div className="flex items-center gap-2">
                  <span className="w-16 text-xs font-medium text-text-muted shrink-0">
                    {t('transaction.date', 'Date')}
                  </span>
                  <span className="text-xs font-semibold text-text">{formattedDateChip}</span>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setOccurredOn(todayStr)}
                    className={cn(
                      'px-2 py-0.5 rounded text-[11px] font-medium border',
                      occurredOn === todayStr
                        ? 'border-primary bg-primary/10 text-primary'
                        : 'border-border text-text-muted hover:text-text',
                    )}
                  >
                    {t('common.today', 'Today')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setOccurredOn(yesterdayStr)}
                    className={cn(
                      'px-2 py-0.5 rounded text-[11px] font-medium border',
                      occurredOn === yesterdayStr
                        ? 'border-primary bg-primary/10 text-primary'
                        : 'border-border text-text-muted hover:text-text',
                    )}
                  >
                    {t('common.yesterday', 'Yesterday')}
                  </button>
                  <Link
                    to="/recurring"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium border border-border text-text-secondary hover:border-primary hover:text-primary"
                    title={t('transactions.repInstHint', 'Repeat or Installment rule')}
                  >
                    <Repeat size={11} />
                    <span>{t('transactions.repInst', 'Rep/Inst.')}</span>
                  </Link>
                </div>
              </div>
              <div className={cn('grid gap-2 pl-18', timeInputMode === 'off' ? 'grid-cols-1' : 'grid-cols-2')}>
                <Input
                  type="date"
                  aria-label={t('transaction.date', 'Date')}
                  value={occurredOn}
                  onFocus={() => setActiveField('date')}
                  onChange={(e) => setOccurredOn(e.target.value)}
                  className="h-9 text-xs"
                  required
                />
                {timeInputMode !== 'off' && (
                  <Input
                    type="time"
                    aria-label={t('transaction.time', 'Time')}
                    value={occurredTime}
                    onFocus={() => setActiveField('date')}
                    onChange={(e) => setOccurredTime(e.target.value)}
                    className="h-9 text-xs"
                  />
                )}
              </div>
            </div>

            {/* Row 2: Amount (inline underline + Show Keypad toggle) */}
            <div
              onFocusCapture={() => setActiveField('amount')}
              className={cn(
                'py-3 transition-colors',
                activeField === 'amount' && 'border-b-2 ' + typeAccentColor.split(' ')[0],
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-baseline gap-2 min-w-0 flex-1">
                  <span className="w-16 text-xs font-medium text-text-muted shrink-0">
                    {t('transaction.amount', 'Amount')}
                  </span>
                  <span className="text-xl font-bold text-text-muted select-none">
                    {currencySymbol}
                  </span>
                  <input
                    ref={amountInputRef}
                    type="text"
                    inputMode={showKeypad ? 'none' : 'decimal'}
                    data-testid="tx-amount-input"
                    aria-label={`Amount in ${txCurrency}`}
                    value={amountExpr}
                    onFocus={() => setActiveField('amount')}
                    onBlur={commitInlineAmountMath}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && hasMathInAmount) {
                        e.preventDefault()
                        commitInlineAmountMath()
                      }
                    }}
                    onChange={(e) => setAmountExpr(e.target.value)}
                    className={cn(
                      'w-full bg-transparent text-2xl sm:text-3xl font-extrabold tabular-nums tracking-tight border-none outline-none',
                      type === 'income'
                        ? 'text-blue-500'
                        : type === 'transfer'
                          ? 'text-amber-500'
                          : 'text-rose-500',
                    )}
                    placeholder="0"
                  />
                </div>
                {liveEvaluatedMinor !== null && (
                  <span className="font-mono text-xs font-bold text-primary shrink-0">
                    = {formatMoney(liveEvaluatedMinor, txCurrency, locale)}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setShowKeypad(!showKeypad)}
                  className="inline-flex shrink-0 items-center gap-1 px-2.5 py-1 rounded-lg border border-border bg-surface-elevated hover:bg-surface-overlay text-xs font-medium text-primary transition-colors"
                >
                  <Calculator size={13} />
                  <span>{showKeypad ? t('transactions.hideKeypad', 'Hide Keypad') : t('transactions.showKeypad', 'Show Keypad')}</span>
                </button>
              </div>

              {txCurrency !== baseCurrency && (
                <div className="mt-1 pl-18 flex items-center gap-2 text-xs text-text-muted">
                  <span className="px-1.5 py-0.5 rounded bg-surface-overlay text-[10px] font-mono font-semibold uppercase">
                    {txCurrency}
                  </span>
                  {approxBaseAmountMinor !== null && (
                    <span>
                      ≈ {formatMoney(approxBaseAmountMinor, baseCurrency, locale)} at today&apos;s rate
                    </span>
                  )}
                </div>
              )}

              {budgetWarning && (
                <div className="mt-2 p-2.5 bg-danger/10 border border-danger/30 rounded-xl flex items-center gap-2 text-danger text-xs font-semibold">
                  <AlertTriangle size={15} className="shrink-0" />
                  <span>{budgetWarning}</span>
                </div>
              )}
            </div>

            {/* Row 3: Category Summary + Split toggle */}
            <div
              className={cn(
                'py-3 flex items-center justify-between gap-2 transition-colors',
                activeField === 'category' && 'border-b-2 ' + typeAccentColor.split(' ')[0],
              )}
            >
              <button
                type="button"
                onClick={() => {
                  setActiveField('category')
                  setIsCategoryGridOpen(true)
                }}
                className="flex items-center gap-2 min-w-0 flex-1 text-left focus:outline-none"
              >
                <span className="w-16 text-xs font-medium text-text-muted shrink-0">
                  {t('transaction.category', 'Category')}
                </span>
                {selectedCategoryObj ? (
                  <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-text truncate">
                    <CategoryIcon
                      icon={selectedCategoryObj.icon}
                      name={selectedCategoryObj.name}
                      color={selectedCategoryObj.color}
                      kind={selectedCategoryObj.kind}
                      size="xs"
                    />
                    <span className="truncate">{selectedCategoryObj.name}</span>
                  </span>
                ) : (
                  <span className="text-sm text-text-muted">
                    {t('transactions.tapCategoryBelow', 'Select category')}
                  </span>
                )}
              </button>
              {(type === 'expense' || type === 'income') && (
                <button
                  type="button"
                  onClick={toggleSplitMode}
                  className={cn(
                    'inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors shrink-0',
                    isSplitMode
                      ? 'border-primary bg-primary/10 text-primary'
                      : 'border-border bg-surface-elevated text-text-muted hover:text-text',
                  )}
                >
                  <Split size={13} />
                  <span>{t('transactions.split', 'Split')}</span>
                </button>
              )}
            </div>

            {/* Row 4: Account (or From ⇄ To Swap for Transfers) */}
            <div
              className={cn(
                'py-3 flex items-center justify-between gap-2 transition-colors',
                (activeField === 'account' || activeField === 'toAccount') &&
                  'border-b-2 ' + typeAccentColor.split(' ')[0],
              )}
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <span className="w-16 text-xs font-medium text-text-muted shrink-0">
                  {type === 'transfer' ? t('transactions.accountsLabel', 'Accounts') : t('transaction.account', 'Account')}
                </span>
                {type === 'transfer' ? (
                  <div className="flex items-center gap-1.5 min-w-0 flex-1 text-xs sm:text-sm font-semibold">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveField('account')
                        setIsAccountGridOpen(true)
                      }}
                      className="truncate text-text hover:text-primary text-left"
                    >
                      {activeAccount?.name || '...'}
                    </button>
                    <button
                      type="button"
                      onClick={handleSwapAccounts}
                      className="shrink-0 rounded-full border border-border bg-surface-elevated p-1 text-text-secondary hover:border-primary hover:text-primary"
                      aria-label={t('transactions.swapAccounts', 'Swap accounts')}
                      title={t('transactions.swapAccounts', 'Swap accounts')}
                    >
                      <ArrowLeftRight size={12} />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveField('toAccount')
                        setIsAccountGridOpen(true)
                      }}
                      className="truncate text-text hover:text-primary text-left"
                    >
                      {toAccountObj?.name || t('transactions.to', 'To...')}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveField('account')
                      setIsAccountGridOpen(true)
                    }}
                    className="text-sm font-semibold text-text truncate text-left flex-1 hover:text-primary"
                  >
                    {activeAccount ? `${activeAccount.name} (${activeAccount.currency})` : t('transactions.selectAccount', 'Select account')}
                  </button>
                )}
              </div>
            </div>

            {/* Row 5: Adjustment Sign toggle (when editing balance adjustment) + Payee + Note & Tags */}
            {type === 'adjustment' && (
              <div className="py-2.5 flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-text-muted">
                  {t('transactions.adjustmentDirection', 'Adjustment Type')}
                </span>
                <div className="inline-flex rounded-lg border border-border bg-surface p-0.5">
                  {(['+', '-'] as const).map((signVal) => (
                    <button
                      key={signVal}
                      type="button"
                      onClick={() => setAdjustmentSign(signVal)}
                      className={cn(
                        'px-3 py-1 rounded-md text-xs font-semibold transition-colors',
                        adjustmentSign === signVal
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

            {/* Row 5: Payee + Note & Tags */}
            <div className="pt-3 space-y-2.5">
              <div>
                <Input
                  label={type === 'income' ? t('transactions.payer', 'Payer / Source') : t('transaction.payee', 'Payee / Merchant')}
                  placeholder="e.g. Swiggy, Amazon, Salary"
                  value={payee}
                  onFocus={() => {
                    setActiveField('payee')
                    collapseKeypad()
                  }}
                  onChange={(e) => handlePayeeChange(e.target.value)}
                  className="h-9 text-sm"
                />
                {payeeSuggestions.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1.5">
                    <span className="text-[11px] text-text-muted flex items-center gap-1">
                      <Sparkles size={12} /> {t('common.suggested', 'Suggested:')}
                    </span>
                    {payeeSuggestions.map((sug) => (
                      <button
                        key={sug}
                        type="button"
                        onClick={() => handlePayeeChange(sug)}
                        className="text-xs px-2.5 py-0.5 rounded-full bg-surface-overlay text-text hover:bg-primary/20 hover:text-primary transition-colors font-medium"
                      >
                        {sug}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="pt-1 border-t border-border/40">
                <button
                  type="button"
                  onClick={() => {
                    setActiveField('note')
                    setIsNoteExpanded(!isNoteExpanded)
                  }}
                  className="w-full flex items-center justify-between text-xs font-semibold text-text-muted hover:text-text transition-colors py-1"
                >
                  <span>{t('transaction.note', 'Note & Tags')}</span>
                  {isNoteExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                </button>

                {isNoteExpanded && (
                  <div className="space-y-3 pt-2">
                    <Input
                      label={t('common.note', 'Note (Optional)')}
                      placeholder={t('transactions.notePlaceholder', 'Add remarks or details…')}
                      value={note}
                      onFocus={collapseKeypad}
                      onChange={(e) => setNote(e.target.value)}
                      className="h-9 text-sm"
                    />

                    {tags && tags.length > 0 && (
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-medium text-text-muted uppercase tracking-wider block">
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
                  </div>
                )}
              </div>
            </div>
          </Card>

          {/* Contextual Calculator Keypad Sheet */}
          {showKeypad && (
            <Card className="p-3 sm:p-4 space-y-2 border-primary/40">
              <div className="flex items-center justify-between border-b border-border/50 pb-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                  {t('transactions.amountKeypad', 'Amount')}
                </span>
                <button
                  type="button"
                  onClick={() => setShowKeypad(false)}
                  className="p-1 text-text-muted hover:text-text"
                  aria-label={t('common.close', 'Close')}
                >
                  <X size={15} />
                </button>
              </div>
              <Keypad
                value={amountExpr}
                currency={txCurrency}
                onChange={setAmountExpr}
                onConfirm={() => {
                  setShowKeypad(false)
                  const nextStep = inputOrder === 'category_first' ? 'account' : 'category'
                  setActiveField(nextStep)
                  if (nextStep === 'category') setIsCategoryGridOpen(true)
                  else setIsAccountGridOpen(true)
                }}
              />
            </Card>
          )}
        </div>

        {/* Right Column: Contextual Bordered 3-Column Category & Account Pickers (Zero Horizontal Account Strip) */}
        <div className="lg:col-span-6 space-y-4">
          {/* Category 3-Col Bordered Picker / Split Mode */}
          {(type === 'expense' || type === 'income' || type === 'transfer') && (
            <Card className="overflow-hidden p-0">
              <div className="flex items-center justify-between bg-surface-elevated px-3.5 py-2.5 border-b border-border/60">
                <span className="text-xs font-semibold uppercase tracking-wider text-text">
                  {t('transaction.category', 'Category')}
                </span>
                <div className="flex items-center gap-2">
                  <Link
                    to={`/categories/manage?kind=${type}`}
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-text-secondary hover:text-primary"
                    title={t('categories.manageCategories', 'Manage categories')}
                  >
                    <Pencil size={12} />
                    <span>{t('common.edit', 'Edit')}</span>
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      lightTap()
                      setIsNewCatModalOpen(true)
                    }}
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-primary hover:bg-primary/10"
                  >
                    <Plus size={12} />
                    <span>{t('categories.quickNew', 'New')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsCategoryGridOpen((v) => !v)}
                    className="p-0.5 text-text-muted hover:text-text"
                    aria-label={t('common.toggle', 'Toggle')}
                  >
                    {isCategoryGridOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                  </button>
                </div>
              </div>

              {isSplitMode && (type === 'expense' || type === 'income') ? (
                <div className="p-3.5 space-y-3">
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
                            onFocus={collapseKeypad}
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
                              onClick={() =>
                                setSplitRows(splitRows.filter((s) => s.id !== row.id))
                              }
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
                          onFocus={collapseKeypad}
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
              ) : isCategoryGridOpen ? (
                <div className="grid grid-cols-3 max-h-64 overflow-y-auto divide-x divide-y divide-border/40 border-border/40">
                  {relevantCategories.map((cat) => {
                    const isSelected = categoryId === cat.id
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => {
                          lightTap()
                          setCategoryId(cat.id)
                          if (!isEditing) {
                            setActiveField('account')
                            setIsAccountGridOpen(true)
                          }
                        }}
                        className={cn(
                          'flex flex-col items-center justify-center gap-1 px-2 py-2.5 text-center transition-colors focus:outline-none',
                          isSelected
                            ? 'bg-primary/12 text-primary font-semibold'
                            : 'bg-surface hover:bg-surface-overlay text-text',
                        )}
                      >
                        <CategoryIcon
                          icon={cat.icon}
                          name={cat.name}
                          color={cat.color}
                          kind={cat.kind}
                          size="sm"
                        />
                        <span className="text-[11px] font-medium truncate max-w-full leading-tight">
                          {cat.name}
                        </span>
                      </button>
                    )
                  })}
                </div>
              ) : null}
            </Card>
          )}

          {/* Account 3-Col Bordered Picker (Zero Horizontal Account Strip) */}
          <Card className="overflow-hidden p-0">
            <div className="flex items-center justify-between bg-surface-elevated px-3.5 py-2.5 border-b border-border/60">
              <span className="text-xs font-semibold uppercase tracking-wider text-text">
                {type === 'transfer' ? t('transactions.fromAccount', 'From Account') : t('transaction.account', 'Account')}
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
                  onClick={() => setIsAccountGridOpen((v) => !v)}
                  className="p-0.5 text-text-muted hover:text-text"
                  aria-label={t('common.toggle', 'Toggle')}
                >
                  {isAccountGridOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                </button>
              </div>
            </div>

            {isAccountGridOpen && (
              <div className="grid grid-cols-3 max-h-56 overflow-y-auto divide-x divide-y divide-border/40">
                {accounts?.map((acc) => {
                  const isSelected = accountId === acc.id
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      data-testid={`from-account-${acc.id}`}
                      onClick={() => {
                        lightTap()
                        userTouchedAccountRef.current = true
                        setAccountId(acc.id)
                        if (type === 'transfer') {
                          setActiveField('toAccount')
                        }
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
            )}

            {/* To Account 3-Col Bordered Grid for Transfers */}
            {type === 'transfer' && (
              <div className="border-t border-border/60">
                <div className="flex items-center justify-between bg-surface-elevated px-3.5 py-2 border-b border-border/60">
                  <span className="text-xs font-semibold uppercase tracking-wider text-text">
                    {t('transactions.toAccount', 'To Account')}
                  </span>
                  <button
                    type="button"
                    onClick={handleSwapAccounts}
                    className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-text-secondary hover:text-primary"
                  >
                    <ArrowLeftRight size={12} />
                    <span>{t('transactions.swapAccounts', 'Swap')}</span>
                  </button>
                </div>
                <div className="grid grid-cols-3 max-h-48 overflow-y-auto divide-x divide-y divide-border/40">
                  {accounts
                    ?.filter((a) => a.id !== accountId)
                    .map((acc) => {
                      const isSelected = toAccountId === acc.id
                      return (
                        <button
                          key={acc.id}
                          type="button"
                          data-testid={`to-account-${acc.id}`}
                          onClick={() => {
                            lightTap()
                            setToAccountId(acc.id)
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
                {toAccount && activeAccount && toAccount.currency !== activeAccount.currency && (
                  <div className="p-3 border-t border-border/40">
                    <Input
                      type="text"
                      inputMode="decimal"
                      label={t('transactions.destinationAmount', {
                        currency: toAccount.currency,
                        defaultValue: `Destination Amount (${toAccount.currency})`,
                      })}
                      placeholder={t('transactions.autoConvertedPlaceholder', 'Auto-converted if left blank')}
                      value={toAmountExpr}
                      onFocus={collapseKeypad}
                      onChange={(e) => setToAmountExpr(e.target.value)}
                      className="h-9 text-sm"
                    />
                  </div>
                )}
              </div>
            )}
          </Card>
        </div>
      </div>

      {/* Sticky Bottom Save Bar */}
      <div className="fixed bottom-0 inset-x-0 md:sticky md:bottom-0 md:-mx-6 md:px-6 bg-surface/95 backdrop-blur-md border-t border-border/60 p-3.5 sticky-safe-footer z-30 shadow-lg">
        <div className="max-w-4xl mx-auto flex items-center gap-2.5">
          <Button
            type="button"
            variant="outline"
            className="flex-1 sm:flex-none sm:w-28"
            onClick={handleCancel}
          >
            {t('common.cancel', 'Cancel')}
          </Button>

          {!isEditing && (
            <Button
              type="button"
              variant="secondary"
              className="flex-1 text-xs sm:text-sm"
              onClick={() => handleSave(true)}
            >
              {t('transaction.saveAndAddAnother', 'Save & Continue')}
            </Button>
          )}

          <Button
            type="button"
            variant="primary"
            data-testid="tx-save"
            className="flex-[1.5] sm:flex-1"
            onClick={() => handleSave(false)}
          >
            {isEditing ? t('common.saveChanges', 'Save Changes') : t('common.save', 'Save')}
          </Button>
        </div>
      </div>

      {/* Paste SMS / UPI Modal Fallback */}
      <Modal
        isOpen={isSmsModalOpen}
        onClose={() => setIsSmsModalOpen(false)}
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
            value={smsTextInput}
            onChange={(e) => setSmsTextInput(e.target.value)}
            placeholder="e.g. Amt Sent Rs.450.50 From HDFC Bank A/C *1234 To Swiggy On 03-12-26"
            className="w-full rounded-xl border border-border bg-surface p-3 text-sm text-text focus:outline-none focus:ring-2 focus:ring-primary/40"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setIsSmsModalOpen(false)}>
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button
              type="button"
              variant="primary"
              onClick={() => {
                if (applyParsedSms(smsTextInput)) {
                  setIsSmsModalOpen(false)
                }
              }}
            >
              {t('transactions.applySms', 'Parse & Fill')}
            </Button>
          </div>
        </div>
      </Modal>

      {user && (
        <CategoryFormModal
          isOpen={isNewCatModalOpen}
          onClose={() => setIsNewCatModalOpen(false)}
          userId={user.id}
          categories={categories ?? []}
          initialKind={type === 'income' ? 'income' : type === 'transfer' ? 'transfer' : 'expense'}
          onSaved={(saved) => setCategoryId(saved.id)}
        />
      )}
    </Page>
  )
}
