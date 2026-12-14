import React from 'react'
import { cn } from '../lib/cn'
import { LoadingSpinner } from './LoadingSpinner'

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger' | 'gold'
  size?: 'sm' | 'md' | 'lg'
  isLoading?: boolean
  leftIcon?: React.ReactNode
  rightIcon?: React.ReactNode
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant = 'primary',
      size = 'md',
      isLoading = false,
      leftIcon,
      rightIcon,
      children,
      disabled,
      ...props
    },
    ref,
  ) => {
    const baseStyles =
      'inline-flex items-center justify-center font-medium transition-all duration-200 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 active:scale-[0.96] disabled:opacity-50 disabled:pointer-events-none select-none'

    const variants = {
      primary:
        'bg-primary text-primary-foreground shadow-glow hover:shadow-glow-lg hover:-translate-y-px hover:brightness-110 active:brightness-95 font-semibold',
      secondary:
        'bg-surface-overlay text-text hover:bg-border/60 border border-border font-medium',
      outline:
        'border border-border bg-transparent text-text hover:bg-surface-overlay font-medium',
      ghost:
        'bg-transparent text-text-muted hover:text-text hover:bg-surface-overlay font-medium',
      danger:
        'bg-danger text-danger-foreground hover:brightness-110 font-semibold',
      gold:
        'bg-primary text-primary-foreground hover:brightness-105 font-semibold',
    }

    const sizes = {
      sm: 'text-xs px-3 py-1.5 gap-1.5 min-h-[34px]',
      md: 'text-sm px-3.5 py-2 gap-2 min-h-[40px]',
      lg: 'text-sm sm:text-base px-5 py-2.5 gap-2 min-h-[46px]',
    }

    return (
      <button
        ref={ref}
        disabled={disabled || isLoading}
        className={cn(baseStyles, variants[variant], sizes[size], className)}
        {...props}
      >
        {isLoading && <LoadingSpinner size="sm" />}
        {!isLoading && leftIcon && <span className="inline-flex shrink-0">{leftIcon}</span>}
        {children}
        {!isLoading && rightIcon && <span className="inline-flex shrink-0">{rightIcon}</span>}
      </button>
    )
  },
)

Button.displayName = 'Button'
