import React, { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Trash2 } from 'lucide-react'
import type { Person, PersonEntry, PersonEntryDirection } from '@sanchay/shared'
import { personEntryRepo } from '../../../db/repositories/personEntryRepo'
import { todayLocal } from '../../../domain/dates'
import { minorToDecimalString, parseAmountToMinor } from '../../../lib/money'
import { cn } from '../../../lib/cn'
import { Button, Input, Modal, confirmDialog, toast } from '../../../ui'

export interface PersonEntryModalProps {
  isOpen: boolean
  onClose: () => void
  person: Person | null
  entry?: PersonEntry | null
  userId: string | undefined
  baseCurrency: string
  defaultDirection?: PersonEntryDirection
}

export function PersonEntryModal({
  isOpen,
  onClose,
  person,
  entry = null,
  userId,
  baseCurrency,
  defaultDirection = 'gave',
}: PersonEntryModalProps) {
  const { t } = useTranslation()
  const [direction, setDirection] = useState<PersonEntryDirection>(defaultDirection)
  const [amountStr, setAmountStr] = useState('')
  const [occurredOn, setOccurredOn] = useState(todayLocal())
  const [occurredTime, setOccurredTime] = useState('')
  const [note, setNote] = useState('')
  const [amountError, setAmountError] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)

  useEffect(() => {
    if (!isOpen) return
    setAmountError(null)
    if (entry) {
      setDirection(entry.direction)
      setAmountStr(minorToDecimalString(entry.amountMinor, baseCurrency))
      setOccurredOn(entry.occurredOn)
      setOccurredTime(entry.occurredTime ?? '')
      setNote(entry.note ?? '')
    } else {
      setDirection(defaultDirection)
      setAmountStr('')
      setOccurredOn(todayLocal())
      setOccurredTime('')
      setNote('')
    }
  }, [isOpen, entry, baseCurrency, defaultDirection])

  if (!person) return null

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!userId) return

    const trimmedAmount = amountStr.trim()
    if (!trimmedAmount || !/^\d+(\.\d+)?$/.test(trimmedAmount.replace(/,/g, ''))) {
      setAmountError(t('people.invalidAmount', 'Enter a positive amount'))
      return
    }

    const amountMinor = parseAmountToMinor(trimmedAmount, baseCurrency)
    if (!Number.isFinite(amountMinor) || amountMinor <= 0) {
      setAmountError(t('people.invalidAmount', 'Enter a positive amount'))
      return
    }

    setAmountError(null)
    setIsSaving(true)
    try {
      const normalizedTime = /^\d{2}:\d{2}$/.test(occurredTime.trim()) ? occurredTime.trim() : null
      if (entry) {
        await personEntryRepo.update(entry.id, {
          direction,
          amountMinor,
          occurredOn,
          occurredTime: normalizedTime,
          note: note.trim().slice(0, 500) || null,
        })
        toast.success(t('people.entryUpdated', 'Entry updated'))
      } else {
        await personEntryRepo.create({
          userId,
          personId: person.id,
          direction,
          amountMinor,
          occurredOn,
          occurredTime: normalizedTime,
          note: note.trim().slice(0, 500) || null,
        })
        toast.success(t('people.entryCreated', 'Entry added'))
      }
      onClose()
    } finally {
      setIsSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!entry) return
    const ok = await confirmDialog({
      title: t('people.deleteEntryTitle', 'Delete Entry'),
      message: t('people.deleteEntryConfirm', 'Remove this account-less IOU entry?'),
      confirmLabel: t('common.delete', 'Delete'),
      variant: 'danger',
    })
    if (!ok) return
    await personEntryRepo.delete(entry.id)
    toast.success(t('people.entryDeleted', 'Entry deleted'))
    onClose()
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={
        entry
          ? t('people.editEntryTitle', 'Edit IOU Entry')
          : t('people.addEntryTitle', {
              name: person.name,
              defaultValue: `Add Entry — ${person.name}`,
            })
      }
      size="sm"
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div
          role="group"
          aria-label={t('people.entryDirectionLabel', 'Direction')}
          className="grid grid-cols-2 gap-2"
        >
          <button
            type="button"
            aria-pressed={direction === 'gave'}
            onClick={() => setDirection('gave')}
            className={cn(
              'min-h-[56px] rounded-xl border p-2.5 text-left transition-colors',
              direction === 'gave'
                ? 'border-income bg-income/10 text-text'
                : 'border-border bg-surface-elevated text-text-muted hover:text-text',
            )}
          >
            <span className="text-sm font-bold block text-income">
              {t('people.youGave', 'You gave')}
            </span>
            <span className="text-xs text-text-muted block mt-0.5">
              {t('people.youGaveHint', 'They owe you more')}
            </span>
          </button>
          <button
            type="button"
            aria-pressed={direction === 'got'}
            onClick={() => setDirection('got')}
            className={cn(
              'min-h-[56px] rounded-xl border p-2.5 text-left transition-colors',
              direction === 'got'
                ? 'border-expense bg-expense/10 text-text'
                : 'border-border bg-surface-elevated text-text-muted hover:text-text',
            )}
          >
            <span className="text-sm font-bold block text-expense">
              {t('people.youGot', 'You got')}
            </span>
            <span className="text-xs text-text-muted block mt-0.5">
              {t('people.youGotHint', 'They owe you less')}
            </span>
          </button>
        </div>

        <p className="text-xs text-text-muted">
          {t(
            'people.noAccountNotice',
            'Does not affect any account balance, net worth, budget, or report.',
          )}
        </p>

        <Input
          type="text"
          inputMode="decimal"
          label={t('people.amountLabel', {
            currency: baseCurrency,
            defaultValue: `Amount (${baseCurrency})`,
          })}
          placeholder="0.00"
          value={amountStr}
          onChange={(e) => {
            setAmountStr(e.target.value)
            if (amountError) setAmountError(null)
          }}
          error={amountError ?? undefined}
          required
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            type="date"
            label={t('transaction.date', 'Date')}
            value={occurredOn}
            onChange={(e) => setOccurredOn(e.target.value)}
            required
          />
          <Input
            type="time"
            label={t('people.timeOptional', 'Time (Optional)')}
            value={occurredTime}
            onChange={(e) => setOccurredTime(e.target.value)}
          />
        </div>

        <Input
          label={t('transaction.note', 'Note')}
          maxLength={500}
          placeholder={t('people.entryNotePlaceholder', 'e.g. Earlier cash due')}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />

        <div className="flex items-center gap-2 pt-2 border-t border-border">
          {entry && (
            <Button
              type="button"
              variant="outline"
              aria-label={t('common.delete', 'Delete')}
              onClick={() => void handleDelete()}
              className="text-danger border-danger/30 hover:bg-danger/10"
            >
              <Trash2 size={15} />
            </Button>
          )}
          <Button type="button" variant="outline" className="flex-1" onClick={onClose}>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button type="submit" variant="primary" className="flex-1" isLoading={isSaving}>
            {t('common.save', 'Save')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
