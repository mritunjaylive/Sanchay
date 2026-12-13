import React, { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useTranslation } from 'react-i18next'
import { CheckCircle2, Pencil, Plus, Power, Sparkles, Trash2 } from 'lucide-react'
import { db } from '../../../db/db'
import { ruleRepo } from '../../../db/repositories/ruleRepo'
import { matchesRule } from '../../../domain/rules'
import { useAuthStore } from '../../auth/stores/authStore'
import { Badge, Button, Input, Modal, Select, confirmDialog, toast } from '../../../ui'
import { cn } from '../../../lib/cn'
import type { CategorizationRule } from '@sanchay/shared'

interface CategorizationRulesModalProps {
  isOpen: boolean
  onClose: () => void
}

export function CategorizationRulesModal({ isOpen, onClose }: CategorizationRulesModalProps) {
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.session?.user)

  const rules = useLiveQuery(
    () => (isOpen ? ruleRepo.getAllActive(user?.id) : []),
    [isOpen, user?.id],
    [],
  )
  const categories = useLiveQuery(
    () => db.categories.filter((c) => !c.deletedAt).sortBy('sortOrder'),
    [],
  )
  const accounts = useLiveQuery(
    () => db.accounts.filter((a) => !a.deletedAt && !a.archivedAt).sortBy('sortOrder'),
    [],
  )
  const tags = useLiveQuery(() => db.tags.filter((tg) => !tg.deletedAt).sortBy('name'), [])

  const [editingRuleId, setEditingRuleId] = useState<string | null>(null)
  const [isFormOpen, setIsFormOpen] = useState(false)
  const [name, setName] = useState('')
  const [matchField, setMatchField] = useState<CategorizationRule['matchField']>('payee')
  const [matchType, setMatchType] = useState<CategorizationRule['matchType']>('contains')
  const [pattern, setPattern] = useState('')
  const [targetType, setTargetType] = useState<CategorizationRule['targetType']>('expense')
  const [categoryId, setCategoryId] = useState('')
  const [accountId, setAccountId] = useState('')
  const [tagIds, setTagIds] = useState<string[]>([])
  const [priority, setPriority] = useState('100')
  const [testPayee, setTestPayee] = useState('')
  const [testNote, setTestNote] = useState('')

  const categoryMap = useMemo(
    () => new Map((categories ?? []).map((c) => [c.id, c])),
    [categories],
  )
  const accountMap = useMemo(
    () => new Map((accounts ?? []).map((a) => [a.id, a])),
    [accounts],
  )

  const filteredCategories = useMemo(() => {
    if (!categories) return []
    if (targetType === 'any') return categories
    return categories.filter((c) => c.kind === targetType)
  }, [categories, targetType])

  const openNewRule = () => {
    setEditingRuleId(null)
    setName('')
    setMatchField('payee')
    setMatchType('contains')
    setPattern('')
    setTargetType('expense')
    setCategoryId('')
    setAccountId('')
    setTagIds([])
    setPriority('100')
    setTestPayee('')
    setTestNote('')
    setIsFormOpen(true)
  }

  const openEditRule = (rule: CategorizationRule) => {
    setEditingRuleId(rule.id)
    setName(rule.name)
    setMatchField(rule.matchField)
    setMatchType(rule.matchType)
    setPattern(rule.pattern)
    setTargetType(rule.targetType)
    setCategoryId(rule.categoryId ?? '')
    setAccountId(rule.accountId ?? '')
    setTagIds(rule.tagIds ?? [])
    setPriority(String(rule.priority))
    setTestPayee('')
    setTestNote('')
    setIsFormOpen(true)
  }

  const draftRule: CategorizationRule = {
    id: editingRuleId ?? 'preview',
    userId: user?.id ?? 'local',
    name: name || 'Preview',
    matchField,
    matchType,
    pattern,
    targetType,
    categoryId: categoryId || null,
    accountId: accountId || null,
    tagIds,
    priority: Math.max(0, parseInt(priority, 10) || 100),
    enabled: true,
    createdAt: '',
    updatedAt: '',
    deletedAt: null,
    serverSeq: null,
    version: 1,
  }

  const testMatched =
    pattern.trim().length > 0 &&
    (testPayee.trim().length > 0 || testNote.trim().length > 0) &&
    matchesRule(
      {
        payee: testPayee,
        note: testNote,
        type: targetType === 'any' ? 'expense' : targetType,
      },
      draftRule,
    )

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user?.id || !name.trim() || !pattern.trim()) return
    const payload = {
      name: name.trim(),
      matchField,
      matchType,
      pattern: pattern.trim(),
      targetType,
      categoryId: categoryId || null,
      accountId: accountId || null,
      tagIds,
      priority: Math.max(0, parseInt(priority, 10) || 100),
      enabled: true,
    }
    if (editingRuleId) {
      await ruleRepo.update(editingRuleId, payload)
      toast.success(t('rules.updated', 'Rule updated'))
    } else {
      await ruleRepo.create({ userId: user.id, ...payload })
      toast.success(t('rules.created', 'Rule created'))
    }
    setIsFormOpen(false)
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t('rules.title', 'Auto-Categorization Rules')}
      size="lg"
    >
      <div className="space-y-4">
        {isFormOpen ? (
          <form onSubmit={(e) => void handleSaveRule(e)} className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label={t('rules.ruleName', 'Rule Name')}
                placeholder="e.g. Swiggy Orders"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
              <Input
                label={t('rules.pattern', 'Match Text / Pattern')}
                placeholder="e.g. swiggy"
                value={pattern}
                onChange={(e) => setPattern(e.target.value)}
                required
              />
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <Select
                label={t('rules.matchField', 'Field')}
                value={matchField}
                onChange={(e) => setMatchField(e.target.value as CategorizationRule['matchField'])}
                options={[
                  { value: 'payee', label: t('transaction.payee', 'Payee') },
                  { value: 'note', label: t('transaction.note', 'Note') },
                  { value: 'either', label: t('rules.either', 'Payee or Note') },
                ]}
              />
              <Select
                label={t('rules.matchType', 'Condition')}
                value={matchType}
                onChange={(e) => setMatchType(e.target.value as CategorizationRule['matchType'])}
                options={[
                  { value: 'contains', label: t('rules.contains', 'Contains') },
                  { value: 'starts_with', label: t('rules.startsWith', 'Starts with') },
                  { value: 'exact', label: t('rules.exact', 'Exact match') },
                ]}
              />
              <Select
                label={t('rules.targetType', 'Tx Type')}
                value={targetType}
                onChange={(e) => setTargetType(e.target.value as CategorizationRule['targetType'])}
                options={[
                  { value: 'expense', label: t('transaction.expense', 'Expense') },
                  { value: 'income', label: t('transaction.income', 'Income') },
                  { value: 'transfer', label: t('transaction.transfer', 'Transfer') },
                  { value: 'any', label: t('rules.anyType', 'Any Type') },
                ]}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <Select
                label={t('transaction.category', 'Category')}
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                options={[
                  { value: '', label: t('common.none', '-- None --') },
                  ...filteredCategories.map((c) => ({ value: c.id, label: c.name })),
                ]}
              />
              <Select
                label={t('rules.defaultAccount', 'Account (Optional)')}
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                options={[
                  { value: '', label: t('common.none', '-- None --') },
                  ...(accounts?.map((a) => ({ value: a.id, label: a.name })) ?? []),
                ]}
              />
              <Input
                type="number"
                min={0}
                label={t('rules.priority', 'Priority (lower = first)')}
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
              />
            </div>

            {tags && tags.length > 0 && (
              <div>
                <span className="text-xs font-medium text-text block mb-1.5">
                  {t('rules.autoTags', 'Auto-apply Tags (Optional)')}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {tags.map((tg) => {
                    const active = tagIds.includes(tg.id)
                    return (
                      <button
                        key={tg.id}
                        type="button"
                        onClick={() =>
                          setTagIds((prev) =>
                            prev.includes(tg.id) ? prev.filter((id) => id !== tg.id) : [...prev, tg.id],
                          )
                        }
                        className={cn(
                          'px-2.5 py-1 rounded-full border text-xs font-medium transition-colors',
                          active
                            ? 'border-primary bg-primary/15 text-primary'
                            : 'border-border bg-surface text-text-muted hover:text-text',
                        )}
                      >
                        {tg.name}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {/* Live Test Rule Box */}
            <div className="p-3 rounded-xl border border-border bg-surface space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-text flex items-center gap-1.5">
                  <Sparkles size={13} className="text-primary" />
                  {t('rules.testRule', 'Test Rule')}
                </span>
                {(testPayee.trim() || testNote.trim()) && (
                  <Badge variant={testMatched ? 'success' : 'neutral'} size="sm" className="text-[10px]">
                    {testMatched
                      ? t('rules.testMatched', 'Matched')
                      : t('rules.testNoMatch', 'Does not match')}
                  </Badge>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <Input
                  placeholder={t('rules.testPayeePlaceholder', 'Sample Payee (e.g. Swiggy Instamart)')}
                  value={testPayee}
                  onChange={(e) => setTestPayee(e.target.value)}
                  className="h-9 text-xs"
                />
                <Input
                  placeholder={t('rules.testNotePlaceholder', 'Sample Note (optional)')}
                  value={testNote}
                  onChange={(e) => setTestNote(e.target.value)}
                  className="h-9 text-xs"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <Button type="button" variant="outline" onClick={() => setIsFormOpen(false)}>
                {t('common.cancel', 'Cancel')}
              </Button>
              <Button type="submit" variant="primary">
                {t('common.save', 'Save')}
              </Button>
            </div>
          </form>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-text-muted">
                {t(
                  'rules.desc',
                  'Automatically assign category, account, and tags when logging, pasting SMS, or importing CSV.',
                )}
              </p>
              <Button
                type="button"
                variant="primary"
                size="sm"
                leftIcon={<Plus size={14} />}
                onClick={openNewRule}
                className="shrink-0"
              >
                {t('rules.newRule', 'New Rule')}
              </Button>
            </div>

            {(rules ?? []).length === 0 ? (
              <div className="py-10 text-center space-y-2 border border-dashed border-border rounded-xl">
                <CheckCircle2 size={28} className="mx-auto text-text-muted" />
                <p className="text-sm font-semibold text-text">
                  {t('rules.emptyTitle', 'No auto-categorization rules yet')}
                </p>
                <p className="text-xs text-text-muted">
                  {t('rules.emptyDesc', 'Create a rule like "Swiggy" -> Food & Dining to save taps.')}
                </p>
              </div>
            ) : (
              <div className="max-h-[52dvh] overflow-y-auto divide-y divide-border/60 border border-border rounded-xl bg-surface">
                {(rules ?? []).map((rule) => {
                  const catName = rule.categoryId ? categoryMap.get(rule.categoryId)?.name : null
                  const accName = rule.accountId ? accountMap.get(rule.accountId)?.name : null
                  return (
                    <div
                      key={rule.id}
                      className="p-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={cn(
                              'text-xs font-bold',
                              rule.enabled ? 'text-text' : 'text-text-muted line-through',
                            )}
                          >
                            {rule.name}
                          </span>
                          <Badge variant="neutral" size="sm" className="text-[10px]">
                            #{rule.priority}
                          </Badge>
                          {!rule.enabled && (
                            <Badge variant="warning" size="sm" className="text-[10px]">
                              {t('rules.paused', 'Paused')}
                            </Badge>
                          )}
                        </div>
                        <p className="text-[11px] text-text-muted truncate">
                          {rule.matchField} {rule.matchType.replace('_', ' ')} &quot;{rule.pattern}&quot;
                          {catName ? ` → ${catName}` : ''}
                          {accName ? ` (${accName})` : ''}
                        </p>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => void ruleRepo.toggleEnabled(rule.id)}
                          aria-label={rule.enabled ? t('rules.disable', 'Disable rule') : t('rules.enable', 'Enable rule')}
                          className={cn(
                            'p-1.5 rounded-lg transition-colors',
                            rule.enabled
                              ? 'text-primary hover:bg-primary/10'
                              : 'text-text-muted hover:bg-surface-overlay',
                          )}
                        >
                          <Power size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditRule(rule)}
                          aria-label={t('common.edit', 'Edit')}
                          className="p-1.5 rounded-lg text-text-muted hover:text-text hover:bg-surface-overlay"
                        >
                          <Pencil size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const confirmed = await confirmDialog({
                              title: t('rules.deleteTitle', 'Delete Categorization Rule'),
                              message: t('rules.deleteConfirm', {
                                name: rule.name,
                                defaultValue: `Delete rule "${rule.name}"?`,
                              }),
                              confirmLabel: t('common.delete', 'Delete'),
                              variant: 'danger',
                            })
                            if (!confirmed) return
                            await ruleRepo.delete(rule.id)
                          }}
                          aria-label={t('common.delete', 'Delete')}
                          className="p-1.5 rounded-lg text-text-muted hover:text-danger hover:bg-danger/10"
                        >
                          <Trash2 size={14} />
                        </button>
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
          </>
        )}
      </div>
    </Modal>
  )
}
