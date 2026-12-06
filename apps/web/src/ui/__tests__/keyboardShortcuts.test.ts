import { describe, it, expect } from 'vitest'
import { isEditableTarget, shouldTriggerQuickAddShortcut } from '../keyboardShortcuts'

describe('keyboardShortcuts guard', () => {
  it('blocks shortcuts when focus is inside input, textarea, select, or contenteditable', () => {
    const input = document.createElement('input')
    const textarea = document.createElement('textarea')
    const select = document.createElement('select')
    const ce = document.createElement('div')
    ce.setAttribute('contenteditable', 'true')
    const ceChild = document.createElement('span')
    ce.appendChild(ceChild)
    document.body.appendChild(ce)

    expect(isEditableTarget(input)).toBe(true)
    expect(isEditableTarget(textarea)).toBe(true)
    expect(isEditableTarget(select)).toBe(true)
    expect(isEditableTarget(ce)).toBe(true)
    expect(isEditableTarget(ceChild)).toBe(true)

    for (const target of [input, textarea, select, ce, ceChild]) {
      expect(
        shouldTriggerQuickAddShortcut({ key: 'n', metaKey: false, ctrlKey: false, altKey: false, target }),
      ).toBe(false)
      expect(
        shouldTriggerQuickAddShortcut({ key: 'A', metaKey: false, ctrlKey: false, altKey: false, target }),
      ).toBe(false)
    }

    document.body.removeChild(ce)
  })

  it('allows N / A without modifier keys outside editable controls', () => {
    const btn = document.createElement('button')
    expect(
      shouldTriggerQuickAddShortcut({ key: 'n', metaKey: false, ctrlKey: false, altKey: false, target: btn }),
    ).toBe(true)
    expect(
      shouldTriggerQuickAddShortcut({ key: 'A', metaKey: false, ctrlKey: false, altKey: false, target: document.body }),
    ).toBe(true)
    expect(
      shouldTriggerQuickAddShortcut({ key: 'n', metaKey: true, ctrlKey: false, altKey: false, target: btn }),
    ).toBe(false)
    expect(
      shouldTriggerQuickAddShortcut({ key: 'k', metaKey: false, ctrlKey: false, altKey: false, target: btn }),
    ).toBe(false)
  })
})
