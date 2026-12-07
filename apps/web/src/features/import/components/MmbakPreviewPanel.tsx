import { formatMoney } from '../../../lib/money'
import { Badge, Button, Card, CardTitle } from '../../../ui'
import type { MmbakParseResult } from '../services/mmbakParser'

interface MmbakPreviewPanelProps {
  mmbakResult: MmbakParseResult
  locale: string
  onImport: () => void
}

export function MmbakPreviewPanel({
  mmbakResult,
  locale,
  onImport,
}: MmbakPreviewPanelProps) {
  return (
    <Card className="p-5 space-y-4">
      <div className="flex items-center justify-between">
        <CardTitle className="text-base">Money Manager Backup Preview</CardTitle>
        <div className="flex gap-2">
          <Badge variant="neutral">
            {mmbakResult.layout === 'android'
              ? 'Android Layout'
              : mmbakResult.layout === 'ios'
                ? 'iOS Core Data'
                : 'Generic SQLite'}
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
              {mmbakResult.transactions.slice(0, 5).map((tx, idx) => (
                <tr key={idx}>
                  <td className="p-2 border border-border/50 text-text">{tx.occurredOn}</td>
                  <td className="p-2 border border-border/50">
                    <span
                      className={`capitalize font-semibold ${
                        tx.type === 'income'
                          ? 'text-success'
                          : tx.type === 'expense'
                            ? 'text-danger'
                            : 'text-primary'
                      }`}
                    >
                      {tx.type}
                    </span>
                  </td>
                  <td className="p-2 border border-border/50 text-text">
                    {tx.type === 'transfer' ? `${tx.accountName} → ${tx.toAccountName}` : tx.accountName}
                  </td>
                  <td className="p-2 border border-border/50 text-text">
                    {tx.categoryName || 'Uncategorized'}
                  </td>
                  <td className="p-2 border border-border/50 font-mono text-text">
                    {formatMoney(tx.amountMinor, tx.currency, locale)}
                  </td>
                  <td className="p-2 border border-border/50 text-text truncate max-w-[150px]">
                    {tx.payee || tx.note || '-'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="flex justify-end pt-3">
        <Button variant="primary" onClick={onImport}>
          Import {mmbakResult.transactions.length} Records from Backup
        </Button>
      </div>
    </Card>
  )
}
