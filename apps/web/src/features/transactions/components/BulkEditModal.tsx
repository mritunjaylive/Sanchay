import React, { useEffect, useId, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useTranslation } from 'react-i18next'
import { db } from '../../../db/db'
import { transactionRepo, type BulkUpdateUndoSnapshot } from '../../../db/repositories/transactionRepo'
import { useToastStore } from '../../../ui/Toast'
import { BottomSheet, Button, Select, SheetFooterActions } from '../../../ui'
import { cn } from '../../../lib/cn'

interface BulkEditModalProps {
  isOpen: boolean
  onClose: () => void
  selectedIds: string[]
  onCompleted: () => void
}

export function BulkEditModal({
  isOpen,
  onClose,
  selectedIds,
  onCompleted,
}: BulkEditModalProps) {
  const { t } = useTranslation()
  const formId = useId()
  const showToast = useToastStore((s) => s.showToast)

  const [categoryAction, setCategoryAction] = useState<string>('__unchanged__')
  const [accountId, setAccountId] = useState<string>('__unchanged__')
  const [tagsToAdd, setTagsToAdd] = useState<string[]>([])
  const [tagsToRemove, setTagsToRemove] = useState<string[]>([])
  const [isSaving, setIsSaving] = useState(false)

  const selectedTxs = useLiveQuery(
    async () => {
      if (!isOpen || selectedIds.length === 0) return []
      const rows = await db.transactions.bulkGet(selectedIds)
      return rows.filter((r): r is NonNullable<typeof r> => Boolean(r && !r.deletedAt))
    },
    [isOpen, selectedIds.join(',')],
    [],
  )
  const accounts = useLiveQuery(
    () => db.accounts.filter((a) => !a.deletedAt && !a.archivedAt).sortBy('sortOrder'),
    [],
  )
  const categories = useLiveQuery(
    () => db.categories.filter((c) => !c.deletedAt && !c.archivedAt).sortBy('sortOrder'),
    [],
  )
  const tags = useLiveQuery(() => db.tags.filter((tg) => !tg.deletedAt).sortBy('name'), [])

  useEffect(() => {
    if (!isOpen) return
    setCategoryAction('__unchanged__')
    setAccountId('__unchanged__')
    setTagsToAdd([])
    setTagsToRemove([])
    setIsSaving(false)
  }, [isOpen])

  const commonCategoryKind = useMemo(() => {
    if (!selectedTxs || selectedTxs.length === 0) return null
    const distinctTypes = new Set(selectedTxs.map((tx) => tx.type))
    if (distinctTypes.size !== 1) return null
    const onlyType = selectedTxs[0]!.type
    return onlyType === 'expense' || onlyType === 'income' || onlyType === 'transfer'
      ? onlyType
      : null
  }, [selectedTxs])

  const matchingCategories = useMemo(() => {
    if (!categories || !commonCategoryKind) return []
    return categories.filter((c) => c.kind === commonCategoryKind)
  }, [categories, commonCategoryKind])

  const hasChanges =
    categoryAction !== '__unchanged__' ||
    accountId !== '__unchanged__' ||
    tagsToAdd.length > 0 ||
    tagsToRemove.length > 0

  const toggleAddTag = (tagId: string) => {
    setTagsToAdd((prev) =>
      prev.includes(tagId) ? prev.filter((id) => id !== tagId) : [...prev, tagId],
    )
    setTagsToRemove((prev) => prev.filter((id) => id !== tagId))
  }

  const toggleRemoveTag = (tagId: string) => {
    setTagsToRemove((prev) =>
      prev.includes(tagId) ? prev.filter((id) => id !== tagId) : [...prev, tagId],
    )
    setTagsToAdd((prev) => prev.filter((id) => id !== tagId))
  }

  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!hasChanges || isSaving || selectedIds.length === 0) return

    setIsSaving(true)
    try {
      const patch: {
        categoryId?: string | null
        accountId?: string
        tagIdsToAdd?: string[]
        tagIdsToRemove?: string[]
      } = {}

      if (commonCategoryKind && categoryAction !== '__unchanged__') {
        patch.categoryId = categoryAction === '__clear__' ? null : categoryAction
      }
      if (accountId !== '__unchanged__') {
        patch.accountId = accountId
      }
      if (tagsToAdd.length > 0) {
        patch.tagIdsToAdd = tagsToAdd
      }
      if (tagsToRemove.length > 0) {
        patch.tagIdsToRemove = tagsToRemove
      }

      const snapshots: BulkUpdateUndoSnapshot[] = await transactionRepo.bulkUpdate(selectedIds, patch)
      onClose()
      onCompleted()

      showToast({
        message: t('transactions.bulkEditApplied', {
          count: snapshots.length,
          defaultValue: `Updated ${snapshots.length} transaction(s)`,
        }),
        type: 'success',
        durationMs: 8000,
        action: {
          label: t('common.undo', 'Undo'),
          onClick: async () => {
            await transactionRepo.restoreBulkUpdate(snapshots)
          },
        },
      })
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={() => {
        if (!isSaving) onClose()
      }}
      title={t('transactions.bulkEditTitle', {
        count: selectedIds.length,
        defaultValue: `Bulk Edit (${selectedIds.length} selected)`,
      })}
      footer={
        <SheetFooterActions>
          <Button
            type="button"
            variant="outline"
            className="flex-1 sm:flex-none h-11 sm:h-10"
            onClick={onClose}
            disabled={isSaving}
          >
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            className="flex-1 sm:flex-none h-11 sm:h-10"
            disabled={!hasChanges || isSaving}
            isLoading={isSaving}
          >
            {t('transactions.applyChanges', 'Apply Changes')}
          </Button>
        </SheetFooterActions>
      }
    >
      <form id={formId} onSubmit={(e) => void handleApply(e)} className="space-y-4">
        <div>
          <Select
            label={t('transactions.changeCategory', 'Change Category')}
            value={categoryAction}
            disabled={!commonCategoryKind}
            onChange={(e) => setCategoryAction(e.target.value)}
            options={[
              { value: '__unchanged__', label: t('common.leaveUnchanged', 'Leave unchanged') },
              { value: '__clear__', label: t('categories.clearCategoryOption', 'Clear category (Uncategorized)') },
              ...matchingCategories.map((c) => ({ value: c.id, label: c.name })),
            ]}
          />
          {!commonCategoryKind && selectedTxs && selectedTxs.length > 0 && (
            <p className="text-xs text-text-muted mt-1">
              {t(
                'transactions.bulkEditCategoryMixedHint',
                'Select transactions of a single type (Expense, Income, or Transfer) to change category.',
              )}
            </p>
          )}
        </div>

        <Select
          label={t('transactions.moveAccount', 'Move Account')}
          value={accountId}
          onChange={(e) => setAccountId(e.target.value)}
          options={[
            { value: '__unchanged__', label: t('common.leaveUnchanged', 'Leave unchanged') },
            ...(accounts?.map((a) => ({ value: a.id, label: a.name })) ?? []),
          ]}
        />

        {tags && tags.length > 0 && (
          <div className="space-y-3 pt-1">
            <div>
              <span className="text-xs font-medium text-text block mb-1.5">
                {t('transactions.addTags', 'Add Tags')}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {tags.map((tg) => {
                  const active = tagsToAdd.includes(tg.id)
                  return (
                    <button
                      key={tg.id}
                      type="button"
                      onClick={() => toggleAddTag(tg.id)}
                      className={cn(
                        'px-2.5 py-1 rounded-full border text-xs font-medium transition-colors',
                        active
                          ? 'border-primary bg-primary/15 text-primary'
                          : 'border-border bg-surface text-text-muted hover:text-text',
                      )}
                    >
                      + {tg.name}
                    </button>
                  )
                })}
              </div>
            </div>

            <div>
              <span className="text-xs font-medium text-text block mb-1.5">
                {t('transactions.removeTags', 'Remove Tags')}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {tags.map((tg) => {
                  const active = tagsToRemove.includes(tg.id)
                  return (
                    <button
                      key={tg.id}
                      type="button"
                      onClick={() => toggleRemoveTag(tg.id)}
                      className={cn(
                        'px-2.5 py-1 rounded-full border text-xs font-medium transition-colors',
                        active
                          ? 'border-danger bg-danger/15 text-danger'
                          : 'border-border bg-surface text-text-muted hover:text-text',
                      )}
                    >
                      − {tg.name}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
        )}
      </form>
    </BottomSheet>
  )
}
