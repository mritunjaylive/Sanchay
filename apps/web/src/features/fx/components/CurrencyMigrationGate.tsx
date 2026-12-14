import React, { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import { db } from '../../../db/db'
import { Button, Card, toast } from '../../../ui'
import { useAuthStore } from '../../auth/stores/authStore'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import {
  CURRENCY_MIGRATION_KV_KEY,
  fxService,
  type CurrencyMigrationState,
} from '../services/fxService'

/**
 * Live subscription to durable base-currency migration checkpoint in `db.kv`.
 */
export function useCurrencyMigrationState(): CurrencyMigrationState | null {
  const entry = useLiveQuery(() => db.kv.get(CURRENCY_MIGRATION_KV_KEY), [], undefined)
  const val = entry?.value as CurrencyMigrationState | undefined
  if (!val || (val.status !== 'in_progress' && val.status !== 'failed')) return null
  return val
}

function useResumeMigrationHandler() {
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.session?.user)
  const setBaseCurrency = useSettingsStore((s) => s.setBaseCurrency)
  const [isResuming, setIsResuming] = useState(false)

  const handleResume = async (migration: CurrencyMigrationState) => {
    setIsResuming(true)
    try {
      await fxService.migrateBaseCurrency({
        fromCurrency: migration.fromCurrency,
        toCurrency: migration.toCurrency,
        convertBudgets: migration.convertBudgets,
        userId: user?.id,
        applyBaseCurrency: setBaseCurrency,
      })
      toast.success(
        t('settings.currencyMigrationResumed', {
          currency: migration.toCurrency,
          defaultValue: `Currency migration to ${migration.toCurrency} completed.`,
        }),
      )
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t('settings.currencyMigrationFailed', 'Currency migration could not complete. Verify FX rates and retry.'),
      )
    } finally {
      setIsResuming(false)
    }
  }

  return { isResuming, handleResume }
}

/**
 * Top recovery banner shown across app routes whenever a currency migration is interrupted or failed.
 */
export function CurrencyMigrationBanner() {
  const { t } = useTranslation()
  const migration = useCurrencyMigrationState()
  const { isResuming, handleResume } = useResumeMigrationHandler()

  if (!migration) return null

  return (
    <div role="alert" className="mx-auto max-w-[1360px] px-3 sm:px-5 lg:px-7 pt-3">
      <div className="rounded-2xl border border-warning/35 bg-warning/10 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 text-warning">
          <AlertTriangle size={18} className="shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="text-sm font-bold text-text">
              {t('fx.migrationIncompleteTitle', {
                from: migration.fromCurrency,
                to: migration.toCurrency,
                defaultValue: `Currency migration incomplete (${migration.fromCurrency} → ${migration.toCurrency})`,
              })}
            </p>
            <p className="text-xs text-text-muted leading-relaxed">
              {migration.processedCount} / {migration.totalCount}{' '}
              {t('fx.migrationProgressSuffix', 'transactions converted.')}
              {migration.missingRateCount > 0 && (
                <>
                  {' '}
                  {migration.missingRateCount}{' '}
                  {t('fx.migrationMissingRates', 'transactions are missing historical FX rates.')}
                </>
              )}{' '}
              {migration.lastError ? `(${migration.lastError})` : ''}
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="primary"
          size="sm"
          isLoading={isResuming}
          leftIcon={<RefreshCw size={14} />}
          onClick={() => void handleResume(migration)}
          className="shrink-0"
        >
          {t('fx.resumeMigration', 'Resume Currency Migration')}
        </Button>
      </div>
    </div>
  )
}

/**
 * Guards report and dashboard totals against rendering mixed-currency numbers while a
 * base currency migration checkpoint is active.
 */
export function CurrencyMigrationGate({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation()
  const migration = useCurrencyMigrationState()
  const { isResuming, handleResume } = useResumeMigrationHandler()

  if (!migration) {
    return <>{children}</>
  }

  return (
    <Card className="p-6 text-center space-y-3 border-warning/35 bg-warning/5">
      <div className="w-12 h-12 rounded-2xl bg-warning/15 text-warning flex items-center justify-center mx-auto">
        <AlertTriangle size={22} />
      </div>
      <div className="space-y-1 max-w-md mx-auto">
        <h3 className="text-sm sm:text-base font-bold text-text">
          {t(
            'fx.migrationGateNotice',
            'Currency migration incomplete — resume to view updated totals',
          )}
        </h3>
        <p className="text-xs text-text-muted leading-relaxed">
          {migration.fromCurrency} → {migration.toCurrency} ({migration.processedCount}/
          {migration.totalCount} {t('fx.transactionsConverted', 'converted')})
        </p>
      </div>
      <Button
        type="button"
        variant="primary"
        size="sm"
        isLoading={isResuming}
        leftIcon={<RefreshCw size={14} />}
        onClick={() => void handleResume(migration)}
      >
        {t('fx.resumeMigration', 'Resume Currency Migration')}
      </Button>
    </Card>
  )
}

/**
 * Shared warning banner shown when local FX rates are missing for foreign-currency accounts.
 */
export function FxUnavailableNotice({
  missingCurrencies,
  baseCurrency,
  className = '',
}: {
  missingCurrencies: string[]
  baseCurrency: string
  className?: string
}) {
  const { t } = useTranslation()
  if (missingCurrencies.length === 0) return null

  return (
    <div
      role="status"
      className={`p-3 bg-warning/10 border border-warning/25 rounded-xl text-xs text-warning flex items-start gap-2 ${className}`}
    >
      <AlertTriangle size={15} className="shrink-0 mt-0.5" />
      <span>
        {t('reports.fxMissingForCurrencies', {
          currencies: missingCurrencies.join(', '),
          base: baseCurrency,
          defaultValue: `Exchange rates unavailable for ${missingCurrencies.join(', ')} → ${baseCurrency}. Balances in those currencies are excluded from base totals until rates are available.`,
        })}
      </span>
    </div>
  )
}
