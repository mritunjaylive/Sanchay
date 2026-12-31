import React from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  ChevronRight,
  Clock,
  FolderKanban,
  Layers,
  ListOrdered,
  MoveHorizontal,
  Sparkles,
  Tag,
  Text,
  Wand2,
} from 'lucide-react'
import { Button, Card } from '../../../ui'
import type { InputOrder, TimeInputMode } from '../stores/settingsStore'
import {
  SettingsOptionList,
  SettingsRow,
  SettingsSubPageHeader,
  SettingsValueChevron,
} from '../components/SettingsRow'

export interface TransactionsSectionProps {
  visibleRowIds: Set<string>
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
  swipeActionsEnabled: boolean
  setSwipeActionsEnabled: (enabled: boolean) => void
  onOpenRulesModal: () => void
  activeSub?: string | null
  onOpenSub?: (sub: string) => void
  onBackSub?: () => void
}

export function TransactionsSection({
  visibleRowIds,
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
  swipeActionsEnabled,
  setSwipeActionsEnabled,
  onOpenRulesModal,
  activeSub = null,
  onOpenSub,
  onBackSub,
}: TransactionsSectionProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()

  const showCategories = visibleRowIds.has('tx-categories')
  const showSubcategories = visibleRowIds.has('tx-subcategories')
  const showRules = visibleRowIds.has('tx-rules')
  const showInputOrder = visibleRowIds.has('tx-input-order')
  const showTimeMode = visibleRowIds.has('tx-time-mode')
  const showDesc = visibleRowIds.has('tx-show-desc')
  const showAutocomplete = visibleRowIds.has('tx-autocomplete')
  const showSwipe = visibleRowIds.has('tx-swipe')

  if (
    !showCategories &&
    !showSubcategories &&
    !showRules &&
    !showInputOrder &&
    !showTimeMode &&
    !showDesc &&
    !showAutocomplete &&
    !showSwipe
  ) {
    return null
  }

  if (activeSub === 'input-order' && onBackSub) {
    return (
      <div className="space-y-3">
        <SettingsSubPageHeader
          title={t('settings.inputOrder', 'Input Order')}
          onBack={onBackSub}
        />
        <Card className="rounded-[16px] overflow-hidden">
          <SettingsOptionList
            ariaLabel={t('settings.inputOrder', 'Input Order')}
            value={inputOrder}
            onChange={(v) => setInputOrder(v as InputOrder)}
            options={[
              {
                value: 'amount_first',
                label: t('settings.inputAmountFirst', 'Amount first (calc -> category)'),
              },
              {
                value: 'category_first',
                label: t('settings.inputCategoryFirst', 'Category first (category -> amount)'),
              },
            ]}
          />
        </Card>
      </div>
    )
  }

  if (activeSub === 'time-mode' && onBackSub) {
    return (
      <div className="space-y-3">
        <SettingsSubPageHeader
          title={t('settings.timeInputMode', 'Time Input Display')}
          onBack={onBackSub}
        />
        <Card className="rounded-[16px] overflow-hidden">
          <SettingsOptionList
            ariaLabel={t('settings.timeInputMode', 'Time Input Display')}
            value={timeInputMode}
            onChange={(v) => setTimeInputMode(v as TimeInputMode)}
            options={[
              {
                value: 'input_only_desc',
                label: t('settings.timeOnlyDesc', 'Show with description only'),
              },
              {
                value: 'always_show',
                label: t('settings.timeAlwaysShow', 'Always show time'),
              },
              {
                value: 'off',
                label: t('settings.timeOff', 'Hide time'),
              },
            ]}
          />
        </Card>
      </div>
    )
  }

  const inputOrderLabel =
    inputOrder === 'category_first'
      ? t('settings.inputCategoryFirst', 'Category first')
      : t('settings.inputAmountFirst', 'Amount first')

  const timeModeLabel =
    timeInputMode === 'always_show'
      ? t('settings.timeAlwaysShow', 'Always show time')
      : timeInputMode === 'off'
        ? t('settings.timeOff', 'Hide time')
        : t('settings.timeOnlyDesc', 'With description only')

  return (
    <div className="space-y-4">
      {(showCategories || showSubcategories || showRules) && (
        <Card className="rounded-[16px] divide-y divide-border/60 overflow-hidden">
          {showCategories && (
            <>
              <SettingsRow
                icon={<FolderKanban size={17} />}
                label={t('settings.incomeCategorySetting', 'Income Category Setting')}
                onClick={() => navigate('/categories?kind=income')}
                action={<ChevronRight size={16} className="text-text-muted" aria-hidden="true" />}
              />
              <SettingsRow
                icon={<FolderKanban size={17} />}
                label={t('settings.expenseCategorySetting', 'Expense Category Setting')}
                onClick={() => navigate('/categories?kind=expense')}
                action={<ChevronRight size={16} className="text-text-muted" aria-hidden="true" />}
              />
              <SettingsRow
                icon={<FolderKanban size={17} />}
                label={t('settings.transferCategorySetting', 'Transfer Category Setting')}
                onClick={() => navigate('/categories?kind=transfer')}
                action={<ChevronRight size={16} className="text-text-muted" aria-hidden="true" />}
              />
              <SettingsRow
                icon={<Tag size={17} />}
                label={t('settings.tagSettings', 'Tag Settings')}
                onClick={() => navigate('/categories?tab=tags')}
                action={<ChevronRight size={16} className="text-text-muted" aria-hidden="true" />}
              />
            </>
          )}

          {showSubcategories && (
            <SettingsRow
              icon={<Layers size={17} />}
              label={t('settings.subcategorySetting', 'Subcategories')}
              info={t('settings.subcategorySettingDesc', 'Group child categories under parent categories.')}
              action={
                <Button
                  type="button"
                  variant={subcategoriesEnabled ? 'primary' : 'outline'}
                  size="sm"
                  role="switch"
                  aria-checked={subcategoriesEnabled}
                  onClick={() => setSubcategoriesEnabled(!subcategoriesEnabled)}
                  className="min-h-[44px] sm:min-h-[34px] px-3 text-xs"
                >
                  {subcategoriesEnabled ? 'ON' : 'OFF'}
                </Button>
              }
            />
          )}

          {showRules && (
            <SettingsRow
              icon={<Wand2 size={17} />}
              label={t('rules.title', 'Auto-Categorization Rules')}
              info={t(
                'rules.desc',
                'Automatically assign category, account, and tags when logging, pasting SMS, or importing CSV.',
              )}
              onClick={onOpenRulesModal}
              action={<ChevronRight size={16} className="text-text-muted" aria-hidden="true" />}
            />
          )}
        </Card>
      )}

      {(showInputOrder || showTimeMode || showDesc || showAutocomplete || showSwipe) && (
        <Card className="rounded-[16px] divide-y divide-border/60 overflow-hidden">
          {showInputOrder && (
            <SettingsRow
              icon={<ListOrdered size={17} />}
              label={t('settings.inputOrder', 'Input Order')}
              onClick={() => onOpenSub?.('input-order')}
              action={<SettingsValueChevron value={inputOrderLabel} />}
            />
          )}

          {showTimeMode && (
            <SettingsRow
              icon={<Clock size={17} />}
              label={t('settings.timeInputMode', 'Time Input Display')}
              onClick={() => onOpenSub?.('time-mode')}
              action={<SettingsValueChevron value={timeModeLabel} />}
            />
          )}

          {showDesc && (
            <SettingsRow
              icon={<Text size={17} />}
              label={t('settings.showDescriptionInList', 'Show Description in Ledger')}
              info={t('settings.showDescHelper', 'Display transaction notes directly below payee lines')}
              action={
                <Button
                  type="button"
                  variant={showDescriptionInList ? 'primary' : 'outline'}
                  size="sm"
                  role="switch"
                  aria-checked={showDescriptionInList}
                  onClick={() => setShowDescriptionInList(!showDescriptionInList)}
                  className="min-h-[44px] sm:min-h-[34px] px-3 text-xs"
                >
                  {showDescriptionInList ? 'ON' : 'OFF'}
                </Button>
              }
            />
          )}

          {showAutocomplete && (
            <SettingsRow
              icon={<Sparkles size={17} />}
              label={t('settings.autocompleteEnabled', 'Payee Autocomplete')}
              info={t('settings.autocompleteHelper', 'Suggest frequent payees and matching categories locally')}
              action={
                <Button
                  type="button"
                  variant={autocompleteEnabled ? 'primary' : 'outline'}
                  size="sm"
                  role="switch"
                  aria-checked={autocompleteEnabled}
                  onClick={() => setAutocompleteEnabled(!autocompleteEnabled)}
                  className="min-h-[44px] sm:min-h-[34px] px-3 text-xs"
                >
                  {autocompleteEnabled ? 'ON' : 'OFF'}
                </Button>
              }
            />
          )}

          {showSwipe && (
            <SettingsRow
              icon={<MoveHorizontal size={17} />}
              label={t('settings.swipeActionsEnabled', 'Transaction Swipe Gestures')}
              info={t(
                'settings.swipeActionsHelper',
                'Swipe left to delete or swipe right to edit/duplicate rows in the ledger',
              )}
              action={
                <Button
                  type="button"
                  variant={swipeActionsEnabled ? 'primary' : 'outline'}
                  size="sm"
                  role="switch"
                  aria-checked={swipeActionsEnabled}
                  onClick={() => setSwipeActionsEnabled(!swipeActionsEnabled)}
                  className="min-h-[44px] sm:min-h-[34px] px-3 text-xs"
                >
                  {swipeActionsEnabled ? 'ON' : 'OFF'}
                </Button>
              }
            />
          )}
        </Card>
      )}
    </div>
  )
}
