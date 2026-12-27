/**
 * domain/subscriptions.ts — Pure recurring subscription detector.
 *
 * Zero DOM/window dependencies. All arithmetic on monetary amounts stays in
 * integer minor units in each account's ORIGINAL currency (`tx.amountMinor`),
 * never `baseAmountMinor`, so exchange-rate drift cannot trigger false price
 * increase alerts.
 *
 * Cadence mapping to existing `RecurringRule` frequencies:
 *   - weekly    (6–9d,  >=3 occ)  -> { freq: 'weekly',  interval: 1 }
 *   - monthly   (26–35d, >=3 occ) -> { freq: 'monthly', interval: 1 }
 *   - 84_day    (80–87d, >=3 occ) -> { freq: 'daily',   interval: 84 }
 *   - quarterly (88–97d, >=3 occ) -> { freq: 'monthly', interval: 3 }
 *   - yearly    (350–380d, >=2 occ) -> { freq: 'yearly', interval: 1 }
 */

import type {
  Account,
  Category,
  LoanTerms,
  RecurringFreq,
  RecurringRule,
  SubscriptionDecision,
  Transaction,
} from '@sanchay/shared'
import { addDays, addMonths, addYears, todayLocal } from './dates'
import { calendarDayDiff } from './duplicates'
import { divideBigIntHalfAway } from '../lib/money'

export type DetectedCadence = 'weekly' | 'monthly' | '84_day' | 'quarterly' | 'yearly'

export interface SubscriptionPriceIncrease {
  previousMinor: number
  latestMinor: number
  deltaMinor: number
  deltaPercent: number
}

export interface DetectedSubscription {
  /** Deterministic fingerprint used for synced Ignore / Not-a-subscription decisions. */
  fingerprint: string
  /** Normalized payee string (lowercase, collapsed whitespace). */
  payeeNorm: string
  /** Human-readable merchant label taken from the most recent charge. */
  displayName: string
  /** Original account currency (ISO 4217). */
  currency: string
  /** Account ID from the most recent matching charge. */
  accountId: string
  /** Category ID from the most recent matching charge (if any). */
  categoryId: string | null
  /** Detected cadence. */
  cadence: DetectedCadence
  /** Suggested RecurringRule freq mapping. */
  suggestedFreq: RecurringFreq
  /** Suggested RecurringRule interval mapping. */
  suggestedInterval: number
  /** Number of non-refunded charges in the matched sequence. */
  occurrenceCount: number
  /** Number of refunded charges excluded for this merchant before detection. */
  refundedExcludedCount: number
  /** Most recent charge date (YYYY-MM-DD). */
  lastChargedOn: string
  /** Predicted next charge date (YYYY-MM-DD). */
  nextExpectedOn: string
  /** Latest charge amount in original account currency minor units. */
  latestAmountMinor: number
  /** Baseline amount prior to any detected price hike (in original currency minor units). */
  baselineAmountMinor: number
  /** Estimated monthly cost in original currency minor units. */
  monthlyCostMinor: number
  /** Estimated yearly cost in original currency minor units. */
  yearlyCostMinor: number
  /** True when the matched sequence contains one missed cycle (~2x expected interval). */
  missedCycleDetected: boolean
  /** Populated when a price increase is detected (including hikes >= 15% such as +40%). */
  priceIncrease: SubscriptionPriceIncrease | null
  /** Matching transaction IDs (oldest -> newest) for explainability. */
  transactionIds: string[]
  /** Average gap in days between consecutive observed cycles (excluding missed-cycle gap). */
  averageGapDays: number
}

export interface DetectSubscriptionsInput {
  transactions: ReadonlyArray<Transaction>
  accounts: ReadonlyArray<Account>
  categories?: ReadonlyArray<Category>
  recurringRules: ReadonlyArray<RecurringRule>
  loanTerms?: ReadonlyArray<LoanTerms>
  decisions?: ReadonlyArray<SubscriptionDecision>
  /** Reference local date YYYY-MM-DD (defaults to todayLocal()). */
  todayStr?: string
}

interface CadenceSpec {
  cadence: DetectedCadence
  minGap: number
  maxGap: number
  missedMinGap: number
  missedMaxGap: number
  minOccurrences: number
  allowMissedCycle: boolean
  suggestedFreq: RecurringFreq
  suggestedInterval: number
  maxStaleDays: number
}

const CADENCE_SPECS: ReadonlyArray<CadenceSpec> = [
  {
    cadence: 'weekly',
    minGap: 6,
    maxGap: 9,
    missedMinGap: 12,
    missedMaxGap: 18,
    minOccurrences: 3,
    allowMissedCycle: true,
    suggestedFreq: 'weekly',
    suggestedInterval: 1,
    maxStaleDays: 45,
  },
  {
    cadence: 'monthly',
    minGap: 26,
    maxGap: 35,
    missedMinGap: 52,
    missedMaxGap: 70,
    minOccurrences: 3,
    allowMissedCycle: true,
    suggestedFreq: 'monthly',
    suggestedInterval: 1,
    maxStaleDays: 95,
  },
  {
    cadence: '84_day',
    minGap: 80,
    maxGap: 87,
    missedMinGap: 160,
    missedMaxGap: 174,
    minOccurrences: 3,
    allowMissedCycle: true,
    suggestedFreq: 'daily',
    suggestedInterval: 84,
    maxStaleDays: 200,
  },
  {
    cadence: 'quarterly',
    minGap: 88,
    maxGap: 97,
    missedMinGap: 175,
    missedMaxGap: 195,
    minOccurrences: 3,
    allowMissedCycle: true,
    suggestedFreq: 'monthly',
    suggestedInterval: 3,
    maxStaleDays: 215,
  },
  {
    cadence: 'yearly',
    minGap: 350,
    maxGap: 380,
    missedMinGap: -1,
    missedMaxGap: -1,
    minOccurrences: 2,
    allowMissedCycle: false,
    suggestedFreq: 'yearly',
    suggestedInterval: 1,
    maxStaleDays: 425,
  },
]

const EMI_KEYWORD_RE =
  /\b(emi|equated\s+monthly|loan\s+repay(ment)?|loan\s+installment|home\s+loan|car\s+loan|personal\s+loan|education\s+loan|auto\s+loan|gold\s+loan|bike\s+loan|mortgage|nach\s+emi|ecs\s+emi|auto[-\s]?debit\s+loan)\b/i

const LOAN_HINT_RE =
  /\b(emi|loan|housing|finance|finserv|capital|repay|installment|nach|ecs|mandate)\b/i

const REFUND_KEYWORD_RE =
  /\b(refund|refunded|reversal|reversed|chargeback|cancelled|canceled|return\s+credit|subscription\s+reversal)\b/i

const REFUND_MAX_DAYS = 30
const CONSISTENCY_TOLERANCE = 0.15
const MAX_FINGERPRINT_PAYEE_LEN = 155

export function normalizeSubscriptionPayee(raw: string | null | undefined): string {
  return (raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[.,;:]+$/g, '')
    .trim()
}

export function buildSubscriptionFingerprint(payeeNorm: string, currency: string): string {
  const safePayee = payeeNorm.slice(0, MAX_FINGERPRINT_PAYEE_LEN)
  return `${safePayee}|${currency.toUpperCase()}`
}

function isLikelyBankPaidEmi(
  tx: Transaction,
  account: Account,
  categoryName: string,
  borrowedLoans: ReadonlyArray<LoanTerms>,
): boolean {
  if (account.kind !== 'bank' && account.kind !== 'credit_card' && account.kind !== 'wallet') {
    return false
  }
  const combinedText = `${tx.payee ?? ''} ${tx.note ?? ''} ${categoryName}`
  if (EMI_KEYWORD_RE.test(combinedText)) {
    return true
  }

  if (borrowedLoans.length === 0) return false
  const payeeNorm = normalizeSubscriptionPayee(tx.payee)
  const noteNorm = normalizeSubscriptionPayee(tx.note)

  for (const loan of borrowedLoans) {
    const counterpartyNorm = normalizeSubscriptionPayee(loan.counterparty)
    const matchesCounterparty =
      counterpartyNorm.length >= 3 &&
      (payeeNorm.includes(counterpartyNorm) || noteNorm.includes(counterpartyNorm))

    if (matchesCounterparty) {
      if (!loan.emiMinor) return true
      const diff = Math.abs(tx.amountMinor - loan.emiMinor)
      if (diff <= Math.max(100, Math.round(loan.emiMinor * 0.05))) {
        return true
      }
    }

    if (account.kind === 'bank' && loan.emiMinor) {
      const diff = Math.abs(tx.amountMinor - loan.emiMinor)
      if (diff <= Math.max(50, Math.round(loan.emiMinor * 0.02)) && LOAN_HINT_RE.test(combinedText)) {
        return true
      }
    }
  }

  return false
}

function medianInteger(values: ReadonlyArray<number>): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 1) return sorted[mid]!
  return Number(divideBigIntHalfAway(BigInt(sorted[mid - 1]! + sorted[mid]!), 2n))
}

function isClusterConsistent(values: ReadonlyArray<number>, tolerance = CONSISTENCY_TOLERANCE): boolean {
  if (values.length === 0) return false
  if (values.length === 1) return true
  const med = medianInteger(values)
  if (med <= 0) return false
  const maxDiff = Math.max(1, Math.round(med * tolerance))
  for (const v of values) {
    if (Math.abs(v - med) > maxDiff) return false
  }
  return true
}

function computePriceIncrease(
  previousMinor: number,
  latestMinor: number,
): SubscriptionPriceIncrease | null {
  if (previousMinor <= 0 || latestMinor <= previousMinor) return null
  const deltaMinor = latestMinor - previousMinor
  const deltaPercent = Number(
    divideBigIntHalfAway(BigInt(deltaMinor) * 100n, BigInt(previousMinor)),
  )
  // Ignore trivial rounding noise (< 1%).
  if (deltaPercent < 1 && deltaMinor < 100) return null
  return {
    previousMinor,
    latestMinor,
    deltaMinor,
    deltaPercent,
  }
}

interface AmountAssessment {
  accepted: boolean
  baselineAmountMinor: number
  priceIncrease: SubscriptionPriceIncrease | null
}

/**
 * Checks whether a sequence of charge amounts represents a real subscription
 * WITHOUT letting the 15% consistency tolerance suppress large price hikes
 * (e.g. a +40% jump on the latest charge or latest multi-charge step-up).
 */
function assessAmounts(amounts: ReadonlyArray<number>): AmountAssessment {
  const n = amounts.length
  if (n < 2) {
    return { accepted: false, baselineAmountMinor: 0, priceIncrease: null }
  }

  // Yearly 2-occurrence case: allow any upward price change (including +40%),
  // reject extreme downward drops (>50%) that look like unrelated purchases.
  if (n === 2) {
    const prior = amounts[0]!
    const latest = amounts[1]!
    if (prior <= 0 || latest <= 0) {
      return { accepted: false, baselineAmountMinor: 0, priceIncrease: null }
    }
    if (latest > prior) {
      return {
        accepted: true,
        baselineAmountMinor: prior,
        priceIncrease: computePriceIncrease(prior, latest),
      }
    }
    const dropRatio = (prior - latest) / prior
    if (dropRatio > 0.5) {
      return { accepted: false, baselineAmountMinor: 0, priceIncrease: null }
    }
    return {
      accepted: true,
      baselineAmountMinor: latest,
      priceIncrease: null,
    }
  }

  // 1) All charges consistent within ±15%
  if (isClusterConsistent(amounts)) {
    const med = medianInteger(amounts)
    return { accepted: true, baselineAmountMinor: med, priceIncrease: null }
  }

  // 2) Single latest price hike (e.g. [100, 100, 140] or [100, 100, 100, 140])
  const priorSlice = amounts.slice(0, n - 1)
  const latest = amounts[n - 1]!
  if (isClusterConsistent(priorSlice)) {
    const priorMed = medianInteger(priorSlice)
    if (latest > priorMed) {
      return {
        accepted: true,
        baselineAmountMinor: priorMed,
        priceIncrease: computePriceIncrease(priorMed, latest),
      }
    }
    // Single modest drop (<= 25%) might be a discount/promo; wild drops are variable spend.
    if (latest > 0 && (priorMed - latest) / priorMed <= 0.25) {
      return { accepted: true, baselineAmountMinor: priorMed, priceIncrease: null }
    }
  }

  // 3) Multi-charge step-up (e.g. [100, 100, 140, 140] or [100, 100, 100, 140, 140])
  for (let split = 2; split <= n - 2; split++) {
    const prefix = amounts.slice(0, split)
    const suffix = amounts.slice(split)
    if (isClusterConsistent(prefix) && isClusterConsistent(suffix)) {
      const prefixMed = medianInteger(prefix)
      const suffixMed = medianInteger(suffix)
      if (suffixMed > prefixMed) {
        return {
          accepted: true,
          baselineAmountMinor: prefixMed,
          priceIncrease: computePriceIncrease(prefixMed, latest),
        }
      }
    }
  }

  return { accepted: false, baselineAmountMinor: 0, priceIncrease: null }
}

interface CadenceMatch {
  spec: CadenceSpec
  sequence: Transaction[]
  missedCycleDetected: boolean
  averageGapDays: number
}

function matchCadenceSuffix(dailyCharges: ReadonlyArray<Transaction>): CadenceMatch | null {
  const n = dailyCharges.length
  if (n < 2) return null

  for (const spec of CADENCE_SPECS) {
    if (n < spec.minOccurrences) continue

    const sequence: Transaction[] = [dailyCharges[n - 1]!]
    let missedCycles = 0
    let normalGapSum = 0
    let normalGapCount = 0

    for (let i = n - 2; i >= 0; i--) {
      const prev = dailyCharges[i]!
      const curr = sequence[0]!
      const gap = calendarDayDiff(prev.occurredOn, curr.occurredOn)

      if (gap >= spec.minGap && gap <= spec.maxGap) {
        sequence.unshift(prev)
        normalGapSum += gap
        normalGapCount++
      } else if (
        spec.allowMissedCycle &&
        missedCycles < 1 &&
        gap >= spec.missedMinGap &&
        gap <= spec.missedMaxGap
      ) {
        sequence.unshift(prev)
        missedCycles++
      } else {
        break
      }
    }

    if (sequence.length >= spec.minOccurrences) {
      const avgGap =
        normalGapCount > 0
          ? Math.round(normalGapSum / normalGapCount)
          : Math.round((spec.minGap + spec.maxGap) / 2)
      return {
        spec,
        sequence,
        missedCycleDetected: missedCycles > 0,
        averageGapDays: avgGap,
      }
    }
  }

  return null
}

function computeNextExpectedDate(
  lastChargedOn: string,
  cadence: DetectedCadence,
  todayStr: string,
): string {
  const dateAtStep = (step: number): string => {
    switch (cadence) {
      case 'weekly':
        return addDays(lastChargedOn, 7 * step)
      case 'monthly':
        return addMonths(lastChargedOn, step)
      case '84_day':
        return addDays(lastChargedOn, 84 * step)
      case 'quarterly':
        return addMonths(lastChargedOn, 3 * step)
      case 'yearly':
        return addYears(lastChargedOn, step)
    }
  }

  let step = 1
  let next = dateAtStep(step)
  while (next <= todayStr && step < 100) {
    step++
    next = dateAtStep(step)
  }
  return next
}

function computeAnnualizedCosts(
  latestAmountMinor: number,
  cadence: DetectedCadence,
): { monthlyCostMinor: number; yearlyCostMinor: number } {
  const amt = BigInt(latestAmountMinor)
  switch (cadence) {
    case 'weekly':
      return {
        monthlyCostMinor: Number(divideBigIntHalfAway(amt * 52n, 12n)),
        yearlyCostMinor: Number(amt * 52n),
      }
    case 'monthly':
      return {
        monthlyCostMinor: latestAmountMinor,
        yearlyCostMinor: Number(amt * 12n),
      }
    case '84_day':
      return {
        monthlyCostMinor: Number(divideBigIntHalfAway(amt * 36525n, 84n * 1200n)),
        yearlyCostMinor: Number(divideBigIntHalfAway(amt * 36525n, 8400n)),
      }
    case 'quarterly':
      return {
        monthlyCostMinor: Number(divideBigIntHalfAway(amt, 3n)),
        yearlyCostMinor: Number(amt * 4n),
      }
    case 'yearly':
      return {
        monthlyCostMinor: Number(divideBigIntHalfAway(amt, 12n)),
        yearlyCostMinor: latestAmountMinor,
      }
  }
}

function isCoveredByRecurringRule(
  payeeNorm: string,
  accountId: string,
  latestAmountMinor: number,
  spec: CadenceSpec,
  activeRules: ReadonlyArray<RecurringRule>,
): boolean {
  for (const rule of activeRules) {
    if (rule.type !== 'expense') continue
    const titleNorm = normalizeSubscriptionPayee(rule.title)
    const rulePayeeNorm = normalizeSubscriptionPayee(rule.payee)

    const nameMatch =
      (titleNorm &&
        (titleNorm === payeeNorm ||
          (titleNorm.length >= 4 && payeeNorm.includes(titleNorm)) ||
          (payeeNorm.length >= 4 && titleNorm.includes(payeeNorm)))) ||
      (rulePayeeNorm &&
        (rulePayeeNorm === payeeNorm ||
          (rulePayeeNorm.length >= 4 && payeeNorm.includes(rulePayeeNorm)) ||
          (payeeNorm.length >= 4 && rulePayeeNorm.includes(payeeNorm))))

    if (nameMatch) return true

    if (
      rule.accountId === accountId &&
      rule.freq === spec.suggestedFreq &&
      (rule.interval ?? 1) === spec.suggestedInterval
    ) {
      const diff = Math.abs(rule.amountMinor - latestAmountMinor)
      if (diff <= Math.max(100, Math.round(rule.amountMinor * CONSISTENCY_TOLERANCE))) {
        return true
      }
    }
  }
  return false
}

/**
 * Pure recurring subscription detector.
 *
 * Never auto-creates bills or transactions; returns candidates with cadence,
 * original-currency amounts, price-hike alerts, missed-cycle flags, and a
 * deterministic fingerprint for cross-device decision syncing.
 */
export function detectSubscriptions(
  input: DetectSubscriptionsInput,
): DetectedSubscription[] {
  const {
    transactions,
    accounts,
    categories = [],
    recurringRules,
    loanTerms = [],
    decisions = [],
    todayStr = todayLocal(),
  } = input

  const accountMap = new Map<string, Account>()
  for (const acc of accounts) {
    if (!acc.deletedAt) accountMap.set(acc.id, acc)
  }

  const categoryMap = new Map<string, string>()
  for (const cat of categories) {
    if (!cat.deletedAt) categoryMap.set(cat.id, cat.name)
  }

  const borrowedLoans = loanTerms.filter((lt) => !lt.deletedAt && lt.direction === 'borrowed')

  const activeRules = recurringRules.filter((r) => !r.deletedAt && !r.pausedAt)

  const dismissedFingerprints = new Set<string>()
  for (const d of decisions) {
    if (!d.deletedAt && (d.decision === 'ignored' || d.decision === 'not_subscription')) {
      dismissedFingerprints.add(d.fingerprint)
    }
  }

  // Index non-deleted income rows by accountId|amountMinor for fast O(1) refund pairing.
  const refundsByKey = new Map<string, Transaction[]>()
  for (const tx of transactions) {
    if (tx.deletedAt || tx.type !== 'income' || tx.amountMinor <= 0) continue
    const key = `${tx.accountId}|${tx.amountMinor}`
    const list = refundsByKey.get(key)
    if (list) list.push(tx)
    else refundsByKey.set(key, [tx])
  }
  const usedRefundIds = new Set<string>()

  // Group candidate expenses by normalized payee + ORIGINAL account currency.
  const groups = new Map<string, { payeeNorm: string; currency: string; txs: Transaction[]; refundedCount: number }>()

  // Sort expenses ascending so refund pairing deterministically matches the earliest eligible charge.
  const candidateExpenses: Transaction[] = []
  for (const tx of transactions) {
    if (tx.deletedAt || tx.type !== 'expense' || tx.amountMinor <= 0) continue
    if (tx.recurringRuleId) continue
    if (tx.personId || tx.iouDirection) continue
    const account = accountMap.get(tx.accountId)
    if (!account || account.kind === 'loan') continue
    const payeeNorm = normalizeSubscriptionPayee(tx.payee)
    if (!payeeNorm) continue
    const catName = tx.categoryId ? categoryMap.get(tx.categoryId) ?? '' : ''
    if (isLikelyBankPaidEmi(tx, account, catName, borrowedLoans)) continue
    candidateExpenses.push(tx)
  }

  candidateExpenses.sort(
    (a, b) => a.occurredOn.localeCompare(b.occurredOn) || a.createdAt.localeCompare(b.createdAt),
  )

  for (const tx of candidateExpenses) {
    const account = accountMap.get(tx.accountId)!
    const payeeNorm = normalizeSubscriptionPayee(tx.payee)
    const currency = account.currency.toUpperCase()
    const groupKey = buildSubscriptionFingerprint(payeeNorm, currency)

    let group = groups.get(groupKey)
    if (!group) {
      group = { payeeNorm, currency, txs: [], refundedCount: 0 }
      groups.set(groupKey, group)
    }

    // Check if this charge was refunded within 30 days on the same account/amount.
    const refundList = refundsByKey.get(`${tx.accountId}|${tx.amountMinor}`)
    let matchedRefund = false
    if (refundList) {
      for (const inc of refundList) {
        if (usedRefundIds.has(inc.id)) continue
        if (inc.occurredOn < tx.occurredOn) continue
        const dayDiff = calendarDayDiff(tx.occurredOn, inc.occurredOn)
        if (dayDiff > REFUND_MAX_DAYS) continue

        const incPayeeNorm = normalizeSubscriptionPayee(inc.payee)
        const incCatName = inc.categoryId ? categoryMap.get(inc.categoryId) ?? '' : ''
        const payeeMatches = Boolean(incPayeeNorm && incPayeeNorm === payeeNorm)
        const hasRefundKeyword = REFUND_KEYWORD_RE.test(
          `${inc.payee ?? ''} ${inc.note ?? ''} ${incCatName}`,
        )
        if (payeeMatches || hasRefundKeyword) {
          usedRefundIds.add(inc.id)
          matchedRefund = true
          break
        }
      }
    }

    if (matchedRefund) {
      group.refundedCount++
      continue
    }

    group.txs.push(tx)
  }

  const results: DetectedSubscription[] = []

  for (const [fingerprint, group] of groups.entries()) {
    if (dismissedFingerprints.has(fingerprint)) continue
    if (group.txs.length < 2) continue

    // Deduplicate same-day charges (keep latest entry for that day).
    const dailyMap = new Map<string, Transaction>()
    for (const tx of group.txs) {
      dailyMap.set(tx.occurredOn, tx)
    }
    const dailyCharges = [...dailyMap.values()].sort((a, b) =>
      a.occurredOn.localeCompare(b.occurredOn),
    )

    const cadenceMatch = matchCadenceSuffix(dailyCharges)
    if (!cadenceMatch) continue

    const { spec, sequence, missedCycleDetected, averageGapDays } = cadenceMatch
    const latestTx = sequence[sequence.length - 1]!

    // Staleness guard: ignore long-inactive series relative to todayStr.
    if (todayStr >= latestTx.occurredOn) {
      const daysSinceLast = calendarDayDiff(latestTx.occurredOn, todayStr)
      if (daysSinceLast > spec.maxStaleDays) continue
    }

    const amounts = sequence.map((tx) => tx.amountMinor)
    const assessment = assessAmounts(amounts)
    if (!assessment.accepted) continue

    if (
      isCoveredByRecurringRule(
        group.payeeNorm,
        latestTx.accountId,
        latestTx.amountMinor,
        spec,
        activeRules,
      )
    ) {
      continue
    }

    const { monthlyCostMinor, yearlyCostMinor } = computeAnnualizedCosts(
      latestTx.amountMinor,
      spec.cadence,
    )

    results.push({
      fingerprint,
      payeeNorm: group.payeeNorm,
      displayName: (latestTx.payee ?? group.payeeNorm).trim(),
      currency: group.currency,
      accountId: latestTx.accountId,
      categoryId: latestTx.categoryId,
      cadence: spec.cadence,
      suggestedFreq: spec.suggestedFreq,
      suggestedInterval: spec.suggestedInterval,
      occurrenceCount: sequence.length,
      refundedExcludedCount: group.refundedCount,
      lastChargedOn: latestTx.occurredOn,
      nextExpectedOn: computeNextExpectedDate(latestTx.occurredOn, spec.cadence, todayStr),
      latestAmountMinor: latestTx.amountMinor,
      baselineAmountMinor: assessment.baselineAmountMinor,
      monthlyCostMinor,
      yearlyCostMinor,
      missedCycleDetected,
      priceIncrease: assessment.priceIncrease,
      transactionIds: sequence.map((tx) => tx.id),
      averageGapDays,
    })
  }

  return results.sort((a, b) => {
    const aHasHike = a.priceIncrease !== null ? 1 : 0
    const bHasHike = b.priceIncrease !== null ? 1 : 0
    if (aHasHike !== bHasHike) return bHasHike - aHasHike
    if (b.monthlyCostMinor !== a.monthlyCostMinor) return b.monthlyCostMinor - a.monthlyCostMinor
    return a.displayName.localeCompare(b.displayName)
  })
}
