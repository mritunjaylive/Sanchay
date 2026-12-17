import React from 'react'
import { Modal, type ModalProps } from './Modal'
import { cn } from '../lib/cn'

export type BottomSheetProps = ModalProps

/**
 * Unified responsive modal / mobile bottom-sheet container.
 *
 * Delegates directly to Modal so every sheet shares the same drag handle,
 * left title + 44x44 right close button, pinned footer slot, safe-area
 * inset padding, visualViewport keyboard offset, focus trap, and hardware
 * back-button stack integration.
 */
export function BottomSheet(props: BottomSheetProps) {
  return <Modal {...props} />
}

export interface SheetFooterActionsProps {
  children: React.ReactNode
  className?: string
  align?: 'stretch' | 'end'
}

/** Consistent two-button action bar for Modal/BottomSheet `footer` slots. */
export function SheetFooterActions({
  children,
  className,
  align = 'stretch',
}: SheetFooterActionsProps) {
  return (
    <div
      className={cn(
        'flex items-center gap-2.5 sm:gap-3',
        align === 'end' ? 'justify-end' : 'justify-between sm:justify-end',
        className,
      )}
    >
      {children}
    </div>
  )
}
