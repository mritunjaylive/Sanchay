import React, { Suspense, lazy, useState, useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useTranslation } from 'react-i18next'
import { db } from '../../../db/db'
import { useAllTransactions } from '../../../db/transactionStore'
import { recurringRepo } from '../../../db/repositories/recurringRepo'
import { transactionRepo } from '../../../db/repositories/transactionRepo'
import { useAuthStore } from '../../auth/stores/authStore'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { occurrences } from '../../../domain/recurrence'
import { addOneMonth, todayLocal } from '../../../domain/dates'
import { fxService } from '../../fx/services/fxService'
import { uuidv5 } from '../../../lib/ids'
import { formatDayLabel } from '../../../lib/formatDayLabel'
import { formatMoney, minorToDecimalString, parseAmountToMinor } from '../../../lib/money'
import {
  Page,
  PageHeader,
  Card,
  Button,
  Input,
  Select,
  BottomSheet,
  SheetFooterActions,
  Badge,
  Amount,
  CategoryIcon,
  SegmentedControl,
  EmptyState,
  SkeletonCard,
  SkeletonRow,
  confirmDialog,
  toast,
} from '../../../ui'
import {
  Plus,
  Check,
  SkipForward,
  Receipt,
  Calendar,
  Clock,
  AlertCircle,
  Repeat,
  Trash2,
} from 'lucide-react'
import type { RecurringRule, RecurringFreq, RecurringMode, TransactionType, Category, Account } from '@sanchay/shared'
import type { DetectedSubscription } from '../../../domain/subscriptions'
import { PlanHeader } from '../../plan/components/PlanHeader'
import { cn } from '../../../lib/cn'

const DetectedSubscriptionsTab = lazy(() => import('../components/DetectedSubscriptionsTab'))

export default function BillsScreen() {
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.session?.user)
  const { baseCurrency, locale } = useSettingsStore()

  const [activeTab, setActiveTab] = useState<'upcoming' | 'rules' | 'detected'>('upcoming')
  const [isModalOpen, setIsModalOpen] = useState(false)

  const todayStr = useMemo(() => todayLocal(), [])
  const next30DaysStr = useMemo(() => addOneMonth(todayStr), [todayStr])

  // Form fields
  const [title, setTitle] = useState('')
  const [type, setType] = useState<TransactionType>('expense')
  const [amountStr, setAmountStr] = useState('')
  const [accountId, setAccountId] = useState('')
  const [toAccountId, setToAccountId] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [freq, setFreq] = useState<RecurringFreq>('monthly')
  const [interval, setInterval] = useState('1')
  const [mode, setMode] = useState<RecurringMode>('remind_only')
  const [startDate, setStartDate] = useState(todayStr)

  // DB queries
  const rules = useLiveQuery(() => db.recurringRules.filter((r) => !r.deletedAt).toArray(), [])
  const overrides = useLiveQuery(() => db.recurringOverrides.filter((o) => !o.deletedAt).toArray(), [])
  const accounts = useLiveQuery(() => db.accounts.filter((a) => !a.deletedAt).sortBy('sortOrder'), [])
  const categories = useLiveQuery(() => db.categories.filter((c) => !c.deletedAt).sortBy('sortOrder'), [])
  const transactions = useAllTransactions()

  const isLoading =
    rules === undefined ||
    accounts === undefined ||
    categories === undefined ||
    transactions === undefined

  const uniqueRelevantCategories = useMemo(() => {
    if (!categories) return []
    const seen = new Set<string>()
    const list: Category[] = []
    for (const c of categories) {
      if (user?.id && c.userId && c.userId !== user.id) continue
      if (c.kind !== type) continue
      const norm = c.name.trim().toLowerCase()
      if (!seen.has(norm)) {
        seen.add(norm)
        list.push(c)
      }
    }
    return list
  }, [categories, type, user?.id])

  const accountMap = useMemo(() => {
    const map = new Map<string, Account>()
    accounts?.forEach((a) => map.set(a.id, a))
    return map
  }, [accounts])

  const categoryMap = useMemo(() => {
    const map = new Map<string, Category>()
    categories?.forEach((c) => map.set(c.id, c))
    return map
  }, [categories])

  // Compute upcoming occurrences for the next 30 days
  const upcomingOccurrences = useMemo(() => {
    if (!rules || !overrides || !transactions) return []

    const items: Array<{
      rule: RecurringRule
      occurrenceDate: string
      isOverdue: boolean
      amountMinor: number
    }> = []

    for (const rule of rules) {
      const ruleOverrides = overrides.filter((o) => o.ruleId === rule.id)
      const dates = occurrences(rule, rule.startDate, next30DaysStr, ruleOverrides)

      for (const d of dates) {
        const override = ruleOverrides.find((o) => o.occurrenceDate === d)
        if (override?.action === 'skip') continue

        const isPaid = transactions.some(
          (tx) => tx.recurringRuleId === rule.id && tx.recurringOccurrenceDate === d,
        )
        if (isPaid) continue

        const amountMinor =
          override?.action === 'amount_changed' && override.newAmountMinor
            ? override.newAmountMinor
            : rule.amountMinor

        items.push({
          rule,
          occurrenceDate: d,
          isOverdue: d < todayStr,
          amountMinor,
        })
      }
    }

    return items.sort((a, b) => a.occurrenceDate.localeCompare(b.occurrenceDate))
  }, [rules, overrides, transactions, todayStr, next30DaysStr])

  const overdueBills = useMemo(
    () => upcomingOccurrences.filter((item) => item.isOverdue),
    [upcomingOccurrences],
  )
  const dueSoonBills = useMemo(
    () => upcomingOccurrences.filter((item) => !item.isOverdue),
    [upcomingOccurrences],
  )

  // Mark occurrence as paid
  const handleMarkPaid = async (rule: RecurringRule, occurrenceDate: string, amountMinor: number) => {
    if (!user) return

    const deterministicId = await uuidv5(rule.id, occurrenceDate)
    const ruleAccount = accountMap.get(rule.accountId)
    const ruleCurrency = ruleAccount?.currency ?? baseCurrency
    const fxRes = await fxService.convert(
      amountMinor,
      ruleCurrency,
      baseCurrency,
      occurrenceDate,
    )
    if (fxRes.status === 'unavailable' || fxRes.baseAmountMinor === null || fxRes.rate === null) {
      toast.error(
        t('transactions.fxRateUnavailable', {
          from: ruleCurrency,
          to: baseCurrency,
          defaultValue: `Exchange rate unavailable for ${ruleCurrency} → ${baseCurrency} on ${occurrenceDate}.`,
        }),
      )
      return
    }
    const { baseAmountMinor, rate: rateUsed } = fxRes

    let toAmountMinor: number | null = null
    if (rule.type === 'transfer') {
      const destAccount = rule.toAccountId ? accountMap.get(rule.toAccountId) : undefined
      if (destAccount && destAccount.currency !== ruleCurrency) {
        const conv = await fxService.convert(amountMinor, ruleCurrency, destAccount.currency, occurrenceDate)
        if (conv.status === 'unavailable' || conv.baseAmountMinor === null) {
          toast.error(
            t('transactions.fxRateUnavailable', {
              from: ruleCurrency,
              to: destAccount.currency,
              defaultValue: `Exchange rate unavailable for ${ruleCurrency} → ${destAccount.currency} on ${occurrenceDate}.`,
            }),
          )
          return
        }
        toAmountMinor = conv.baseAmountMinor
      } else {
        toAmountMinor = amountMinor
      }
    }

    await transactionRepo.create({
      id: deterministicId,
      userId: user.id,
      type: rule.type,
      accountId: rule.accountId,
      toAccountId: rule.toAccountId ?? null,
      amountMinor,
      toAmountMinor,
      baseAmountMinor,
      fxRate: rateUsed,
      occurredOn: occurrenceDate,
      occurredTime: null,
      categoryId: rule.categoryId,
      payee: rule.payee || rule.title,
      note: rule.note || t('bills.paidBillNote', { title: rule.title, defaultValue: `Paid bill: ${rule.title}` }),
      paymentMethod: null,
      adjustmentSign: null,
      recurringRuleId: rule.id,
      recurringOccurrenceDate: occurrenceDate,
      source: 'recurring',
    })
  }

  // Skip occurrence once
  const handleSkip = async (rule: RecurringRule, occurrenceDate: string) => {
    if (!user) return
    await recurringRepo.createOverride({
      userId: user.id,
      ruleId: rule.id,
      occurrenceDate,
      action: 'skip',
      newDate: null,
      newAmountMinor: null,
    })
  }

  const openCreateModal = () => {
    const firstId = accounts && accounts.length > 0 ? accounts[0]!.id : ''
    const resolvedAccountId = accountId || firstId
    setTitle('')
    setType('expense')
    setAmountStr('')
    setAccountId(resolvedAccountId)
    setCategoryId('')
    setFreq('monthly')
    setInterval('1')
    setMode('remind_only')
    setStartDate(todayStr)
    if (!toAccountId && accounts && accounts.length > 1) {
      const other = accounts.find((a) => a.id !== resolvedAccountId)
      if (other) setToAccountId(other.id)
    }
    setIsModalOpen(true)
  }

  const handleAddDetectedToBills = (candidate: DetectedSubscription) => {
    setTitle(candidate.displayName)
    setType('expense')
    setAmountStr(minorToDecimalString(candidate.latestAmountMinor, candidate.currency))
    setAccountId(candidate.accountId)
    setCategoryId(candidate.categoryId ?? '')
    setFreq(candidate.suggestedFreq)
    setInterval(String(candidate.suggestedInterval))
    setMode('remind_only')
    setStartDate(candidate.nextExpectedOn)
    setIsModalOpen(true)
  }

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user || !title.trim() || !amountStr.trim() || !accountId) return
    if (type === 'transfer' && (!toAccountId || toAccountId === accountId)) return

    const ruleAccount = accountMap.get(accountId)
    const amountMinor = parseAmountToMinor(amountStr, ruleAccount?.currency ?? baseCurrency)
    const intervalNum = parseInt(interval, 10) || 1

    await recurringRepo.createRule({
      userId: user.id,
      title: title.trim(),
      type: type as 'income' | 'expense' | 'transfer',
      accountId,
      toAccountId: type === 'transfer' ? toAccountId || null : null,
      amountMinor,
      categoryId: type === 'transfer' ? null : categoryId || null,
      payee: title.trim(),
      note: null,
      freq,
      interval: intervalNum,
      byWeekday: null,
      byMonthDay: null,
      startDate,
      endDate: null,
      maxCount: null,
      mode,
      remindDaysBefore: 3,
      pausedAt: null,
    })

    setIsModalOpen(false)
    setTitle('')
    setAmountStr('')
    setInterval('1')
    setFreq('monthly')
  }

  const handleDeleteRule = async (ruleId: string) => {
    const confirmed = await confirmDialog({
      title: t('bills.deleteTitle', 'Delete Recurring Rule'),
      message: t('bills.deleteConfirm', 'Delete this recurring rule?'),
      confirmLabel: t('common.delete', 'Delete'),
      variant: 'danger',
    })
    if (confirmed) {
      await recurringRepo.deleteRule(ruleId)
    }
  }

  if (isLoading) {
    return (
      <Page width="default" className="space-y-6">
        <SkeletonCard className="h-16" />
        <SkeletonRow />
        <SkeletonRow />
      </Page>
    )
  }

  const freqLabel = (f: RecurringFreq): string => {
    switch (f) {
      case 'daily':
        return t('bills.freqDaily', 'Daily')
      case 'weekly':
        return t('bills.freqWeekly', 'Weekly')
      case 'monthly':
        return t('bills.freqMonthly', 'Monthly')
      case 'yearly':
        return t('bills.freqYearly', 'Yearly')
    }
  }

  const modeLabel = (m: RecurringMode): string =>
    m === 'auto_post'
      ? t('bills.modeAutoPost', 'Auto-post')
      : t('bills.modeRemindOnly', 'Remind only')

  return (
    <Page width="default" className="space-y-3 sm:space-y-5 pb-20 sm:pb-16">
      <PlanHeader />
      {/* Header */}
      <PageHeader
        title={t('nav.bills', 'Bills & Recurring')}
        subtitle={t('bills.subtitle', 'Manage upcoming recurring payments, subscriptions, and reminders')}
        hideSubtitleOnMobile
        actions={
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Plus size={16} />}
            onClick={openCreateModal}
          >
            {t('bills.addRule', 'Add Rule')}
          </Button>
        }
      />

      {/* Summary Hero Card — hidden when zero rules & zero upcoming */}
      {((rules?.length ?? 0) > 0 || upcomingOccurrences.length > 0) && (
        <Card variant="hero" className="p-3.5 sm:p-5 flex items-center justify-between gap-3">
          <div>
            <span className="text-xs font-semibold text-text-muted block">
              {t('bills.upcomingBillsTitle', 'Upcoming Bills')}
            </span>
            <span className="text-xl sm:text-2xl font-extrabold text-text block mt-0.5">
              {t('bills.dueCount', {
                count: upcomingOccurrences.length,
                defaultValue: `${upcomingOccurrences.length} due`,
              })}
            </span>
            {overdueBills.length > 0 && (
              <span className="text-xs font-semibold text-danger mt-0.5 block">
                {t('bills.overdueCount', {
                  count: overdueBills.length,
                  defaultValue: `${overdueBills.length} overdue`,
                })}
              </span>
            )}
          </div>
          <div className="flex gap-4 sm:gap-6 text-xs text-text-muted shrink-0">
            <div>
              <span className="block font-medium">{t('bills.next30Days', 'Next 30d')}</span>
              <span className="font-bold text-text text-sm">{dueSoonBills.length}</span>
            </div>
            <div>
              <span className="block font-medium">{t('bills.activeRules', 'Active rules')}</span>
              <span className="font-bold text-text text-sm">{rules?.length ?? 0}</span>
            </div>
          </div>
        </Card>
      )}

      {/* Tabs */}
      <div className="max-w-md">
        <SegmentedControl
          options={[
            { value: 'upcoming', label: `${t('bills.tabUpcoming', 'Upcoming')} (${upcomingOccurrences.length})` },
            { value: 'rules', label: `${t('bills.tabRules', 'Rules')} (${rules?.length ?? 0})` },
            { value: 'detected', label: t('bills.tabDetected', 'Detected') },
          ]}
          value={activeTab}
          onChange={(val) => setActiveTab(val as 'upcoming' | 'rules' | 'detected')}
        />
      </div>

      {activeTab === 'detected' ? (
        <Suspense
          fallback={
            <div className="space-y-3" aria-busy="true">
              <SkeletonRow />
              <SkeletonRow />
            </div>
          }
        >
          <DetectedSubscriptionsTab
            userId={user?.id}
            transactions={transactions}
            accounts={accounts}
            categories={categories}
            rules={rules}
            accountMap={accountMap}
            categoryMap={categoryMap}
            todayStr={todayStr}
            locale={locale}
            onAddToBills={handleAddDetectedToBills}
          />
        </Suspense>
      ) : activeTab === 'upcoming' ? (
        upcomingOccurrences.length === 0 ? (
          <EmptyState
            icon={<Receipt size={24} />}
            title={t('bills.noUpcomingTitle', 'No upcoming bills')}
            description={t(
              'bills.noUpcomingDesc',
              "You don't have any bills or recurring payments due in the next 30 days.",
            )}
          />
        ) : (
          <div className="space-y-6 stagger-in">
            {/* Overdue Section */}
            {overdueBills.length > 0 && (
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold text-danger px-1">
                  <AlertCircle size={16} />
                  <span>
                    {t('bills.overdueSection', {
                      count: overdueBills.length,
                      defaultValue: `Overdue (${overdueBills.length})`,
                    })}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {overdueBills.map(({ rule, occurrenceDate, amountMinor }) => {
                    const category = rule.categoryId ? categoryMap.get(rule.categoryId) : undefined
                    const account = accountMap.get(rule.accountId)

                    return (
                      <Card
                        key={`${rule.id}-${occurrenceDate}`}
                        className="p-4 rounded-2xl border-danger/30 bg-danger/5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <CategoryIcon
                            icon={category?.icon}
                            color={category?.color}
                            size="md"
                          />
                          <div className="min-w-0">
                            <h4 className="font-bold text-[15px] text-text truncate">{rule.title}</h4>
                            <p className="text-xs text-danger font-semibold mt-0.5">
                              {t('bills.dueOverdueLabel', {
                                date: formatDayLabel(occurrenceDate, locale),
                                defaultValue: `Due ${formatDayLabel(occurrenceDate, locale)} • Overdue`,
                              })}
                            </p>
                            <span className="text-xs text-text-muted">
                              {account?.name}
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3 gap-y-1.5 shrink-0 pt-2.5 sm:pt-0 border-t sm:border-none border-border/40">
                          <Amount
                            minor={amountMinor}
                            currency={account?.currency ?? baseCurrency}
                            tone="danger"
                            showSign={false}
                            className="text-base font-bold"
                          />

                          <div className="flex items-center gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleSkip(rule, occurrenceDate)}
                              title={t('bills.skipOccurrence', 'Skip this occurrence')}
                              aria-label={t('bills.skipOccurrence', 'Skip this occurrence')}
                            >
                              <SkipForward size={14} />
                            </Button>
                            <Button
                              variant="primary"
                              size="sm"
                              leftIcon={<Check size={15} />}
                              onClick={() => handleMarkPaid(rule, occurrenceDate, amountMinor)}
                            >
                              {t('bills.markPaid', 'Mark Paid')}
                            </Button>
                          </div>
                        </div>
                      </Card>
                    )
                  })}
                </div>
              </div>
            )}

            {/* Upcoming Due Section */}
            {dueSoonBills.length > 0 && (
              <div className="space-y-3">
                <div className="text-xs font-semibold text-text-muted px-1">
                  {t('bills.upcomingNext30Days', {
                    count: dueSoonBills.length,
                    defaultValue: `Upcoming in next 30 days (${dueSoonBills.length})`,
                  })}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {dueSoonBills.map(({ rule, occurrenceDate, amountMinor }) => {
                    const category = rule.categoryId ? categoryMap.get(rule.categoryId) : undefined
                    const account = accountMap.get(rule.accountId)

                    return (
                      <Card
                        key={`${rule.id}-${occurrenceDate}`}
                        className="p-4 rounded-2xl border-border/60 hover:border-primary/40 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <CategoryIcon
                            icon={category?.icon}
                            color={category?.color}
                            size="md"
                          />
                          <div className="min-w-0">
                            <h4 className="font-bold text-[15px] text-text truncate">{rule.title}</h4>
                            <p className="text-xs text-text-muted mt-0.5">
                              {t('bills.dueWithAccount', {
                                date: formatDayLabel(occurrenceDate, locale),
                                account: account?.name ?? '',
                                defaultValue: `Due ${formatDayLabel(occurrenceDate, locale)} • ${account?.name ?? ''}`,
                              })}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3 gap-y-1.5 shrink-0 pt-2.5 sm:pt-0 border-t sm:border-none border-border/40">
                          <Amount
                            minor={amountMinor}
                            currency={account?.currency ?? baseCurrency}
                            tone="neutral"
                            showSign={false}
                            className="text-base font-bold text-text"
                          />

                          <div className="flex items-center gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleSkip(rule, occurrenceDate)}
                              title={t('bills.skipOccurrence', 'Skip this occurrence')}
                              aria-label={t('bills.skipOccurrence', 'Skip this occurrence')}
                            >
                              <SkipForward size={14} />
                            </Button>
                            <Button
                              variant="secondary"
                              size="sm"
                              leftIcon={<Check size={15} />}
                              onClick={() => handleMarkPaid(rule, occurrenceDate, amountMinor)}
                            >
                              {t('bills.markPaid', 'Mark Paid')}
                            </Button>
                          </div>
                        </div>
                      </Card>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
        )
      ) : (
        /* Rules List */
        rules?.length === 0 ? (
          <EmptyState
            icon={<Repeat size={24} />}
            title={t('bills.noRulesTitle', 'No recurring rules')}
            description={t(
              'bills.noRulesDesc',
              'Create recurring rules for rent, subscriptions, or salaries to automate tracking.',
            )}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {rules?.map((rule) => {
              const category = rule.categoryId ? categoryMap.get(rule.categoryId) : undefined
              const account = accountMap.get(rule.accountId)

              return (
                <Card
                  key={rule.id}
                  className="p-4 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <CategoryIcon
                      icon={category?.icon}
                      color={category?.color}
                      size="md"
                    />
                    <div className="min-w-0">
                      <h4 className="font-bold text-[15px] text-text truncate">{rule.title}</h4>
                      <p className="text-xs text-text-muted mt-0.5">
                        {(rule.interval ?? 1) > 1
                          ? `${t('bills.everyInterval', {
                              count: rule.interval,
                              freq: freqLabel(rule.freq),
                              defaultValue: `Every ${rule.interval} ${freqLabel(rule.freq)}`,
                            })}`
                          : freqLabel(rule.freq)}{' '}
                        • {account?.name} •{' '}
                        {t('bills.modeLabel', {
                          mode: modeLabel(rule.mode),
                          defaultValue: `Mode: ${modeLabel(rule.mode)}`,
                        })}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pt-2 sm:pt-0 border-t sm:border-none border-border/40">
                    <Amount
                      minor={rule.amountMinor}
                      currency={account?.currency ?? baseCurrency}
                      tone="neutral"
                      showSign={false}
                      className="text-[15px] font-bold text-text"
                    />

                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleDeleteRule(rule.id)}
                      title={t('bills.deleteRuleAria', 'Delete rule')}
                      aria-label={t('bills.deleteRuleAria', 'Delete rule')}
                    >
                      <Trash2 size={16} className="text-danger" />
                    </Button>
                  </div>
                </Card>
              )
            })}
          </div>
        )
      )}

      {/* Add Recurring Rule Modal */}
      <BottomSheet
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={t('bills.newRuleTitle', 'New Recurring Rule')}
        footer={
          <SheetFooterActions>
            <Button
              type="button"
              variant="outline"
              className="flex-1 sm:flex-none h-11 sm:h-10"
              onClick={() => setIsModalOpen(false)}
            >
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button type="submit" form="bill-rule-form" variant="primary" className="flex-1 sm:flex-none h-11 sm:h-10">
              {t('common.save', 'Save Rule')}
            </Button>
          </SheetFooterActions>
        }
      >
        <form id="bill-rule-form" onSubmit={handleSaveRule} className="space-y-4">
          <Input
            label={t('bills.ruleTitleLabel', 'Title / Description')}
            placeholder={t('bills.ruleTitlePlaceholder', 'e.g. Netflix, Rent, WiFi')}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />

          <div className="grid grid-cols-2 gap-3">
            <Select
              label={t('transactions.type', 'Type')}
              value={type}
              onChange={(e) => setType(e.target.value as TransactionType)}
              options={[
                { value: 'expense', label: t('transactions.expense', 'Expense') },
                { value: 'income', label: t('transactions.income', 'Income') },
                { value: 'transfer', label: t('transactions.transfer', 'Transfer') },
              ]}
            />

            <Input
              type="text"
              inputMode="decimal"
              label={t('transaction.amount', 'Amount')}
              placeholder="0.00"
              value={amountStr}
              onChange={(e) => setAmountStr(e.target.value)}
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Select
              label={t('transaction.account', 'Account')}
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              required
              options={
                accounts?.map((a) => ({
                  value: a.id,
                  label: a.currency !== baseCurrency ? `${a.name} (${a.currency})` : a.name,
                })) ?? []
              }
            />

            {type === 'transfer' ? (
              <Select
                label={t('transactions.toAccount', 'To Account')}
                value={toAccountId}
                onChange={(e) => setToAccountId(e.target.value)}
                required
                options={
                  accounts
                    ?.filter((a) => a.id !== accountId)
                    .map((a) => ({
                      value: a.id,
                      label: a.currency !== baseCurrency ? `${a.name} (${a.currency})` : a.name,
                    })) ?? []
                }
              />
            ) : (
              <Select
                label={t('transaction.category', 'Category')}
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                options={[
                  { value: '', label: t('bills.noCategory', '-- None --') },
                  ...uniqueRelevantCategories.map((c) => ({ value: c.id, label: c.name })),
                ]}
              />
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Select
              label={t('bills.frequencyLabel', 'Frequency')}
              value={freq}
              onChange={(e) => setFreq(e.target.value as RecurringFreq)}
              options={[
                { value: 'daily', label: t('bills.freqDaily', 'Daily') },
                { value: 'weekly', label: t('bills.freqWeekly', 'Weekly') },
                { value: 'monthly', label: t('bills.freqMonthly', 'Monthly') },
                { value: 'yearly', label: t('bills.freqYearly', 'Yearly') },
              ]}
            />

            <Input
              type="date"
              label={t('bills.startDateLabel', 'Start Date')}
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              required
            />
          </div>

          {(parseInt(interval, 10) || 1) > 1 && (
            <Input
              type="number"
              min={1}
              max={365}
              label={t('bills.intervalLabel', 'Repeat every (intervals)')}
              value={interval}
              onChange={(e) => setInterval(e.target.value)}
              required
            />
          )}
        </form>
      </BottomSheet>
    </Page>
  )
}
