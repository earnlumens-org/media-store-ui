import { describe, expect, it, vi } from 'vitest'

import { cancelPendingRestore, keepPositionAcrossSourceChange } from '../mediaSource'
import { fakeMediaElement } from './fakeMediaElement'

type Element = Parameters<typeof keepPositionAcrossSourceChange>[0]

describe('keepPositionAcrossSourceChange', () => {
  it('restores the position and resumes playback once the new source has loaded', async () => {
    const el = fakeMediaElement({ currentTime: 754.2, paused: false })
    const change = vi.fn(() => el.reset())

    await keepPositionAcrossSourceChange(el as unknown as Element, change)
    expect(change).toHaveBeenCalledTimes(1)
    expect(el.currentTime).toBe(0)

    el.fire('loadedmetadata')
    expect(el.currentTime).toBe(754.2)
    expect(el.play).toHaveBeenCalledTimes(1)
    expect(el.listenerCount()).toBe(0)
  })

  it('leaves a paused element paused, at its position', async () => {
    const el = fakeMediaElement({ currentTime: 31, paused: true })
    await keepPositionAcrossSourceChange(el as unknown as Element, () => el.reset())
    el.fire('loadedmetadata')
    expect(el.currentTime).toBe(31)
    expect(el.play).not.toHaveBeenCalled()
  })

  it('restores nothing if the new source fails to load', async () => {
    const el = fakeMediaElement({ currentTime: 120, paused: false })
    await keepPositionAcrossSourceChange(el as unknown as Element, () => el.reset())
    el.fire('error')

    // A later, unrelated load (another track) must not inherit the old position
    el.fire('loadedmetadata')
    expect(el.currentTime).toBe(0)
    expect(el.play).not.toHaveBeenCalled()
    expect(el.listenerCount()).toBe(0)
  })

  it('forgets a pending position when asked to, and when the source changes again', async () => {
    const el = fakeMediaElement({ currentTime: 50, paused: false })
    await keepPositionAcrossSourceChange(el as unknown as Element, () => el.reset())
    cancelPendingRestore(el as unknown as Element)
    el.fire('loadedmetadata')
    expect(el.currentTime).toBe(0)

    el.currentTime = 70
    await keepPositionAcrossSourceChange(el as unknown as Element, () => el.reset())
    el.currentTime = 9
    await keepPositionAcrossSourceChange(el as unknown as Element, () => el.reset())
    el.fire('loadedmetadata')
    expect(el.currentTime).toBe(9)
    expect(el.listenerCount()).toBe(0)
  })

  it('just applies the change when there is no element', async () => {
    const change = vi.fn()
    await keepPositionAcrossSourceChange(null, change)
    expect(change).toHaveBeenCalledTimes(1)
  })
})
