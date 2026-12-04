import React, { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useTranslation } from 'react-i18next'
import type { Category, CategoryKind } from '@sanchay/shared'
import { db } from '../../../db/db'
import { categoryRepo } from '../../../db/repositories/categoryRepo'
import { useAuthStore } from '../../auth/stores/authStore'
import {
  Page,
  PageHeader,
  Card,
  Button,
  Badge,
  Modal,
  Select,
  SegmentedControl,
  CategoryIcon,
  EmptyState,
  SkeletonRow,
  toast,
} from '../../../ui'
import { CategoryFormModal } from '../components/CategoryFormModal'
import { Plus, Pencil, Trash2, Tag as TagIcon, AlertTriangle } from 'lucide-react'

export default function ManageCategoriesScreen() {
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.session?.user)

  const [activeKind, setActiveKind] = useState<CategoryKind>('expense')
  const [isFormOpen, setIsFormOpen] = useState(false)
  const [editingCategory, setEditingCategory] = useState<Category | null>(null)
  const [deletingCategory, setDeletingCategory] = useState<Category | null>(null)
  const [reassignTargetId, setReassignTargetId] = useState<string>('')
  const [isDeleting, setIsDeleting] = useState(false)

  const categories = useLiveQuery(
    () => db.categories.filter((c) => !c.deletedAt).sortBy('sortOrder'),
    [],
  )
  const transactions = useLiveQuery(
    () => db.transactions.filter((tx) => !tx.deletedAt).toArray(),
    [],
  )

  useEffect(() => {
    if (user?.id && categories !== undefined) {
      const hasTransfer = categories.some((c) => c.kind === 'transfer')
      if (!hasTransfer) {
        void categoryRepo.ensureTransferCategories(user.id)
      }
    }
  }, [user?.id, categories])

  const txCountByCategory = useMemo(() => {
    const counts = new Map<string, number>()
    if (!transactions) return counts
    for (const tx of transactions) {
      if (tx.categoryId) {
        counts.set(tx.categoryId, (counts.get(tx.categoryId) ?? 0) + 1)
      }
    }
    return counts
  }, [transactions])

  const filteredCategories = useMemo(() => {
    if (!categories) return []
    return categories.filter((c) => c.kind === activeKind)
  }, [categories, activeKind])

  const topLevelCategories = useMemo(() => {
    return filteredCategories.filter((c) => !c.parentId)
  }, [filteredCategories])

  const childrenByParent = useMemo(() => {
    const map = new Map<string, Category[]>()
    for (const c of filteredCategories) {
      if (c.parentId) {
        const list = map.get(c.parentId) ?? []
        list.push(c)
        map.set(c.parentId, list)
      }
    }
    return map
  }, [filteredCategories])

  const orphanChildren = useMemo(() => {
    const topIds = new Set(topLevelCategories.map((c) => c.id))
    return filteredCategories.filter((c) => c.parentId && !topIds.has(c.parentId))
  }, [filteredCategories, topLevelCategories])

  const openCreateModal = () => {
    setEditingCategory(null)
    setIsFormOpen(true)
  }

  const openEditModal = (category: Category) => {
    setEditingCategory(category)
    setIsFormOpen(true)
  }

  const openDeleteModal = (category: Category) => {
    setDeletingCategory(category)
    const fallbackOther = categories?.find(
      (c) =>
        !c.deletedAt &&
        c.kind === category.kind &&
        c.id !== category.id &&
        c.name.trim().toLowerCase() === 'other',
    )
    setReassignTargetId(fallbackOther?.id ?? '')
  }

  const handleConfirmDelete = async () => {
    if (!deletingCategory) return
    setIsDeleting(true)
    try {
      await categoryRepo.delete(deletingCategory.id, reassignTargetId || undefined)
      toast.success(t('categories.deleted', 'Category deleted'))
      setDeletingCategory(null)
    } finally {
      setIsDeleting(false)
    }
  }

  const reassignOptions = useMemo(() => {
    if (!deletingCategory || !categories) return []
    return categories.filter(
      (c) => !c.deletedAt && c.kind === deletingCategory.kind && c.id !== deletingCategory.id,
    )
  }, [deletingCategory, categories])

  const deletingTxCount = deletingCategory ? txCountByCategory.get(deletingCategory.id) ?? 0 : 0

  if (categories === undefined) {
    return (
      <Page width="default" className="space-y-4">
        <SkeletonRow />
        <SkeletonRow />
        <SkeletonRow />
      </Page>
    )
  }

  const renderCategoryRow = (cat: Category, isChild = false) => {
    const count = txCountByCategory.get(cat.id) ?? 0
    return (
      <div
        key={cat.id}
        className={`flex items-center justify-between gap-3 px-4 py-3 hover:bg-surface-overlay/50 transition-colors ${
          isChild ? 'pl-11 bg-surface-overlay/20' : ''
        }`}
      >
        <button
          type="button"
          onClick={() => openEditModal(cat)}
          className="flex items-center gap-3 min-w-0 flex-1 text-left"
        >
          <CategoryIcon
            icon={cat.icon}
            name={cat.name}
            color={cat.color}
            kind={cat.kind}
            size={isChild ? 'sm' : 'md'}
          />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-text truncate">{cat.name}</p>
            <span className="text-xs text-text-muted">
              {t('categories.txCount', { count, defaultValue: `${count} transactions` })}
            </span>
          </div>
        </button>

        <div className="flex items-center gap-1 shrink-0">
          {cat.kind === 'transfer' && (
            <Badge variant="neutral" size="sm" className="hidden sm:inline-flex mr-1">
              {t('transaction.transfer', 'Transfer')}
            </Badge>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => openEditModal(cat)}
            aria-label={`${t('common.edit', 'Edit')} ${cat.name}`}
          >
            <Pencil size={15} />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => openDeleteModal(cat)}
            aria-label={`${t('common.delete', 'Delete')} ${cat.name}`}
          >
            <Trash2 size={15} className="text-danger" />
          </Button>
        </div>
      </div>
    )
  }

  return (
    <Page width="default" className="space-y-6 pb-20">
      <PageHeader
        title={t('categories.manageTitle', 'Manage Categories')}
        subtitle={t('categories.manageSubtitle', 'Organize Expense, Income, and Transfer categories')}
        backTo="/settings"
        actions={
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Plus size={16} />}
            onClick={openCreateModal}
          >
            {t('categories.newCategory', 'New Category')}
          </Button>
        }
      />

      <div className="max-w-md">
        <SegmentedControl
          value={activeKind}
          onChange={(val) => setActiveKind(val as CategoryKind)}
          options={[
            { value: 'expense', label: t('transaction.expense', 'Expense') },
            { value: 'income', label: t('transaction.income', 'Income') },
            { value: 'transfer', label: t('transaction.transfer', 'Transfer') },
          ]}
        />
      </div>

      {filteredCategories.length === 0 ? (
        <EmptyState
          icon={<TagIcon size={28} />}
          title={t('categories.empty', 'No categories yet')}
          description={t('categories.emptyDesc', 'Create custom categories for organizing transactions.')}
          actionLabel={t('categories.newCategory', 'New Category')}
          onAction={openCreateModal}
        />
      ) : (
        <Card className="p-0 overflow-hidden rounded-2xl divide-y divide-border/40">
          {topLevelCategories.map((cat) => (
            <React.Fragment key={cat.id}>
              {renderCategoryRow(cat)}
              {(childrenByParent.get(cat.id) ?? []).map((child) => renderCategoryRow(child, true))}
            </React.Fragment>
          ))}
          {orphanChildren.map((cat) => renderCategoryRow(cat))}
        </Card>
      )}

      {user && (
        <CategoryFormModal
          isOpen={isFormOpen}
          onClose={() => setIsFormOpen(false)}
          userId={user.id}
          categories={categories}
          initialKind={activeKind}
          editingCategory={editingCategory}
        />
      )}

      <Modal
        isOpen={Boolean(deletingCategory)}
        onClose={() => setDeletingCategory(null)}
        title={t('categories.deleteTitle', 'Delete Category')}
      >
        <div className="space-y-4 py-1">
          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-2.5 text-xs text-text">
            <AlertTriangle size={16} className="text-amber-500 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">
                {t('categories.deletePrompt', {
                  name: deletingCategory?.name ?? '',
                  defaultValue: `Delete "${deletingCategory?.name ?? ''}"?`,
                })}
              </p>
              {deletingTxCount > 0 && (
                <p className="text-text-muted mt-1">
                  {t('categories.deleteRefWarning', {
                    count: deletingTxCount,
                    defaultValue: `${deletingTxCount} transaction(s) reference this category. Choose how to handle them:`,
                  })}
                </p>
              )}
            </div>
          </div>

          {deletingTxCount > 0 && (
            <Select
              label={t('categories.reassignLabel', 'Reassign transactions to')}
              value={reassignTargetId}
              onChange={(e) => setReassignTargetId(e.target.value)}
              options={[
                { value: '', label: t('categories.clearCategoryOption', 'Clear category (Uncategorized)') },
                ...reassignOptions.map((c) => ({ value: c.id, label: c.name })),
              ]}
            />
          )}

          <div className="flex items-center gap-3 pt-3 border-t border-border">
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              onClick={() => setDeletingCategory(null)}
            >
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button
              type="button"
              variant="danger"
              className="flex-1"
              isLoading={isDeleting}
              onClick={() => void handleConfirmDelete()}
            >
              {t('common.delete', 'Delete')}
            </Button>
          </div>
        </div>
      </Modal>
    </Page>
  )
}
