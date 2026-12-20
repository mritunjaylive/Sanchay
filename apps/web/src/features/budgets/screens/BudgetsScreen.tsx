import React, { useState, useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useTranslation } from 'react-i18next'
import { db } from '../../../db/db'
import { useAllTransactions } from '../../../db/transactionStore'
import { budgetRepo } from '../../../db/repositories/budgetRepo'
import { useAuthStore } from '../../auth/stores/authStore'
import { useSettingsStore } from '../../settings/stores/settingsStore'
import { calculateBudgetStatus, getEffectiveBudget } from '../../../domain/budgets'
import {
  addOneMonth,
  subtractOneMonth,
  periodForLabel,
  todayLocal,
  daysBetween,
  formatYearMonthLabel,
} from '../../../domain/dates'
import { formatMoney, parseAmountToMinor, minorToDecimalString } from '../../../lib/money'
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
  ProgressBar,
  ProgressRing,
  CategoryIcon,
  EmptyState,
  SkeletonCard,
  confirmDialog,
} from '../../../ui'
import {
  Plus,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  PiggyBank,
  PieChart,
  Pencil,
  Trash2,
} from 'lucide-react'
import type { Budget, Category } from '@sanchay/shared'
import { PlanHeader } from '../../plan/components/PlanHeader'
import { cn } from '../../../lib/cn'

export default function BudgetsScreen() {
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.session?.user)
  const { baseCurrency, locale } = useSettingsStore()
  const monthStartDay = useAuthStore((s) => s.profile?.monthStartDay) ?? 1

  const todayStr = useMemo(() => todayLocal(), [])
  const [currentMonth, setCurrentMonth] = useState(() => todayStr.substring(0, 7)) // YYYY-MM
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingBudget, setEditingBudget] = useState<Budget | null>(null)

  // Form fields
  const [selectedCategory, setSelectedCategory] = useState<string>('overall')
  const [amountStr, setAmountStr] = useState('')
  const [rollover, setRollover] = useState(false)
  const [thresholdPercent, setThresholdPercent] = useState('80')

  // Reactive DB queries
  const allBudgets = useLiveQuery(() => db.budgets.filter((b) => !b.deletedAt).toArray(), [])
  const categories = useLiveQuery(() => db.categories.filter((c) => !c.deletedAt).toArray(), [])
  const transactions = useAllTransactions()
  const transactionSplits = useLiveQuery(() => db.transactionSplits.filter((s) => !s.deletedAt).toArray(), [])

  const isLoading = allBudgets === undefined || categories === undefined || transactions === undefined

  const uniqueExpenseCategories = useMemo(() => {
    if (!categories) return []
    const seen = new Set<string>()
    const list: Category[] = []
    for (const c of categories) {
      if (user?.id && c.userId && c.userId !== user.id) continue
      if (c.kind !== 'expense') continue
      const norm = c.name.trim().toLowerCase()
      if (!seen.has(norm)) {
        seen.add(norm)
        list.push(c)
      }
    }
    return list
  }, [categories, user?.id])

  const categoryMap = useMemo(() => {
    const map = new Map<string, Category>()
    categories?.forEach((c) => map.set(c.id, c))
    return map
  }, [categories])

  // Get effective budgets for the selected month
  const activeBudgetStatuses = useMemo(() => {
    if (!allBudgets || !transactions) return []

    // 1. Overall budget (categoryId === null)
    const overallEffective = getEffectiveBudget(allBudgets, null, currentMonth)
    const list: Budget[] = []
    if (overallEffective) list.push(overallEffective)

    // 2. Category budgets
    const categoryIds = Array.from(new Set(allBudgets.map((b) => b.categoryId).filter(Boolean))) as string[]
    for (const catId of categoryIds) {
      const eff = getEffectiveBudget(allBudgets, catId, currentMonth)
      if (eff) list.push(eff)
    }

    return list.map((b) =>
      calculateBudgetStatus(
        b,
        allBudgets,
        transactions,
        `${currentMonth}-01`,
        monthStartDay,
        todayStr,
        categories ?? [],
        transactionSplits ?? [],
      ),
    )
  }, [allBudgets, transactions, categories, transactionSplits, currentMonth, monthStartDay, todayStr])

  // Aggregate stats across all budgets
  const aggregate = useMemo(() => {
    if (activeBudgetStatuses.length === 0) return null

    let totalBudgetMinor = 0
    let totalSpentMinor = 0

    // If there is an overall budget, use it as total budget
    const overallItem = activeBudgetStatuses.find((item) => item.budget.categoryId === null)
    if (overallItem) {
      totalBudgetMinor = overallItem.budget.amountMinor + overallItem.rolloverAmountMinor
      totalSpentMinor = overallItem.spentMinor
    } else {
      for (const item of activeBudgetStatuses) {
        totalBudgetMinor += item.budget.amountMinor + item.rolloverAmountMinor
        totalSpentMinor += item.spentMinor
      }
    }

    const remainingMinor = Math.max(0, totalBudgetMinor - totalSpentMinor)
    const percentUsed = totalBudgetMinor > 0 ? Math.round((totalSpentMinor / totalBudgetMinor) * 100) : 0

    // Days left in current period
    const { end: monthEnd } = periodForLabel(currentMonth, monthStartDay)
    const daysLeft = Math.max(1, daysBetween(todayStr, monthEnd) + 1)
    const dailyMinor = Math.round(remainingMinor / daysLeft)

    return {
      totalBudgetMinor,
      totalSpentMinor,
      remainingMinor,
      percentUsed,
      daysLeft,
      dailyMinor,
    }
  }, [activeBudgetStatuses, currentMonth, monthStartDay, todayStr])

  const openCreateModal = () => {
    setEditingBudget(null)
    setSelectedCategory('overall')
    setAmountStr('')
    setRollover(false)
    setThresholdPercent('80')
    setIsModalOpen(true)
  }

  const handleEdit = (budget: Budget) => {
    setEditingBudget(budget)
    setSelectedCategory(budget.categoryId ?? 'overall')
    setAmountStr(minorToDecimalString(budget.amountMinor, baseCurrency))
    setRollover(budget.rollover)
    setThresholdPercent((budget.alertThresholds?.[0] ?? 80).toString())
    setIsModalOpen(true)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user || !amountStr.trim()) return

    const amountMinor = parseAmountToMinor(amountStr, baseCurrency)
    const catId = selectedCategory === 'overall' ? null : selectedCategory
    const notifyThreshold = parseInt(thresholdPercent, 10) || 80

    if (editingBudget) {
      await budgetRepo.update(editingBudget.id, {
        amountMinor,
        rollover,
        alertThresholds: [notifyThreshold, 100],
      })
    } else {
      await budgetRepo.create({
        userId: user.id,
        categoryId: catId,
        amountMinor,
        effectiveFrom: currentMonth,
        rollover,
        alertThresholds: [notifyThreshold, 100],
      })
    }

    setIsModalOpen(false)
  }

  const handleDelete = async (budgetId: string) => {
    const confirmed = await confirmDialog({
      title: t('budgets.deleteTitle', 'End Budget'),
      message: t('budgets.deleteConfirm', 'End this budget?'),
      confirmLabel: t('common.delete', 'Delete'),
      variant: 'danger',
    })
    if (confirmed) {
      await budgetRepo.delete(budgetId)
    }
  }

  if (isLoading) {
    return (
      <Page width="default" className="space-y-6">
        <div className="flex items-center justify-between">
          <div className="h-8 w-32 bg-surface-elevated animate-pulse rounded-lg" />
          <div className="h-9 w-28 bg-surface-elevated animate-pulse rounded-xl" />
        </div>
        <SkeletonCard className="h-44" />
        <SkeletonCard className="h-32" />
        <SkeletonCard className="h-32" />
      </Page>
    )
  }

  return (
    <Page width="default" className="space-y-3 sm:space-y-5 pb-20 sm:pb-16">
      <PlanHeader />
      {/* Header & Month Switcher */}
      <PageHeader
        title={t('budgets.title', 'Budgets')}
        subtitle={t('budgets.subtitle', 'Track category spending limits and monitor rollovers')}
        hideTitleOnMobile
        hideSubtitleOnMobile
        actions={
          <div className="w-full sm:w-auto flex items-center justify-between sm:justify-end gap-2">
            {/* Month Navigation */}
            <div className="flex items-center gap-0.5 bg-surface-elevated border border-border/80 rounded-xl p-0.5 shadow-xs">
              <button
                type="button"
                onClick={() => setCurrentMonth(subtractOneMonth(currentMonth))}
                className="p-1.5 min-h-[36px] min-w-[32px] flex items-center justify-center rounded-lg text-text-muted hover:text-text hover:bg-surface-overlay transition-colors"
                aria-label="Previous month"
              >
                <ChevronLeft size={16} />
              </button>
              <span className="px-1.5 text-xs font-bold text-text min-w-[72px] text-center whitespace-nowrap">
                {formatYearMonthLabel(currentMonth, locale)}
              </span>
              <button
                type="button"
                onClick={() => setCurrentMonth(addOneMonth(currentMonth))}
                className="p-1.5 min-h-[36px] min-w-[32px] flex items-center justify-center rounded-lg text-text-muted hover:text-text hover:bg-surface-overlay transition-colors"
                aria-label="Next month"
              >
                <ChevronRight size={16} />
              </button>
            </div>

            <Button
              variant="primary"
              size="sm"
              leftIcon={<Plus size={16} />}
              onClick={openCreateModal}
            >
              {t('budgets.setBudget', 'Set Budget')}
            </Button>
          </div>
        }
      />

      {/* Desktop Split: Left Overall Overview Rail + Right Budget Categories */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 sm:gap-5 items-start">
      {aggregate && (
        <Card variant="hero" className="lg:col-span-4 lg:sticky lg:top-4 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-4">
            <div className="space-y-2 min-w-0">
              <span className="text-xs font-semibold text-text-muted block">
                {t('budgets.overallBudget', 'Total Budget Overview')}
              </span>
              <div className="flex items-baseline gap-2 flex-wrap">
                <Amount
                  minor={aggregate.remainingMinor}
                  currency={baseCurrency}
                  showSign={false}
                  size="lg"
                  className="font-bold text-text"
                />
                <span className="text-xs font-semibold text-text-muted">
                  {t('budget.remaining', 'remaining')}
                </span>
              </div>

              <p className="text-xs text-text-muted">
                <Amount
                  minor={aggregate.dailyMinor}
                  currency={baseCurrency}
                  showSign={false}
                  className="font-semibold inline text-xs text-text"
                />{' '}
                / day for {aggregate.daysLeft}d left
              </p>

              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs pt-1">
                <span>
                  {t('budgets.budgetLabel', 'Budget')}:{' '}
                  <Amount
                    minor={aggregate.totalBudgetMinor}
                    currency={baseCurrency}
                    showSign={false}
                    className="font-bold inline text-xs text-text"
                  />
                </span>
                <span>
                  {t('budgets.spentLabel', 'Spent')}:{' '}
                  <Amount
                    minor={aggregate.totalSpentMinor}
                    currency={baseCurrency}
                    tone="danger"
                    showSign={false}
                    className="font-bold inline text-xs"
                  />
                </span>
              </div>
            </div>

            <div className="shrink-0 flex items-center justify-center">
              <ProgressRing
                value={aggregate.percentUsed}
                size={76}
                strokeWidth={7}
                tone={
                  aggregate.percentUsed > 100
                    ? 'danger'
                    : aggregate.percentUsed > 80
                    ? 'warning'
                    : 'primary'
                }
              >
                <div className="text-center">
                  <span className="text-xs font-bold text-text block">
                    {aggregate.percentUsed}%
                  </span>
                  <span className="text-xs text-text-muted block">
                    used
                  </span>
                </div>
              </ProgressRing>
            </div>
          </div>
        </Card>
      )}

      {/* Budgets List */}
      <div className={aggregate ? 'lg:col-span-8' : 'lg:col-span-12'}>
      {activeBudgetStatuses.length === 0 ? (
        <EmptyState
          icon={<PieChart size={24} />}
          title={t('budgets.noBudgets', 'No budgets set for this month')}
          description={t(
            'budgets.createHint',
            'Create category spending caps to control expenses and save more.',
          )}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-4">
          {activeBudgetStatuses.map((item) => {
            const isOverall = item.budget.categoryId === null
            const category = item.budget.categoryId ? categoryMap.get(item.budget.categoryId) : undefined
            const title = isOverall
              ? t('budgets.overallBudget', 'Overall Budget')
              : category?.name ?? 'Category'

            const isOver = item.status === 'over'
            const isWarning = item.status === 'warning'
            const tone = isOver ? 'danger' : isWarning ? 'warning' : 'primary'

            const remainingMinor = Math.max(0, item.budget.amountMinor + item.rolloverAmountMinor - item.spentMinor)

            return (
              <Card key={item.budget.id} className="p-5 space-y-4 rounded-2xl border-border/60">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div className="shrink-0">
                      {isOverall ? (
                        <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                          <PieChart size={20} />
                        </div>
                      ) : (
                        <CategoryIcon
                          icon={category?.icon}
                          color={category?.color}
                          size="md"
                        />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <h3 className="text-[15px] sm:text-base font-bold text-text truncate">{title}</h3>
                      <div className="flex flex-wrap gap-1.5 mt-1">
                        {item.budget.rollover && (
                          <Badge variant="neutral" size="sm" title="Rollover enabled">
                            <RotateCcw size={11} className="mr-1" />
                            <span>{t('budgets.rollover', 'Rollover')}</span>
                          </Badge>
                        )}
                        <Badge variant={isOver ? 'danger' : isWarning ? 'warning' : 'success'} size="sm">
                          {item.percentUsed}%
                        </Badge>
                      </div>

                      {item.rolloverAmountMinor > 0 && (
                        <p className="text-xs text-text-muted mt-1">
                          +{formatMoney(item.rolloverAmountMinor, baseCurrency, locale)}{' '}
                          {t('budgets.carriedOver', 'carried from last month')}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleEdit(item.budget)}
                      aria-label={t('common.edit', 'Edit')}
                      className="text-xs text-primary font-semibold w-8 h-8 p-0 sm:w-auto sm:h-8 sm:px-2"
                    >
                      <Pencil size={14} className="sm:hidden" />
                      <span className="hidden sm:inline">{t('common.edit', 'Edit')}</span>
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleDelete(item.budget.id)}
                      aria-label={t('common.delete', 'Delete')}
                      className="text-xs text-danger font-semibold w-8 h-8 p-0 sm:w-auto sm:h-8 sm:px-2"
                    >
                      <Trash2 size={14} className="sm:hidden" />
                      <span className="hidden sm:inline">{t('common.delete', 'Delete')}</span>
                    </Button>
                  </div>
                </div>

                {/* Progress Bar */}
                <ProgressBar
                  value={item.percentUsed}
                  max={100}
                  tone={tone}
                />

                {/* Spent / Limit & Remaining Info */}
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-xs pt-1 border-t border-border/30">
                  <span className="text-text-muted">
                    {isOver ? (
                      <span className="text-danger font-semibold">
                        Over budget by{' '}
                        <Amount
                          minor={item.spentMinor - (item.budget.amountMinor + item.rolloverAmountMinor)}
                          currency={baseCurrency}
                          tone="danger"
                          showSign={false}
                          className="font-bold inline text-xs"
                        />
                      </span>
                    ) : (
                      <span>
                        <Amount
                          minor={remainingMinor}
                          currency={baseCurrency}
                          showSign={false}
                          className="font-bold inline text-xs text-text"
                        />{' '}
                        left
                      </span>
                    )}
                  </span>

                  <div className="flex items-center gap-1.5 font-medium text-text-muted">
                    <Amount
                      minor={item.spentMinor}
                      currency={baseCurrency}
                      showSign={false}
                      className="font-semibold inline text-xs text-text"
                    />
                    <span>/</span>
                    <Amount
                      minor={item.budget.amountMinor + item.rolloverAmountMinor}
                      currency={baseCurrency}
                      showSign={false}
                      className="font-semibold inline text-xs text-text-muted"
                    />
                  </div>
                </div>
              </Card>
            )
          })}
        </div>
      )}
      </div>
      </div>

      {/* Add / Edit Budget Modal */}
      <BottomSheet
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingBudget ? t('budgets.editBudget', 'Edit Budget') : t('budgets.setBudget', 'Set Budget')}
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
            <Button type="submit" form="budget-form" variant="primary" className="flex-1 sm:flex-none h-11 sm:h-10">
              {t('common.save', 'Save')}
            </Button>
          </SheetFooterActions>
        }
      >
        <form id="budget-form" onSubmit={handleSave} className="space-y-4">
          <Select
            label={t('transaction.category', 'Category')}
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            disabled={Boolean(editingBudget)}
            options={[
              { value: 'overall', label: t('budgets.overallBudget', 'Overall (All Categories)') },
              ...uniqueExpenseCategories.map((c) => ({ value: c.id, label: c.name })),
            ]}
          />

          <Input
            type="text"
            inputMode="decimal"
            label={t('transaction.amount', 'Monthly Budget Amount')}
            placeholder="e.g. 15000"
            value={amountStr}
            onChange={(e) => setAmountStr(e.target.value)}
            required
          />

          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Alert Threshold"
              value={thresholdPercent}
              onChange={(e) => setThresholdPercent(e.target.value)}
              options={[
                { value: '50', label: '50%' },
                { value: '70', label: '70%' },
                { value: '80', label: '80%' },
                { value: '90', label: '90%' },
                { value: '100', label: '100%' },
              ]}
            />

            <div className="flex items-center pt-6">
              <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-text">
                <input
                  type="checkbox"
                  checked={rollover}
                  onChange={(e) => setRollover(e.target.checked)}
                  className="w-4 h-4 rounded border-border text-primary focus:ring-primary"
                />
                <span>Rollover unused</span>
              </label>
            </div>
          </div>
        </form>
      </BottomSheet>
    </Page>
  )
}
