import React, { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Clock, Keyboard } from 'lucide-react'
import { cn } from '../lib/cn'
import { Button } from './Button'
import { Modal } from './Modal'

export type TimePeriod = 'AM' | 'PM'
type DialMode = 'hours' | 'minutes'

export interface ParsedTime12 {
  hour12: number
  minute: number
  period: TimePeriod
}

const HOUR_OPTIONS = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] as const
const MINUTE_OPTIONS = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55] as const
const DIAL_SIZE = 240
const DIAL_CENTER = DIAL_SIZE / 2
const LABEL_RADIUS = 92

export function parseTime24(value: string, fallbackNow = new Date()): ParsedTime12 {
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec((value || '').trim())
  let hour24 = fallbackNow.getHours()
  let minute = fallbackNow.getMinutes()
  if (match) {
    const h = Number(match[1])
    const m = Number(match[2])
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      hour24 = h
      minute = m
    }
  }
  const period: TimePeriod = hour24 >= 12 ? 'PM' : 'AM'
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12
  return { hour12, minute, period }
}

export function formatTime24(hour12: number, minute: number, period: TimePeriod): string {
  const clampedHour12 = Math.min(12, Math.max(1, Math.trunc(hour12)))
  const clampedMin = Math.min(59, Math.max(0, Math.trunc(minute)))
  let hour24 = clampedHour12 % 12
  if (period === 'PM') hour24 += 12
  return `${String(hour24).padStart(2, '0')}:${String(clampedMin).padStart(2, '0')}`
}

export function formatTime12Display(value: string): string {
  if (!value || !/^(\d{1,2}):(\d{2})(?::\d{2})?$/.test(value.trim())) return ''
  const { hour12, minute, period } = parseTime24(value)
  return `${hour12}:${String(minute).padStart(2, '0')} ${period}`
}

function angleFromPointer(clientX: number, clientY: number, rect: DOMRect): number {
  const cx = rect.left + rect.width / 2
  const cy = rect.top + rect.height / 2
  const dx = clientX - cx
  const dy = clientY - cy
  const deg = (Math.atan2(dx, -dy) * 180) / Math.PI
  return (deg + 360) % 360
}

export interface TimeInputProps {
  value: string
  onChange: (value: string) => void
  onFocus?: (() => void) | undefined
  label?: string | undefined
  'aria-label'?: string | undefined
  placeholder?: string | undefined
  allowClear?: boolean | undefined
  disabled?: boolean | undefined
  id?: string | undefined
  className?: string | undefined
}

export function TimeInput({
  value,
  onChange,
  onFocus,
  label,
  'aria-label': ariaLabel,
  placeholder = '--:--',
  allowClear = true,
  disabled = false,
  id,
  className,
}: TimeInputProps) {
  const { t } = useTranslation()
  const generatedId = useId()
  const inputId = id ?? generatedId

  const [isOpen, setIsOpen] = useState(false)
  const [dialMode, setDialMode] = useState<DialMode>('hours')
  const [isKeyboardMode, setIsKeyboardMode] = useState(false)
  const [draftHour, setDraftHour] = useState(12)
  const [draftMinute, setDraftMinute] = useState(0)
  const [draftPeriod, setDraftPeriod] = useState<TimePeriod>('AM')

  const dialRef = useRef<HTMLDivElement>(null)
  const suppressNextClickRef = useRef(false)
  const pointerStateRef = useRef<{
    active: boolean
    startX: number
    startY: number
    moved: boolean
  }>({ active: false, startX: 0, startY: 0, moved: false })

  useEffect(() => {
    if (!isOpen) return
    const parsed = parseTime24(value)
    setDraftHour(parsed.hour12)
    setDraftMinute(parsed.minute)
    setDraftPeriod(parsed.period)
    setDialMode('hours')
    setIsKeyboardMode(false)
  }, [isOpen, value])

  const displayText = formatTime12Display(value)

  const applyAngleToDraft = (angleDeg: number) => {
    if (dialMode === 'hours') {
      const idx = Math.round(angleDeg / 30) % 12
      setDraftHour(idx === 0 ? 12 : idx)
    } else {
      const m = Math.round(angleDeg / 6) % 60
      setDraftMinute(m)
    }
  }

  const handleDialPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = dialRef.current?.getBoundingClientRect()
    if (!rect || rect.width === 0) return
    suppressNextClickRef.current = false
    pointerStateRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
    }
  }

  const handleDialPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = pointerStateRef.current
    if (!state.active) return
    const rect = dialRef.current?.getBoundingClientRect()
    if (!rect || rect.width === 0) return
    const dist = Math.hypot(e.clientX - state.startX, e.clientY - state.startY)
    if (dist > 5) {
      state.moved = true
    }
    if (state.moved) {
      applyAngleToDraft(angleFromPointer(e.clientX, e.clientY, rect))
    }
  }

  const handleDialPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = pointerStateRef.current
    if (!state.active) return
    state.active = false
    const rect = dialRef.current?.getBoundingClientRect()
    if (!rect || rect.width === 0) return

    const clickedButton = (e.target as HTMLElement | null)?.closest('button')
    if (state.moved) {
      suppressNextClickRef.current = true
    }
    if (state.moved || !clickedButton) {
      applyAngleToDraft(angleFromPointer(e.clientX, e.clientY, rect))
      if (dialMode === 'hours') {
        setDialMode('minutes')
      }
    }
  }

  const handleConfirm = () => {
    onChange(formatTime24(draftHour, draftMinute, draftPeriod))
    setIsOpen(false)
  }

  const handleClear = () => {
    onChange('')
    setIsOpen(false)
  }

  const handAngleRad =
    dialMode === 'hours'
      ? (((draftHour % 12) * 30) * Math.PI) / 180
      : ((draftMinute * 6) * Math.PI) / 180
  const handX = DIAL_CENTER + LABEL_RADIUS * Math.sin(handAngleRad)
  const handY = DIAL_CENTER - LABEL_RADIUS * Math.cos(handAngleRad)

  return (
    <div className="w-full min-w-0 flex flex-col gap-1.5">
      {label && (
        <label htmlFor={inputId} className="text-sm font-medium text-text select-none">
          {label}
        </label>
      )}
      <button
        id={inputId}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel ?? label ?? t('timePicker.title', 'Select Time')}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        onFocus={onFocus}
        onClick={() => {
          onFocus?.()
          setIsOpen(true)
        }}
        className={cn(
          'w-full min-w-0 min-h-[36px] px-3 py-1.5 text-sm bg-surface-elevated text-text border border-border rounded-lg flex items-center justify-between gap-2 transition-colors hover:border-text-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:border-primary disabled:opacity-50 disabled:bg-surface-overlay',
          !displayText && 'text-text-muted',
          className,
        )}
      >
        <span className="truncate tabular-nums font-medium">
          {displayText || placeholder}
        </span>
        <Clock size={14} className="text-text-muted shrink-0" aria-hidden="true" />
      </button>

      <Modal
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        title={t('timePicker.title', 'Select Time')}
        size="sm"
      >
        <div className="space-y-4">
          {/* Header Readout (tappable Hours : Minutes + AM/PM) */}
          <div className="flex items-center justify-center gap-4 rounded-xl bg-surface px-4 py-3 border border-border">
            <div className="flex items-baseline gap-1 tabular-nums">
              <button
                type="button"
                aria-label={t('timePicker.hour', 'Hour')}
                onClick={() => {
                  setIsKeyboardMode(false)
                  setDialMode('hours')
                }}
                className={cn(
                  'rounded-lg px-2 py-0.5 text-4xl font-bold tracking-tight transition-colors',
                  !isKeyboardMode && dialMode === 'hours'
                    ? 'bg-primary/15 text-primary'
                    : 'text-text hover:bg-surface-overlay',
                )}
              >
                {String(draftHour).padStart(2, '0')}
              </button>
              <span className="text-3xl font-bold text-text-muted select-none">:</span>
              <button
                type="button"
                aria-label={t('timePicker.minute', 'Minute')}
                onClick={() => {
                  setIsKeyboardMode(false)
                  setDialMode('minutes')
                }}
                className={cn(
                  'rounded-lg px-2 py-0.5 text-4xl font-bold tracking-tight transition-colors',
                  !isKeyboardMode && dialMode === 'minutes'
                    ? 'bg-primary/15 text-primary'
                    : 'text-text hover:bg-surface-overlay',
                )}
              >
                {String(draftMinute).padStart(2, '0')}
              </button>
            </div>

            <div className="flex flex-col rounded-lg border border-border bg-surface-elevated overflow-hidden">
              {(['AM', 'PM'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  aria-pressed={draftPeriod === p}
                  onClick={() => setDraftPeriod(p)}
                  className={cn(
                    'px-2.5 py-1 text-xs font-bold transition-colors',
                    draftPeriod === p
                      ? 'bg-primary text-primary-foreground'
                      : 'text-text-muted hover:text-text hover:bg-surface-overlay',
                  )}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          {isKeyboardMode ? (
            <div className="grid grid-cols-2 gap-3 py-2">
              <label className="flex flex-col gap-1 text-xs font-medium text-text-muted">
                <span>{t('timePicker.hour', 'Hour')} (1–12)</span>
                <input
                  type="number"
                  min={1}
                  max={12}
                  aria-label={`${t('timePicker.hour', 'Hour')} input`}
                  value={String(draftHour).padStart(2, '0')}
                  onChange={(e) => {
                    const n = parseInt(e.target.value, 10)
                    if (!Number.isNaN(n)) setDraftHour(Math.min(12, Math.max(1, n)))
                  }}
                  className="h-11 rounded-lg border border-border bg-surface-elevated text-center text-xl font-bold text-text tabular-nums focus:border-primary focus:outline-none"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium text-text-muted">
                <span>{t('timePicker.minute', 'Minute')} (00–59)</span>
                <input
                  type="number"
                  min={0}
                  max={59}
                  aria-label={`${t('timePicker.minute', 'Minute')} input`}
                  value={String(draftMinute).padStart(2, '0')}
                  onChange={(e) => {
                    const n = parseInt(e.target.value, 10)
                    if (!Number.isNaN(n)) setDraftMinute(Math.min(59, Math.max(0, n)))
                  }}
                  className="h-11 rounded-lg border border-border bg-surface-elevated text-center text-xl font-bold text-text tabular-nums focus:border-primary focus:outline-none"
                />
              </label>
            </div>
          ) : (
            /* Analog Clock Dial */
            <div className="flex justify-center py-1">
              <div
                ref={dialRef}
                role="group"
                aria-label={
                  dialMode === 'hours'
                    ? t('timePicker.hour', 'Hour')
                    : t('timePicker.minute', 'Minute')
                }
                onPointerDown={handleDialPointerDown}
                onPointerMove={handleDialPointerMove}
                onPointerUp={handleDialPointerUp}
                onPointerCancel={() => {
                  pointerStateRef.current.active = false
                }}
                className="relative w-60 h-60 rounded-full bg-surface-overlay/85 border border-border/70 touch-none select-none"
              >
                {/* Clock Hand & Selected Node Circle */}
                <svg
                  viewBox={`0 0 ${DIAL_SIZE} ${DIAL_SIZE}`}
                  className="absolute inset-0 w-full h-full pointer-events-none"
                  aria-hidden="true"
                >
                  <line
                    x1={DIAL_CENTER}
                    y1={DIAL_CENTER}
                    x2={handX}
                    y2={handY}
                    stroke="hsl(var(--color-primary))"
                    strokeWidth="2"
                  />
                  <circle cx={DIAL_CENTER} cy={DIAL_CENTER} r="3.5" fill="hsl(var(--color-primary))" />
                  <circle cx={handX} cy={handY} r="18" fill="hsl(var(--color-primary))" />
                  {dialMode === 'minutes' && draftMinute % 5 !== 0 && (
                    <circle
                      cx={handX}
                      cy={handY}
                      r="3"
                      fill="hsl(var(--color-primary-foreground))"
                    />
                  )}
                </svg>

                {/* Radial Hour / 5-Min Labels */}
                {dialMode === 'hours'
                  ? HOUR_OPTIONS.map((h, idx) => {
                      const angle = (idx * 30 * Math.PI) / 180
                      const leftPct = 50 + (LABEL_RADIUS / DIAL_CENTER) * 50 * Math.sin(angle)
                      const topPct = 50 - (LABEL_RADIUS / DIAL_CENTER) * 50 * Math.cos(angle)
                      const selected = draftHour === h
                      return (
                        <button
                          key={h}
                          type="button"
                          onClick={() => {
                            if (suppressNextClickRef.current) {
                              suppressNextClickRef.current = false
                              return
                            }
                            setDraftHour(h)
                            setDialMode('minutes')
                          }}
                          style={{ left: `${leftPct}%`, top: `${topPct}%` }}
                          className={cn(
                            'absolute -translate-x-1/2 -translate-y-1/2 w-9 h-9 rounded-full flex items-center justify-center text-sm font-semibold tabular-nums transition-colors',
                            selected ? 'text-primary-foreground font-bold' : 'text-text hover:bg-surface/60',
                          )}
                        >
                          {h}
                        </button>
                      )
                    })
                  : MINUTE_OPTIONS.map((m, idx) => {
                      const angle = (idx * 30 * Math.PI) / 180
                      const leftPct = 50 + (LABEL_RADIUS / DIAL_CENTER) * 50 * Math.sin(angle)
                      const topPct = 50 - (LABEL_RADIUS / DIAL_CENTER) * 50 * Math.cos(angle)
                      const selected = draftMinute === m
                      const labelStr = String(m).padStart(2, '0')
                      return (
                        <button
                          key={m}
                          type="button"
                          onClick={() => {
                            if (suppressNextClickRef.current) {
                              suppressNextClickRef.current = false
                              return
                            }
                            setDraftMinute(m)
                          }}
                          style={{ left: `${leftPct}%`, top: `${topPct}%` }}
                          className={cn(
                            'absolute -translate-x-1/2 -translate-y-1/2 w-9 h-9 rounded-full flex items-center justify-center text-sm font-semibold tabular-nums transition-colors',
                            selected ? 'text-primary-foreground font-bold' : 'text-text hover:bg-surface/60',
                          )}
                        >
                          {labelStr}
                        </button>
                      )
                    })}
              </div>
            </div>
          )}

          {/* Footer Actions: Keyboard/Dial toggle + Clear | Cancel | Set (never overflows) */}
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-border">
            <button
              type="button"
              onClick={() => setIsKeyboardMode((v) => !v)}
              aria-label={
                isKeyboardMode
                  ? t('timePicker.clockDial', 'Switch to clock dial')
                  : t('timePicker.keyboardInput', 'Switch to keyboard input')
              }
              title={
                isKeyboardMode
                  ? t('timePicker.clockDial', 'Switch to clock dial')
                  : t('timePicker.keyboardInput', 'Switch to keyboard input')
              }
              className="p-2 rounded-lg text-text-muted hover:text-text hover:bg-surface-overlay transition-colors shrink-0"
            >
              {isKeyboardMode ? <Clock size={18} /> : <Keyboard size={18} />}
            </button>

            <div className="flex items-center gap-1.5 sm:gap-2">
              {allowClear && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="px-2.5"
                  onClick={handleClear}
                >
                  {t('timePicker.clear', 'Clear')}
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="px-3"
                onClick={() => setIsOpen(false)}
              >
                {t('common.cancel', 'Cancel')}
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                className="px-3.5"
                onClick={handleConfirm}
              >
                {t('timePicker.set', 'Set')}
              </Button>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  )
}
