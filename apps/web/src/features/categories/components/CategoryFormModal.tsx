import React, { useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Category, CategoryKind } from '@sanchay/shared'
import { categoryRepo, cleanEntityName } from '../../../db/repositories/categoryRepo'
import { BottomSheet, Button, Input, Select, SheetFooterActions, toast } from '../../../ui'
import { CategoryIcon, CATEGORY_ICON_OPTIONS, CATEGORY_COLOR_OPTIONS } from '../../../ui/CategoryIcon'
import { cn } from '../../../lib/cn'

export interface CategoryFormModalProps {
  isOpen: boolean
  onClose: () => void
  userId: string
  categories: Category[]
  initialKind?: CategoryKind
  editingCategory?: Category | null
  onSaved?: (category: Category) => void
}

export function CategoryFormModal({
  isOpen,
  onClose,
  userId,
  categories,
  initialKind = 'expense',
  editingCategory = null,
  onSaved,
}: CategoryFormModalProps) {
  const { t } = useTranslation()
  const formId = useId()
  const [name, setName] = useState('')
  const [kind, setKind] = useState<CategoryKind>(initialKind)
  const [parentId, setParentId] = useState<string>('')
  const [icon, setIcon] = useState<string>('Tag')
  const [color, setColor] = useState<string>('#0F766E')
  const [error, setError] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)

  useEffect(() => {
    if (!isOpen) return
    setError(null)
    if (editingCategory) {
      setName(editingCategory.name)
      setKind(editingCategory.kind)
      setParentId(editingCategory.parentId ?? '')
      setIcon(editingCategory.icon ?? 'Tag')
      setColor(editingCategory.color ?? '#0F766E')
    } else {
      setName('')
      setKind(initialKind)
      setParentId('')
      setIcon(initialKind === 'transfer' ? 'CreditCard' : initialKind === 'income' ? 'Coins' : 'Tag')
      setColor(initialKind === 'transfer' ? '#0F766E' : initialKind === 'income' ? '#10b981' : '#3b82f6')
    }
  }, [isOpen, editingCategory, initialKind])

  const parentOptions = categories.filter(
    (c) =>
      !c.deletedAt &&
      c.kind === kind &&
      !c.parentId &&
      c.id !== editingCategory?.id,
  )

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (e.stopPropagation) e.stopPropagation()

    const cleaned = cleanEntityName(name)
    if (!cleaned) {
      setError(t('categories.nameRequired', 'Please enter a valid category name.'))
      return
    }

    const normalized = cleaned.toLowerCase()
    const duplicate = categories.find(
      (c) =>
        !c.deletedAt &&
        c.kind === kind &&
        c.id !== editingCategory?.id &&
        cleanEntityName(c.name).toLowerCase() === normalized,
    )
    if (duplicate) {
      setError(t('categories.duplicateError', 'A category with this name already exists for this type.'))
      return
    }

    setIsSaving(true)
    setError(null)
    try {
      let saved: Category
      if (editingCategory) {
        saved = await categoryRepo.update(editingCategory.id, {
          name: cleaned,
          parentId: parentId || null,
          icon: icon || null,
          color: color || null,
        })
        toast.success(t('categories.updated', 'Category updated'))
      } else {
        saved = await categoryRepo.create({
          userId,
          name: cleaned,
          kind,
          parentId: parentId || null,
          icon: icon || null,
          color: color || null,
          sortOrder: categories.length,
          archivedAt: null,
          systemKey: null,
        })
        toast.success(t('categories.created', 'Category created'))
      }
      onSaved?.(saved)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.generic', 'An error occurred. Please try again.'))
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={editingCategory ? t('categories.editTitle', 'Edit Category') : t('categories.newTitle', 'New Category')}
      footer={
        <SheetFooterActions>
          <Button type="button" variant="outline" className="flex-1 sm:flex-none h-11 sm:h-10" onClick={onClose}>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button type="submit" form={formId} variant="primary" className="flex-1 sm:flex-none h-11 sm:h-10" isLoading={isSaving}>
            {t('common.save', 'Save')}
          </Button>
        </SheetFooterActions>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="p-2.5 rounded-xl bg-danger/10 border border-danger/30 text-xs text-danger font-medium">
            {error}
          </div>
        )}

        <Input
          label={t('categories.nameLabel', 'Category Name')}
          placeholder={t('categories.namePlaceholder', 'e.g. CC Bill, Dining, Subscriptions')}
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={80}
          required
        />

        <div className="grid grid-cols-2 gap-3">
          <Select
            label={t('categories.kindLabel', 'Type')}
            value={kind}
            disabled={Boolean(editingCategory)}
            onChange={(e) => {
              const nextKind = e.target.value as CategoryKind
              setKind(nextKind)
              setParentId('')
            }}
            options={[
              { value: 'expense', label: t('transaction.expense', 'Expense') },
              { value: 'income', label: t('transaction.income', 'Income') },
              { value: 'transfer', label: t('transaction.transfer', 'Transfer') },
            ]}
          />

          <Select
            label={t('categories.parentLabel', 'Parent Category')}
            value={parentId}
            onChange={(e) => setParentId(e.target.value)}
            options={[
              { value: '', label: t('categories.noParent', 'None (Top-level)') },
              ...parentOptions.map((p) => ({ value: p.id, label: p.name })),
            ]}
          />
        </div>

        {/* Icon Picker Grid */}
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-text-muted block">
            {t('categories.iconLabel', 'Icon')}
          </label>
          <div className="grid grid-cols-7 gap-2 max-h-36 overflow-y-auto p-2 rounded-xl border border-border/60 bg-surface-overlay/30">
            {CATEGORY_ICON_OPTIONS.map((iconKey) => {
              const isSelected = icon === iconKey
              return (
                <button
                  key={iconKey}
                  type="button"
                  onClick={() => setIcon(iconKey)}
                  aria-label={iconKey}
                  className={cn(
                    'flex items-center justify-center p-1.5 rounded-lg border transition-all',
                    isSelected
                      ? 'border-primary bg-primary/15 scale-105 shadow-xs'
                      : 'border-transparent hover:bg-surface-elevated',
                  )}
                >
                  <CategoryIcon icon={iconKey} color={color} kind={kind} size="sm" />
                </button>
              )
            })}
          </div>
        </div>

        {/* Color Swatch Picker */}
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-text-muted block">
            {t('categories.colorLabel', 'Color')}
          </label>
          <div className="flex flex-wrap gap-2">
            {CATEGORY_COLOR_OPTIONS.map((swatch) => {
              const isSelected = color.toLowerCase() === swatch.toLowerCase()
              return (
                <button
                  key={swatch}
                  type="button"
                  onClick={() => setColor(swatch)}
                  aria-label={swatch}
                  className={cn(
                    'w-7 h-7 rounded-full transition-transform border-2',
                    isSelected ? 'scale-110 border-text ring-2 ring-primary/40' : 'border-transparent hover:scale-105',
                  )}
                  style={{ backgroundColor: swatch }}
                />
              )
            })}
          </div>
        </div>
      </form>
    </BottomSheet>
  )
}
