import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useTranslation } from 'react-i18next'
import { CheckCircle2, CopyCheck, EyeOff } from 'lucide-react'
import { db } from '../../../db/db'
import { transactionRepo } from '../../../db/repositories/transactionRepo'
import { findDuplicateCandidates, type DuplicateCandidate } from '../../../domain/duplicates'
import { formatMoney } from '../../../lib/money'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { useToastStore } from '../../../ui/Toast'
import { Badge, Button, Modal, confirmDialog } from '../../../ui'

const IGNORED_PAIRS_KV_KEY = 'ignoredDuplicatePairs'

interface DuplicateScannerModalProps {
  isOpen: boolean
  onClose: () => void
}

export function DuplicateScannerModal({ isOpen, onClose }: DuplicateScannerModalProps) {
  const { t } = useTranslation()
  const { baseCurrency, locale } = useSettingsStore()
  const showToast = useToastStore((s) => s.showToast)
  const [busyKey, setBusyKey] = useState<string | null>(null)

  const transactions = useLiveQuery(
    () => (isOpen ? db.transactions.filter((tx) => !tx.deletedAt).toArray() : []),
    [isOpen],
    [],
  )
  const accounts = useLiveQuery(() => (isOpen ? db.accounts.toArray() : []), [isOpen], [])
  const categories = useLiveQuery(() => (isOpen ? db.categories.toArray() : []), [isOpen], [])
  const ignoredKv = useLiveQuery(
    () => (isOpen ? db.kv.get(IGNORED_PAIRS_KV_KEY) : undefined),
    [isOpen],
  )

  const accountMap = useMemo(
    () => new Map((accounts ?? []).map((a) => [a.id, a])),
    [accounts],
  )
  const categoryMap = useMemo(
    () => new Map((categories ?? []).map((c) => [c.id, c])),
    [categories],
  )

  const ignoredKeys = useMemo(() => {
    const raw = ignoredKv?.value
    return Array.isArray(raw) ? raw.filter((v): v is string => typeof v === 'string') : []
  }, [ignoredKv])

  const candidates = useMemo(
    () => findDuplicateCandidates(transactions ?? [], ignoredKeys),
    [transactions, ignoredKeys],
  )

  const handleDeleteDuplicate = async (candidate: DuplicateCandidate, deleteId: string) => {
    const targetTx = candidate.left.id === deleteId ? candidate.left : candidate.right
    const acc = accountMap.get(targetTx.accountId)
    const curr = acc?.currency ?? baseCurrency
    const targetLabel =
      targetTx.payee?.trim() ||
      (targetTx.categoryId ? categoryMap.get(targetTx.categoryId)?.name : undefined) ||
      acc?.name ||
      targetTx.type

    const confirmed = await confirmDialog({
      title: t('transactions.delete', 'Delete transaction'),
      message: t('transactions.deleteDuplicateConfirm', {
        title: targetLabel,
        amount: formatMoney(targetTx.amountMinor, curr, locale),
        date: targetTx.occurredOn,
        defaultValue: `Delete duplicate "${targetLabel}" (${formatMoney(targetTx.amountMinor, curr, locale)}) from ${targetTx.occurredOn}?`,
      }),
      confirmLabel: t('common.delete', 'Delete'),
      variant: 'danger',
    })
    if (!confirmed) return

    setBusyKey(candidate.key)
    try {
      await transactionRepo.delete(deleteId)
      showToast({
        message: t('transactions.duplicateRemoved', 'Duplicate transaction removed'),
        type: 'info',
        durationMs: 8000,
        action: {
          label: t('common.undo', 'Undo'),
          onClick: async () => {
            await transactionRepo.restore(deleteId)
          },
        },
      })
    } finally {
      setBusyKey(null)
    }
  }

  const handleIgnorePair = async (candidate: DuplicateCandidate) => {
    setBusyKey(candidate.key)
    try {
      const next = Array.from(new Set([...ignoredKeys, candidate.key]))
      await db.kv.put({ key: IGNORED_PAIRS_KV_KEY, value: next })
    } finally {
      setBusyKey(null)
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t('transactions.duplicateScannerTitle', 'Duplicate Transaction Detector')}
      size="lg"
    >
      <div className="space-y-4">
        <p className="text-xs text-text-muted">
          {t(
            'transactions.duplicateScannerDesc',
            'Transactions with matching type, account, and amount within +/- 1 day are grouped below.',
          )}
        </p>

        {candidates.length === 0 ? (
          <div className="py-10 text-center space-y-2">
            <CheckCircle2 size={32} className="mx-auto text-success" />
            <p className="text-sm font-semibold text-text">
              {t('transactions.noDuplicatesFound', 'No potential duplicate transactions found')}
            </p>
            <p className="text-xs text-text-muted">
              {t('transactions.ledgerCleanDesc', 'Your ledger looks clean.')}
            </p>
          </div>
        ) : (
          <div className="max-h-[60dvh] overflow-y-auto space-y-3 pr-1">
            {candidates.map((cand) => {
              const acc = accountMap.get(cand.left.accountId)
              const curr = acc?.currency ?? baseCurrency
              const leftCat = cand.left.categoryId ? categoryMap.get(cand.left.categoryId)?.name : null
              const rightCat = cand.right.categoryId
                ? categoryMap.get(cand.right.categoryId)?.name
                : null
              const isBusy = busyKey === cand.key

              return (
                <div
                  key={cand.key}
                  className="p-3.5 rounded-xl border border-border bg-surface space-y-3"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <Badge
                        variant={cand.confidence === 'high' ? 'danger' : 'warning'}
                        size="sm"
                        className="text-[10px] uppercase"
                      >
                        {cand.confidence === 'high'
                          ? t('transactions.highConfidence', 'High Match')
                          : t('transactions.mediumConfidence', 'Possible Match')}
                      </Badge>
                      <span className="text-xs text-text-muted">{cand.reason}</span>
                    </div>
                    <span className="text-xs font-mono font-bold text-text">
                      {formatMoney(cand.left.amountMinor, curr, locale)}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                    {[
                      { label: t('transactions.leftEntry', 'Left'), tx: cand.left, cat: leftCat },
                      { label: t('transactions.rightEntry', 'Right'), tx: cand.right, cat: rightCat },
                    ].map(({ label, tx, cat }) => (
                      <div
                        key={tx.id}
                        className="p-2.5 rounded-lg border border-border/70 bg-surface-elevated space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-bold uppercase text-text-muted">
                            {label} · {tx.source}
                          </span>
                          <span className="font-mono text-[11px] text-text-muted">
                            {tx.occurredOn}
                            {tx.occurredTime ? ` ${tx.occurredTime}` : ''}
                          </span>
                        </div>
                        <div className="font-semibold text-text truncate">
                          {tx.payee?.trim() || cat || acc?.name || tx.type}
                        </div>
                        <div className="text-[11px] text-text-muted truncate">
                          {acc?.name}
                          {cat ? ` · ${cat}` : ''}
                        </div>
                        {tx.note && (
                          <div className="text-[11px] text-text-muted italic truncate">
                            {tx.note}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      leftIcon={<EyeOff size={13} />}
                      disabled={isBusy}
                      onClick={() => void handleIgnorePair(cand)}
                      className="text-xs"
                    >
                      {t('transactions.ignoreDuplicate', 'Ignore')}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      leftIcon={<CopyCheck size={13} />}
                      disabled={isBusy}
                      onClick={() => void handleDeleteDuplicate(cand, cand.right.id)}
                      className="text-xs"
                    >
                      {t('transactions.keepLeft', 'Keep Left')}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      leftIcon={<CopyCheck size={13} />}
                      disabled={isBusy}
                      onClick={() => void handleDeleteDuplicate(cand, cand.left.id)}
                      className="text-xs"
                    >
                      {t('transactions.keepRight', 'Keep Right')}
                    </Button>
                  </div>
                </div>
              )
            })}
          </div>
        )}

        <div className="flex justify-end pt-2 border-t border-border">
          <Button type="button" variant="outline" onClick={onClose}>
            {t('common.done', 'Done')}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
