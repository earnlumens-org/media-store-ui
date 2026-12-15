import { vi } from 'vitest'

/** The part of an <audio> element the helper touches. */
export function fakeMediaElement (state: { currentTime?: number, paused?: boolean, ended?: boolean } = {}) {
  const listeners = new Map<string, Set<() => void>>()
  const element = {
    currentTime: state.currentTime ?? 0,
    paused: state.paused ?? true,
    ended: state.ended ?? false,
    play: vi.fn(async () => {
      element.paused = false
    }),
    addEventListener: vi.fn((type: string, cb: () => void) => {
      if (!listeners.has(type)) {
        listeners.set(type, new Set())
      }
      listeners.get(type)!.add(cb)
    }),
    removeEventListener: vi.fn((type: string, cb: () => void) => {
      listeners.get(type)?.delete(cb)
    }),
    /** What the browser does when the bound src changes. */
    reset () {
      element.currentTime = 0
      element.paused = true
    },
    fire (type: string) {
      for (const cb of listeners.get(type) ?? []) {
        cb()
      }
    },
    listenerCount: () => [...listeners.values()].reduce((n, set) => n + set.size, 0),
  }
  return element
}
