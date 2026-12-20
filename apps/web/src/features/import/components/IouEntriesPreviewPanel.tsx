import React, { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, CheckCircle2, Download, RotateCcw } from 'lucide-react'
import type { Person } from '@sanchay/shared'
import { formatMoney } from '../../../lib/money'
import { cn } from '../../../lib/cn'
import { Amount, Badge, Button, Card, CardTitle, Input, Select } from '../../../ui'
import {
  IOU_ENTRIES_TEMPLATE_CSV,
  computeIouVerification,
  normalizePersonName,
  type IouImportSummary,
  type IouParseResult,
  type PersonMappingChoice,
} from '../services/iouEntriesImporter'

export interface IouEntriesPreviewPanelProps {
  parseResult: IouParseResult | null
  existingPeople: Person[]
  personBalances: Map<string, number>
  mappings: Record<string, PersonMappingChoice>
  onMappingsChange: (next: Record<string, PersonMappingChoice>) => void
  cutoffDate: string
  onCutoffDateChange: (value: string) => void
  baseCurrency: string
  locale: string
  isImporting: boolean
  onConfirmImport: () => void
  summary: IouImportSummary | null
  onUndoImport: () => void
  onReset: () => void
}

export function IouEntriesPreviewPanel({
  parseResult,
  existingPeople,
  personBalances,
  mappings,
  onMappingsChange,
  cutoffDate,
  onCutoffDateChange,
  baseCurrency,
  locale,
  isImporting,
  onConfirmImport,
  summary,
  onUndoImport,
  onReset,
}: IouEntriesPreviewPanelProps) {
  const { t } = useTranslation()

  const existingByNorm = useMemo(() => {
    const map = new Map<string, Person>()
    existingPeople.forEach((p) => {
      if (!p.deletedAt) map.set(normalizePersonName(p.name), p)
    })
    return map
  }, [existingPeople])

  const unmatchedPeople = useMemo(() => {
    if (!parseResult) return []
    return parseResult.unmatchedNames.filter((u) => !existingByNorm.has(u.normalizedName))
  }, [parseResult, existingByNorm])

  const verification = useMemo(() => {
    if (!parseResult) return []
    return computeIouVerification(
      parseResult.rows,
      existingPeople,
      personBalances,
      mappings,
      cutoffDate || undefined,
    )
  }, [parseResult, existingPeople, personBalances, mappings, cutoffDate])

  const downloadTemplate = () => {
    const blob = new Blob([IOU_ENTRIES_TEMPLATE_CSV], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'sanchay-iou-entries-template.csv'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  if (summary) {
    return (
      <Card className="p-6 text-center space-y-4">
        <div className="w-12 h-12 bg-success/10 text-success rounded-full flex items-center justify-center mx-auto">
          <CheckCircle2 size={28} />
        </div>
        <h2 className="text-lg font-bold text-text">
          {t('import.iouImportComplete', 'IOU Entries Import Complete')}
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
          <div className="p-2.5 rounded-xl bg-surface-elevated border border-border/60">
            <span className="text-text-muted block">{t('import.iouCreatedPeople', 'People created')}</span>
            <span className="text-base font-bold text-text tabular-nums">{summary.createdPeopleCount}</span>
          </div>
          <div className="p-2.5 rounded-xl bg-surface-elevated border border-border/60">
            <span className="text-text-muted block">{t('import.iouCreatedEntries', 'Entries imported')}</span>
            <span className="text-base font-bold text-text tabular-nums">{summary.createdEntriesCount}</span>
          </div>
          <div className="p-2.5 rounded-xl bg-surface-elevated border border-border/60">
            <span className="text-text-muted block">{t('import.iouSkippedDupes', 'Already imported')}</span>
            <span className="text-base font-bold text-text tabular-nums">{summary.skippedDuplicatesCount}</span>
          </div>
          <div className="p-2.5 rounded-xl bg-surface-elevated border border-border/60">
            <span className="text-text-muted block">{t('import.iouSkippedInvalid', 'Skipped invalid')}</span>
            <span className="text-base font-bold text-text tabular-nums">{summary.skippedInvalidCount}</span>
          </div>
        </div>
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <Button type="button" variant="outline" leftIcon={<RotateCcw size={15} />} onClick={onUndoImport}>
            {t('import.iouUndoImport', 'Undo this import')}
          </Button>
          <Button type="button" variant="primary" onClick={onReset}>
            {t('import.iouImportAnother', 'Import Another File')}
          </Button>
        </div>
      </Card>
    )
  }

  return (
    <div className="space-y-4">
      <Card className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <CardTitle>{t('import.iouTemplateTitle', 'IOU Entries CSV Template')}</CardTitle>
          <p className="text-xs text-text-muted">
            {t(
              'import.iouTemplateDesc',
              'Required columns: person, date (YYYY-MM-DD / DD/MM/YYYY / DD-MM-YYYY), direction (gave / got), amount. Optional: note, phone, time, expected_balance.',
            )}
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" leftIcon={<Download size={14} />} onClick={downloadTemplate} className="shrink-0">
          {t('import.iouDownloadTemplate', 'Download template')}
        </Button>
      </Card>

      {parseResult?.headerError && (
        <div className="p-4 bg-danger/10 border border-danger/30 rounded-xl text-danger text-sm flex items-center gap-2">
          <AlertTriangle size={18} className="shrink-0" />
          <span>{parseResult.headerError}</span>
        </div>
      )}

      {parseResult && !parseResult.headerError && (
        <>
          <Card className="p-4 space-y-3">
            <Input
              type="date"
              label={t('import.iouCutoffLabel', 'Only import rows on or before (optional)')}
              helperText={t(
                'import.iouCutoffHelp',
                'Helps avoid double counting loans already recorded as linked transactions in Sanchay.',
              )}
              value={cutoffDate}
              onChange={(e) => onCutoffDateChange(e.target.value)}
            />
          </Card>

          {unmatchedPeople.length > 0 && (
            <Card className="p-4 space-y-3">
              <CardTitle>{t('import.iouUnmatchedTitle', 'Unmatched People')}</CardTitle>
              <div className="space-y-2.5">
                {unmatchedPeople.map((u) => {
                  const choice = mappings[u.normalizedName] ?? { kind: 'create' }
                  const value = choice.kind === 'existing' ? choice.personId : '__create__'
                  return (
                    <div key={u.normalizedName} className="flex flex-col sm:flex-row sm:items-center gap-2 justify-between border-b border-border/40 pb-2.5 last:border-b-0 last:pb-0">
                      <div className="min-w-0">
                        <span className="text-sm font-semibold text-text block truncate">{u.displayName}</span>
                        {u.phone && <span className="text-xs text-text-muted">{u.phone}</span>}
                      </div>
                      <div className="sm:w-64">
                        <Select
                          aria-label={u.displayName}
                          value={value}
                          onChange={(e) => {
                            const nextVal = e.target.value
                            onMappingsChange({
                              ...mappings,
                              [u.normalizedName]:
                                nextVal === '__create__'
                                  ? { kind: 'create' }
                                  : { kind: 'existing', personId: nextVal },
                            })
                          }}
                          options={[
                            { value: '__create__', label: t('import.iouCreateNewPerson', 'Create new person') },
                            ...existingPeople
                              .filter((p) => !p.deletedAt)
                              .map((p) => ({ value: p.id, label: p.name })),
                          ]}
                        />
                      </div>
                    </div>
                  )
                })}
              </div>
            </Card>
          )}

          {verification.length > 0 && (
            <Card className="p-4 space-y-3">
              <CardTitle>{t('import.iouVerificationTitle', 'Balance Verification')}</CardTitle>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-border/60 text-text-muted">
                      <th className="py-2 pr-3">{t('people.nameLabel', 'Person')}</th>
                      <th className="py-2 px-2 text-right">{t('import.iouRowsCol', 'Rows')}</th>
                      <th className="py-2 px-2 text-right">{t('import.iouFileNetCol', 'File Net')}</th>
                      <th className="py-2 px-2 text-right">{t('import.iouExpectedCol', 'Expected')}</th>
                      <th className="py-2 px-2 text-right">{t('import.iouExistingCol', 'Current App')}</th>
                      <th className="py-2 pl-2">{t('import.iouStatusCol', 'Check')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40">
                    {verification.map((v) => (
                      <tr key={v.key}>
                        <td className="py-2 pr-3 font-semibold text-text">{v.displayName}</td>
                        <td className="py-2 px-2 text-right tabular-nums text-text-muted">{v.rowCount}</td>
                        <td className="py-2 px-2 text-right whitespace-nowrap">
                          <Amount
                            minor={v.computedNetMinor}
                            currency={baseCurrency}
                            tone={v.computedNetMinor > 0 ? 'income' : v.computedNetMinor < 0 ? 'expense' : 'neutral'}
                            showSign={v.computedNetMinor < 0}
                            className="text-xs font-semibold tabular-nums"
                          />
                        </td>
                        <td className="py-2 px-2 text-right whitespace-nowrap text-text-muted tabular-nums">
                          {v.expectedBalanceMinor !== null
                            ? formatMoney(v.expectedBalanceMinor, baseCurrency, locale)
                            : '—'}
                        </td>
                        <td className="py-2 px-2 text-right whitespace-nowrap text-text-muted tabular-nums">
                          {v.existingBalanceMinor !== null
                            ? formatMoney(v.existingBalanceMinor, baseCurrency, locale)
                            : t('import.iouNewLabel', 'New')}
                        </td>
                        <td className="py-2 pl-2 whitespace-nowrap">
                          {v.expectedBalanceMinor === null ? (
                            <span className="text-text-muted">—</span>
                          ) : v.hasMismatch ? (
                            <Badge variant="danger" size="sm">
                              {t('import.iouMismatch', {
                                diff: formatMoney(v.diffMinor ?? 0, baseCurrency, locale),
                                defaultValue: `Mismatch (${formatMoney(v.diffMinor ?? 0, baseCurrency, locale)})`,
                              })}
                            </Badge>
                          ) : (
                            <Badge variant="success" size="sm">
                              {t('import.iouMatch', 'Match')}
                            </Badge>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          {parseResult.errors.length > 0 && (
            <Card className="p-4 space-y-2 border-danger/30 bg-danger/5">
              <p className="text-xs font-semibold text-danger">
                {t('import.iouRowErrorsTitle', {
                  count: parseResult.errors.length,
                  defaultValue: `${parseResult.errors.length} invalid row(s) will be skipped:`,
                })}
              </p>
              <ul className="text-xs text-text-muted space-y-1 max-h-40 overflow-y-auto">
                {parseResult.errors.map((err, i) => (
                  <li key={`${err.lineNumber}-${i}`}>
                    Line {err.lineNumber}: {err.message}
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {parseResult.warnings.length > 0 && (
            <Card className="p-3 border-amber-500/30 bg-amber-500/5 text-xs text-text-muted space-y-1">
              {parseResult.warnings.slice(0, 10).map((w, i) => (
                <p key={`${w.lineNumber}-${i}`}>
                  Line {w.lineNumber}: {w.message}
                </p>
              ))}
            </Card>
          )}

          <div className="flex items-center justify-end gap-3">
            <Button type="button" variant="outline" onClick={onReset}>
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button
              type="button"
              variant="primary"
              isLoading={isImporting}
              disabled={parseResult.rows.length === 0}
              onClick={onConfirmImport}
              className={cn(verification.some((v) => v.hasMismatch) && 'ring-2 ring-amber-500/40')}
            >
              {t('import.iouConfirmImport', {
                count: parseResult.rows.length,
                defaultValue: `Import ${parseResult.rows.length} Entry Row(s)`,
              })}
            </Button>
          </div>
        </>
      )}
    </div>
  )
}
