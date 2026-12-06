/**
 * Guards global single-key keyboard shortcuts (e.g. N / A for Quick Add)
 * so they never trigger while typing inside form controls or rich-text editors.
 */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false
  const el = target as HTMLElement
  const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : ''
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true
  }
  if (el.isContentEditable) {
    return true
  }
  if (typeof el.getAttribute === 'function') {
    const ce = el.getAttribute('contenteditable')
    if (ce === '' || ce === 'true' || ce === 'plaintext-only') {
      return true
    }
  }
  if (typeof el.closest === 'function') {
    if (el.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]')) {
      return true
    }
  }
  return false
}

export function shouldTriggerQuickAddShortcut(
  e: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'target'>,
): boolean {
  if (e.metaKey || e.ctrlKey || e.altKey) return false
  const k = e.key.toLowerCase()
  if (k !== 'n' && k !== 'a') return false
  return !isEditableTarget(e.target)
}
