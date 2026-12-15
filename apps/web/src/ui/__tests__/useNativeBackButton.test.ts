import { describe, expect, it, vi } from 'vitest'
import { handleNativeBackPress, isRootTabPath } from '../useNativeBackButton'

describe('useNativeBackButton', () => {
  it('closes top overlay first via history back when modals or drawers are open', () => {
    const closeTopOverlayViaHistory = vi.fn()
    const navigateBack = vi.fn()
    const minimizeApp = vi.fn()

    handleNativeBackPress({
      pathname: '/transactions/new',
      canGoBack: true,
      hasOverlays: () => true,
      closeTopOverlayViaHistory,
      navigateBack,
      minimizeApp,
    })

    expect(closeTopOverlayViaHistory).toHaveBeenCalledTimes(1)
    expect(navigateBack).not.toHaveBeenCalled()
    expect(minimizeApp).not.toHaveBeenCalled()
  })

  it('navigates back on non-root routes when no overlays are open and canGoBack is true', () => {
    const closeTopOverlayViaHistory = vi.fn()
    const navigateBack = vi.fn()
    const minimizeApp = vi.fn()

    handleNativeBackPress({
      pathname: '/transactions/new',
      canGoBack: true,
      hasOverlays: () => false,
      closeTopOverlayViaHistory,
      navigateBack,
      minimizeApp,
    })

    expect(navigateBack).toHaveBeenCalledTimes(1)
    expect(closeTopOverlayViaHistory).not.toHaveBeenCalled()
    expect(minimizeApp).not.toHaveBeenCalled()
  })

  it('minimizes app on root tabs when no modals are open', () => {
    for (const rootPath of ['/', '/transactions', '/home', '/reports/summary', '/budgets', '/accounts']) {
      expect(isRootTabPath(rootPath)).toBe(true)

      const minimizeApp = vi.fn()
      const navigateBack = vi.fn()

      handleNativeBackPress({
        pathname: rootPath,
        canGoBack: true,
        hasOverlays: () => false,
        closeTopOverlayViaHistory: vi.fn(),
        navigateBack,
        minimizeApp,
      })

      expect(minimizeApp).toHaveBeenCalledTimes(1)
      expect(navigateBack).not.toHaveBeenCalled()
    }
  })
})
