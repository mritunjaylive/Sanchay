import React, { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { X } from 'lucide-react'
import { useBackClose } from '../../../ui/useBackClose'

export interface ReceiptLightboxModalProps {
  isOpen: boolean
  imageUrl: string | null
  title?: string
  onClose: () => void
}

export function ReceiptLightboxModal({
  isOpen,
  imageUrl,
  title,
  onClose,
}: ReceiptLightboxModalProps) {
  const { t } = useTranslation()
  useBackClose(isOpen, onClose)

  useEffect(() => {
    if (!isOpen) return
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isOpen, onClose])

  if (!isOpen || !imageUrl) return null

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title || t('transactions.receiptPreview', 'Receipt photo')}
      className="fixed inset-0 z-[70] flex items-center justify-center p-4"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label={t('common.close', 'Close')}
        className="fixed inset-0 bg-black/90 backdrop-blur-sm cursor-default"
      />

      <button
        type="button"
        onClick={onClose}
        aria-label={t('common.close', 'Close')}
        className="fixed top-4 right-4 z-20 p-2.5 rounded-full bg-white/10 text-white hover:bg-white/20 transition-colors"
      >
        <X size={20} />
      </button>

      <img
        src={imageUrl}
        alt={title || t('transactions.receiptPreview', 'Receipt photo')}
        className="relative z-10 max-h-[88dvh] max-w-[94vw] object-contain rounded-xl shadow-2xl"
      />
    </div>,
    document.body,
  )
}
