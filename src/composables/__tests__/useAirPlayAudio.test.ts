import { effectScope, nextTick, ref } from 'vue'
import { describe, expect, it, vi } from 'vitest'

import { useAirPlayAudio } from '../useAirPlayAudio'

function createMockWebKitAudio () {
  const listeners = new Map<string, Set<EventListener>>()
  const el = {
    webkitCurrentPlaybackTargetIsWireless: false,
    webkitShowPlaybackTargetPicker: vi.fn(),
    addEventListener: vi.fn((type: string, cb: EventListener) => {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type)!.add(cb)
    }),
    removeEventListener: vi.fn((type: string, cb: EventListener) => {
      listeners.get(type)?.delete(cb)
    }),
    emit (type: string, extra: Record<string, unknown> = {}) {
      const evt = Object.assign(new Event(type), extra)
      for (const cb of listeners.get(type) ?? []) {
        cb(evt)
      }
    },
  }
  return { el: el as unknown as HTMLAudioElement & typeof el, listeners }
}

describe('useAirPlayAudio', () => {
  it('tracks WebKit target availability, wireless active state and picker invocation', async () => {
    const { el, listeners } = createMockWebKitAudio()
    const audioRef = ref<HTMLAudioElement | null>(el)

    const scope = effectScope()
    const state = scope.run(() => useAirPlayAudio(audioRef, { enabled: true }))!
    await nextTick()

    expect(state.isAirPlayAvailable.value).toBe(false)
    expect(state.isAirPlayActive.value).toBe(false)

    // Receiver appears on local network
    el.emit('webkitplaybacktargetavailabilitychanged', { availability: 'available' })
    expect(state.isAirPlayAvailable.value).toBe(true)

    // User connects to Apple TV
    el.webkitCurrentPlaybackTargetIsWireless = true
    el.emit('webkitcurrentplaybacktargetiswirelesschanged')
    expect(state.isAirPlayActive.value).toBe(true)

    // Picker opens native WebKit AirPlay sheet
    await state.openAirPlayPicker()
    expect(el.webkitShowPlaybackTargetPicker).toHaveBeenCalledTimes(1)

    // Receiver disconnects & disappears
    el.webkitCurrentPlaybackTargetIsWireless = false
    el.emit('webkitcurrentplaybacktargetiswirelesschanged')
    el.emit('webkitplaybacktargetavailabilitychanged', { availability: 'not-available' })
    expect(state.isAirPlayActive.value).toBe(false)
    expect(state.isAirPlayAvailable.value).toBe(false)

    // Detaching audioRef cleans up listeners
    audioRef.value = null
    await nextTick()
    expect(listeners.get('webkitplaybacktargetavailabilitychanged')?.size ?? 0).toBe(0)
    scope.stop()
  })

  it('does not attach listeners when enabled is false (e.g. non-Apple browser)', async () => {
    const { el } = createMockWebKitAudio()
    const audioRef = ref<HTMLAudioElement | null>(el)

    const scope = effectScope()
    scope.run(() => useAirPlayAudio(audioRef, { enabled: false }))
    await nextTick()

    expect(el.addEventListener).not.toHaveBeenCalled()
    scope.stop()
  })
})
