import React from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Activity, Info, Sliders } from 'lucide-react'
import { Button, Card, Input, Select } from '../../../ui'
import type { InputOrder, TimeInputMode } from '../stores/settingsStore'

export interface AdvancedSettingsProps {
  monthStartDay: string
  onMonthStartChange: (dayStr: string) => void
  subcategoriesEnabled: boolean
  setSubcategoriesEnabled: (enabled: boolean) => void
  inputOrder: InputOrder
  setInputOrder: (order: InputOrder) => void
  timeInputMode: TimeInputMode
  setTimeInputMode: (mode: TimeInputMode) => void
  showDescriptionInList: boolean
  setShowDescriptionInList: (show: boolean) => void
  autocompleteEnabled: boolean
  setAutocompleteEnabled: (enabled: boolean) => void
  swipeActionsEnabled?: boolean
  setSwipeActionsEnabled?: (enabled: boolean) => void
  animationsEnabled?: boolean
  setAnimationsEnabled?: (enabled: boolean) => void
  useMarketValueInNetWorth: boolean
  setUseMarketValueInNetWorth: (enabled: boolean) => void
  onOpenDiagnostics: () => void
  onOpenRulesModal: () => void
  query?: string
}

function matchesQuery(q: string, keywords: string): boolean {
  if (!q) return true
  return keywords.toLowerCase().includes(q)
}

export function AdvancedSettings({
  monthStartDay,
  onMonthStartChange,
  subcategoriesEnabled,
  setSubcategoriesEnabled,
  inputOrder,
  setInputOrder,
  timeInputMode,
  setTimeInputMode,
  showDescriptionInList,
  setShowDescriptionInList,
  autocompleteEnabled,
  setAutocompleteEnabled,
  swipeActionsEnabled = true,
  setSwipeActionsEnabled,
  animationsEnabled = true,
  setAnimationsEnabled,
  useMarketValueInNetWorth,
  setUseMarketValueInNetWorth,
  onOpenDiagnostics,
  onOpenRulesModal,
  query = '',
}: AdvancedSettingsProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const q = query.trim().toLowerCase()

  const showCalendarDay = matchesQuery(
    q,
    'month start day salary cycle billing reporting net worth assets liabilities investment market value',
  )
  const showCategories = matchesQuery(
    q,
    'category categories income expense transfer subcategory tags rules auto categorization pattern matching',
  )
  const showWorkflow = matchesQuery(
    q,
    'input order time picker description ledger payee autocomplete entry swipe gesture row animation motion reduced motion performance',
  )
  const showDiagnostics = matchesQuery(q, 'sync diagnostics queue outbox error debug troubleshoot')

  if (!showCalendarDay && !showCategories && !showWorkflow && !showDiagnostics) {
    return null
  }

  return (
    <Card className="p-5 sm:p-6 space-y-6 rounded-2xl">
      <div className="flex items-center gap-2 pb-3 border-b border-border/60">
        <Sliders size={17} className="text-primary" />
        <div>
          <h2 className="text-sm sm:text-base font-bold text-text">
            {t('settings.advancedSection', 'Advanced Configuration')}
          </h2>
          <p className="text-xs text-text-muted">
            {t('settings.advancedDesc', 'Accounting cycle, categories, input ergonomics, and sync diagnostics')}
          </p>
        </div>
      </div>

      {showCalendarDay && (
        <div className="space-y-3">
          <Input
            type="number"
            min="1"
            max="28"
            label={t('settings.monthStartDay', 'Month Start Day (1 to 28)')}
            value={monthStartDay}
            onChange={(e) => onMonthStartChange(e.target.value)}
            helperText={t(
              'settings.monthStartPlainHelper',
              'Month Start Day: Aligns monthly totals with your salary date',
            )}
            className="sm:max-w-xs"
          />

          <div className="py-2.5 border-t border-border/50 sm:px-3.5 sm:py-2.5 flex items-center justify-between gap-3 text-xs sm:rounded-xl sm:border sm:border-border sm:bg-surface">
            <div>
              <span className="font-medium text-text block">
                {t('settings.useMarketValueInNetWorth', 'Use Current Value in Net Worth')}
              </span>
              <span className="text-xs text-text-muted">
                {t(
                  'settings.useMarketValueInNetWorthDesc',
                  'Count recorded market valuations for investment accounts instead of invested cost basis',
                )}
              </span>
            </div>
            <Button
              type="button"
              variant={useMarketValueInNetWorth ? 'primary' : 'outline'}
              size="sm"
              onClick={() => setUseMarketValueInNetWorth(!useMarketValueInNetWorth)}
              className="h-7 px-3 text-xs shrink-0"
            >
              {useMarketValueInNetWorth ? 'ON' : 'OFF'}
            </Button>
          </div>

          <div className="flex items-start gap-2 pt-2 border-t border-border/50 sm:rounded-xl sm:bg-surface sm:px-3.5 sm:py-2.5 sm:border sm:border-border/70 text-xs text-text-muted">
            <Info size={14} className="text-primary shrink-0 mt-0.5" />
            <span>
              {t(
                'settings.netWorthPlainHelper',
                'Total Net Worth: Assets minus credit card & loan balances (excluding archived or hidden accounts).',
              )}
            </span>
          </div>
        </div>
      )}

      {showCategories && (
        <div className="space-y-3 pt-4 border-t border-border/60">
          <span className="text-xs font-semibold text-text block">
            {t('settings.categoryRepeatSection', 'Category & Tag Configuration')}
          </span>
          <div className="divide-y divide-border/50 sm:divide-border/60 border-y border-border/60 sm:border sm:border-border sm:rounded-xl overflow-hidden sm:bg-surface">
            <button
              type="button"
              onClick={() => navigate('/categories?kind=income')}
              className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-medium text-text hover:bg-surface-overlay transition-colors"
            >
              <span>{t('settings.incomeCategorySetting', 'Income Category Setting')}</span>
              <span className="text-text-muted">→</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/categories?kind=expense')}
              className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-medium text-text hover:bg-surface-overlay transition-colors"
            >
              <span>{t('settings.expenseCategorySetting', 'Expense Category Setting')}</span>
              <span className="text-text-muted">→</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/categories?kind=transfer')}
              className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-medium text-text hover:bg-surface-overlay transition-colors"
            >
              <span>{t('settings.transferCategorySetting', 'Transfer Category Setting')}</span>
              <span className="text-text-muted">→</span>
            </button>
            <div className="px-3.5 py-2.5 flex items-center justify-between text-xs">
              <div>
                <span className="font-medium text-text block">
                  {t('settings.subcategorySetting', 'Subcategory')}
                </span>
                <span className="text-xs text-text-muted">
                  {t('settings.subcategorySettingDesc', 'Group subcategories inside parent categories')}
                </span>
              </div>
              <Button
                type="button"
                variant={subcategoriesEnabled ? 'primary' : 'outline'}
                size="sm"
                onClick={() => setSubcategoriesEnabled(!subcategoriesEnabled)}
                className="h-7 px-3 text-xs"
              >
                {subcategoriesEnabled ? 'ON' : 'OFF'}
              </Button>
            </div>
            <button
              type="button"
              onClick={() => navigate('/categories?tab=tags')}
              className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-medium text-text hover:bg-surface-overlay transition-colors"
            >
              <span>{t('settings.tagSettings', 'Tag Settings')}</span>
              <span className="text-text-muted">→</span>
            </button>
            <button
              type="button"
              onClick={onOpenRulesModal}
              className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-medium text-text hover:bg-surface-overlay transition-colors"
            >
              <span>{t('rules.title', 'Auto-Categorization Rules')}</span>
              <span className="text-text-muted">→</span>
            </button>
          </div>
        </div>
      )}

      {showWorkflow && (
        <div className="space-y-3 pt-4 border-t border-border/60">
          <span className="text-xs font-semibold text-text block">
            {t('settings.entryPreferences', 'Entry & Workflow Preferences')}
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <Select
                label={t('settings.inputOrder', 'Input Order')}
                value={inputOrder}
                onChange={(e) => setInputOrder(e.target.value as InputOrder)}
                options={[
                  { value: 'amount_first', label: t('settings.inputAmountFirst', 'From Amount') },
                  { value: 'category_first', label: t('settings.inputCategoryFirst', 'From Category') },
                ]}
              />
              <p className="text-xs text-text-muted mt-1">
                {t('settings.inputOrderHelper', 'Controls which field focuses first when logging a transaction')}
              </p>
            </div>
            <div>
              <Select
                label={t('settings.timeInputMode', 'Time Input Mode')}
                value={timeInputMode}
                onChange={(e) => setTimeInputMode(e.target.value as TimeInputMode)}
                options={[
                  { value: 'input_only_desc', label: t('settings.timeOnlyDesc', 'Show in Ledger Only') },
                  { value: 'always_show', label: t('settings.timeAlwaysShow', 'Always Show Time Picker') },
                  { value: 'off', label: t('settings.timeOff', 'Off') },
                ]}
              />
              <p className="text-xs text-text-muted mt-1">
                {t('settings.timeInputHelper', 'Decide whether timestamps are recorded and shown')}
              </p>
            </div>
            <div className="sm:col-span-2 flex flex-col justify-between gap-2 pt-3 border-t border-border/50 sm:p-3 sm:rounded-lg sm:border sm:border-border sm:bg-surface text-xs">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="adv-show-description" className="cursor-pointer flex-1">
                  <span className="font-medium text-text block">
                    {t('settings.showDescriptionInList', 'Show Description in Ledger')}
                  </span>
                  <span className="text-xs text-text-muted">
                    {t('settings.showDescHelper', 'Display transaction notes directly below payee lines')}
                  </span>
                </label>
                <input
                  id="adv-show-description"
                  type="checkbox"
                  checked={showDescriptionInList}
                  onChange={(e) => setShowDescriptionInList(e.target.checked)}
                  className="w-4 h-4 rounded border-border text-primary focus:ring-primary"
                />
              </div>
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-border/50">
                <label htmlFor="adv-autocomplete" className="cursor-pointer flex-1">
                  <span className="font-medium text-text block">
                    {t('settings.autocompleteEnabled', 'Payee Autocomplete')}
                  </span>
                  <span className="text-xs text-text-muted">
                    {t('settings.autocompleteHelper', 'Suggest frequent payees and matching categories locally')}
                  </span>
                </label>
                <input
                  id="adv-autocomplete"
                  type="checkbox"
                  checked={autocompleteEnabled}
                  onChange={(e) => setAutocompleteEnabled(e.target.checked)}
                  className="w-4 h-4 rounded border-border text-primary focus:ring-primary"
                />
              </div>
              {setSwipeActionsEnabled && (
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-border/50">
                  <label htmlFor="adv-swipe-actions" className="cursor-pointer flex-1">
                    <span className="font-medium text-text block">
                      {t('settings.swipeActionsEnabled', 'Transaction Swipe Gestures')}
                    </span>
                    <span className="text-xs text-text-muted">
                      {t(
                        'settings.swipeActionsHelper',
                        'Swipe left to delete or swipe right to edit/duplicate rows in the ledger',
                      )}
                    </span>
                  </label>
                  <input
                    id="adv-swipe-actions"
                    type="checkbox"
                    checked={swipeActionsEnabled}
                    onChange={(e) => setSwipeActionsEnabled(e.target.checked)}
                    className="w-4 h-4 rounded border-border text-primary focus:ring-primary"
                  />
                </div>
              )}
              {setAnimationsEnabled && (
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-border/50">
                  <label htmlFor="adv-animations-enabled" className="cursor-pointer flex-1">
                    <span className="font-medium text-text block">
                      {t('settings.animationsEnabled', 'Animations & Motion')}
                    </span>
                    <span className="text-xs text-text-muted">
                      {t(
                        'settings.animationsHelper',
                        'Animate numbers, transitions, and charts (off saves battery on older devices)',
                      )}
                    </span>
                  </label>
                  <input
                    id="adv-animations-enabled"
                    type="checkbox"
                    checked={animationsEnabled}
                    onChange={(e) => setAnimationsEnabled(e.target.checked)}
                    className="w-4 h-4 rounded border-border text-primary focus:ring-primary"
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {showDiagnostics && (
        <div className="pt-4 border-t border-border/60 flex items-center justify-between gap-3 flex-wrap">
          <div>
            <span className="text-xs font-semibold text-text block">
              {t('settings.syncDiagnosticsTitle', 'Sync Diagnostics')}
            </span>
            <span className="text-xs text-text-muted">
              {t('settings.syncDiagnosticsDesc', 'Inspect queued local mutations, failed retries, and sync state')}
            </span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            leftIcon={<Activity size={14} />}
            onClick={onOpenDiagnostics}
            className="h-8 text-xs"
          >
            {t('settings.openDiagnostics', 'Open Diagnostics')}
          </Button>
        </div>
      )}
    </Card>
  )
}
