/**
 * domain/goals.ts — Savings goals calculations and required monthly saving hint.
 *
 * Pure functions, no side effects.
 *
 * @see Sanchay_spec.md section 10.8
 */

import type { Goal, GoalContribution } from '@sanchay/shared'
import { todayLocal } from './dates'

export interface GoalProgress {
  goal: Goal
  progressMinor: number
  targetMinor: number
  remainingMinor: number
  percentComplete: number
  isCompleted: boolean
  requiredMonthlySavingMinor: number | null
}

/**
 * Calculates current progress for a savings goal.
 * If linkedAccountId is set, progress equals the linked account's balance.
 * Otherwise, progress is the sum of manual contributions.
 */
export function calculateGoalProgress(
  goal: Goal,
  contributions: GoalContribution[],
  linkedAccountBalanceMinor?: number,
  todayStr = todayLocal(),
): GoalProgress {
  let progressMinor = 0

  if (goal.linkedAccountId && linkedAccountBalanceMinor !== undefined) {
    progressMinor = Math.max(0, linkedAccountBalanceMinor)
  } else {
    progressMinor = contributions
      .filter((c) => !c.deletedAt && c.goalId === goal.id)
      .reduce((sum, c) => sum + c.amountMinor, 0)
  }

  const remainingMinor = Math.max(0, goal.targetMinor - progressMinor)
  const percentComplete = Math.min(
    100,
    goal.targetMinor > 0 ? Math.round((progressMinor / goal.targetMinor) * 1000) / 10 : 0,
  )
  const isCompleted = progressMinor >= goal.targetMinor || !!goal.completedAt

  let requiredMonthlySavingMinor: number | null = null
  if (goal.targetDate && remainingMinor > 0) {
    const todayParts = todayStr.split('-').map(Number)
    const targetParts = goal.targetDate.split('-').map(Number)

    const todayYear = todayParts[0] ?? 0
    const todayMonth = todayParts[1] ?? 1
    const targetYear = targetParts[0] ?? 0
    const targetMonth = targetParts[1] ?? 1

    const monthsDiff = (targetYear - todayYear) * 12 + (targetMonth - todayMonth)
    if (monthsDiff > 0) {
      requiredMonthlySavingMinor = Math.ceil(remainingMinor / monthsDiff)
    } else {
      // Goal target date is this month or in the past
      requiredMonthlySavingMinor = remainingMinor
    }
  }

  return {
    goal,
    progressMinor,
    targetMinor: goal.targetMinor,
    remainingMinor,
    percentComplete,
    isCompleted,
    requiredMonthlySavingMinor,
  }
}

export interface SinkingFundPlan {
  monthsRemaining: number | null
  requiredMonthlySavingMinor: number | null
  requiredWeeklySavingMinor: number | null
  status: 'completed' | 'overdue' | 'active' | 'unscheduled'
}

/**
 * Computes Sinking Fund schedule metrics (monthly & weekly recommended set-asides).
 */
export function calculateSinkingFundPlan(
  progress: GoalProgress,
  todayStr: string,
): SinkingFundPlan {
  if (progress.isCompleted) {
    return {
      monthsRemaining: 0,
      requiredMonthlySavingMinor: 0,
      requiredWeeklySavingMinor: 0,
      status: 'completed',
    }
  }

  const targetDate = progress.goal.targetDate
  if (!targetDate) {
    return {
      monthsRemaining: null,
      requiredMonthlySavingMinor: null,
      requiredWeeklySavingMinor: null,
      status: 'unscheduled',
    }
  }

  if (targetDate < todayStr) {
    return {
      monthsRemaining: 0,
      requiredMonthlySavingMinor: progress.remainingMinor,
      requiredWeeklySavingMinor: progress.remainingMinor,
      status: 'overdue',
    }
  }

  const todayParts = todayStr.split('-').map(Number)
  const targetParts = targetDate.split('-').map(Number)
  const monthsDiff = Math.max(
    1,
    ((targetParts[0] ?? 0) - (todayParts[0] ?? 0)) * 12 +
      ((targetParts[1] ?? 1) - (todayParts[1] ?? 1)),
  )
  const approxWeeks = Math.max(1, Math.round(monthsDiff * 4.33))

  return {
    monthsRemaining: monthsDiff,
    requiredMonthlySavingMinor: Math.ceil(progress.remainingMinor / monthsDiff),
    requiredWeeklySavingMinor: Math.ceil(progress.remainingMinor / approxWeeks),
    status: 'active',
  }
}
