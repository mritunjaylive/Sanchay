import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '../lib/cn'
import { X } from 'lucide-react'
import { useBackClose, hasOpenOverlays, isTopOverlay } from './useBackClose'

export interface ModalProps {
  isOpen: boolean
  onClose: () => void
  title?: string
  description?: string
  children: React.ReactNode
  footer?: React.ReactNode
  size?: 'sm' | 'md' | 'lg' | 'xl'
  className?: string
  headerClassName?: string
  bodyClassName?: string
  footerClassName?: string
}

export function Modal({
  isOpen,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  className,
  headerClassName,
  bodyClassName,
  footerClassName,
}: ModalProps) {
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  const { overlayId } = useBackClose(isOpen, () => onCloseRef.current())
  const dialogRef = useRef<HTMLDivElement>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const [viewportMetrics, setViewportMetrics] = useState<{ maxHeightPx: number; bottomInsetPx: number } | null>(null)

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined' || !window.visualViewport) {
      setViewportMetrics(null)
      return
    }
    const vv = window.visualViewport
    const updateMetrics = () => {
      const bottomInsetPx = Math.max(0, Math.round(window.innerHeight - (vv.height + vv.offsetTop)))
      const maxHeightPx = Math.max(280, Math.round(vv.height * 0.92))
      setViewportMetrics({ maxHeightPx, bottomInsetPx })
    }
    updateMetrics()
    vv.addEventListener('resize', updateMetrics)
    vv.addEventListener('scroll', updateMetrics)
    return () => {
      vv.removeEventListener('resize', updateMetrics)
      vv.removeEventListener('scroll', updateMetrics)
    }
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (!isTopOverlay(overlayId)) return
        e.stopPropagation()
        onCloseRef.current()
        return
      }

      // Tab trap
      if (e.key === 'Tab' && dialogRef.current) {
        const focusableElements = dialogRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        )
        const firstElement = focusableElements[0]
        const lastElement = focusableElements[focusableElements.length - 1]

        if (e.shiftKey) {
          if (document.activeElement === firstElement) {
            lastElement?.focus()
            e.preventDefault()
          }
        } else {
          if (document.activeElement === lastElement) {
            firstElement?.focus()
            e.preventDefault()
          }
        }
      }
    }

    previousFocusRef.current = document.activeElement as HTMLElement
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', handleKeyDown)

    const focusTimer = window.setTimeout(() => {
      if (dialogRef.current && dialogRef.current.contains(document.activeElement)) {
        return
      }
      const focusable = dialogRef.current?.querySelector<HTMLElement>(
        'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )
      if (focusable) {
        focusable.focus()
      } else {
        dialogRef.current?.focus()
      }
    }, 50)

    return () => {
      window.clearTimeout(focusTimer)
      document.body.style.overflow = hasOpenOverlays() ? 'hidden' : ''
      window.removeEventListener('keydown', handleKeyDown)
      if (previousFocusRef.current && typeof previousFocusRef.current.focus === 'function') {
        previousFocusRef.current.focus()
      }
    }
  }, [isOpen, overlayId])

  if (!isOpen) return null

  const sizeClasses = {
    sm: 'sm:max-w-sm',
    md: 'sm:max-w-lg',
    lg: 'sm:max-w-2xl',
    xl: 'sm:max-w-4xl',
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4">
      {/* Backdrop overlay button */}
      <button
        type="button"
        aria-label="Close dialog overlay"
        onClick={onClose}
        tabIndex={-1}
        className="fixed inset-0 w-full h-full bg-black/60 backdrop-blur-xs animate-in fade-in duration-150 border-0 cursor-default -z-10"
      />

      {/* Dialog / Bottom-sheet container */}
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        aria-labelledby={title ? 'modal-title' : undefined}
        aria-describedby={description ? 'modal-desc' : undefined}
        style={
          viewportMetrics
            ? {
                maxHeight: `${viewportMetrics.maxHeightPx}px`,
                marginBottom:
                  viewportMetrics.bottomInsetPx > 0 ? `${viewportMetrics.bottomInsetPx}px` : undefined,
              }
            : undefined
        }
        className={cn(
          'relative z-10 w-full glass-strong border-t sm:border border-border/80',
          'rounded-t-3xl sm:rounded-2xl shadow-xl flex flex-col overflow-hidden',
          'max-h-[85dvh]',
          'animate-in slide-in-from-bottom sm:zoom-in-95 duration-200 outline-none',
          footer ? '' : 'pb-[max(env(safe-area-inset-bottom),0.75rem)] sm:pb-0',
          sizeClasses[size],
          className,
        )}
      >
        {/* Mobile Drag Indicator Handle */}
        <div className="sm:hidden pt-2.5 pb-1 flex justify-center shrink-0">
          <div className="w-12 h-1.5 bg-border rounded-full" />
        </div>

        {(title || description) && (
          <div
            className={cn(
              'flex items-start justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-border/70 shrink-0',
              headerClassName,
            )}
          >
            <div className="min-w-0 flex-1">
              {title && (
                <h2 id="modal-title" className="text-base sm:text-lg font-bold text-text leading-snug">
                  {title}
                </h2>
              )}
              {description && (
                <p id="modal-desc" className="text-xs text-text-muted mt-0.5 leading-normal">
                  {description}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] min-w-[44px] -mr-2 -my-1.5 inline-flex items-center justify-center rounded-xl text-text-muted hover:text-text hover:bg-surface-overlay transition-colors shrink-0"
              aria-label="Close dialog"
            >
              <X size={18} />
            </button>
          </div>
        )}

        {/* Modal Scrollable Body */}
        <div className={cn('p-4 sm:p-5 overflow-y-auto flex-1', bodyClassName)}>{children}</div>

        {/* Pinned Footer (always reachable above virtual keyboard) */}
        {footer && (
          <div
            className={cn(
              'shrink-0 border-t border-border/70 bg-surface-elevated/95 px-4 sm:px-5 py-3 pb-[max(env(safe-area-inset-bottom),0.75rem)]',
              footerClassName,
            )}
          >
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}
