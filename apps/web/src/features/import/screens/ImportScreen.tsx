import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../../db/db'
import { useAuthStore } from '../../auth/stores/authStore'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { useSyncStore } from '../../sync/stores/syncStore'
import { Page, PageHeader, Card, CardTitle, Button, toast, confirmDialog } from '../../../ui'
import { Upload, CheckCircle2, RotateCcw, FileText, Database as DbIcon, AlertTriangle, Users } from 'lucide-react'
import { useAllTransactions } from '../../../db/transactionStore'
import { calculatePeopleLedger } from '../../../domain/people'
import {
  parseIouEntriesCsv,
  importIouEntriesBatch,
  undoIouEntriesImportBatch,
  type IouImportSummary,
  type IouParseResult,
  type PersonMappingChoice,
} from '../services/iouEntriesImporter'
import { IouEntriesPreviewPanel } from '../components/IouEntriesPreviewPanel'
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
import { prefetchSqlWasm } from '../services/wasmLoader'
import { useBackupRestore } from '../../settings/hooks/useBackupRestore'
import { DecryptBackupModal } from '../../settings/components/DecryptBackupModal'
import { consumePendingShare } from '../../../lib/shareHandoff'
import { CsvPreviewPanel } from '../components/CsvPreviewPanel'
import { MmbakPreviewPanel } from '../components/MmbakPreviewPanel'

const PdfStatementTab = lazy(() => import('../components/PdfStatementTab'))

export interface ImportScreenProps {
  /** When true, omits outer Page wrapper and PageHeader for embedding in Settings. */
  embedded?: boolean
}

export default function ImportScreen({ embedded = false }: ImportScreenProps = {}) {
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.session?.user)
  const { baseCurrency, locale } = useSettingsStore()
  const syncStatus = useSyncStore((s) => s.status)
  const syncProgress = useSyncStore((s) => s.syncProgress)
  const syncPendingCount = useSyncStore((s) => s.pendingCount)

  const [searchParams] = useSearchParams()
  const [activeTab, setActiveTab] = useState<'csv' | 'mmbak' | 'iou' | 'pdf'>(() => {
    const requested = searchParams.get('importTab') ?? searchParams.get('tab')
    return requested === 'mmbak' || requested === 'iou' || requested === 'csv' || requested === 'pdf'
      ? requested
      : 'csv'
  })

  // IOU Entries CSV states
  const [iouParseResult, setIouParseResult] = useState<IouParseResult | null>(null)
  const [iouMappings, setIouMappings] = useState<Record<string, PersonMappingChoice>>({})
  const [iouCutoffDate, setIouCutoffDate] = useState('')
  const [isImportingIou, setIsImportingIou] = useState(false)
  const [iouSummary, setIouSummary] = useState<IouImportSummary | null>(null)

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

  const {
    isDecryptModalOpen,
    encPassphrase,
    setEncPassphrase,
    encError,
    isDecrypting,
    restoreSummary,
    handleBackupFile,
    submitDecryptAndRestore,
    closeDecryptModal,
  } = useBackupRestore(user?.id)

  // Success / Undo states
  const [currentBatchId, setCurrentBatchId] = useState<string | null>(null)
  const [importedCount, setImportedCount] = useState<number>(0)
  const [isSuccess, setIsSuccess] = useState(false)

  const accounts = useLiveQuery(() => db.accounts.filter((a) => !a.deletedAt).toArray(), [])
  const categories = useLiveQuery(() => db.categories.filter((c) => !c.deletedAt).toArray(), [])
  const people = useLiveQuery(() => db.people.filter((p) => !p.deletedAt).sortBy('name'), [])
  const personEntries = useLiveQuery(() => db.personEntries.filter((e) => !e.deletedAt).toArray(), [])
  const allTransactions = useAllTransactions()
  const personBalances = useMemo(() => {
    const map = new Map<string, number>()
    if (!people || !allTransactions || !personEntries) return map
    const summary = calculatePeopleLedger(people, allTransactions, personEntries)
    for (const item of summary.items) map.set(item.person.id, item.netMinor)
    return map
  }, [people, allTransactions, personEntries])
  const importedTxs = useLiveQuery(
    () => db.transactions.filter((tx) => !tx.deletedAt && tx.source === 'import').toArray(),
    [],
  )
  const savedBatches = useLiveQuery(() => listImportBatches(), [])

  const processImportedFile = async (file: File) => {
    const lowerName = file.name.toLowerCase()
    if (
      lowerName.endsWith('.sanchay.enc') ||
      lowerName.endsWith('.enc') ||
      lowerName.endsWith('.json')
    ) {
      await handleBackupFile(file)
    } else if (lowerName.endsWith('.mmbak') || lowerName.endsWith('.sqlite') || lowerName.endsWith('.db')) {
      setActiveTab('mmbak')
      await handleMmbakUpload(file)
    } else if (activeTab === 'iou') {
      handleIouCsvUpload(file)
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
    e.target.value = ''
  }

  // Handle IOU Entries CSV upload
  const handleIouCsvUpload = (file: File) => {
    const reader = new FileReader()
    reader.onload = (event) => {
      const text = (event.target?.result as string) || ''
      const parsed = parseIouEntriesCsv(text, baseCurrency)
      setIouParseResult(parsed)
      setIouMappings({})
      setIouSummary(null)
    }
    reader.readAsText(file)
  }

  const handleIouImport = async () => {
    if (!user || !iouParseResult || iouParseResult.rows.length === 0) return
    setIsImportingIou(true)
    try {
      const res = await importIouEntriesBatch({
        parseResult: iouParseResult,
        userId: user.id,
        mappings: iouMappings,
        cutoffDate: iouCutoffDate || undefined,
      })
      setIouSummary(res)
      toast.success(
        t('import.iouImportedToast', {
          count: res.createdEntriesCount,
          defaultValue: `Imported ${res.createdEntriesCount} IOU entries`,
        }),
      )
    } finally {
      setIsImportingIou(false)
    }
  }

  const handleIouUndo = async () => {
    if (!iouSummary) return
    await undoIouEntriesImportBatch(iouSummary.batchId, iouSummary.createdPersonIds)
    setIouSummary(null)
    setIouParseResult(null)
    setIouMappings({})
    toast.success(t('import.iouUndoneToast', 'IOU import undone'))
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
      if (summary.createdCount >= 100) {
        toast.info(
          t(
            'sync.syncQueuedNote',
            'Queued {{count}} transactions — uploading in the background. Check the Sync badge for live progress.',
            { count: summary.createdCount },
          ),
        )
      }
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
    if (res.createdCount >= 100) {
      toast.info(
        t(
          'sync.syncQueuedNote',
          'Queued {{count}} transactions — uploading in the background. Check the Sync badge for live progress.',
          { count: res.createdCount },
        ),
      )
    }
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

  const content = (
    <>
      {!embedded && (
        <PageHeader
          title={t('import.title', 'Data Import')}
          subtitle="Import statement data from CSV files or backups from Money Manager (.mmbak / .sqlite)"
        />
      )}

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
            {(syncStatus === 'syncing' || syncPendingCount > 0) && (
              <span
                role="status"
                className="inline-flex items-center gap-1.5 mt-3 px-3 py-1 rounded-full bg-primary/10 text-primary text-xs font-medium"
              >
                {syncStatus === 'syncing' && syncProgress && syncProgress.total > 0
                  ? t('sync.syncingProgress', {
                      synced: syncProgress.synced.toLocaleString(),
                      total: syncProgress.total.toLocaleString(),
                      defaultValue: 'Syncing {{synced}} of {{total}}',
                    })
                  : t('sync.inProgressNote', 'Sync in progress — uploading queued changes in background.')}
              </span>
            )}
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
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
          <div className="flex flex-wrap gap-2 border-b border-border pb-2">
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
            <button
              className={`px-4 py-2 text-sm font-semibold rounded-lg flex items-center gap-2 transition-colors ${
                activeTab === 'iou' ? 'bg-primary text-primary-foreground' : 'text-text-muted hover:text-text bg-surface'
              }`}
              onClick={() => setActiveTab('iou')}
            >
              <Users size={16} />
              {t('import.iouTabLabel', 'IOU Entries (CSV)')}
            </button>
            <button
              className={`px-4 py-2 text-sm font-semibold rounded-lg flex items-center gap-2 transition-colors ${
                activeTab === 'pdf' ? 'bg-primary text-primary-foreground' : 'text-text-muted hover:text-text bg-surface'
              }`}
              onClick={() => setActiveTab('pdf')}
              data-testid="import-tab-pdf"
            >
              <FileText size={16} />
              {t('import.pdfTabLabel', 'PDF Statement')}
            </button>
          </div>

          {activeTab === 'pdf' ? (
            <Suspense
              fallback={
                <Card className="p-6 text-center text-text-muted text-sm">
                  {t('common.loading', 'Loading…')}
                </Card>
              }
            >
              <PdfStatementTab
                accounts={accounts ?? []}
                existingTransactions={allTransactions ?? []}
                userId={user?.id}
                baseCurrency={baseCurrency}
              />
            </Suspense>
          ) : (
            /* Upload Box */
            <Card className="p-8 border-dashed border-2 border-border text-center">
              <input
                type="file"
                accept=".csv,text/csv,.mmbak,.sqlite,.db,.json,application/json,.enc,.sanchay.enc"
                id="fileUploadInput"
                className="hidden"
                onChange={handleGenericFileUpload}
              />
              <label htmlFor="fileUploadInput" className="cursor-pointer block space-y-2">
                <Upload size={36} className="mx-auto text-primary" />
                <div className="font-semibold text-text text-sm">
                  Click to choose a file (
                  {activeTab === 'csv'
                    ? 'CSV Statement'
                    : activeTab === 'mmbak'
                      ? 'Money Manager .mmbak / .sqlite'
                      : t('import.iouTabLabel', 'IOU Entries (CSV)')}
                  )
                </div>
                <p className="text-xs text-text-muted">
                  {activeTab === 'csv'
                    ? 'Supports standard bank, card, and personal finance CSV exports'
                    : activeTab === 'mmbak'
                      ? '100% offline client-side parsing — files never leave your device'
                      : t(
                          'import.iouUploadHint',
                          'Import account-less personal IOU entries (e.g. Khatabook history) with balance verification',
                        )}
                </p>
              </label>
            </Card>
          )}

          {activeTab === 'iou' && (
            <IouEntriesPreviewPanel
              parseResult={iouParseResult}
              existingPeople={people ?? []}
              personBalances={personBalances}
              mappings={iouMappings}
              onMappingsChange={setIouMappings}
              cutoffDate={iouCutoffDate}
              onCutoffDateChange={setIouCutoffDate}
              baseCurrency={baseCurrency}
              locale={locale}
              isImporting={isImportingIou}
              onConfirmImport={() => void handleIouImport()}
              summary={iouSummary}
              onUndoImport={() => void handleIouUndo()}
              onReset={() => {
                setIouParseResult(null)
                setIouSummary(null)
                setIouMappings({})
              }}
            />
          )}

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

          {activeTab === 'mmbak' && mmbakResult && (
            <MmbakPreviewPanel
              mmbakResult={mmbakResult}
              locale={locale}
              onImport={() => void handleMmbakImport()}
            />
          )}

          {activeTab === 'csv' && headers.length > 0 && (
            <CsvPreviewPanel
              headers={headers}
              rows={rows}
              csvMapping={csvMapping}
              onMappingChange={setCsvMapping}
              targetAccountId={targetAccountId}
              onTargetAccountChange={setTargetAccountId}
              accounts={accounts}
              categories={categories}
              csvAccountAnalysis={csvAccountAnalysis}
              csvCategoryAnalysis={csvCategoryAnalysis}
              accountOverrides={accountOverrides}
              onAccountOverridesChange={setAccountOverrides}
              categoryOverrides={categoryOverrides}
              onCategoryOverridesChange={setCategoryOverrides}
              showCategoryMapping={showCategoryMapping}
              onToggleCategoryMapping={() => setShowCategoryMapping((prev) => !prev)}
              csvDuplicateInfo={csvDuplicateInfo}
              skipDuplicates={skipDuplicates}
              onSkipDuplicatesChange={setSkipDuplicates}
              isCleaningDuplicates={isCleaningDuplicates}
              onRemoveExcessDuplicates={() => void handleRemoveExcessDuplicates()}
              isImportingCsv={isImportingCsv}
              importProgress={importProgress}
              onImport={() => void handleCsvImport()}
            />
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

      <DecryptBackupModal
        isOpen={isDecryptModalOpen}
        onClose={closeDecryptModal}
        onSubmit={(e) => void submitDecryptAndRestore(e)}
        passphrase={encPassphrase}
        setPassphrase={setEncPassphrase}
        error={encError}
        isDecrypting={isDecrypting}
      />
    </>
  )

  if (embedded) {
    return <div className="space-y-4">{content}</div>
  }

  return (
    <Page width="default" className="space-y-6">
      {content}
    </Page>
  )
}
