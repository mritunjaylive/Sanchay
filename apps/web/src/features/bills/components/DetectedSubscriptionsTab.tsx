import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useTranslation } from 'react-i18next'
import {
  Sparkles,
  Plus,
  EyeOff,
  Ban,
  TrendingUp,
  Calendar,
  AlertTriangle,
} from 'lucide-react'
import type { Account, Category, RecurringRule, Transaction } from '@sanchay/shared'
import { db } from '../../../db/db'
import { subscriptionDecisionRepo } from '../../../db/repositories/subscriptionDecisionRepo'
import {
  detectSubscriptions,
  type DetectedCadence,
  type DetectedSubscription,
} from '../../../domain/subscriptions'
import { formatDayLabel } from '../../../lib/formatDayLabel'
import {
  Card,
  Badge,
  Amount,
  Button,
  CategoryIcon,
  EmptyState,
  SkeletonRow,
  useToastStore,
} from '../../../ui'

export interface DetectedSubscriptionsTabProps {
  userId: string | undefined
  transactions: ReadonlyArray<Transaction>
  accounts: ReadonlyArray<Account>
  categories: ReadonlyArray<Category>
  rules: ReadonlyArray<RecurringRule>
  accountMap: ReadonlyMap<string, Account>
  categoryMap: ReadonlyMap<string, Category>
  todayStr: string
  locale: string
  onAddToBills: (candidate: DetectedSubscription) => void
}

export default function DetectedSubscriptionsTab({
  userId,
  transactions,
  accounts,
  categories,
  rules,
  accountMap,
  categoryMap,
  todayStr,
  locale,
  onAddToBills,
}: DetectedSubscriptionsTabProps) {
  const { t } = useTranslation()
  const [busyFingerprint, setBusyFingerprint] = useState<string | null>(null)

  const loanTerms = useLiveQuery(
    () => db.loanTerms.filter((lt) => !lt.deletedAt).toArray(),
    [],
  )
  const decisions = useLiveQuery(
    () => db.subscriptionDecisions.filter((d) => !d.deletedAt).toArray(),
    [],
  )

  const isLoading = loanTerms === undefined || decisions === undefined

  const candidates = useMemo(() => {
    if (isLoading) return []
    return detectSubscriptions({
      transactions,
      accounts,
      categories,
      recurringRules: rules,
      loanTerms,
      decisions,
      todayStr,
    })
  }, [isLoading, transactions, accounts, categories, rules, loanTerms, decisions, todayStr])

  // Group estimated recurring spend by original currency so we never mix currencies without FX.
  const totalsByCurrency = useMemo(() => {
    const map = new Map<string, { monthlyMinor: number; yearlyMinor: number }>()
    for (const c of candidates) {
      const existing = map.get(c.currency) ?? { monthlyMinor: 0, yearlyMinor: 0 }
      existing.monthlyMinor += c.monthlyCostMinor
      existing.yearlyMinor += c.yearlyCostMinor
      map.set(c.currency, existing)
    }
    return [...map.entries()]
  }, [candidates])

  const cadenceLabel = (cadence: DetectedCadence): string => {
    switch (cadence) {
      case 'weekly':
        return t('bills.detected.cadenceWeekly', 'Weekly')
      case 'monthly':
        return t('bills.detected.cadenceMonthly', 'Monthly')
      case '84_day':
        return t('bills.detected.cadence84Day', 'Every 84 days')
      case 'quarterly':
        return t('bills.detected.cadenceQuarterly', 'Quarterly')
      case 'yearly':
        return t('bills.detected.cadenceYearly', 'Yearly')
    }
  }

  const handleDecision = async (
    candidate: DetectedSubscription,
    decision: 'ignored' | 'not_subscription',
  ) => {
    if (!userId || busyFingerprint) return
    setBusyFingerprint(candidate.fingerprint)
    try {
      const { previous, current } = await subscriptionDecisionRepo.setDecision({
        userId,
        fingerprint: candidate.fingerprint,
        payeeNorm: candidate.payeeNorm,
        decision,
        lastAmountMinor: candidate.latestAmountMinor,
        currency: candidate.currency,
      })

      const message =
        decision === 'ignored'
          ? t('bills.detected.ignoredToast', {
              name: candidate.displayName,
              defaultValue: `Ignored ${candidate.displayName}`,
            })
          : t('bills.detected.notSubToast', {
              name: candidate.displayName,
              defaultValue: `Marked ${candidate.displayName} as not a subscription`,
            })

      useToastStore.getState().showToast({
        message,
        type: 'info',
        durationMs: 6000,
        action: {
          label: t('common.undo', 'Undo'),
          onClick: () => {
            void subscriptionDecisionRepo.restoreDecision(previous, current.id)
          },
        },
      })
    } finally {
      setBusyFingerprint(null)
    }
  }

  if (isLoading) {
    return (
      <div className="space-y-3" aria-busy="true">
        <SkeletonRow />
        <SkeletonRow />
      </div>
    )
  }

  if (candidates.length === 0) {
    return (
      <EmptyState
        icon={<Sparkles size={24} />}
        title={t('bills.detected.emptyTitle', 'No new subscriptions detected')}
        description={t(
          'bills.detected.emptyDesc',
          'We scan your past expenses locally for repeating charges. Anything already tracked as a bill or dismissed stays hidden.',
        )}
      />
    )
  }

  return (
    <div className="space-y-4 stagger-in">
      {/* Compact estimate summary grouped by original currency */}
      <Card className="p-3.5 sm:p-4 rounded-2xl border-border/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Sparkles size={16} className="text-primary shrink-0" aria-hidden="true" />
            <h3 className="text-sm font-bold text-text">
              {t('bills.detected.summaryTitle', {
                count: candidates.length,
                defaultValue: `${candidates.length} possible subscription(s)`,
              })}
            </h3>
          </div>
          <p className="text-xs text-text-muted mt-0.5">
            {t(
              'bills.detected.summaryHint',
              'Detected locally from repeating charges. Nothing is added automatically.',
            )}
          </p>
        </div>

        <div className="flex flex-wrap gap-4 shrink-0">
          {totalsByCurrency.map(([currency, totals]) => (
            <div key={currency} className="flex items-center gap-4 text-xs">
              <div>
                <span className="block text-text-muted">
                  {t('bills.detected.estMonthly', 'Est. monthly')}
                </span>
                <Amount
                  minor={totals.monthlyMinor}
                  currency={currency}
                  tone="neutral"
                  showSign={false}
                  className="text-sm font-bold text-text whitespace-nowrap tabular-nums"
                />
              </div>
              <div>
                <span className="block text-text-muted">
                  {t('bills.detected.estYearly', 'Est. yearly')}
                </span>
                <Amount
                  minor={totals.yearlyMinor}
                  currency={currency}
                  tone="neutral"
                  showSign={false}
                  className="text-sm font-bold text-text whitespace-nowrap tabular-nums"
                />
              </div>
            </div>
          ))}
        </div>
      </Card>

      {/* Candidate cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {candidates.map((candidate) => {
          const category = candidate.categoryId ? categoryMap.get(candidate.categoryId) : undefined
          const account = accountMap.get(candidate.accountId)
          const isBusy = busyFingerprint === candidate.fingerprint

          return (
            <Card
              key={candidate.fingerprint}
              className="p-4 rounded-2xl border-border/60 hover:border-primary/40 transition-colors flex flex-col justify-between gap-3"
              data-testid={`detected-sub-${candidate.payeeNorm}`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <CategoryIcon
                    icon={category?.icon}
                    color={category?.color}
                    size="md"
                  />
                  <div className="min-w-0">
                    <h4 className="font-bold text-[15px] text-text truncate">
                      {candidate.displayName}
                    </h4>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                      <Badge variant="neutral" size="sm">
                        {cadenceLabel(candidate.cadence)}
                      </Badge>
                      {candidate.priceIncrease && (
                        <Badge variant="warning" size="sm" data-testid="price-increase-badge">
                          <TrendingUp size={12} aria-hidden="true" />
                          <span>
                            {t('bills.detected.priceUp', {
                              percent: candidate.priceIncrease.deltaPercent,
                              defaultValue: `+${candidate.priceIncrease.deltaPercent}%`,
                            })}
                          </span>
                        </Badge>
                      )}
                      {candidate.missedCycleDetected && (
                        <Badge variant="outline" size="sm">
                          <AlertTriangle size={12} aria-hidden="true" />
                          <span>{t('bills.detected.missedCycle', '1 missed cycle')}</span>
                        </Badge>
                      )}
                    </div>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <Amount
                    minor={candidate.latestAmountMinor}
                    currency={candidate.currency}
                    tone="neutral"
                    showSign={false}
                    className="text-base font-bold text-text whitespace-nowrap tabular-nums block"
                  />
                  <span className="text-xs text-text-muted whitespace-nowrap tabular-nums block">
                    {t('bills.detected.perYearSuffix', 'yr')}:{' '}
                    <Amount
                      minor={candidate.yearlyCostMinor}
                      currency={candidate.currency}
                      tone="muted"
                      showSign={false}
                      size="xs"
                      className="inline whitespace-nowrap tabular-nums"
                    />
                  </span>
                </div>
              </div>

              {/* Explanation row */}
              <div className="text-xs text-text-muted space-y-1">
                <p>
                  {t('bills.detected.reasonCharges', {
                    count: candidate.occurrenceCount,
                    days: candidate.averageGapDays,
                    defaultValue: `${candidate.occurrenceCount} charges ~${candidate.averageGapDays} days apart`,
                  })}
                  {account?.name ? ` • ${account.name}` : ''}
                  {` (${candidate.currency})`}
                </p>
                {candidate.priceIncrease && (
                  <p className="text-warning font-medium">
                    {t('bills.detected.priceIncreaseDetail', 'Changed from')}{' '}
                    <Amount
                      minor={candidate.priceIncrease.previousMinor}
                      currency={candidate.currency}
                      tone="muted"
                      showSign={false}
                      size="xs"
                      className="inline whitespace-nowrap tabular-nums text-warning"
                    />{' '}
                    →{' '}
                    <Amount
                      minor={candidate.priceIncrease.latestMinor}
                      currency={candidate.currency}
                      tone="muted"
                      showSign={false}
                      size="xs"
                      className="inline whitespace-nowrap tabular-nums text-warning font-semibold"
                    />
                  </p>
                )}
                <p className="flex items-center gap-1.5">
                  <Calendar size={12} aria-hidden="true" className="shrink-0" />
                  <span>
                    {t('bills.detected.lastAndNext', {
                      last: formatDayLabel(candidate.lastChargedOn, locale),
                      next: formatDayLabel(candidate.nextExpectedOn, locale),
                      defaultValue: `Last ${formatDayLabel(candidate.lastChargedOn, locale)} • Next ${formatDayLabel(candidate.nextExpectedOn, locale)}`,
                    })}
                  </span>
                </p>
              </div>

              {/* Actions — >=44px touch targets */}
              <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-border/50">
                <Button
                  variant="primary"
                  size="sm"
                  className="min-h-[44px] flex-1 sm:flex-none whitespace-nowrap"
                  leftIcon={<Plus size={15} />}
                  disabled={isBusy}
                  onClick={() => onAddToBills(candidate)}
                >
                  {t('bills.detected.addToBills', 'Add to Bills')}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="min-h-[44px] whitespace-nowrap"
                  leftIcon={<EyeOff size={14} />}
                  disabled={isBusy || !userId}
                  onClick={() => handleDecision(candidate, 'ignored')}
                >
                  {t('bills.detected.ignore', 'Ignore')}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="min-h-[44px] whitespace-nowrap text-text-muted hover:text-danger"
                  leftIcon={<Ban size={14} />}
                  disabled={isBusy || !userId}
                  onClick={() => handleDecision(candidate, 'not_subscription')}
                >
                  {t('bills.detected.notSubscription', 'Not a sub')}
                </Button>
              </div>
            </Card>
          )
        })}
      </div>
    </div>
  )
}
