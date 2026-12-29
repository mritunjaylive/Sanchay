import React, { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  FileSpreadsheet,
  FileText,
  FileCode2,
  KeyRound,
  Download,
  Upload,
  CheckCircle2,
  Table,
} from 'lucide-react'
import { db } from '../../../db/db'
import { useAllTransactions } from '../../../db/transactionStore'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { todayLocal } from '../../../domain/dates'
import { formatMoney } from '../../../lib/money'
import { collectFullBackupPayload, createEncryptedBackup } from '../../../lib/backup'
import { recordLocalBackupTimestamp } from '../../settings/lib/backupReminder'
import {
  Page,
  PageHeader,
  Card,
  Button,
  Input,
  Select,
  Modal,
  toast,
} from '../../../ui'
import {
  buildExportDataset,
  generateCsvBytes,
  generateXlsxBytes,
  generatePdfBytes,
  triggerDownload,
} from '../services/exportService'

type PresetRange = 'all' | 'thisMonth' | 'last30' | 'thisYear' | 'custom'

export interface ExportScreenProps {
  /** When true, omits outer Page wrapper and PageHeader for embedding in Settings. */
  embedded?: boolean
}

export default function ExportScreen({ embedded = false }: ExportScreenProps = {}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { baseCurrency, locale } = useSettingsStore()

  const todayStr = useMemo(() => todayLocal(), [])
  const [rangePreset, setRangePreset] = useState<PresetRange>('all')
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')
  const [accountFilter, setAccountFilter] = useState('all')
  const [typeFilter, setTypeFilter] = useState<'all' | 'income' | 'expense' | 'transfer'>('all')

  const [isExportingFormat, setIsExportingFormat] = useState<string | null>(null)
  const [isEncModalOpen, setIsEncModalOpen] = useState(false)
  const [encPassphrase, setEncPassphrase] = useState('')
  const [encConfirmPassphrase, setEncConfirmPassphrase] = useState('')
  const [encError, setEncError] = useState<string | null>(null)

  const transactions = useAllTransactions()
  const accounts = useLiveQuery(
    () => db.accounts.filter((a) => !a.deletedAt).sortBy('sortOrder'),
    [],
  )
  const categories = useLiveQuery(
    () => db.categories.filter((c) => !c.deletedAt).sortBy('sortOrder'),
    [],
  )

  const { dateFrom, dateTo, rangeLabel } = useMemo(() => {
    if (rangePreset === 'thisMonth') {
      const ym = todayStr.slice(0, 7)
      return { dateFrom: `${ym}-01`, dateTo: `${ym}-31`, rangeLabel: ym }
    }
    if (rangePreset === 'last30') {
      const d = new Date(todayStr)
      d.setDate(d.getDate() - 29)
      const from = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      return { dateFrom: from, dateTo: todayStr, rangeLabel: `${from} to ${todayStr}` }
    }
    if (rangePreset === 'thisYear') {
      const yr = todayStr.slice(0, 4)
      return { dateFrom: `${yr}-01-01`, dateTo: `${yr}-12-31`, rangeLabel: yr }
    }
    if (rangePreset === 'custom') {
      return {
        dateFrom: customFrom,
        dateTo: customTo,
        rangeLabel:
          customFrom || customTo
            ? `${customFrom || 'Start'} to ${customTo || 'Today'}`
            : 'All Dates',
      }
    }
    return { dateFrom: '', dateTo: '', rangeLabel: 'All Recorded Dates' }
  }, [rangePreset, customFrom, customTo, todayStr])

  const dataset = useMemo(() => {
    return buildExportDataset(transactions ?? [], accounts ?? [], categories ?? [], {
      dateFrom,
      dateTo,
      accountId: accountFilter,
      type: typeFilter,
      baseCurrency,
      locale,
    })
  }, [transactions, accounts, categories, dateFrom, dateTo, accountFilter, typeFilter, baseCurrency, locale])

  const handleExportFormat = async (fmt: 'csv' | 'tsv' | 'xlsx' | 'pdf' | 'json') => {
    setIsExportingFormat(fmt)
    try {
      const prefix = `sanchay-transactions-${todayStr}`
      if (fmt === 'csv') {
        const bytes = generateCsvBytes(dataset, ',')
        await triggerDownload(bytes, `${prefix}.csv`, 'text/csv;charset=utf-8')
        toast.success(t('export.exportedCsv', 'Exported CSV file'))
      } else if (fmt === 'tsv') {
        const bytes = generateCsvBytes(dataset, '\t')
        await triggerDownload(bytes, `${prefix}.tsv`, 'text/tab-separated-values;charset=utf-8')
        toast.success(t('export.exportedTsv', 'Exported TSV file'))
      } else if (fmt === 'xlsx') {
        const bytes = generateXlsxBytes(dataset)
        await triggerDownload(
          bytes,
          `${prefix}.xlsx`,
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )
        toast.success(t('export.exportedXlsx', 'Exported Excel workbook (.xlsx)'))
      } else if (fmt === 'pdf') {
        const bytes = generatePdfBytes(dataset, {
          title: 'Sanchay Financial Statement',
          rangeLabel,
        })
        await triggerDownload(bytes, `${prefix}.pdf`, 'application/pdf')
        toast.success(t('export.exportedPdf', 'Exported PDF statement'))
      } else if (fmt === 'json') {
        const payload = await collectFullBackupPayload()
        await triggerDownload(
          JSON.stringify(payload, null, 2),
          `sanchay-backup-${todayStr}.json`,
          'application/json',
        )
        await recordLocalBackupTimestamp()
        toast.success(t('export.exportedJson', 'Exported full JSON backup'))
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : t('export.exportFailed', 'Export failed. Please try again.'))
    } finally {
      setIsExportingFormat(null)
    }
  }

  const handleEncryptedExport = async (e: React.FormEvent) => {
    e.preventDefault()
    setEncError(null)
    if (encPassphrase.length < 8) {
      setEncError(t('settings.encPassphraseMin', 'Passphrase must be at least 8 characters.'))
      return
    }
    if (encPassphrase !== encConfirmPassphrase) {
      setEncError(t('settings.encPassphraseMismatch', 'Passphrases do not match.'))
      return
    }

    setIsExportingFormat('enc')
    try {
      const encryptedText = await createEncryptedBackup(encPassphrase)
      await triggerDownload(
        encryptedText,
        `sanchay-backup-${todayStr}.sanchay.enc`,
        'application/octet-stream',
      )
      await recordLocalBackupTimestamp()
      setIsEncModalOpen(false)
      setEncPassphrase('')
      setEncConfirmPassphrase('')
      toast.success(t('export.exportedEnc', 'Exported encrypted backup (.sanchay.enc)'))
    } catch (err: unknown) {
      setEncError(err instanceof Error ? err.message : t('export.exportFailed', 'Export failed. Please try again.'))
    } finally {
      setIsExportingFormat(null)
    }
  }

  const content = (
    <>
      {embedded ? (
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <p className="text-xs text-text-muted min-w-0 flex-1">
            {t(
              'export.subtitle',
              'Download transactions, account balances, and encrypted backups offline in CSV, Excel, PDF, or JSON',
            )}
          </p>
          <Button
            variant="outline"
            size="sm"
            leftIcon={<Upload size={14} />}
            onClick={() => navigate('/settings?tab=data&panel=import')}
            className="min-h-[44px] sm:min-h-[36px] shrink-0 whitespace-nowrap"
          >
            {t('export.goToImport', 'Import Data')}
          </Button>
        </div>
      ) : (
        <PageHeader
          title={t('export.title', 'Export Data')}
          subtitle={t(
            'export.subtitle',
            'Download transactions, account balances, and encrypted backups offline in CSV, Excel, PDF, or JSON',
          )}
          actions={
            <Button
              variant="outline"
              size="sm"
              leftIcon={<Upload size={14} />}
              onClick={() => navigate('/settings?tab=data&panel=import')}
            >
              {t('export.goToImport', 'Import Data')}
            </Button>
          }
        />
      )}

      {/* Filter Criteria */}
      <Card className="p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-text-muted">
            {t('export.filterSection', 'Filter Export Scope')}
          </span>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary">
            <CheckCircle2 size={14} />
            <span>
              {dataset.rows.length} {t('transactions.records', 'records')}
            </span>
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Select
            label={t('export.dateRange', 'Date Range')}
            value={rangePreset}
            onChange={(e) => setRangePreset(e.target.value as PresetRange)}
            options={[
              { value: 'all', label: t('transactions.allDates', 'All Dates') },
              { value: 'thisMonth', label: t('reports.thisMonth', 'This Month') },
              { value: 'last30', label: t('reports.last30Days', 'Last 30d') },
              { value: 'thisYear', label: t('export.thisYear', 'This Year') },
              { value: 'custom', label: t('reports.customRange', 'Custom Range') },
            ]}
          />

          <Select
            label={t('transaction.type', 'Transaction Type')}
            value={typeFilter}
            onChange={(e) =>
              setTypeFilter(e.target.value as 'all' | 'income' | 'expense' | 'transfer')
            }
            options={[
              { value: 'all', label: t('common.all', 'All Types') },
              { value: 'expense', label: t('transaction.expense', 'Expense') },
              { value: 'income', label: t('transaction.income', 'Income') },
              { value: 'transfer', label: t('transaction.transfer', 'Transfer') },
            ]}
          />

          <Select
            label={t('transaction.account', 'Account')}
            value={accountFilter}
            onChange={(e) => setAccountFilter(e.target.value)}
            options={[
              { value: 'all', label: t('accounts.allAccounts', 'All Accounts') },
              ...(accounts ?? []).map((a) => ({ value: a.id, label: a.name })),
            ]}
          />
        </div>

        {rangePreset === 'custom' && (
          <div className="grid grid-cols-2 gap-3 pt-1">
            <Input
              type="date"
              label={t('transactions.fromDate', 'From Date')}
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
            />
            <Input
              type="date"
              label={t('transactions.toDate', 'To Date')}
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
            />
          </div>
        )}

        {/* Live Filtered Totals Strip */}
        <div className="grid grid-cols-3 divide-x divide-border/60 rounded-xl border border-border bg-surface text-center">
          <div className="px-1.5 py-2 min-w-0">
            <span className="text-xs text-text-muted block truncate">
              {t('reports.income', 'Income')}
            </span>
            <span className="text-sm sm:text-base font-bold text-income tabular-nums break-words block mt-0.5">
              {formatMoney(dataset.totalIncomeBaseMinor, baseCurrency, locale)}
            </span>
          </div>
          <div className="px-1.5 py-2 min-w-0">
            <span className="text-xs text-text-muted block truncate">
              {t('reports.expenses', 'Expenses')}
            </span>
            <span className="text-sm sm:text-base font-bold text-expense tabular-nums break-words block mt-0.5">
              {formatMoney(dataset.totalExpenseBaseMinor, baseCurrency, locale)}
            </span>
          </div>
          <div className="px-1.5 py-2 min-w-0">
            <span className="text-xs text-text-muted block truncate">
              {t('accounts.totalShort', 'Net')}
            </span>
            <span className="text-sm sm:text-base font-bold text-text tabular-nums break-words block mt-0.5">
              {formatMoney(dataset.netBaseMinor, baseCurrency, locale)}
            </span>
          </div>
        </div>
      </Card>

      {/* Ledger Formats Grid (CSV, Excel XLSX, PDF Statement, TSV) */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        <Card className="p-4 sm:p-5 flex flex-col justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/12 text-emerald-500 flex items-center justify-center shrink-0">
              <FileSpreadsheet size={20} />
            </div>
            <div>
              <h3 className="text-sm font-bold text-text">
                {t('export.xlsxTitle', 'Excel Workbook (.xlsx)')}
              </h3>
              <p className="text-xs text-text-muted mt-0.5 leading-relaxed">
                {t(
                  'export.xlsxDesc',
                  'Multi-sheet spreadsheet with typed numeric columns, Transactions sheet, and Account Balances summary.',
                )}
              </p>
            </div>
          </div>
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Download size={15} />}
            isLoading={isExportingFormat === 'xlsx'}
            onClick={() => void handleExportFormat('xlsx')}
          >
            {t('export.downloadXlsx', 'Export Excel (.xlsx)')}
          </Button>
        </Card>

        <Card className="p-4 sm:p-5 flex flex-col justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-rose-500/12 text-rose-500 flex items-center justify-center shrink-0">
              <FileText size={20} />
            </div>
            <div>
              <h3 className="text-sm font-bold text-text">
                {t('export.pdfTitle', 'PDF Statement (.pdf)')}
              </h3>
              <p className="text-xs text-text-muted mt-0.5 leading-relaxed">
                {t(
                  'export.pdfDesc',
                  'Clean A4 statement with income/expense totals and paginated transaction ledger ready for sharing or printing.',
                )}
              </p>
            </div>
          </div>
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Download size={15} />}
            isLoading={isExportingFormat === 'pdf'}
            onClick={() => void handleExportFormat('pdf')}
          >
            {t('export.downloadPdf', 'Export PDF (.pdf)')}
          </Button>
        </Card>

        <Card className="p-4 sm:p-5 flex flex-col justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-500/12 text-blue-500 flex items-center justify-center shrink-0">
              <Table size={20} />
            </div>
            <div>
              <h3 className="text-sm font-bold text-text">
                {t('export.csvTitle', 'CSV Spreadsheet (.csv)')}
              </h3>
              <p className="text-xs text-text-muted mt-0.5 leading-relaxed">
                {t(
                  'export.csvDesc',
                  'Universal UTF-8 comma-separated ledger compatible with Excel, Google Sheets, and Money Manager imports.',
                )}
              </p>
            </div>
          </div>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              size="sm"
              className="flex-1"
              leftIcon={<Download size={14} />}
              isLoading={isExportingFormat === 'csv'}
              onClick={() => void handleExportFormat('csv')}
            >
              {t('export.downloadCsv', 'Export CSV')}
            </Button>
            <Button
              variant="outline"
              size="sm"
              isLoading={isExportingFormat === 'tsv'}
              onClick={() => void handleExportFormat('tsv')}
            >
              TSV
            </Button>
          </div>
        </Card>

        <Card className="p-4 sm:p-5 flex flex-col justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/12 text-amber-500 flex items-center justify-center shrink-0">
              <FileCode2 size={20} />
            </div>
            <div>
              <h3 className="text-sm font-bold text-text">
                {t('export.backupTitle', 'Full App Backups (.json / .sanchay.enc)')}
              </h3>
              <p className="text-xs text-text-muted mt-0.5 leading-relaxed">
                {t(
                  'export.backupDesc',
                  'Complete snapshot of all accounts, categories, rules, budgets, goals, and transactions for safekeeping or device migration.',
                )}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              className="flex-1"
              leftIcon={<KeyRound size={14} />}
              onClick={() => {
                setEncError(null)
                setEncPassphrase('')
                setEncConfirmPassphrase('')
                setIsEncModalOpen(true)
              }}
            >
              {t('export.downloadEncrypted', 'Encrypted (.sanchay.enc)')}
            </Button>
            <Button
              variant="outline"
              size="sm"
              isLoading={isExportingFormat === 'json'}
              onClick={() => void handleExportFormat('json')}
            >
              JSON
            </Button>
          </div>
        </Card>
      </div>

      {/* Encrypted Backup Passphrase Modal */}
      <Modal
        isOpen={isEncModalOpen}
        onClose={() => setIsEncModalOpen(false)}
        title={t('settings.exportEncrypted', 'Export Encrypted Backup (.sanchay.enc)')}
      >
        <form onSubmit={handleEncryptedExport} className="space-y-4 py-1">
          <p className="text-xs text-text-muted leading-relaxed">
            {t(
              'settings.encPassphraseInfo',
              'Encrypts your entire local ledger with AES-256-GCM before downloading. Save your passphrase securely — it cannot be recovered.',
            )}
          </p>
          <Input
            type="password"
            label={t('settings.passphrase', 'Passphrase (min 8 chars)')}
            value={encPassphrase}
            onChange={(e) => setEncPassphrase(e.target.value)}
            required
          />
          <Input
            type="password"
            label={t('settings.confirmPassphrase', 'Confirm Passphrase')}
            value={encConfirmPassphrase}
            onChange={(e) => setEncConfirmPassphrase(e.target.value)}
            required
          />
          {encError && <p className="text-xs font-medium text-danger">{encError}</p>}
          <div className="flex gap-3 pt-2 border-t border-border">
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              onClick={() => setIsEncModalOpen(false)}
            >
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button
              type="submit"
              variant="primary"
              className="flex-1"
              isLoading={isExportingFormat === 'enc'}
            >
              {t('common.export', 'Export')}
            </Button>
          </div>
        </form>
      </Modal>
    </>
  )

  if (embedded) {
    return <div className="space-y-4">{content}</div>
  }

  return (
    <Page width="default" className="space-y-5 pb-20">
      {content}
    </Page>
  )
}
