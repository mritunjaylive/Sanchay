import React from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle } from 'lucide-react'
import { Modal } from './Modal'
import { Button } from './Button'
import {
  useConfirmStore,
  confirmDialog,
  useConfirm,
  type ConfirmDialogOptions,
} from './confirmStore'

export { useConfirmStore, confirmDialog, useConfirm, type ConfirmDialogOptions }

export interface ConfirmDialogProps extends ConfirmDialogOptions {
  isOpen: boolean
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmDialog({
  isOpen,
  title,
  message,
  confirmLabel,
  cancelLabel,
  variant = 'default',
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const { t } = useTranslation()
  const resolvedTitle =
    title ??
    (variant === 'danger'
      ? t('common.confirmDeleteTitle', 'Confirm action')
      : t('common.confirmTitle', 'Please confirm'))

  return (
    <Modal
      isOpen={isOpen}
      onClose={onCancel}
      title={resolvedTitle}
      size="sm"
      footer={
        <div className="flex items-center justify-end gap-2.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="flex-1 sm:flex-none min-h-[40px] sm:min-h-[36px]"
            onClick={onCancel}
          >
            {cancelLabel ?? t('common.cancel', 'Cancel')}
          </Button>
          <Button
            type="button"
            variant={variant === 'danger' ? 'danger' : 'primary'}
            size="sm"
            className="flex-1 sm:flex-none min-h-[40px] sm:min-h-[36px]"
            onClick={onConfirm}
          >
            {confirmLabel ??
              (variant === 'danger' ? t('common.delete', 'Delete') : t('common.confirm', 'Confirm'))}
          </Button>
        </div>
      }
    >
      <div className="flex items-start gap-3">
        {variant === 'danger' && (
          <div className="w-9 h-9 rounded-full bg-danger/10 text-danger flex items-center justify-center shrink-0">
            <AlertTriangle size={18} />
          </div>
        )}
        <p className="text-sm text-text leading-relaxed">{message}</p>
      </div>
    </Modal>
  )
}

/** Mounted lazily in App root to render active confirmation modals/bottom-sheets. */
export function ConfirmHost() {
  const current = useConfirmStore((s) => s.queue[0])
  const resolveCurrent = useConfirmStore((s) => s.resolveCurrent)

  if (!current) return null

  return (
    <ConfirmDialog
      isOpen={true}
      {...current.options}
      onConfirm={() => resolveCurrent(true)}
      onCancel={() => resolveCurrent(false)}
    />
  )
}
