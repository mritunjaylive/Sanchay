import React, { useEffect, useMemo, useRef, useState } from 'react'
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
  const containerRef = useRef<HTMLDivElement>(null)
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

  useEffect(() => {
    if (!open) return
    setHighlightedIdx(0)
    const timer = window.setTimeout(() => {
      searchRef.current?.focus()
    }, 10)
    function handleOutsideClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutsideClick)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('mousedown', handleOutsideClick)
    }
  }, [open])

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
          className="mb-1.5 block text-xs font-medium text-[var(--color-text-secondary)]"
        >
          {label}
        </label>
      )}
      <button
        id={id}
        type="button"
        disabled={disabled}
        data-testid={testId}
        onClick={() => !disabled && setOpen((v) => !v)}
        onKeyDown={handleKeyDown}
        aria-expanded={open}
        aria-haspopup="listbox"
        className={cn(
          'flex h-10 w-full items-center justify-between gap-2 rounded-[var(--radius-sm)] border px-3 text-left text-sm transition-colors',
          'bg-[var(--color-surface)] text-[var(--color-text)] border-[var(--color-border)] hover:border-[var(--color-text-muted)]',
          open && 'border-[var(--color-primary)] ring-2 ring-[var(--color-primary)]/20',
          error && 'border-[var(--color-danger)]',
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
          <span
            className={cn(
              'truncate',
              !selectedOption && 'text-[var(--color-text-muted)]',
            )}
          >
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          {selectedOption?.rightLabel && (
            <span className="text-xs text-[var(--color-text-muted)] font-mono tabular-nums">
              {selectedOption.rightLabel}
            </span>
          )}
          <ChevronDown
            size={15}
            className={cn(
              'text-[var(--color-text-muted)] transition-transform',
              open && 'rotate-180',
            )}
          />
        </span>
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute left-0 right-0 z-50 mt-1.5 overflow-hidden rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] shadow-xl"
        >
          <div className="flex items-center gap-2 border-b border-[var(--color-border-subtle)] px-2.5 py-2">
            <Search size={14} className="shrink-0 text-[var(--color-text-muted)]" />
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
              className="w-full bg-transparent text-xs text-[var(--color-text)] placeholder:text-[var(--color-text-muted)] focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="rounded p-0.5 text-[var(--color-text-muted)] hover:bg-[var(--color-surface-elevated)] hover:text-[var(--color-text)]"
                aria-label="Clear search"
              >
                <X size={12} />
              </button>
            )}
          </div>

          <div className="max-h-60 overflow-y-auto p-1">
            {filteredOptions.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-[var(--color-text-muted)]">
                {emptyText}
              </div>
            ) : (
              groupedOptions.map((grp) => (
                <div key={grp.group || '_default'} className="mb-1 last:mb-0">
                  {grp.group && (
                    <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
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
                          'flex w-full items-center justify-between gap-2 rounded-[var(--radius-sm)] px-2.5 py-1.5 text-left text-xs transition-colors',
                          isSelected
                            ? 'bg-[var(--color-primary-subtle)] text-[var(--color-primary)] font-medium'
                            : isHighlighted
                              ? 'bg-[var(--color-surface-elevated)] text-[var(--color-text)]'
                              : 'text-[var(--color-text)] hover:bg-[var(--color-surface-elevated)]',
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
                              <span className="block truncate text-[10px] text-[var(--color-text-muted)]">
                                {opt.subtitle}
                              </span>
                            )}
                          </span>
                        </span>
                        <span className="flex shrink-0 items-center gap-1.5">
                          {opt.rightLabel && (
                            <span className="font-mono text-[11px] tabular-nums text-[var(--color-text-muted)]">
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
        </div>
      )}

      {error && (
        <p className="mt-1 text-xs text-[var(--color-danger)]">{error}</p>
      )}
    </div>
  )
}
