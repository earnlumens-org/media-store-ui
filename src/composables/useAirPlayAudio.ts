import { onScopeDispose, ref, toValue, watch, type MaybeRefOrGetter, type Ref } from 'vue'

interface WebKitAudioElement extends HTMLAudioElement {
  webkitCurrentPlaybackTargetIsWireless?: boolean
  webkitShowPlaybackTargetPicker?: () => void
}

interface WebKitAvailabilityEvent extends Event {
  availability?: 'available' | 'not-available' | string
}

export interface UseAirPlayAudioOptions {
  enabled?: MaybeRefOrGetter<boolean>
}

/**
 * Tracks Apple AirPlay target availability and active wireless state on an
 * `<audio>` element (iOS / iPadOS / macOS Safari), with fallback to the W3C
 * `RemotePlayback` API when WebKit's vendor events are absent.
 */
export function useAirPlayAudio (
  audioRef: Ref<HTMLAudioElement | null | undefined>,
  options: UseAirPlayAudioOptions = {},
) {
  const isAirPlayAvailable = ref(false)
  const isAirPlayActive = ref(false)

  let cleanupCurrentElement: (() => void) | null = null

  function detach () {
    if (cleanupCurrentElement) {
      cleanupCurrentElement()
      cleanupCurrentElement = null
    }
  }

  function attach (el: HTMLAudioElement | null | undefined) {
    detach()
    isAirPlayAvailable.value = false
    isAirPlayActive.value = false

    const enabled = options.enabled === undefined ? true : toValue(options.enabled)
    if (!el || !enabled) {
      return
    }

    const audio = el as WebKitAudioElement
    isAirPlayActive.value = Boolean(audio.webkitCurrentPlaybackTargetIsWireless)
      || audio.remote?.state === 'connected'

    const onAvailabilityChanged = (evt: Event) => {
      const avail = (evt as WebKitAvailabilityEvent).availability
      isAirPlayAvailable.value = avail === 'available'
    }

    const onWirelessChanged = () => {
      isAirPlayActive.value = Boolean(audio.webkitCurrentPlaybackTargetIsWireless)
    }

    const hasWebkitEvents = typeof audio.webkitShowPlaybackTargetPicker === 'function'
      || 'webkitCurrentPlaybackTargetIsWireless' in audio

    audio.addEventListener('webkitplaybacktargetavailabilitychanged', onAvailabilityChanged)
    audio.addEventListener('webkitcurrentplaybacktargetiswirelesschanged', onWirelessChanged)

    let watchId: number | null = null
    const onRemoteState = () => {
      const state = audio.remote?.state
      isAirPlayActive.value = state === 'connected' || state === 'connecting'
    }

    if (!hasWebkitEvents && audio.remote) {
      audio.remote.addEventListener?.('connect', onRemoteState)
      audio.remote.addEventListener?.('connecting', onRemoteState)
      audio.remote.addEventListener?.('disconnect', onRemoteState)
      if (typeof audio.remote.watchAvailability === 'function') {
        audio.remote.watchAvailability((available: boolean) => {
          isAirPlayAvailable.value = available
        }).then((id: number) => {
          watchId = id
        }).catch(() => {
          // Browser disables availability monitoring or no receivers available
        })
      }
    }

    cleanupCurrentElement = () => {
      audio.removeEventListener('webkitplaybacktargetavailabilitychanged', onAvailabilityChanged)
      audio.removeEventListener('webkitcurrentplaybacktargetiswirelesschanged', onWirelessChanged)
      if (audio.remote) {
        audio.remote.removeEventListener?.('connect', onRemoteState)
        audio.remote.removeEventListener?.('connecting', onRemoteState)
        audio.remote.removeEventListener?.('disconnect', onRemoteState)
        if (watchId !== null && typeof audio.remote.cancelWatchAvailability === 'function') {
          audio.remote.cancelWatchAvailability(watchId).catch(() => {})
        }
      }
    }
  }

  watch(
    [audioRef, () => (options.enabled === undefined ? true : toValue(options.enabled))],
    ([el]) => {
      attach(el)
    },
    { immediate: true },
  )

  async function openAirPlayPicker (): Promise<void> {
    const audio = audioRef.value as WebKitAudioElement | null | undefined
    if (!audio) return
    if (typeof audio.webkitShowPlaybackTargetPicker === 'function') {
      audio.webkitShowPlaybackTargetPicker()
      return
    }
    if (audio.remote && typeof audio.remote.prompt === 'function') {
      await audio.remote.prompt()
    }
  }

  onScopeDispose(() => {
    detach()
  })

  return {
    isAirPlayAvailable,
    isAirPlayActive,
    openAirPlayPicker,
  }
}
