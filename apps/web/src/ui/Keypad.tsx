import React, { useMemo, useState } from 'react'
import { cn } from '../lib/cn'
import { Delete, Check } from 'lucide-react'
import { lightTap, mediumTap, errorVibrate } from '../lib/haptics'
import { evaluateExpression, formatMoney, minorToDecimalString } from '../lib/money'

export interface KeypadProps {
  value: string
  onChange: (newValue: string) => void
  onConfirm?: ((evaluatedValue?: string) => void) | undefined
  currency?: string | undefined
  className?: string | undefined
}

function formatComputedDecimal(minor: number, currency: string): string {
  const raw = minorToDecimalString(minor, currency)
  if (!raw.includes('.')) return raw
  return raw.replace(/\.0+$/, '').replace(/(\.\d*?[1-9])0+$/, '$1')
}

function hasPendingMath(expr: string): boolean {
  const trimmed = expr.trim()
  if (!trimmed) return false
  return /[+\-*/()]/.test(trimmed.replace(/^-/, ''))
}

export function Keypad({
  value,
  onChange,
  onConfirm,
  currency = 'INR',
  className,
}: KeypadProps) {
  const [exprError, setExprError] = useState(false)

  const previewResult = useMemo(() => {
    if (!hasPendingMath(value)) return null
    const cleaned = value.trim().replace(/[+\-*/\s]+$/, '')
    if (!cleaned || !hasPendingMath(cleaned)) return null
    try {
      const minor = evaluateExpression(cleaned, currency)
      if (!Number.isFinite(minor)) return null
      return {
        minor,
        decimal: formatComputedDecimal(minor, currency),
        formatted: formatMoney(minor, currency),
      }
    } catch {
      return null
    }
  }, [value, currency])

  const evaluateCurrent = (): string | null => {
    const cleaned = value.trim().replace(/[+\-*/\s]+$/, '')
    if (!cleaned) return '0'
    if (!hasPendingMath(cleaned)) {
      return cleaned
    }
    try {
      const minor = evaluateExpression(cleaned, currency)
      if (!Number.isFinite(minor)) {
        setExprError(true)
        errorVibrate()
        return null
      }
      setExprError(false)
      const resultStr = formatComputedDecimal(minor, currency)
      onChange(resultStr)
      return resultStr
    } catch {
      setExprError(true)
      errorVibrate()
      return null
    }
  }

  const handleDigit = (digit: string) => {
    lightTap()
    setExprError(false)

    if (digit === '.') {
      const lastOpIdx = Math.max(
        value.lastIndexOf('+'),
        value.lastIndexOf('-'),
        value.lastIndexOf('*'),
        value.lastIndexOf('/'),
      )
      const currentSegment = value.slice(lastOpIdx + 1)
      if (currentSegment.includes('.')) return
      if (!currentSegment) {
        onChange((value || '') + '0.')
      } else {
        onChange(value + '.')
      }
      return
    }

    if (digit === '00') {
      if (!value || value === '0') return
      const lastChar = value.slice(-1)
      if (['+', '-', '*', '/'].includes(lastChar)) {
        onChange(value + '0')
      } else {
        onChange(value + '00')
      }
      return
    }

    if (value === '0') {
      onChange(digit)
      return
    }

    // Replace standalone leading zero after an operator (e.g. "12+0" -> "12+5")
    const match = value.match(/([+\-*/])0$/)
    if (match) {
      onChange(value.slice(0, -1) + digit)
      return
    }

    onChange(value + digit)
  }

  const handleOperator = (op: string) => {
    setExprError(false)
    if (!value || value === '0') {
      if (op === '-') {
        lightTap()
        onChange('-')
      }
      return
    }
    lightTap()
    const lastChar = value.slice(-1)
    if (['+', '-', '*', '/'].includes(lastChar)) {
      if (value === '-' && op !== '-') return
      onChange(value.slice(0, -1) + op)
    } else {
      onChange(value + op)
    }
  }

  const handleEquals = () => {
    lightTap()
    evaluateCurrent()
  }

  const handleBackspace = () => {
    lightTap()
    setExprError(false)
    if (value.length <= 1) {
      onChange('0')
    } else {
      onChange(value.slice(0, -1))
    }
  }

  const handleClear = () => {
    lightTap()
    setExprError(false)
    onChange('0')
  }

  const handleConfirm = () => {
    mediumTap()
    if (hasPendingMath(value)) {
      const evaluated = evaluateCurrent()
      if (evaluated === null) return
      onConfirm?.(evaluated)
      return
    }
    onConfirm?.(value)
  }

  const hasMath = hasPendingMath(value)

  return (
    <div className={cn('space-y-2 select-none', className)}>
      {(hasMath || exprError) && (
        <div className="flex items-center justify-between rounded-lg border border-border/60 bg-surface px-3 py-1.5 text-xs">
          <span className="font-mono text-text-muted truncate mr-2">
            {value}
          </span>
          {exprError ? (
            <span className="font-semibold text-danger shrink-0">Invalid expression</span>
          ) : previewResult ? (
            <span className="font-mono font-bold text-primary shrink-0">
              = {previewResult.formatted}
            </span>
          ) : (
            <span className="text-text-muted shrink-0">…</span>
          )}
        </div>
      )}

      <div className="grid grid-cols-4 gap-2">
        <button
          type="button"
          onClick={() => handleOperator('+')}
          aria-label="Add"
          className="min-h-[46px] font-semibold text-primary bg-primary/10 hover:bg-primary/20 rounded-xl transition-colors flex items-center justify-center text-lg active:scale-95"
        >
          +
        </button>
        <button
          type="button"
          onClick={() => handleOperator('-')}
          aria-label="Subtract"
          className="min-h-[46px] font-semibold text-primary bg-primary/10 hover:bg-primary/20 rounded-xl transition-colors flex items-center justify-center text-lg active:scale-95"
        >
          −
        </button>
        <button
          type="button"
          onClick={() => handleOperator('*')}
          aria-label="Multiply"
          className="min-h-[46px] font-semibold text-primary bg-primary/10 hover:bg-primary/20 rounded-xl transition-colors flex items-center justify-center text-lg active:scale-95"
        >
          ×
        </button>
        <button
          type="button"
          onClick={handleBackspace}
          aria-label="Backspace"
          className="min-h-[46px] font-semibold text-danger bg-danger/10 hover:bg-danger/20 rounded-xl transition-colors flex items-center justify-center active:scale-95"
        >
          <Delete size={19} />
        </button>

        {['7', '8', '9'].map((digit) => (
          <button
            key={digit}
            type="button"
            onClick={() => handleDigit(digit)}
            className="min-h-[48px] font-medium text-text bg-surface-elevated hover:bg-surface-overlay border border-border rounded-xl text-xl transition-colors active:scale-95"
          >
            {digit}
          </button>
        ))}
        <button
          type="button"
          onClick={() => handleOperator('/')}
          aria-label="Divide"
          className="min-h-[46px] font-semibold text-primary bg-primary/10 hover:bg-primary/20 rounded-xl transition-colors flex items-center justify-center text-lg active:scale-95"
        >
          ÷
        </button>

        {['4', '5', '6'].map((digit) => (
          <button
            key={digit}
            type="button"
            onClick={() => handleDigit(digit)}
            className="min-h-[48px] font-medium text-text bg-surface-elevated hover:bg-surface-overlay border border-border rounded-xl text-xl transition-colors active:scale-95"
          >
            {digit}
          </button>
        ))}
        <button
          type="button"
          onClick={handleClear}
          aria-label="Clear"
          className="min-h-[46px] text-xs font-bold text-text-muted bg-surface-elevated hover:bg-surface-overlay border border-border rounded-xl transition-colors active:scale-95 uppercase tracking-wider"
        >
          C
        </button>

        {['1', '2', '3'].map((digit) => (
          <button
            key={digit}
            type="button"
            onClick={() => handleDigit(digit)}
            className="min-h-[48px] font-medium text-text bg-surface-elevated hover:bg-surface-overlay border border-border rounded-xl text-xl transition-colors active:scale-95"
          >
            {digit}
          </button>
        ))}
        <button
          type="button"
          onClick={handleEquals}
          aria-label="Calculate"
          className={cn(
            'min-h-[48px] font-bold rounded-xl transition-colors flex items-center justify-center text-xl active:scale-95 border',
            hasMath
              ? 'text-primary bg-primary/15 border-primary/40 hover:bg-primary/25'
              : 'text-text-muted bg-surface-elevated border-border hover:bg-surface-overlay',
          )}
        >
          =
        </button>

        <button
          type="button"
          onClick={() => handleDigit('.')}
          className="min-h-[48px] font-bold text-text bg-surface-elevated hover:bg-surface-overlay border border-border rounded-xl text-xl transition-colors active:scale-95"
        >
          .
        </button>
        <button
          type="button"
          onClick={() => handleDigit('0')}
          className="min-h-[48px] font-medium text-text bg-surface-elevated hover:bg-surface-overlay border border-border rounded-xl text-xl transition-colors active:scale-95"
        >
          0
        </button>
        <button
          type="button"
          onClick={() => handleDigit('00')}
          className="min-h-[48px] font-medium text-text bg-surface-elevated hover:bg-surface-overlay border border-border rounded-xl text-lg transition-colors active:scale-95"
        >
          00
        </button>
        <button
          type="button"
          onClick={handleConfirm}
          className="min-h-[48px] font-semibold text-white bg-primary hover:brightness-110 rounded-xl transition-all shadow-sm flex items-center justify-center active:scale-95"
          aria-label="Confirm"
        >
          <Check size={22} />
        </button>
      </div>
    </div>
  )
}
