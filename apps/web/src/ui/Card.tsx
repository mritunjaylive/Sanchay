import React from 'react'
import { cn } from '../lib/cn'

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'default' | 'hero' | 'interactive' | 'outline' | 'elevated' | 'glass'
}

export function Card({ className, variant = 'default', children, ...props }: CardProps) {
  const variants = {
    default: 'bg-surface-elevated border border-border rounded-2xl',
    hero: 'hero-blob relative overflow-hidden bg-gradient-to-br from-primary/15 via-surface-elevated to-surface-elevated border border-primary/25 rounded-3xl shadow-glow',
    interactive:
      'bg-surface-elevated border border-border rounded-2xl hover:border-primary/40 hover:-translate-y-0.5 hover:shadow-md active:scale-[0.97] transition-all duration-200 cursor-pointer focus-visible:outline-2 focus-visible:outline-primary',
    outline: 'bg-transparent border border-border rounded-2xl',
    elevated: 'bg-surface-elevated border border-border rounded-2xl shadow-sm',
    glass: 'glass rounded-3xl shadow-lg',
  }

  return (
    <div
      className={cn(
        'p-3.5 sm:p-4 transition-colors',
        variants[variant],
        className,
      )}
      {...props}
    >
      {children}
    </div>
  )
}

export function CardHeader({ className, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn('flex items-center justify-between pb-2.5 mb-2.5 border-b border-border/60', className)} {...props}>
      {children}
    </div>
  )
}

export function CardTitle({ className, children, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h3 className={cn('font-semibold text-sm sm:text-base text-text tracking-tight', className)} {...props}>
      {children}
    </h3>
  )
}

export function CardContent({ className, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('pt-1', className)} {...props}>{children}</div>
}
