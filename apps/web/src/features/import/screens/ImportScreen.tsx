import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../../db/db'
import { useAuthStore } from '../../auth/stores/authStore'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { formatMoney } from '../../../lib/money'
import { Page, PageHeader, Card, CardTitle, Button, Select, Badge, Modal, Input, toast, confirmDialog } from '../../../ui'
import { Upload, CheckCircle2, RotateCcw, FileText, Database as DbIcon, AlertTriangle, KeyRound } from 'lucide-react'
import { parseMmbak, importMmbakBatch, undoImportBatch, type MmbakParseResult } from '../services/mmbakParser'
import {
  parseCsvText,
  inspectCsvAccounts,
  inspectCsvCategories,
  inspectCsvDuplicates,
  removeExcessCsvDuplicates,
  listImportBatches,
  purgeAllImportedTransactions,
  importCsvBatch,
  type CsvAccountOverride,
  type CsvCategoryOverride,
  type CsvColumnMapping,
  type CsvImportSummary,
} from '../services/csvImporter'
import type { AccountKind } from '@sanchay/shared'
import { prefetchSqlWasm } from '../services/wasmLoader'
import {
  parseEncryptedBackup,
  restoreBackupPayload,
  type BackupRestoreSummary,
} from '../../../lib/backup'
import { consumePendingShare } from '../../../lib/shareHandoff'

export default function ImportScreen() {
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.session?.user)
  const { baseCurrency, locale } = useSettingsStore()

  const [activeTab, setActiveTab] = useState<'csv' | 'mmbak'>('csv')

  // CSV states
  const [headers, setHeaders] = useState<string[]>([])
  const [rows, setRows] = useState<string[][]>([])
  const [csvMapping, setCsvMapping] = useState<CsvColumnMapping>({
    dateCol: '0',
    timeCol: '',
    typeCol: '',
    amountCol: '1',
    currencyCol: '',
    accountCol: '',
    toAccountCol: '',
    categoryCol: '',
    payeeCol: '',
    noteCol: '',
    tagCol: '',
  })
  const [targetAccountId, setTargetAccountId] = useState('')
  const [accountOverrides, setAccountOverrides] = useState<Record<string, CsvAccountOverride>>({})
  const [categoryOverrides, setCategoryOverrides] = useState<Record<string, CsvCategoryOverride>>({})
  const [showCategoryMapping, setShowCategoryMapping] = useState(false)
  const [skipDuplicates, setSkipDuplicates] = useState(true)
  const [importProgress, setImportProgress] = useState<{ done: number; total: number } | null>(null)
  const [isCleaningDuplicates, setIsCleaningDuplicates] = useState(false)
  const [isImportingCsv, setIsImportingCsv] = useState(false)
  const [csvSummary, setCsvSummary] = useState<CsvImportSummary | null>(null)

  // MMBAK states
  const [mmbakResult, setMmbakResult] = useState<MmbakParseResult | null>(null)
  const [isParsingMmbak, setIsParsingMmbak] = useState(false)
  const [mmbakError, setMmbakError] = useState<string | null>(null)

  // Encrypted backup restore states (.sanchay.enc)
  const [encRawText, setEncRawText] = useState<string | null>(null)
  const [encPassphrase, setEncPassphrase] = useState('')
  const [encError, setEncError] = useState<string | null>(null)
  const [isDecrypting, setIsDecrypting] = useState(false)
  const [restoreSummary, setRestoreSummary] = useState<BackupRestoreSummary | null>(null)

  // Success / Undo states
  const [currentBatchId, setCurrentBatchId] = useState<string | null>(null)
  const [importedCount, setImportedCount] = useState<number>(0)
  const [isSuccess, setIsSuccess] = useState(false)

  const accounts = useLiveQuery(() => db.accounts.filter((a) => !a.deletedAt).toArray(), [])
  const categories = useLiveQuery(() => db.categories.filter((c) => !c.deletedAt).toArray(), [])
  const importedTxs = useLiveQuery(
    () => db.transactions.filter((tx) => !tx.deletedAt && tx.source === 'import').toArray(),
    [],
  )
  const savedBatches = useLiveQuery(() => listImportBatches(), [])

  const processImportedFile = async (file: File) => {
    const lowerName = file.name.toLowerCase()
    if (lowerName.endsWith('.sanchay.enc') || lowerName.endsWith('.enc')) {
      const content = await file.text()
      setEncRawText(content)
      setEncPassphrase('')
      setEncError(null)
    } else if (lowerName.endsWith('.mmbak') || lowerName.endsWith('.sqlite') || lowerName.endsWith('.db')) {
      setActiveTab('mmbak')
      await handleMmbakUpload(file)
    } else {
      setActiveTab('csv')
      handleCsvUpload(file)
    }
  }

  const processImportedFileRef = useRef<(file: File) => Promise<void>>(async () => {})
  processImportedFileRef.current = processImportedFile

  useEffect(() => {
    prefetchSqlWasm()
    const shared = consumePendingShare()
    if (shared?.file) {
      void processImportedFileRef.current(shared.file)
    }
  }, [])

  // Handle generic file upload (auto-detect format)
  const handleGenericFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    await processImportedFile(file)
  }

  const handleDecryptAndRestore = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!encRawText) return
    setIsDecrypting(true)
    setEncError(null)
    try {
      const payload = await parseEncryptedBackup(encRawText, encPassphrase)
      const summary = await restoreBackupPayload(payload, user?.id)
      setRestoreSummary(summary)
      setEncRawText(null)
      setEncPassphrase('')
      toast.success(
        t('import.encryptedRestored', {
          count: summary.totalRows,
          defaultValue: `Restored ${summary.totalRows} records from encrypted backup`,
        }),
      )
    } catch (err) {
      setEncError(
        err instanceof Error && err.message.includes('Invalid')
          ? err.message
          : t('import.decryptFailed', 'Incorrect passphrase or corrupted encrypted backup file.'),
      )
    } finally {
      setIsDecrypting(false)
    }
  }

  // Handle CSV file upload
  const handleCsvUpload = (file: File) => {
    const reader = new FileReader()
    reader.onload = (event) => {
      const text = (event.target?.result as string) || ''
      const parsed = parseCsvText(text)
      if (parsed.headers.length > 0) {
        setHeaders(parsed.headers)
        setRows(parsed.rows)
        setCsvMapping(parsed.detectedMapping)
        setAccountOverrides({})
        setCategoryOverrides({})
        setShowCategoryMapping(false)
        setTargetAccountId(parsed.detectedMapping.accountCol !== '' ? '__auto__' : '')
      }
    }
    reader.readAsText(file)
  }

  // Handle Money Manager upload (.mmbak / .sqlite)
  const handleMmbakUpload = async (file: File) => {
    setIsParsingMmbak(true)
    setMmbakError(null)

    try {
      const arrayBuffer = await file.arrayBuffer()
      const result = await parseMmbak(arrayBuffer, { defaultCurrency: baseCurrency })
      setMmbakResult(result)
    } catch (err) {
      setMmbakError(err instanceof Error ? err.message : 'Failed to parse Money Manager backup file')
      setMmbakResult(null)
    } finally {
      setIsParsingMmbak(false)
    }
  }

  const csvAccountAnalysis = useMemo(() => {
    if (rows.length === 0 || csvMapping.accountCol === '') {
      return { accounts: [], hasBlankSourceAccountRows: false }
    }
    return inspectCsvAccounts({
      rows,
      mapping: csvMapping,
      existingAccounts: accounts ?? [],
      baseCurrency,
    })
  }, [rows, csvMapping, accounts, baseCurrency])

  const csvCategoryAnalysis = useMemo(() => {
    if (rows.length === 0 || csvMapping.categoryCol === '') {
      return []
    }
    return inspectCsvCategories({
      rows,
      mapping: csvMapping,
      existingCategories: categories ?? [],
    })
  }, [rows, csvMapping, categories])

  const csvDuplicateInfo = useMemo(() => {
    if (rows.length === 0 || !accounts || !importedTxs || importedTxs.length === 0) {
      return null
    }
    return inspectCsvDuplicates({
      rows,
      mapping: csvMapping,
      existingAccounts: accounts,
      existingTransactions: importedTxs,
      baseCurrency,
      fallbackAccountId: targetAccountId,
      accountOverrides,
    })
  }, [rows, csvMapping, accounts, importedTxs, baseCurrency, targetAccountId, accountOverrides])

  const handleRemoveExcessDuplicates = async () => {
    if (!csvDuplicateInfo || csvDuplicateInfo.excessDuplicateIds.length === 0) return
    setIsCleaningDuplicates(true)
    try {
      const removed = await removeExcessCsvDuplicates(csvDuplicateInfo.excessDuplicateIds)
      toast.success(`Removed ${removed} excess duplicate imported transaction(s).`)
    } finally {
      setIsCleaningDuplicates(false)
    }
  }

  const handlePurgeAllImported = async () => {
    const count = importedTxs?.length ?? 0
    if (count === 0) return
    const confirmed = await confirmDialog({
      title: t('import.purgeTitle', 'Remove Imported Transactions'),
      message: `Remove all ${count} imported transactions so you can re-import cleanly? Your manually entered transactions and accounts will be kept.`,
      confirmLabel: t('common.delete', 'Remove All'),
      variant: 'danger',
    })
    if (!confirmed) return
    setIsCleaningDuplicates(true)
    try {
      const removed = await purgeAllImportedTransactions()
      toast.success(`Cleared ${removed} imported transaction(s).`)
    } finally {
      setIsCleaningDuplicates(false)
    }
  }

  // Execute CSV Import
  const handleCsvImport = async () => {
    const hasAccountColumn = csvMapping.accountCol !== ''
    const hasFallbackAccount = Boolean(targetAccountId && targetAccountId !== '__auto__')
    if (!user || (!hasAccountColumn && !hasFallbackAccount) || rows.length === 0) return

    setIsImportingCsv(true)
    setImportProgress({ done: 0, total: rows.length })
    try {
      const summary = await importCsvBatch({
        rows,
        mapping: csvMapping,
        userId: user.id,
        baseCurrency,
        fallbackAccountId: targetAccountId,
        accountOverrides,
        categoryOverrides,
        skipDuplicates,
        onProgress: (done, total) => setImportProgress({ done, total }),
      })

      setCsvSummary(summary)
      setCurrentBatchId(summary.batchId)
      setImportedCount(summary.createdCount)
      setIsSuccess(true)
    } finally {
      setIsImportingCsv(false)
      setImportProgress(null)
    }
  }

  // Execute Money Manager Import
  const handleMmbakImport = async () => {
    if (!user || !mmbakResult) return

    const res = await importMmbakBatch(mmbakResult, user.id, baseCurrency)
    setCsvSummary(null)
    setCurrentBatchId(res.batchId)
    setImportedCount(res.createdCount)
    setIsSuccess(true)
  }

  // Execute Undo
  const handleUndo = async () => {
    if (!currentBatchId) return
    await undoImportBatch(currentBatchId)
    setIsSuccess(false)
    setCurrentBatchId(null)
    setImportedCount(0)
    setCsvSummary(null)
    setRows([])
    setHeaders([])
    setMmbakResult(null)
  }

  return (
    <Page width="default" className="space-y-6">
      <PageHeader
        title={t('import.title', 'Data Import')}
        subtitle="Import statement data from CSV files or backups from Money Manager (.mmbak / .sqlite)"
      />

      {isSuccess ? (
        <Card className="p-8 text-center space-y-4">
          <div className="w-12 h-12 bg-success/10 text-success rounded-full flex items-center justify-center mx-auto">
            <CheckCircle2 size={28} />
          </div>
          <h2 className="text-xl font-bold text-text">Import Complete!</h2>
          <p className="text-sm text-text-muted">
            Successfully imported <span className="font-bold text-text">{importedCount}</span> transactions into your accounts.
            {csvSummary && csvSummary.skippedDuplicates > 0 && (
              <span className="block text-xs mt-1">
                Skipped {csvSummary.skippedDuplicates} duplicate row(s) already in your ledger.
              </span>
            )}
            {csvSummary && (csvSummary.createdAccounts > 0 || csvSummary.createdCategories > 0 || csvSummary.createdTags > 0) && (
              <span className="block text-xs mt-1">
                Auto-created: {csvSummary.createdAccounts} account(s), {csvSummary.createdCategories} category(ies), {csvSummary.createdTags} tag(s).
              </span>
            )}
          </p>
          <div className="flex justify-center gap-3 pt-2">
            <Button
              variant="outline"
              leftIcon={<RotateCcw size={16} />}
              onClick={handleUndo}
            >
              Undo Import (Delete Imported Batch)
            </Button>
            <Button variant="primary" onClick={() => setIsSuccess(false)}>
              Import Another File
            </Button>
          </div>
        </Card>
      ) : (
        <div className="space-y-6">
          {/* Format Selection Tabs */}
          <div className="flex gap-2 border-b border-border pb-2">
            <button
              className={`px-4 py-2 text-sm font-semibold rounded-lg flex items-center gap-2 transition-colors ${
                activeTab === 'csv' ? 'bg-primary text-primary-foreground' : 'text-text-muted hover:text-text bg-surface'
              }`}
              onClick={() => setActiveTab('csv')}
            >
              <FileText size={16} />
              CSV Spreadsheet
            </button>
            <button
              className={`px-4 py-2 text-sm font-semibold rounded-lg flex items-center gap-2 transition-colors ${
                activeTab === 'mmbak' ? 'bg-primary text-primary-foreground' : 'text-text-muted hover:text-text bg-surface'
              }`}
              onClick={() => setActiveTab('mmbak')}
            >
              <DbIcon size={16} />
              Money Manager (.mmbak / .sqlite)
            </button>
          </div>

          {/* Upload Box */}
          <Card className="p-8 border-dashed border-2 border-border text-center">
            <input
              type="file"
              accept=".csv,text/csv,.mmbak,.sqlite,.db,.enc,.sanchay.enc"
              id="fileUploadInput"
              className="hidden"
              onChange={handleGenericFileUpload}
            />
            <label htmlFor="fileUploadInput" className="cursor-pointer block space-y-2">
              <Upload size={36} className="mx-auto text-primary" />
              <div className="font-semibold text-text text-sm">
                Click to choose a file ({activeTab === 'csv' ? 'CSV Statement' : 'Money Manager .mmbak / .sqlite'})
              </div>
              <p className="text-xs text-text-muted">
                {activeTab === 'csv'
                  ? 'Supports standard bank, card, and personal finance CSV exports'
                  : '100% offline client-side parsing — files never leave your device'}
              </p>
            </label>
          </Card>

          {isParsingMmbak && (
            <Card className="p-6 text-center text-text-muted text-sm">
              Parsing Money Manager backup database...
            </Card>
          )}

          {mmbakError && (
            <div className="p-4 bg-danger/10 border border-danger/30 rounded-lg text-danger text-sm flex items-center gap-2">
              <AlertTriangle size={18} />
              {mmbakError}
            </div>
          )}

          {/* Money Manager Preview */}
          {activeTab === 'mmbak' && mmbakResult && (
            <Card className="p-5 space-y-4">
              <div className="flex items-center justify-between">
                <CardTitle className="text-base">Money Manager Backup Preview</CardTitle>
                <div className="flex gap-2">
                  <Badge variant="neutral">
                    {mmbakResult.layout === 'android' ? 'Android Layout' : mmbakResult.layout === 'ios' ? 'iOS Core Data' : 'Generic SQLite'}
                  </Badge>
                  <Badge variant="primary">{mmbakResult.transactions.length} Transactions</Badge>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 bg-surface-overlay rounded-lg">
                  <span className="text-text-muted block">Accounts Found</span>
                  <span className="text-base font-bold text-text">{mmbakResult.accounts.length}</span>
                </div>
                <div className="p-3 bg-surface-overlay rounded-lg">
                  <span className="text-text-muted block">Categories Found</span>
                  <span className="text-base font-bold text-text">{mmbakResult.categories.length}</span>
                </div>
                <div className="p-3 bg-surface-overlay rounded-lg">
                  <span className="text-text-muted block">Deleted Rows Skipped</span>
                  <span className="text-base font-bold text-text">{mmbakResult.deletedCount}</span>
                </div>
                <div className="p-3 bg-surface-overlay rounded-lg">
                  <span className="text-text-muted block">Skipped Features</span>
                  <span className="text-xs font-semibold text-text truncate">
                    {mmbakResult.skippedFeatures.join(', ')}
                  </span>
                </div>
              </div>

              {/* Transactions Preview Table */}
              <div className="pt-2 border-t border-border">
                <span className="text-xs font-bold text-text-muted uppercase tracking-wider block mb-2">
                  Transaction Preview (First {Math.min(5, mmbakResult.transactions.length)} rows)
                </span>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-surface-overlay text-text-muted text-[10px]">
                      <tr>
                        <th className="p-2 border border-border/50">Date</th>
                        <th className="p-2 border border-border/50">Type</th>
                        <th className="p-2 border border-border/50">Account</th>
                        <th className="p-2 border border-border/50">Category</th>
                        <th className="p-2 border border-border/50">Amount</th>
                        <th className="p-2 border border-border/50">Payee / Note</th>
                      </tr>
                    </thead>
                    <tbody>
                      {mmbakResult.transactions.slice(0, 5).map((t, idx) => (
                        <tr key={idx}>
                          <td className="p-2 border border-border/50 text-text">{t.occurredOn}</td>
                          <td className="p-2 border border-border/50">
                            <span className={`capitalize font-semibold ${t.type === 'income' ? 'text-success' : t.type === 'expense' ? 'text-danger' : 'text-primary'}`}>
                              {t.type}
                            </span>
                          </td>
                          <td className="p-2 border border-border/50 text-text">
                            {t.type === 'transfer' ? `${t.accountName} → ${t.toAccountName}` : t.accountName}
                          </td>
                          <td className="p-2 border border-border/50 text-text">
                            {t.categoryName || 'Uncategorized'}
                          </td>
                          <td className="p-2 border border-border/50 font-mono text-text">
                            {formatMoney(t.amountMinor, t.currency, locale)}
                          </td>
                          <td className="p-2 border border-border/50 text-text truncate max-w-[150px]">
                            {t.payee || t.note || '-'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="flex justify-end pt-3">
                <Button
                  variant="primary"
                  onClick={handleMmbakImport}
                >
                  Import {mmbakResult.transactions.length} Records from Backup
                </Button>
              </div>
            </Card>
          )}

          {/* CSV Column Mapping Form */}
          {activeTab === 'csv' && headers.length > 0 && (
            <Card className="p-5 space-y-5">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <CardTitle className="text-base">Map CSV Columns</CardTitle>
                {csvMapping.accountCol !== '' && csvAccountAnalysis.accounts.length > 0 && (
                  <Badge variant="primary">
                    Multi-Account Mode · {csvAccountAnalysis.accounts.length} accounts detected
                  </Badge>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {csvMapping.accountCol === '' ? (
                  <Select
                    label={t('import.targetAccount', 'Target Account')}
                    value={targetAccountId}
                    onChange={(e) => setTargetAccountId(e.target.value)}
                    options={[
                      { value: '', label: '-- Select Destination Account --' },
                      ...(accounts?.map((a) => ({ value: a.id, label: a.name })) ?? []),
                    ]}
                  />
                ) : csvAccountAnalysis.hasBlankSourceAccountRows ? (
                  <Select
                    label={t('import.fallbackBlankAccount', 'Fallback for Blank Account Rows')}
                    value={targetAccountId}
                    onChange={(e) => setTargetAccountId(e.target.value)}
                    options={[
                      { value: '__auto__', label: '-- Skip rows with blank Account --' },
                      ...(accounts?.map((a) => ({ value: a.id, label: a.name })) ?? []),
                    ]}
                  />
                ) : null}
                <Select
                  label="Date Column"
                  value={csvMapping.dateCol}
                  onChange={(e) => setCsvMapping({ ...csvMapping, dateCol: e.target.value })}
                  options={headers.map((h, i) => ({ value: i.toString(), label: `${h} (Col ${i + 1})` }))}
                />
                <Select
                  label="Amount Column"
                  value={csvMapping.amountCol}
                  onChange={(e) => setCsvMapping({ ...csvMapping, amountCol: e.target.value })}
                  options={headers.map((h, i) => ({ value: i.toString(), label: `${h} (Col ${i + 1})` }))}
                />
                <Select
                  label="Time Column (Optional)"
                  value={csvMapping.timeCol}
                  onChange={(e) => setCsvMapping({ ...csvMapping, timeCol: e.target.value })}
                  options={[
                    { value: '', label: '-- None --' },
                    ...headers.map((h, i) => ({ value: i.toString(), label: `${h} (Col ${i + 1})` })),
                  ]}
                />
                <Select
                  label="Type Column (Optional)"
                  value={csvMapping.typeCol}
                  onChange={(e) => setCsvMapping({ ...csvMapping, typeCol: e.target.value })}
                  options={[
                    { value: '', label: '-- Default (Expense) --' },
                    ...headers.map((h, i) => ({ value: i.toString(), label: `${h} (Col ${i + 1})` })),
                  ]}
                />
                <Select
                  label="Currency Column (Optional)"
                  value={csvMapping.currencyCol}
                  onChange={(e) => setCsvMapping({ ...csvMapping, currencyCol: e.target.value })}
                  options={[
                    { value: '', label: '-- Account / Base Currency --' },
                    ...headers.map((h, i) => ({ value: i.toString(), label: `${h} (Col ${i + 1})` })),
                  ]}
                />
                <Select
                  label="Account Column (Optional)"
                  value={csvMapping.accountCol}
                  onChange={(e) => setCsvMapping({ ...csvMapping, accountCol: e.target.value })}
                  options={[
                    { value: '', label: '-- Use Target Account --' },
                    ...headers.map((h, i) => ({ value: i.toString(), label: `${h} (Col ${i + 1})` })),
                  ]}
                />
                <Select
                  label="To Account Column (Optional)"
                  value={csvMapping.toAccountCol}
                  onChange={(e) => setCsvMapping({ ...csvMapping, toAccountCol: e.target.value })}
                  options={[
                    { value: '', label: '-- None --' },
                    ...headers.map((h, i) => ({ value: i.toString(), label: `${h} (Col ${i + 1})` })),
                  ]}
                />
                <Select
                  label="Category Column (Optional)"
                  value={csvMapping.categoryCol}
                  onChange={(e) => setCsvMapping({ ...csvMapping, categoryCol: e.target.value })}
                  options={[
                    { value: '', label: '-- Uncategorized --' },
                    ...headers.map((h, i) => ({ value: i.toString(), label: `${h} (Col ${i + 1})` })),
                  ]}
                />
                <Select
                  label="Payee Column (Optional)"
                  value={csvMapping.payeeCol}
                  onChange={(e) => setCsvMapping({ ...csvMapping, payeeCol: e.target.value })}
                  options={[
                    { value: '', label: '-- None --' },
                    ...headers.map((h, i) => ({ value: i.toString(), label: `${h} (Col ${i + 1})` })),
                  ]}
                />
                <Select
                  label="Note Column (Optional)"
                  value={csvMapping.noteCol}
                  onChange={(e) => setCsvMapping({ ...csvMapping, noteCol: e.target.value })}
                  options={[
                    { value: '', label: '-- None --' },
                    ...headers.map((h, i) => ({ value: i.toString(), label: `${h} (Col ${i + 1})` })),
                  ]}
                />
                <Select
                  label="Tag Column (Optional)"
                  value={csvMapping.tagCol}
                  onChange={(e) => setCsvMapping({ ...csvMapping, tagCol: e.target.value })}
                  options={[
                    { value: '', label: '-- None --' },
                    ...headers.map((h, i) => ({ value: i.toString(), label: `${h} (Col ${i + 1})` })),
                  ]}
                />
              </div>

              {/* Multi-Account Mapping Section (when CSV has an Account column) */}
              {csvMapping.accountCol !== '' && csvAccountAnalysis.accounts.length > 0 && (
                <div className="pt-4 border-t border-border space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div>
                      <span className="text-xs font-bold text-text uppercase tracking-wider block">
                        Account Mapping ({csvAccountAnalysis.accounts.length} CSV accounts)
                      </span>
                      <span className="text-[11px] text-text-muted">
                        Each transaction routes to its matched account, or auto-creates a new account with the selected type.
                      </span>
                    </div>
                  </div>

                  <div className="divide-y divide-border/60 border border-border rounded-xl overflow-hidden bg-surface">
                    {csvAccountAnalysis.accounts.map((item) => {
                      const override = accountOverrides[item.normKey]
                      const effectiveTarget =
                        override?.targetAccountId ?? (item.matchedAccountId || '__create__')
                      const effectiveKind: AccountKind =
                        override?.createKind ?? item.suggestedKind

                      return (
                        <div
                          key={item.normKey}
                          className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-xs font-semibold text-text truncate">
                                {item.name}
                              </span>
                              <Badge variant="neutral" size="sm" className="text-[10px] font-mono">
                                {item.currency}
                              </Badge>
                              <span className="text-[11px] text-text-muted">
                                {item.rowCount} {item.rowCount === 1 ? 'row' : 'rows'}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap shrink-0">
                            <Select
                              aria-label={`Map account ${item.name}`}
                              value={effectiveTarget}
                              onChange={(e) => {
                                const nextTarget = e.target.value
                                setAccountOverrides((prev) => ({
                                  ...prev,
                                  [item.normKey]: {
                                    targetAccountId: nextTarget,
                                    createKind: effectiveKind,
                                  },
                                }))
                              }}
                              options={[
                                { value: '__create__', label: `+ Auto-create "${item.name}"` },
                                ...(accounts?.map((a) => ({
                                  value: a.id,
                                  label: `Map to: ${a.name}`,
                                })) ?? []),
                              ]}
                              className="w-48 sm:w-52"
                            />

                            {effectiveTarget === '__create__' && (
                              <Select
                                aria-label={`Account type for ${item.name}`}
                                value={effectiveKind}
                                onChange={(e) => {
                                  const nextKind = e.target.value as AccountKind
                                  setAccountOverrides((prev) => ({
                                    ...prev,
                                    [item.normKey]: {
                                      targetAccountId: '__create__',
                                      createKind: nextKind,
                                    },
                                  }))
                                }}
                                options={[
                                  { value: 'bank', label: 'Bank' },
                                  { value: 'credit_card', label: 'Credit Card' },
                                  { value: 'cash', label: 'Cash' },
                                  { value: 'wallet', label: 'Digital Wallet' },
                                  { value: 'pay_later', label: 'PayLater' },
                                  { value: 'savings', label: 'Savings' },
                                  { value: 'investment', label: 'Investment' },
                                  { value: 'loan', label: 'Loan' },
                                ]}
                                className="w-36"
                              />
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* Category Auto-Creation & Mapping Section */}
              {csvMapping.categoryCol !== '' && csvCategoryAnalysis.length > 0 && (() => {
                const autoCreateCount = csvCategoryAnalysis.filter((c) => {
                  const override = categoryOverrides[c.normKey]
                  return (override?.targetCategoryId ?? (c.matchedCategoryId || '__create__')) === '__create__'
                }).length
                const matchedCount = csvCategoryAnalysis.length - autoCreateCount
                return (
                  <div className="pt-4 border-t border-border space-y-2.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div>
                        <span className="text-xs font-bold text-text uppercase tracking-wider block">
                          Category Mapping ({csvCategoryAnalysis.length} CSV categories)
                        </span>
                        <span className="text-[11px] text-text-muted">
                          {matchedCount} matched existing · {autoCreateCount} will be auto-created on import
                        </span>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setShowCategoryMapping((prev) => !prev)}
                        className="text-xs h-8"
                      >
                        {showCategoryMapping ? 'Hide Categories' : `Review / Map (${csvCategoryAnalysis.length})`}
                      </Button>
                    </div>

                    {showCategoryMapping && (
                      <div className="max-h-72 overflow-y-auto divide-y divide-border/60 border border-border rounded-xl bg-surface">
                        {csvCategoryAnalysis.map((cat) => {
                          const override = categoryOverrides[cat.normKey]
                          const effectiveTarget =
                            override?.targetCategoryId ?? (cat.matchedCategoryId || '__create__')
                          const sameKindCategories =
                            categories?.filter((c) => c.kind === cat.kind) ?? []

                          return (
                            <div
                              key={cat.normKey}
                              className="p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="text-xs font-semibold text-text truncate">
                                  {cat.name}
                                </span>
                                <Badge variant="neutral" size="sm" className="text-[10px] capitalize">
                                  {cat.kind}
                                </Badge>
                                <span className="text-[11px] text-text-muted">
                                  {cat.rowCount} {cat.rowCount === 1 ? 'row' : 'rows'}
                                </span>
                              </div>

                              <Select
                                aria-label={`Map category ${cat.name} (${cat.kind})`}
                                value={effectiveTarget}
                                onChange={(e) => {
                                  const nextTarget = e.target.value
                                  setCategoryOverrides((prev) => ({
                                    ...prev,
                                    [cat.normKey]: { targetCategoryId: nextTarget },
                                  }))
                                }}
                                options={[
                                  { value: '__create__', label: `+ Auto-create "${cat.name}"` },
                                  ...sameKindCategories.map((existing) => ({
                                    value: existing.id,
                                    label: `Map to: ${existing.name}`,
                                  })),
                                ]}
                                className="w-52 shrink-0"
                              />
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )
              })()}

              {/* Preview table (first 5 rows) */}
              <div className="pt-4 border-t border-border">
                <span className="text-xs font-bold text-text-muted uppercase tracking-wider block mb-2">
                  Preview (First {Math.min(5, rows.length)} of {rows.length} rows)
                </span>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-surface-overlay text-text-muted text-[10px]">
                      <tr>
                        {headers.map((h, idx) => (
                          <th key={idx} className="p-2 border border-border/50">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.slice(0, 5).map((r, rIdx) => (
                        <tr key={rIdx}>
                          {r.map((c, cIdx) => (
                            <td key={cIdx} className="p-2 border border-border/50 text-text">{c}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Duplicate Detection Banner (when matching imported rows already exist in IndexedDB) */}
              {csvDuplicateInfo && (csvDuplicateInfo.excessDuplicateIds.length > 0 || csvDuplicateInfo.alreadyPresentRows > 0) && (
                <div className="p-3.5 rounded-xl border border-amber-500/40 bg-amber-500/10 space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="text-xs space-y-0.5">
                      <span className="font-bold text-text block">
                        {csvDuplicateInfo.excessDuplicateIds.length > 0
                          ? `Detected ${csvDuplicateInfo.excessDuplicateIds.length} excess duplicate imported transaction(s)`
                          : `${csvDuplicateInfo.alreadyPresentRows} of ${csvDuplicateInfo.totalCsvValidRows} rows from this CSV are already imported`}
                      </span>
                      <span className="text-text-muted block">
                        {csvDuplicateInfo.excessDuplicateIds.length > 0
                          ? `Removing excess copies preserves every genuine entry in this CSV (including repeated transfers/purchases) and keeps manual entries intact.`
                          : `${csvDuplicateInfo.newMissingRows} missing row(s) will be added when "Skip already-imported rows" is enabled.`}
                      </span>
                    </div>
                    {csvDuplicateInfo.excessDuplicateIds.length > 0 && (
                      <Button
                        type="button"
                        variant="danger"
                        size="sm"
                        isLoading={isCleaningDuplicates}
                        onClick={() => void handleRemoveExcessDuplicates()}
                        className="shrink-0"
                      >
                        Remove {csvDuplicateInfo.excessDuplicateIds.length} Excess Duplicates
                      </Button>
                    )}
                  </div>
                </div>
              )}

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3">
                <label className="inline-flex items-center gap-2 text-xs text-text cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={skipDuplicates}
                    onChange={(e) => setSkipDuplicates(e.target.checked)}
                    className="w-4 h-4 rounded border-border text-primary focus:ring-primary"
                  />
                  <span>
                    Skip already-imported rows
                    {csvDuplicateInfo && csvDuplicateInfo.alreadyPresentRows > 0
                      ? ` (${csvDuplicateInfo.alreadyPresentRows} duplicate / ${csvDuplicateInfo.newMissingRows} new)`
                      : ''}
                  </span>
                </label>

                <Button
                  variant="primary"
                  isLoading={isImportingCsv}
                  disabled={
                    (!csvMapping.accountCol && (!targetAccountId || targetAccountId === '__auto__')) ||
                    rows.length === 0 ||
                    Boolean(skipDuplicates && csvDuplicateInfo && csvDuplicateInfo.newMissingRows === 0)
                  }
                  onClick={() => void handleCsvImport()}
                >
                  {importProgress
                    ? `Importing ${importProgress.done} / ${importProgress.total}...`
                    : `Import ${skipDuplicates && csvDuplicateInfo ? csvDuplicateInfo.newMissingRows : rows.length} Records`}
                </Button>
              </div>
            </Card>
          )}

          {/* Import Cleanup & Batch History */}
          {((importedTxs?.length ?? 0) > 0 || (savedBatches?.length ?? 0) > 0) && (
            <Card className="p-5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-sm">Import History & Duplicate Cleanup</CardTitle>
                  <p className="text-xs text-text-muted mt-0.5">
                    {importedTxs?.length ?? 0} imported transaction(s) currently stored locally. Upload your CSV above to auto-remove excess duplicates, undo a batch, or clear all imported data.
                  </p>
                </div>
                {(importedTxs?.length ?? 0) > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    isLoading={isCleaningDuplicates}
                    onClick={() => void handlePurgeAllImported()}
                    className="text-danger border-danger/30 hover:bg-danger/10 shrink-0"
                  >
                    Clear All Imported ({importedTxs?.length ?? 0})
                  </Button>
                )}
              </div>

              {savedBatches && savedBatches.length > 0 && (
                <div className="divide-y divide-border/60 border border-border rounded-xl overflow-hidden bg-surface">
                  {savedBatches.map((batch) => (
                    <div key={batch.batchId} className="p-2.5 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <span className="font-semibold text-text uppercase mr-2">{batch.source}</span>
                        <span className="text-text">{batch.count} transactions</span>
                        {batch.createdAt && (
                          <span className="text-text-muted ml-2 hidden sm:inline">
                            {new Date(batch.createdAt).toLocaleString()}
                          </span>
                        )}
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        isLoading={isCleaningDuplicates}
                        onClick={async () => {
                          setIsCleaningDuplicates(true)
                          try {
                            const removed = await undoImportBatch(batch.batchId)
                            toast.success(`Undid import batch (${removed} transactions removed).`)
                          } finally {
                            setIsCleaningDuplicates(false)
                          }
                        }}
                      >
                        Undo Batch
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}
        </div>
      )}

      {restoreSummary && (
        <Card className="p-5 bg-primary/5 border border-primary/20 space-y-2">
          <div className="flex items-center gap-2 text-primary font-bold text-sm">
            <CheckCircle2 size={18} />
            <span>{t('import.encryptedRestoreComplete', 'Encrypted Backup Restored')}</span>
          </div>
          <p className="text-xs text-text-muted">
            {restoreSummary.transactions} transactions, {restoreSummary.accounts} accounts,{' '}
            {restoreSummary.categories} categories, {restoreSummary.budgets} budgets restored locally.
          </p>
        </Card>
      )}

      <Modal
        isOpen={Boolean(encRawText)}
        onClose={() => {
          setEncRawText(null)
          setEncPassphrase('')
          setEncError(null)
        }}
        title={t('import.decryptBackupTitle', 'Decrypt Backup (.sanchay.enc)')}
      >
        <form onSubmit={handleDecryptAndRestore} className="space-y-4">
          <div className="flex items-center gap-2 text-xs text-text-muted">
            <KeyRound size={15} className="text-primary shrink-0" />
            <span>
              {t('import.decryptBackupDesc', 'Enter the passphrase used when creating this encrypted backup.')}
            </span>
          </div>

          {encError && (
            <div className="p-3 bg-danger/10 border border-danger/20 rounded-xl text-xs text-danger font-medium">
              {encError}
            </div>
          )}

          <Input
            type="password"
            label={t('settings.backupPassphrase', 'Backup Passphrase')}
            value={encPassphrase}
            onChange={(e) => setEncPassphrase(e.target.value)}
            required
          />

          <div className="flex justify-end gap-3 pt-3 border-t border-border">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setEncRawText(null)
                setEncPassphrase('')
                setEncError(null)
              }}
            >
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button type="submit" variant="primary" isLoading={isDecrypting}>
              {t('import.decryptAndRestore', 'Decrypt & Restore')}
            </Button>
          </div>
        </form>
      </Modal>
    </Page>
  )
}
