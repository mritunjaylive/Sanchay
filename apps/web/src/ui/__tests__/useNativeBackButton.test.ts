import { describe, expect, it, vi } from 'vitest'
import {
  handleNativeBackPress,
  isRootTabPath,
  isStartScreenPath,
} from '../useNativeBackButton'

function makeDeps(overrides: Partial<Parameters<typeof handleNativeBackPress>[0]> = {}) {
  return {
    pathname: '/',
    startScreen: 'daily' as const,
    canGoBack: true,
    lastExitPressAt: 0,
    now: 10_000,
    hasOverlays: () => false,
    closeTopOverlayViaHistory: vi.fn(),
    navigateBack: vi.fn(),
    navigateToStart: vi.fn(),
    showExitToast: vi.fn(),
    exitApp: vi.fn(),
    ...overrides,
  }
}

describe('useNativeBackButton', () => {
  it('closes top overlay first via history back when modals or drawers are open', () => {
    const deps = makeDeps({
      pathname: '/transactions/new',
      lastExitPressAt: 9500,
      hasOverlays: () => true,
    })

    const nextArm = handleNativeBackPress(deps)

    expect(deps.closeTopOverlayViaHistory).toHaveBeenCalledTimes(1)
    expect(deps.navigateBack).not.toHaveBeenCalled()
    expect(deps.navigateToStart).not.toHaveBeenCalled()
    expect(deps.exitApp).not.toHaveBeenCalled()
    expect(nextArm).toBe(9500)
  })

  it('navigates back on non-root routes when no overlays are open and canGoBack is true', () => {
    const deps = makeDeps({
      pathname: '/transactions/new',
      canGoBack: true,
    })

    handleNativeBackPress(deps)

    expect(deps.navigateBack).toHaveBeenCalledTimes(1)
    expect(deps.navigateToStart).not.toHaveBeenCalled()
    expect(deps.exitApp).not.toHaveBeenCalled()
  })

  it('falls back to start screen on cold-launched non-root routes when canGoBack is false', () => {
    const deps = makeDeps({
      pathname: '/transactions/new',
      canGoBack: false,
    })

    handleNativeBackPress(deps)

    expect(deps.navigateToStart).toHaveBeenCalledTimes(1)
    expect(deps.navigateBack).not.toHaveBeenCalled()
    expect(deps.exitApp).not.toHaveBeenCalled()
  })

  it('navigates back to start screen from non-start root tabs instead of exiting', () => {
    for (const rootPath of ['/reports/summary', '/budgets', '/accounts', '/home']) {
      expect(isRootTabPath(rootPath)).toBe(true)
      expect(isStartScreenPath(rootPath, 'daily')).toBe(false)

      const deps = makeDeps({ pathname: rootPath, startScreen: 'daily' })
      handleNativeBackPress(deps)

      expect(deps.navigateToStart).toHaveBeenCalledTimes(1)
      expect(deps.showExitToast).not.toHaveBeenCalled()
      expect(deps.exitApp).not.toHaveBeenCalled()
    }
  })

  it('arms exit toast on first start-screen Back and exits app on second press within 2 seconds', () => {
    const firstDeps = makeDeps({
      pathname: '/',
      startScreen: 'daily',
      lastExitPressAt: 0,
      now: 10_000,
    })

    const armedAt = handleNativeBackPress(firstDeps)
    expect(armedAt).toBe(10_000)
    expect(firstDeps.showExitToast).toHaveBeenCalledTimes(1)
    expect(firstDeps.exitApp).not.toHaveBeenCalled()

    // Second press 1.5s later -> exits app
    const secondDeps = makeDeps({
      pathname: '/',
      startScreen: 'daily',
      lastExitPressAt: armedAt,
      now: 11_500,
    })
    const resetArm = handleNativeBackPress(secondDeps)
    expect(resetArm).toBe(0)
    expect(secondDeps.exitApp).toHaveBeenCalledTimes(1)
    expect(secondDeps.showExitToast).not.toHaveBeenCalled()
  })

  it('re-arms exit toast instead of exiting if second start-screen Back arrives after > 2 seconds', () => {
    const deps = makeDeps({
      pathname: '/home',
      startScreen: 'home',
      lastExitPressAt: 10_000,
      now: 12_500,
    })

    const nextArm = handleNativeBackPress(deps)
    expect(nextArm).toBe(12_500)
    expect(deps.showExitToast).toHaveBeenCalledTimes(1)
    expect(deps.exitApp).not.toHaveBeenCalled()
  })
})
