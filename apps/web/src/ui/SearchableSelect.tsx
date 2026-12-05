import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, Search, X } from 'lucide-react'
import { cn } from '../lib/cn'

export interface SearchableSelectOption {
  value: string
  label: string
  group?: string | undefined
  subtitle?: string | undefined
  rightLabel?: string | undefined
  icon?: React.ReactNode | undefined
  colorDot?: string | undefined
  keywords?: string | undefined
  disabled?: boolean | undefined
}

export interface SearchableSelectProps {
  id?: string
  label?: string
  value: string
  onChange: (value: string) => void
  options: SearchableSelectOption[]
  placeholder?: string
  searchPlaceholder?: string
  emptyText?: string
  error?: string
  className?: string
  buttonClassName?: string
  'data-testid'?: string
  disabled?: boolean
}

export function SearchableSelect({
  id,
  label,
  value,
  onChange,
  options,
  placeholder = 'Select...',
  searchPlaceholder = 'Search...',
  emptyText = 'No matches',
  error,
  className,
  buttonClassName,
  'data-testid': testId,
  disabled = false,
}: SearchableSelectProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [highlightedIdx, setHighlightedIdx] = useState(0)
  const [dropdownStyle, setDropdownStyle] = useState<React.CSSProperties>({})

  const containerRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const dropdownRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value],
  )

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return options
    return options.filter((opt) => {
      const hay = `${opt.label} ${opt.group ?? ''} ${opt.subtitle ?? ''} ${opt.keywords ?? ''}`.toLowerCase()
      return hay.includes(q)
    })
  }, [options, query])

  const groupedOptions = useMemo(() => {
    const groups: Array<{ group: string; items: SearchableSelectOption[] }> = []
    const byName = new Map<string, SearchableSelectOption[]>()
    for (const item of filteredOptions) {
      const g = item.group ?? ''
      let bucket = byName.get(g)
      if (!bucket) {
        bucket = []
        byName.set(g, bucket)
        groups.push({ group: g, items: bucket })
      }
      bucket.push(item)
    }
    return groups
  }, [filteredOptions])

  const updatePosition = useCallback(() => {
    const btn = triggerRef.current
    if (!btn) return
    const rect = btn.getBoundingClientRect()
    const spaceBelow = window.innerHeight - rect.bottom - 12
    const spaceAbove = rect.top - 12
    const openUp = spaceBelow < 220 && spaceAbove > spaceBelow
    const maxHeight = Math.min(280, openUp ? spaceAbove : spaceBelow)

    setDropdownStyle({
      position: 'fixed',
      left: rect.left,
      width: Math.max(rect.width, 220),
      ...(openUp
        ? { bottom: window.innerHeight - rect.top + 6 }
        : { top: rect.bottom + 6 }),
      maxHeight,
      zIndex: 90,
    })
  }, [])

  useEffect(() => {
    if (!open) return
    setHighlightedIdx(0)
    updatePosition()

    const timer = window.setTimeout(() => {
      searchRef.current?.focus()
    }, 15)

    function handleOutsideClick(e: MouseEvent) {
      const target = e.target as Node
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        (!dropdownRef.current || !dropdownRef.current.contains(target))
      ) {
        setOpen(false)
      }
    }

    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    document.addEventListener('mousedown', handleOutsideClick)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
      document.removeEventListener('mousedown', handleOutsideClick)
    }
  }, [open, updatePosition])

  function handleSelect(opt: SearchableSelectOption) {
    if (opt.disabled) return
    onChange(opt.value)
    setOpen(false)
    setQuery('')
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (!open) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
        e.preventDefault()
        if (!disabled) setOpen(true)
      }
      return
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      setOpen(false)
      triggerRef.current?.focus()
      return
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setHighlightedIdx((prev) =>
        filteredOptions.length === 0 ? 0 : (prev + 1) % filteredOptions.length,
      )
      return
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      setHighlightedIdx((prev) =>
        filteredOptions.length === 0
          ? 0
          : (prev - 1 + filteredOptions.length) % filteredOptions.length,
      )
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      const target = filteredOptions[highlightedIdx]
      if (target) handleSelect(target)
    }
  }

  let flatIndex = -1

  return (
    <div ref={containerRef} className={cn('relative w-full', className)}>
      {label && (
        <label
          htmlFor={id}
          className="mb-1 block text-xs font-medium text-text-muted"
        >
          {label}
        </label>
      )}
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        data-testid={testId}
        onClick={() => !disabled && setOpen((v) => !v)}
        onKeyDown={handleKeyDown}
        aria-expanded={open}
        aria-haspopup="listbox"
        className={cn(
          'flex h-10 w-full items-center justify-between gap-2 rounded-xl border px-3 text-left text-sm transition-colors',
          'bg-surface text-text border-border hover:border-text-muted',
          open && 'border-primary ring-2 ring-primary/20',
          error && 'border-danger',
          disabled && 'cursor-not-allowed opacity-60',
          buttonClassName,
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          {selectedOption?.icon && <span className="shrink-0">{selectedOption.icon}</span>}
          {!selectedOption?.icon && selectedOption?.colorDot && (
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: selectedOption.colorDot }}
            />
          )}
          <span className={cn('truncate', !selectedOption && 'text-text-muted')}>
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          {selectedOption?.rightLabel && (
            <span className="text-xs text-text-muted font-mono tabular-nums">
              {selectedOption.rightLabel}
            </span>
          )}
          <ChevronDown
            size={15}
            className={cn('text-text-muted transition-transform', open && 'rotate-180')}
          />
        </span>
      </button>

      {open &&
        createPortal(
          <div
            ref={dropdownRef}
            role="listbox"
            style={dropdownStyle}
            className="flex flex-col overflow-hidden rounded-xl border border-border bg-surface-elevated shadow-2xl"
          >
            <div className="flex items-center gap-2 border-b border-border/60 bg-surface px-3 py-2 shrink-0">
              <Search size={14} className="shrink-0 text-text-muted" />
              <input
                ref={searchRef}
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value)
                  setHighlightedIdx(0)
                }}
                onKeyDown={handleKeyDown}
                placeholder={searchPlaceholder}
                className="w-full bg-transparent text-xs text-text placeholder:text-text-muted focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="rounded p-0.5 text-text-muted hover:bg-surface-overlay hover:text-text"
                  aria-label="Clear search"
                >
                  <X size={12} />
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-1.5 bg-surface-elevated">
              {filteredOptions.length === 0 ? (
                <div className="px-3 py-4 text-center text-xs text-text-muted">
                  {emptyText}
                </div>
              ) : (
                groupedOptions.map((grp) => (
                  <div key={grp.group || '_default'} className="mb-1.5 last:mb-0">
                    {grp.group && (
                      <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                        {grp.group}
                      </div>
                    )}
                    {grp.items.map((opt) => {
                      flatIndex += 1
                      const isHighlighted = flatIndex === highlightedIdx
                      const isSelected = opt.value === value
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          disabled={opt.disabled}
                          onClick={() => handleSelect(opt)}
                          className={cn(
                            'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors',
                            isSelected
                              ? 'bg-primary/15 text-primary font-semibold'
                              : isHighlighted
                                ? 'bg-surface-overlay text-text'
                                : 'text-text hover:bg-surface-overlay',
                            opt.disabled && 'cursor-not-allowed opacity-50',
                          )}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            {opt.icon && <span className="shrink-0">{opt.icon}</span>}
                            {!opt.icon && opt.colorDot && (
                              <span
                                className="h-2.5 w-2.5 shrink-0 rounded-full"
                                style={{ backgroundColor: opt.colorDot }}
                              />
                            )}
                            <span className="min-w-0">
                              <span className="block truncate">{opt.label}</span>
                              {opt.subtitle && (
                                <span className="block truncate text-[10px] text-text-muted">
                                  {opt.subtitle}
                                </span>
                              )}
                            </span>
                          </span>
                          <span className="flex shrink-0 items-center gap-1.5">
                            {opt.rightLabel && (
                              <span className="font-mono text-[11px] tabular-nums text-text-muted">
                                {opt.rightLabel}
                              </span>
                            )}
                            {isSelected && <Check size={13} />}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                ))
              )}
            </div>
          </div>,
          document.body,
        )}

      {error && <p className="mt-1 text-xs text-danger">{error}</p>}
    </div>
  )
}
