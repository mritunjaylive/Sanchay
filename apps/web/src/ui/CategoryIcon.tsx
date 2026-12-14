import React from 'react'
import {
  Utensils,
  ShoppingCart,
  Car,
  ShoppingBag,
  Receipt,
  Home,
  HeartPulse,
  Film,
  GraduationCap,
  Smile,
  Gift,
  CircleEllipsis,
  Briefcase,
  Laptop,
  TrendingUp,
  Percent,
  Coins,
  Wallet,
  Landmark,
  Tag,
  HelpCircle,
  PiggyBank,
  Coffee,
  Plane,
  Fuel,
  Dumbbell,
  ShieldAlert,
  CreditCard,
  ArrowLeftRight,
  Smartphone,
  Sparkles,
  RotateCcw,
  Shirt,
  HandCoins,
  Banknote,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '../lib/cn'

const ICON_MAP: Record<string, LucideIcon> = {
  Utensils,
  ShoppingCart,
  Car,
  ShoppingBag,
  Receipt,
  Home,
  HeartPulse,
  Film,
  GraduationCap,
  Smile,
  Gift,
  CircleEllipsis,
  Briefcase,
  Laptop,
  TrendingUp,
  Percent,
  Coins,
  Wallet,
  Landmark,
  PiggyBank,
  Coffee,
  Plane,
  Fuel,
  Dumbbell,
  ShieldAlert,
  CreditCard,
  ArrowLeftRight,
  Smartphone,
  Sparkles,
  Tag,
  RotateCcw,
  Shirt,
  HandCoins,
  Banknote,
}

export const CATEGORY_ICON_OPTIONS = Object.keys(ICON_MAP)

export const CATEGORY_COLOR_OPTIONS = [
  '#0F766E',
  '#3b82f6',
  '#22c55e',
  '#10b981',
  '#14b8a6',
  '#f97316',
  '#f59e0b',
  '#eab308',
  '#ef4444',
  '#ec4899',
  '#8b5cf6',
  '#6366f1',
  '#06b6d4',
  '#d946ef',
  '#64748b',
] as const

// Fallback icon resolver based on category name
function resolveIconByName(name?: string | null): LucideIcon {
  if (!name) return Tag
  const lower = name.toLowerCase()

  if (lower.includes('cc bill') || lower.includes('credit card')) return CreditCard
  if (lower.includes('transfer')) return ArrowLeftRight
  if (lower.includes('wallet')) return Wallet
  if (lower.includes('recharge') || lower.includes('mobile') || lower.includes('phone')) return Smartphone
  if (lower.includes('vegetable') || lower.includes('food') || lower.includes('dining') || lower.includes('eat') || lower.includes('restaurant'))
    return Utensils
  if (lower.includes('grocer') || lower.includes('market') || lower.includes('supermarket'))
    return ShoppingCart
  if (lower.includes('transport') || lower.includes('fuel') || lower.includes('gas') || lower.includes('car'))
    return Car
  if (lower.includes('apparel') || lower.includes('cloth')) return Shirt
  if (lower.includes('shop')) return ShoppingBag
  if (lower.includes('emi') || lower.includes('loan')) return Landmark
  if (lower.includes('bill') || lower.includes('utilit') || lower.includes('electric') || lower.includes('water'))
    return Receipt
  if (lower.includes('house') || lower.includes('rent') || lower.includes('home'))
    return Home
  if (lower.includes('health') || lower.includes('med') || lower.includes('doctor') || lower.includes('hospital'))
    return HeartPulse
  if (lower.includes('social') || lower.includes('coffee')) return Coffee
  if (lower.includes('entertain') || lower.includes('movie') || lower.includes('film') || lower.includes('stream'))
    return Film
  if (lower.includes('edu') || lower.includes('school') || lower.includes('college') || lower.includes('course'))
    return GraduationCap
  if (lower.includes('beauty') || lower.includes('personal') || lower.includes('care') || lower.includes('salon'))
    return Sparkles
  if (lower.includes('electronic') || lower.includes('laptop') || lower.includes('freelance') || lower.includes('business') || lower.includes('client'))
    return Laptop
  if (lower.includes('lend') || lower.includes('borrow')) return HandCoins
  if (lower.includes('cashback') || lower.includes('gift') || lower.includes('donat')) return Gift
  if (lower.includes('refund')) return RotateCcw
  if (lower.includes('salary') || lower.includes('job') || lower.includes('wage'))
    return Briefcase
  if (lower.includes('invest') || lower.includes('dividend') || lower.includes('stock'))
    return TrendingUp
  if (lower.includes('interest'))
    return Percent
  if (lower.includes('saving') || lower.includes('allowance')) return PiggyBank
  if (lower.includes('petty') || lower.includes('cash')) return Banknote
  if (lower.includes('voucher') || lower.includes('adjustment') || lower.includes('income'))
    return Coins

  return Tag
}

export interface CategoryIconProps {
  icon?: string | null | undefined
  name?: string | null | undefined
  color?: string | null | undefined
  kind?: 'expense' | 'income' | string | undefined
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | undefined
  className?: string | undefined
}

export function CategoryIcon({
  icon,
  name,
  color,
  kind = 'expense',
  size = 'md',
  className,
}: CategoryIconProps) {
  const IconComponent =
    (icon && ICON_MAP[icon]) ||
    resolveIconByName(name) ||
    HelpCircle

  // Size scales
  const sizeMap = {
    xs: { box: 'w-6 h-6 rounded-md', iconSize: 12 },
    sm: { box: 'w-8 h-8 rounded-lg', iconSize: 16 },
    md: { box: 'w-10 h-10 rounded-xl', iconSize: 18 },
    lg: { box: 'w-12 h-12 rounded-2xl', iconSize: 22 },
    xl: { box: 'w-14 h-14 rounded-2xl', iconSize: 26 },
  }

  const { box, iconSize } = sizeMap[size]

  const isIncome = kind === 'income'
  const isTransfer = kind === 'transfer'
  const tint = !isIncome && !isTransfer && color && /^#[0-9a-fA-F]{6}$/.test(color) ? color : null

  return (
    <div
      className={cn(
        'inline-flex items-center justify-center shrink-0 border select-none transition-colors',
        isIncome
          ? 'bg-income/10 border-income/25 text-income'
          : isTransfer
            ? 'bg-primary/10 border-primary/25 text-primary'
            : tint
              ? 'border-transparent'
              : 'bg-surface-overlay border-border text-text',
        box,
        className,
      )}
      style={tint ? { backgroundColor: `${tint}26`, color: tint } : undefined}
      aria-hidden="true"
    >
      <IconComponent size={iconSize} strokeWidth={2.25} />
    </div>
  )
}
