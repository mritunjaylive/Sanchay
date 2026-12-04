import React, { useState, useEffect, useMemo, useRef } from 'react'
import { useParams, useNavigate, useSearchParams, useLocation } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { useTranslation } from 'react-i18next'
import { db } from '../../../db/db'
import { transactionRepo } from '../../../db/repositories/transactionRepo'
import { categoryRepo } from '../../../db/repositories/categoryRepo'
import { CategoryFormModal } from '../../categories/components/CategoryFormModal'
import { useAuthStore } from '../../auth/stores/authStore'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import {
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
} from 'lucide-react'
import type { TransactionType, Category, Account } from '@sanchay/shared'
import { cn } from '../../../lib/cn'

export default function TransactionEditorScreen() {
  const { id } = useParams<{ id: string }>()
  const isEditing = Boolean(id && id !== 'new')
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.session?.user)
  const { baseCurrency, locale } = useSettingsStore()
  const monthStartDay = useAuthStore((s) => s.profile?.monthStartDay) ?? 1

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

  // Default account selection for new transaction (validate query param if supplied)
  useEffect(() => {
    if (!isEditing && accounts && accounts.length > 0) {
      const exists = accountId && accounts.some((a) => a.id === accountId)
      if (!exists) {
        setAccountId(accounts[0]!.id)
      }
    }
  }, [isEditing, accounts, accountId])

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
    if (!allTxs || !payee.trim() || payee.length < 2) return []
    return suggestPayees(allTxs, payee, 4)
  }, [allTxs, payee])

  // Smart category suggestion when typing payee
  const handlePayeeChange = (value: string) => {
    setPayee(value)
    if (allTxs && value.trim().length >= 2 && !categoryId) {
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
          payee: payee.trim() || null,
          note: note.trim() || null,
        },
        selectedTagIds,
        isSplitMode ? parsedSplits : [],
      )
      navigate('/transactions')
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
        occurredTime: occurredTime || null,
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
      } else {
        navigate('/transactions')
      }
    }
  }

  const handleDelete = async () => {
    if (id && window.confirm(t('transactions.deleteConfirm', 'Delete this transaction?'))) {
      await transactionRepo.delete(id)
      navigate('/transactions')
    }
  }

  const handleDuplicate = async () => {
    if (id) {
      await transactionRepo.duplicate(id)
      navigate('/transactions')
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
    if (location.key === 'default' || (window.history.state && window.history.state.idx === 0)) {
      navigate('/transactions', { replace: true })
    } else {
      navigate(-1)
    }
  }

  return (
    <Page width="narrow" className="max-w-3xl space-y-6 pb-28">
      {/* Header */}
      <PageHeader
        title={isEditing ? t('nav.editTransaction', 'Edit Transaction') : t('nav.newTransaction', 'New Transaction')}
        backTo="/transactions"
        actions={
          isEditing ? (
            <div className="flex items-center gap-1.5">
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
            </div>
          ) : undefined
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

      {/* Main Grid: Left = Amount & Type & Keypad; Right = Details */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column (Amount, Type, Keypad) */}
        <div className="lg:col-span-6 space-y-5">
          {/* Transaction Type SegmentedControl */}
          <SegmentedControl
            options={[
              { value: 'expense', label: t('transaction.expense', 'Expense') },
              { value: 'income', label: t('transaction.income', 'Income') },
              { value: 'transfer', label: t('transaction.transfer', 'Transfer') },
            ]}
            value={type}
            onChange={(val) => {
              const nextType = val as TransactionType
              setType(nextType)
              if (nextType === 'transfer') {
                setIsSplitMode(false)
              }
              const currentCat = categories?.find((c) => c.id === categoryId)
              if (currentCat && currentCat.kind !== nextType) {
                setCategoryId('')
              }
            }}
          />

          {/* Hero Amount Display Card */}
          <Card
            variant="hero"
            className="p-5 sm:p-6 text-center space-y-2 relative overflow-hidden"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-text-muted">
              <span>{t('transaction.amount', 'Amount')}</span>
              <button
                type="button"
                onClick={() => setShowKeypad(!showKeypad)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-border bg-surface hover:bg-surface-overlay text-xs font-medium text-primary transition-colors"
              >
                <Calculator size={13} />
                <span>{showKeypad ? t('transactions.hideKeypad', 'Hide Keypad') : t('transactions.showKeypad', 'Show Keypad')}</span>
                {showKeypad ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
              </button>
            </div>

            {/* Centered baseline row: symbol + auto-expanding input */}
            <div className="flex items-baseline justify-center gap-2 py-3">
              <span className="text-3xl font-semibold text-text-muted leading-none select-none">
                {currencySymbol}
              </span>
              <input
                type="text"
                inputMode={showKeypad ? 'none' : 'decimal'}
                data-testid="tx-amount-input"
                aria-label={`Amount in ${txCurrency}`}
                value={amountExpr}
                onChange={(e) => setAmountExpr(e.target.value)}
                style={{ width: `${Math.min(14, Math.max(2, (amountExpr || '0').length + 1))}ch` }}
                className="text-5xl font-extrabold tabular-nums text-text bg-transparent border-none outline-none tracking-tight leading-none text-left"
                placeholder="0"
              />
            </div>

            {/* Approximate base currency line when tx currency != base currency */}
            {txCurrency !== baseCurrency && (
              <div className="flex items-center justify-center gap-2 text-xs text-text-muted pb-1">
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

            {/* Budget Warning Banner (Spec F-039) */}
            {budgetWarning && (
              <div className="mt-2 p-2.5 bg-danger/10 border border-danger/30 rounded-xl flex items-center gap-2 text-danger text-xs font-semibold animate-in fade-in">
                <AlertTriangle size={16} className="shrink-0" />
                <span>{budgetWarning}</span>
              </div>
            )}

            {/* Interactive Keypad */}
            {showKeypad && (
              <div className="mt-3 pt-3 border-t border-border/40">
                <Keypad
                  value={amountExpr}
                  onChange={setAmountExpr}
                  onConfirm={() => setShowKeypad(false)}
                />
              </div>
            )}
          </Card>
        </div>

        {/* Right Column (Details: Category, Account, Date, Payee, Note, Tags) */}
        <div className="lg:col-span-6 space-y-5">
          {/* Category Icon Grid (for expense, income, & transfer) */}
          {(type === 'expense' || type === 'income' || type === 'transfer') && (
            <Card className="p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                  {t('transaction.category', 'Category')}
                </label>
                <div className="flex items-center gap-2">
                  {!isSplitMode && categoryId && (
                    <span className="text-xs font-bold text-primary">
                      {categories?.find((c) => c.id === categoryId)?.name}
                    </span>
                  )}
                  {(type === 'expense' || type === 'income') && (
                    <button
                      type="button"
                      onClick={toggleSplitMode}
                      className={cn(
                        'inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors',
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
              </div>

              {isSplitMode && (type === 'expense' || type === 'income') ? (
                <div className="space-y-3 pt-1">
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
              ) : (
                <div className="grid grid-cols-4 gap-2.5 max-h-56 overflow-y-auto no-scrollbar pr-0.5">
                {relevantCategories.map((cat) => {
                  const isSelected = categoryId === cat.id
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => {
                        lightTap()
                        setCategoryId(cat.id)
                      }}
                      className={cn(
                        'flex flex-col items-center justify-center p-2 rounded-xl transition-all duration-150',
                        'hover:bg-surface-overlay active:scale-95 border focus:outline-none focus:ring-2 focus:ring-primary/40',
                        isSelected
                          ? 'border-primary bg-primary/10 shadow-xs'
                          : 'border-transparent bg-surface-overlay/40',
                      )}
                    >
                      <CategoryIcon
                        icon={cat.icon}
                        name={cat.name}
                        color={cat.color}
                        kind={cat.kind}
                        size="md"
                      />
                      <span className="text-[11px] font-medium text-text truncate max-w-full mt-1.5 leading-tight">
                        {cat.name}
                      </span>
                    </button>
                  )
                })}
                <button
                  type="button"
                  onClick={() => {
                    lightTap()
                    setIsNewCatModalOpen(true)
                  }}
                  className="flex flex-col items-center justify-center p-2 rounded-xl border border-dashed border-border/80 bg-surface-overlay/20 hover:bg-surface-overlay hover:border-primary/50 text-text-muted hover:text-primary transition-all duration-150 active:scale-95 focus:outline-none focus:ring-2 focus:ring-primary/40"
                >
                  <div className="w-10 h-10 rounded-xl border border-dashed border-border flex items-center justify-center">
                    <Plus size={18} />
                  </div>
                  <span className="text-[11px] font-medium truncate max-w-full mt-1.5 leading-tight">
                    {t('categories.quickNew', 'New')}
                  </span>
                </button>
              </div>
              )}
            </Card>
          )}

          {/* Accounts Selector (Cards / Chips) */}
          <Card className="p-4 sm:p-5 space-y-3">
            <label className="text-xs font-semibold uppercase tracking-wider text-text-muted block">
              {type === 'transfer' ? t('transactions.fromAccount', 'From Account') : t('transaction.account', 'Account')}
            </label>

            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
              {accounts?.map((acc) => {
                const isSelected = accountId === acc.id
                return (
                  <button
                    key={acc.id}
                    type="button"
                    data-testid={`from-account-${acc.id}`}
                    onClick={() => {
                      lightTap()
                      setAccountId(acc.id)
                    }}
                    className={cn(
                      'shrink-0 flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-semibold transition-all',
                      isSelected
                        ? 'border-primary bg-primary/10 text-primary shadow-xs'
                        : 'border-border bg-surface-elevated text-text hover:bg-surface-overlay',
                    )}
                  >
                    <span>{acc.name}</span>
                    <span className="text-[10px] text-text-muted font-normal uppercase">
                      {acc.currency}
                    </span>
                  </button>
                )
              })}
            </div>

            {/* To Account (if Transfer) */}
            {type === 'transfer' && (
              <div className="pt-3 border-t border-border/40 space-y-2">
                <label className="text-xs font-semibold uppercase tracking-wider text-text-muted block">
                  {t('transactions.toAccount', 'To Account')}
                </label>
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
                  {accounts
                    ?.filter((a) => a.id !== accountId)
                    .map((acc) => {
                      const isSelected = toAccountId === acc.id
                      return (
                        <button
                          key={acc.id}
                          type="button"
                          data-testid={`to-account-${acc.id}`}
                          onClick={() => setToAccountId(acc.id)}
                          className={cn(
                            'shrink-0 flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-semibold transition-all',
                            isSelected
                              ? 'border-primary bg-primary/10 text-primary shadow-xs'
                              : 'border-border bg-surface-elevated text-text hover:bg-surface-overlay',
                          )}
                        >
                          <span>{acc.name}</span>
                          <span className="text-[10px] text-text-muted font-normal uppercase">
                            {acc.currency}
                          </span>
                        </button>
                      )
                    })}
                </div>
                {toAccount && activeAccount && toAccount.currency !== activeAccount.currency && (
                  <div className="pt-2">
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
                      className="h-10 text-sm"
                    />
                  </div>
                )}
              </div>
            )}
          </Card>

          {/* Date & Time with Quick Chips */}
          <Card className="p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                {t('transaction.dateTime', 'Date & Time')}
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setOccurredOn(todayStr)}
                  className={cn(
                    'px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors',
                    occurredOn === todayStr
                      ? 'border-primary bg-primary/10 text-primary font-semibold'
                      : 'border-border bg-surface-elevated text-text hover:bg-surface-overlay',
                  )}
                >
                  {t('common.today', 'Today')}
                </button>
                <button
                  type="button"
                  onClick={() => setOccurredOn(yesterdayStr)}
                  className={cn(
                    'px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors',
                    occurredOn === yesterdayStr
                      ? 'border-primary bg-primary/10 text-primary font-semibold'
                      : 'border-border bg-surface-elevated text-text hover:bg-surface-overlay',
                  )}
                >
                  {t('common.yesterday', 'Yesterday')}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Input
                type="date"
                aria-label={t('transaction.date', 'Date')}
                value={occurredOn}
                onChange={(e) => setOccurredOn(e.target.value)}
                className="h-10 text-sm"
                required
              />
              <Input
                type="time"
                aria-label={t('transaction.time', 'Time')}
                value={occurredTime}
                onChange={(e) => setOccurredTime(e.target.value)}
                className="h-10 text-sm"
              />
            </div>
          </Card>

          {/* Payee with Autocomplete Suggestions */}
          <Card className="p-4 sm:p-5 space-y-2.5">
            <Input
              label={type === 'income' ? t('transactions.payer', 'Payer / Source') : t('transaction.payee', 'Payee / Merchant')}
              placeholder="e.g. Swiggy, Amazon, Salary"
              value={payee}
              onFocus={collapseKeypad}
              onChange={(e) => handlePayeeChange(e.target.value)}
              className="h-10 text-sm"
            />
            {payeeSuggestions.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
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
          </Card>

          {/* Note & Tags Collapsible Card */}
          <Card className="p-4 sm:p-5 space-y-3">
            <button
              type="button"
              onClick={() => setIsNoteExpanded(!isNoteExpanded)}
              className="w-full flex items-center justify-between text-xs font-semibold text-text-muted hover:text-text transition-colors"
            >
              <span>{t('transaction.note', 'Note & Tags')}</span>
              {isNoteExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>

            {isNoteExpanded && (
              <div className="space-y-4 pt-2 border-t border-border/40 animate-in fade-in duration-150">
                <Input
                  label={t('common.note', 'Note (Optional)')}
                  placeholder={t('transactions.notePlaceholder', 'Add remarks or details…')}
                  value={note}
                  onFocus={collapseKeypad}
                  onChange={(e) => setNote(e.target.value)}
                />

                {tags && tags.length > 0 && (
                  <div className="space-y-2">
                    <label className="text-xs font-medium text-text-muted uppercase tracking-wider block">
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
                              'text-xs px-2.5 py-1 rounded-full border transition-all',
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
          </Card>
        </div>
      </div>

      {/* Sticky Bottom Save Bar */}
      <div className="fixed bottom-0 inset-x-0 md:sticky md:bottom-0 md:-mx-6 md:px-6 bg-surface/95 backdrop-blur-md border-t border-border/60 p-4 sticky-safe-footer z-30 shadow-lg">
        <div className="max-w-3xl mx-auto flex items-center gap-3">
          <Button
            type="button"
            variant="outline"
            className="flex-1 sm:flex-none sm:w-32"
            onClick={handleCancel}
          >
            {t('common.cancel', 'Cancel')}
          </Button>

          {!isEditing && (
            <Button
              type="button"
              variant="secondary"
              className="hidden sm:inline-flex flex-1"
              onClick={() => handleSave(true)}
            >
              {t('transaction.saveAndAddAnother', 'Save & Add Another')}
            </Button>
          )}

          <Button
            type="button"
            variant="primary"
            data-testid="tx-save"
            className="flex-[2] sm:flex-1"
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
