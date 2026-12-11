import type { Dispatch, SetStateAction } from 'react'
import { useTranslation } from 'react-i18next'
import type { Account, AccountKind, Category } from '@sanchay/shared'
import { Badge, Button, Card, CardTitle, Select } from '../../../ui'
import {
  normalizeCsvDate,
  type CsvAccountOverride,
  type CsvCategoryOverride,
  type CsvColumnMapping,
  type inspectCsvAccounts,
  type inspectCsvCategories,
  type inspectCsvDuplicates,
} from '../services/csvImporter'

interface CsvPreviewPanelProps {
  headers: string[]
  rows: string[][]
  csvMapping: CsvColumnMapping
  onMappingChange: (mapping: CsvColumnMapping) => void
  targetAccountId: string
  onTargetAccountChange: (value: string) => void
  accounts: Account[] | undefined
  categories: Category[] | undefined
  csvAccountAnalysis: ReturnType<typeof inspectCsvAccounts>
  csvCategoryAnalysis: ReturnType<typeof inspectCsvCategories>
  accountOverrides: Record<string, CsvAccountOverride>
  onAccountOverridesChange: Dispatch<SetStateAction<Record<string, CsvAccountOverride>>>
  categoryOverrides: Record<string, CsvCategoryOverride>
  onCategoryOverridesChange: Dispatch<SetStateAction<Record<string, CsvCategoryOverride>>>
  showCategoryMapping: boolean
  onToggleCategoryMapping: () => void
  csvDuplicateInfo: ReturnType<typeof inspectCsvDuplicates> | null
  skipDuplicates: boolean
  onSkipDuplicatesChange: (value: boolean) => void
  isCleaningDuplicates: boolean
  onRemoveExcessDuplicates: () => void
  isImportingCsv: boolean
  importProgress: { done: number; total: number } | null
  onImport: () => void
}

export function CsvPreviewPanel({
  headers,
  rows,
  csvMapping,
  onMappingChange,
  targetAccountId,
  onTargetAccountChange,
  accounts,
  categories,
  csvAccountAnalysis,
  csvCategoryAnalysis,
  accountOverrides,
  onAccountOverridesChange,
  categoryOverrides,
  onCategoryOverridesChange,
  showCategoryMapping,
  onToggleCategoryMapping,
  csvDuplicateInfo,
  skipDuplicates,
  onSkipDuplicatesChange,
  isCleaningDuplicates,
  onRemoveExcessDuplicates,
  isImportingCsv,
  importProgress,
  onImport,
}: CsvPreviewPanelProps) {
  const { t } = useTranslation()

  return (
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
            onChange={(e) => onTargetAccountChange(e.target.value)}
            options={[
              { value: '', label: '-- Select Destination Account --' },
              ...(accounts?.map((a) => ({ value: a.id, label: a.name })) ?? []),
            ]}
          />
        ) : csvAccountAnalysis.hasBlankSourceAccountRows ? (
          <Select
            label={t('import.fallbackBlankAccount', 'Fallback for Blank Account Rows')}
            value={targetAccountId}
            onChange={(e) => onTargetAccountChange(e.target.value)}
            options={[
              { value: '__auto__', label: '-- Skip rows with blank Account --' },
              ...(accounts?.map((a) => ({ value: a.id, label: a.name })) ?? []),
            ]}
          />
        ) : null}
        <Select
          label="Date Column"
          value={csvMapping.dateCol}
          onChange={(e) => onMappingChange({ ...csvMapping, dateCol: e.target.value })}
          options={headers.map((h, i) => ({ value: i.toString(), label: `${h} (Col ${i + 1})` }))}
        />
        <Select
          label="Amount Column"
          value={csvMapping.amountCol}
          onChange={(e) => onMappingChange({ ...csvMapping, amountCol: e.target.value })}
          options={headers.map((h, i) => ({ value: i.toString(), label: `${h} (Col ${i + 1})` }))}
        />
        <Select
          label="Time Column (Optional)"
          value={csvMapping.timeCol}
          onChange={(e) => onMappingChange({ ...csvMapping, timeCol: e.target.value })}
          options={[
            { value: '', label: '-- None --' },
            ...headers.map((h, i) => ({ value: i.toString(), label: `${h} (Col ${i + 1})` })),
          ]}
        />
        <Select
          label="Type Column (Optional)"
          value={csvMapping.typeCol}
          onChange={(e) => onMappingChange({ ...csvMapping, typeCol: e.target.value })}
          options={[
            { value: '', label: '-- Default (Expense) --' },
            ...headers.map((h, i) => ({ value: i.toString(), label: `${h} (Col ${i + 1})` })),
          ]}
        />
        <Select
          label="Currency Column (Optional)"
          value={csvMapping.currencyCol}
          onChange={(e) => onMappingChange({ ...csvMapping, currencyCol: e.target.value })}
          options={[
            { value: '', label: '-- Account / Base Currency --' },
            ...headers.map((h, i) => ({ value: i.toString(), label: `${h} (Col ${i + 1})` })),
          ]}
        />
        <Select
          label="Account Column (Optional)"
          value={csvMapping.accountCol}
          onChange={(e) => onMappingChange({ ...csvMapping, accountCol: e.target.value })}
          options={[
            { value: '', label: '-- Use Target Account --' },
            ...headers.map((h, i) => ({ value: i.toString(), label: `${h} (Col ${i + 1})` })),
          ]}
        />
        <Select
          label="To Account Column (Optional)"
          value={csvMapping.toAccountCol}
          onChange={(e) => onMappingChange({ ...csvMapping, toAccountCol: e.target.value })}
          options={[
            { value: '', label: '-- None --' },
            ...headers.map((h, i) => ({ value: i.toString(), label: `${h} (Col ${i + 1})` })),
          ]}
        />
        <Select
          label="Category Column (Optional)"
          value={csvMapping.categoryCol}
          onChange={(e) => onMappingChange({ ...csvMapping, categoryCol: e.target.value })}
          options={[
            { value: '', label: '-- Uncategorized --' },
            ...headers.map((h, i) => ({ value: i.toString(), label: `${h} (Col ${i + 1})` })),
          ]}
        />
        <Select
          label="Payee Column (Optional)"
          value={csvMapping.payeeCol}
          onChange={(e) => onMappingChange({ ...csvMapping, payeeCol: e.target.value })}
          options={[
            { value: '', label: '-- None --' },
            ...headers.map((h, i) => ({ value: i.toString(), label: `${h} (Col ${i + 1})` })),
          ]}
        />
        <Select
          label="Note Column (Optional)"
          value={csvMapping.noteCol}
          onChange={(e) => onMappingChange({ ...csvMapping, noteCol: e.target.value })}
          options={[
            { value: '', label: '-- None --' },
            ...headers.map((h, i) => ({ value: i.toString(), label: `${h} (Col ${i + 1})` })),
          ]}
        />
        <Select
          label="Tag Column (Optional)"
          value={csvMapping.tagCol}
          onChange={(e) => onMappingChange({ ...csvMapping, tagCol: e.target.value })}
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
              const effectiveKind: AccountKind = override?.createKind ?? item.suggestedKind

              return (
                <div
                  key={item.normKey}
                  className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-semibold text-text truncate">{item.name}</span>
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
                        onAccountOverridesChange((prev) => ({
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
                          onAccountOverridesChange((prev) => ({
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
      {csvMapping.categoryCol !== '' &&
        csvCategoryAnalysis.length > 0 &&
        (() => {
          const autoCreateCount = csvCategoryAnalysis.filter((c) => {
            const override = categoryOverrides[c.normKey]
            return (
              (override?.targetCategoryId ?? (c.matchedCategoryId || '__create__')) === '__create__'
            )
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
                    {matchedCount} matched existing · {autoCreateCount} will be auto-created on
                    import
                  </span>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onToggleCategoryMapping}
                  className="text-xs h-8"
                >
                  {showCategoryMapping
                    ? 'Hide Categories'
                    : `Review / Map (${csvCategoryAnalysis.length})`}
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
                            onCategoryOverridesChange((prev) => ({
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
      {(() => {
        const dateColIndex = csvMapping.dateCol !== '' ? parseInt(csvMapping.dateCol, 10) : -1
        const invalidDateCount =
          dateColIndex >= 0
            ? rows.filter((r) => !normalizeCsvDate(r[dateColIndex] ?? '')).length
            : 0
        return (
          <div className="pt-4 border-t border-border space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-bold text-text-muted uppercase tracking-wider">
                Preview (First {Math.min(5, rows.length)} of {rows.length} rows)
              </span>
              {invalidDateCount > 0 && (
                <Badge variant="danger" size="sm">
                  {invalidDateCount} row(s) have invalid calendar dates and will be skipped
                </Badge>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-surface-overlay text-text-muted text-[10px]">
                  <tr>
                    {headers.map((h, idx) => (
                      <th key={idx} className="p-2 border border-border/50">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 5).map((r, rIdx) => (
                    <tr key={rIdx}>
                      {r.map((c, cIdx) => {
                        const isInvalidDate = cIdx === dateColIndex && !normalizeCsvDate(c ?? '')
                        return (
                          <td
                            key={cIdx}
                            className={`p-2 border border-border/50 ${
                              isInvalidDate ? 'text-danger bg-danger/10 font-semibold' : 'text-text'
                            }`}
                          >
                            {c}
                            {isInvalidDate ? ' (invalid date)' : ''}
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      })()}

      {/* Duplicate Detection Banner (when matching imported rows already exist in IndexedDB) */}
      {csvDuplicateInfo &&
        (csvDuplicateInfo.excessDuplicateIds.length > 0 ||
          csvDuplicateInfo.alreadyPresentRows > 0) && (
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
                  onClick={onRemoveExcessDuplicates}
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
            onChange={(e) => onSkipDuplicatesChange(e.target.checked)}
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
          onClick={onImport}
        >
          {importProgress
            ? `Importing ${importProgress.done} / ${importProgress.total}...`
            : `Import ${skipDuplicates && csvDuplicateInfo ? csvDuplicateInfo.newMissingRows : rows.length} Records`}
        </Button>
      </div>
    </Card>
  )
}
