/**
 * features/import/components/PdfStatementTab.tsx
 *
 * Lazy-loaded on-device PDF bank statement importer:
 * - Zero uploads: parsing runs strictly locally via lazy `pdfjs-dist` worker.
 * - Editable column mapping when multi-column rows are detected.
 * - Inline row editing (date, description, amount, debit/credit) before import.
 * - Password-protected PDFs keep passwords strictly in memory until unlocked.
 */

import React, { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, FileText, Lock, ShieldCheck, Upload } from 'lucide-react'
import type { Account, Transaction } from '@sanchay/shared'
import { transactionRepo, type CreateTransactionParams } from '../../../db/repositories/transactionRepo'
import { fxService } from '../../fx/services/fxService'
import { Badge, Button, Card, Input, Select, toast } from '../../../ui'
import {
  PdfStatementError,
  extractPdfLines,
  extractPdfTableRows,
  flagDuplicateStatementLines,
  parseStatementRowsWithMapping,
  parseStatementTextLines,
  type PdfColumnMapping,
  type PdfTableExtraction,
  type StatementLine,
} from '../services/pdfStatementParser'

export interface PdfStatementTabProps {
  accounts: Account[]
  existingTransactions: Transaction[]
  userId?: string | undefined
  baseCurrency: string
  onImported?: ((count: number) => void) | undefined
}

const EMPTY_MAPPING: PdfColumnMapping = {
  dateCol: '',
  descriptionCol: '',
  amountCol: '',
  debitCol: '',
  creditCol: '',
  directionCol: '',
  balanceCol: '',
}

function formatMinorInput(minor: number): string {
  return (minor / 100).toFixed(2)
}

function parseMinorInput(raw: string): number | null {
  const clean = raw.replace(/[,\s]/g, '')
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null
  const num = Number(clean)
  if (!Number.isFinite(num) || num <= 0) return null
  return Math.round(num * 100)
}

export default function PdfStatementTab({
  accounts,
  existingTransactions,
  userId,
  baseCurrency,
  onImported,
}: PdfStatementTabProps) {
  const { t } = useTranslation()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [rawBuffer, setRawBuffer] = useState<ArrayBuffer | null>(null)
  const [fileName, setFileName] = useState('')
  const [password, setPassword] = useState('')
  const [needsPassword, setNeedsPassword] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [isParsing, setIsParsing] = useState(false)
  const [isSaving, setIsSaving] = useState(false)

  const [tableData, setTableData] = useState<PdfTableExtraction | null>(null)
  const [mapping, setMapping] = useState<PdfColumnMapping>(EMPTY_MAPPING)
  const [lines, setLines] = useState<StatementLine[]>([])
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [targetAccountId, setTargetAccountId] = useState(accounts[0]?.id ?? '')

  const activeAccountId = targetAccountId || accounts[0]?.id || ''

  const duplicateCount = useMemo(
    () => lines.filter((l) => l.possibleDuplicate).length,
    [lines],
  )

  const applyParsedLines = (parsed: StatementLine[]) => {
    const flagged = flagDuplicateStatementLines(parsed, existingTransactions)
    setLines(flagged)
    setSelectedIds(new Set(flagged.filter((l) => !l.possibleDuplicate).map((l) => l.id)))
  }

  const translatePdfError = (err: PdfStatementError): string => {
    switch (err.code) {
      case 'password_required':
        return t('import.pdfPasswordRequired', 'This PDF is password-protected. Enter the password to unlock it locally.')
      case 'invalid_password':
        return t('import.pdfInvalidPassword', 'Incorrect PDF password. Please try again.')
      case 'scanned_or_unreadable':
        return t(
          'import.pdfScannedError',
          'This PDF appears to be scanned or contains no selectable text. Use a text-based PDF or CSV statement instead.',
        )
      case 'corrupt_pdf':
      default:
        return t('import.pdfCorruptError', 'Could not read this PDF file. Check that it is valid.')
    }
  }

  const parseBuffer = async (buffer: ArrayBuffer, pwd?: string) => {
    setIsParsing(true)
    setErrorMsg(null)
    try {
      const textLines = await extractPdfLines(buffer.slice(0), pwd)
      const table = extractPdfTableRows(textLines)
      let parsed: StatementLine[] = []
      if (table) {
        setTableData(table)
        setMapping(table.detectedMapping)
        parsed = parseStatementRowsWithMapping(table.rows, table.detectedMapping)
      } else {
        setTableData(null)
        setMapping(EMPTY_MAPPING)
      }
      if (parsed.length === 0) {
        parsed = parseStatementTextLines(textLines)
      }
      applyParsedLines(parsed)
      setNeedsPassword(false)
      // Always clear password from component memory once unlocked
      setPassword('')
      if (parsed.length === 0) {
        setErrorMsg(
          t(
            'import.pdfNoRows',
            'No transaction rows were recognized in this PDF. Adjust column mapping or try CSV import.',
          ),
        )
      }
    } catch (err) {
      if (err instanceof PdfStatementError) {
        if (err.code === 'password_required' || err.code === 'invalid_password') {
          setNeedsPassword(true)
        }
        setErrorMsg(translatePdfError(err))
      } else {
        setErrorMsg(t('import.pdfReadError', 'Failed to parse PDF statement.'))
      }
    } finally {
      setIsParsing(false)
    }
  }

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const buf = await file.arrayBuffer()
    setRawBuffer(buf)
    setFileName(file.name)
    setPassword('')
    setNeedsPassword(false)
    setLines([])
    setTableData(null)
    setMapping(EMPTY_MAPPING)
    setSelectedIds(new Set())
    await parseBuffer(buf)
  }

  const handleMappingChange = (field: keyof PdfColumnMapping, value: string) => {
    const nextMapping: PdfColumnMapping = { ...mapping, [field]: value }
    setMapping(nextMapping)
    if (!tableData) return
    const parsed = parseStatementRowsWithMapping(tableData.rows, nextMapping)
    applyParsedLines(parsed)
    setErrorMsg(
      parsed.length === 0
        ? t(
            'import.pdfNoRows',
            'No transaction rows were recognized in this PDF. Adjust column mapping or try CSV import.',
          )
        : null,
    )
  }

  const handleRowEdit = (
    id: string,
    patch: Partial<Pick<StatementLine, 'date' | 'description' | 'amountMinor' | 'direction'>>,
  ) => {
    setLines((prev) => prev.map((row) => (row.id === id ? { ...row, ...patch } : row)))
  }

  const toggleRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleAll = () => {
    if (selectedIds.size === lines.length) {
      setSelectedIds(new Set())
    } else {
      setSelectedIds(new Set(lines.map((l) => l.id)))
    }
  }

  const handleImport = async () => {
    if (!userId || !activeAccountId) return
    const chosen = lines.filter((l) => selectedIds.has(l.id))
    if (chosen.length === 0) return

    setIsSaving(true)
    setErrorMsg(null)
    try {
      const accountCurrency =
        accounts.find((a) => a.id === activeAccountId)?.currency || baseCurrency
      const needsFx = accountCurrency.toUpperCase() !== baseCurrency.toUpperCase()

      const batchParams: CreateTransactionParams[] = []
      for (const row of chosen) {
        const cleanAmount = Math.max(1, row.amountMinor)
        let baseAmountMinor = cleanAmount
        let fxRate = '1'
        if (needsFx) {
          const conv = await fxService.convert(cleanAmount, accountCurrency, baseCurrency, row.date)
          if (conv.status === 'unavailable' || conv.baseAmountMinor === null || conv.rate === null) {
            const msg = t(
              'import.pdfFxUnavailable',
              'Exchange rate unavailable for {{from}} → {{to}} on {{date}}. Connect online or update FX rates before importing.',
              { from: accountCurrency, to: baseCurrency, date: row.date },
            )
            setErrorMsg(msg)
            toast.error(msg)
            return
          }
          baseAmountMinor = conv.baseAmountMinor
          fxRate = conv.rate
        }

        batchParams.push({
          userId,
          accountId: activeAccountId,
          toAccountId: null,
          toAmountMinor: null,
          categoryId: null,
          type: row.direction === 'credit' ? 'income' : 'expense',
          amountMinor: cleanAmount,
          baseAmountMinor,
          fxRate,
          occurredOn: row.date,
          payee: row.description.trim() || 'Statement entry',
          note: null,
          paymentMethod: null,
          recurringRuleId: null,
          recurringOccurrenceDate: null,
          personId: null,
          iouDirection: null,
          adjustmentSign: null,
          source: 'import',
        })
      }

      await transactionRepo.createBatch(batchParams)
      toast.success(
        t('import.pdfImportedToast', 'Imported {{count}} transaction(s) from PDF.', {
          count: chosen.length,
        }),
      )
      setLines([])
      setSelectedIds(new Set())
      setTableData(null)
      setRawBuffer(null)
      setFileName('')
      onImported?.(chosen.length)
    } catch {
      toast.error(t('import.pdfImportFailed', 'Could not import selected PDF rows.'))
    } finally {
      setIsSaving(false)
    }
  }

  const columnOptions = useMemo(
    () => [
      { value: '', label: t('common.none', '-- None --') },
      ...(tableData?.headers.map((header, idx) => ({
        value: String(idx),
        label: `${idx + 1}. ${header}`,
      })) ?? []),
    ],
    [tableData, t],
  )

  return (
    <div className="space-y-4">
      <Card className="p-5 sm:p-6 border-dashed border-2 border-border text-center space-y-3">
        <input
          ref={fileInputRef}
          type="file"
          accept="application/pdf,.pdf"
          className="hidden"
          onChange={(e) => void handleFileSelected(e)}
          data-testid="pdf-file-input"
        />
        <Upload size={32} className="mx-auto text-primary" aria-hidden="true" />
        <div className="space-y-1">
          <p className="text-sm font-semibold text-text">
            {fileName || t('import.pdfChooseFile', 'Choose a PDF bank statement')}
          </p>
          <p className="text-xs text-text-muted flex items-center justify-center gap-1.5 flex-wrap">
            <ShieldCheck size={14} className="text-income shrink-0" aria-hidden="true" />
            <span>
              {t(
                'import.pdfLocalOnlyNote',
                'Parsed on your device only — nothing is uploaded and passwords are never saved.',
              )}
            </span>
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          isLoading={isParsing}
          leftIcon={<FileText size={14} />}
          onClick={() => fileInputRef.current?.click()}
          className="min-h-[44px] sm:min-h-[36px]"
        >
          {t('import.pdfPickButton', 'Select PDF')}
        </Button>
      </Card>

      {needsPassword && rawBuffer && (
        <Card className="p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-text">
            <Lock size={14} className="text-primary shrink-0" aria-hidden="true" />
            <span>{t('import.pdfUnlockTitle', 'Unlock password-protected PDF')}</span>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="flex-1 min-w-0">
              <Input
                type="password"
                aria-label={t('import.pdfPasswordLabel', 'PDF password')}
                placeholder={t('import.pdfPasswordPlaceholder', 'Enter PDF password')}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                data-testid="pdf-password-input"
              />
            </div>
            <Button
              type="button"
              variant="primary"
              isLoading={isParsing}
              disabled={!password}
              onClick={() => void parseBuffer(rawBuffer, password)}
              className="min-h-[44px] sm:min-h-[40px] shrink-0"
              data-testid="pdf-unlock-btn"
            >
              {t('import.pdfUnlockBtn', 'Unlock')}
            </Button>
          </div>
        </Card>
      )}

      {errorMsg && (
        <div
          role="alert"
          data-testid="pdf-error"
          className="p-3.5 rounded-xl bg-danger/10 border border-danger/30 text-danger text-xs flex items-start gap-2"
        >
          <AlertTriangle size={16} className="shrink-0 mt-0.5" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Editable Column Mapping */}
      {tableData && (
        <Card className="p-4 space-y-3" data-testid="pdf-column-mapping">
          <div className="space-y-0.5">
            <h3 className="text-xs font-bold text-text">
              {t('import.pdfMappingTitle', 'Column Mapping')}
            </h3>
            <p className="text-xs text-text-muted">
              {t(
                'import.pdfMappingDesc',
                'Match detected PDF columns to Date, Description, and Amount (or separate Debit/Credit columns).',
              )}
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <Select
              label={t('import.pdfColDate', 'Date column')}
              aria-label={t('import.pdfColDate', 'Date column')}
              value={mapping.dateCol}
              onChange={(e) => handleMappingChange('dateCol', e.target.value)}
              options={columnOptions}
            />
            <Select
              label={t('import.pdfColDescription', 'Description column')}
              aria-label={t('import.pdfColDescription', 'Description column')}
              value={mapping.descriptionCol}
              onChange={(e) => handleMappingChange('descriptionCol', e.target.value)}
              options={columnOptions}
            />
            <Select
              label={t('import.pdfColAmount', 'Amount column')}
              aria-label={t('import.pdfColAmount', 'Amount column')}
              value={mapping.amountCol}
              onChange={(e) => handleMappingChange('amountCol', e.target.value)}
              options={columnOptions}
            />
            <Select
              label={t('import.pdfColDebit', 'Debit column')}
              aria-label={t('import.pdfColDebit', 'Debit column')}
              value={mapping.debitCol}
              onChange={(e) => handleMappingChange('debitCol', e.target.value)}
              options={columnOptions}
            />
            <Select
              label={t('import.pdfColCredit', 'Credit column')}
              aria-label={t('import.pdfColCredit', 'Credit column')}
              value={mapping.creditCol}
              onChange={(e) => handleMappingChange('creditCol', e.target.value)}
              options={columnOptions}
            />
            <Select
              label={t('import.pdfColDirection', 'Dr/Cr column')}
              aria-label={t('import.pdfColDirection', 'Dr/Cr column')}
              value={mapping.directionCol}
              onChange={(e) => handleMappingChange('directionCol', e.target.value)}
              options={columnOptions}
            />
          </div>
        </Card>
      )}

      {/* Editable Preview Rows */}
      {lines.length > 0 && (
        <Card className="p-4 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-bold text-text">
                  {t('import.pdfPreviewTitle', 'Review & Edit Rows ({{count}})', {
                    count: lines.length,
                  })}
                </h3>
                {duplicateCount > 0 && (
                  <Badge variant="warning" size="sm">
                    {t('import.pdfDuplicateBadge', '{{count}} possible duplicate(s)', {
                      count: duplicateCount,
                    })}
                  </Badge>
                )}
              </div>
              <p className="text-xs text-text-muted">
                {t('import.pdfEditHint', 'Edit date, description, amount, or Dr/Cr before importing.')}
              </p>
            </div>
            <div className="w-full sm:w-56">
              <Select
                label={t('import.targetAccount', 'Target Account')}
                aria-label={t('import.targetAccount', 'Target Account')}
                value={activeAccountId}
                onChange={(e) => setTargetAccountId(e.target.value)}
                options={accounts.map((a) => ({ value: a.id, label: a.name }))}
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 text-xs">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={toggleAll}
              className="min-h-[44px] sm:min-h-[32px]"
            >
              {selectedIds.size === lines.length
                ? t('common.deselectAll', 'Deselect all')
                : t('common.selectAll', 'Select all')}
            </Button>
            <span className="text-text-muted">
              {t('common.selectedCount', '{{count}} selected', { count: selectedIds.size })}
            </span>
          </div>

          <div className="space-y-2.5">
            {lines.map((row) => (
              <div
                key={row.id}
                data-testid={`pdf-row-${row.id}`}
                className="rounded-xl border border-border bg-surface p-3 space-y-2"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-text cursor-pointer min-h-[36px]">
                    <input
                      type="checkbox"
                      checked={selectedIds.has(row.id)}
                      onChange={() => toggleRow(row.id)}
                      className="w-4 h-4 accent-primary"
                    />
                    <span>{t('import.pdfIncludeRow', 'Import row')}</span>
                  </label>
                  <div className="flex items-center gap-2">
                    {row.possibleDuplicate && (
                      <Badge variant="warning" size="sm">
                        {t('import.pdfDuplicateTag', 'Possible duplicate')}
                      </Badge>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        handleRowEdit(row.id, {
                          direction: row.direction === 'debit' ? 'credit' : 'debit',
                        })
                      }
                      className={`px-2.5 min-h-[36px] rounded-lg border text-xs font-semibold transition-colors ${
                        row.direction === 'credit'
                          ? 'border-income/40 bg-income/10 text-income'
                          : 'border-expense/40 bg-expense/10 text-expense'
                      }`}
                    >
                      {row.direction === 'credit'
                        ? t('import.pdfCredit', 'Cr (Income)')
                        : t('import.pdfDebit', 'Dr (Expense)')}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <div className="sm:col-span-3">
                    <Input
                      type="date"
                      aria-label={t('common.date', 'Date')}
                      value={row.date}
                      onChange={(e) => handleRowEdit(row.id, { date: e.target.value })}
                    />
                  </div>
                  <div className="sm:col-span-6">
                    <Input
                      type="text"
                      aria-label={t('import.pdfRowDescription', 'Description')}
                      value={row.description}
                      onChange={(e) => handleRowEdit(row.id, { description: e.target.value })}
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <Input
                      key={`${row.id}-${row.amountMinor}`}
                      type="text"
                      inputMode="decimal"
                      aria-label={t('common.amount', 'Amount')}
                      defaultValue={formatMinorInput(row.amountMinor)}
                      onBlur={(e) => {
                        const next = parseMinorInput(e.target.value)
                        if (next !== null) {
                          handleRowEdit(row.id, { amountMinor: next })
                        } else {
                          e.target.value = formatMinorInput(row.amountMinor)
                        }
                      }}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-end pt-2 border-t border-border">
            <Button
              type="button"
              variant="primary"
              isLoading={isSaving}
              disabled={selectedIds.size === 0 || !activeAccountId || !userId}
              onClick={() => void handleImport()}
              data-testid="pdf-import-confirm-btn"
              className="min-h-[44px] sm:min-h-[40px]"
            >
              {t('import.pdfConfirmImport', 'Import {{count}} Selected Row(s)', {
                count: selectedIds.size,
              })}
            </Button>
          </div>
        </Card>
      )}
    </div>
  )
}
