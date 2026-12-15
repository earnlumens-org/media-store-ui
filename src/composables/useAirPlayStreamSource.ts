import type { StreamSession, StreamUrls } from './useStreamToken'

import { ref, type Ref } from 'vue'

import { cancelPendingRestore, keepPositionAcrossSourceChange } from '@/lib/mediaSource'
import { showGlobalNotification } from '@/services/globalNotification'

import { useStreamToken } from './useStreamToken'

export interface UseAirPlayStreamSourceOptions {
  /** Picks the URL to play (HLS playlist or direct file) from the signed URLs. */
  pickUrl: (urls: StreamUrls) => string
  /**
   * The element whose position must survive a change of source. Omit it when
   * the player restores the position itself (ShakaVideoPlayer does).
   */
  mediaElement?: Ref<HTMLMediaElement | null | undefined>
  /** True while the content is playing on a remote receiver (AirPlay). */
  isRemoteActive?: () => boolean
}

/**
 * The signed, cookie-free source an Apple device plays so that AirPlay can
 * hand it to a receiver. `streamUrl` is `null` whenever there is none, and
 * the caller then plays the cookie-backed URL: web playback never depends on
 * the token.
 *
 * The token is renewed ahead of its expiry. If the player reports that the
 * source failed, it is requested again and retried once; if that is refused
 * or fails again, the source falls back to the cookie-backed URL, and the
 * viewer is told only if a receiver was in use.
 */
/**
 * Playback counts as progressing once the player has kept reporting time for
 * this long on the current source. A single report is not enough: restoring
 * the position after a change of source produces one on its own.
 */
const PROGRESS_CONFIRMATION_MS = 5000

export function useAirPlayStreamSource (options: UseAirPlayStreamSourceOptions) {
  const { createStreamSession } = useStreamToken()
  const streamUrl = ref<string | null>(null)
  let session: StreamSession | null = null
  let firstProgressAt: number | null = null

  function setSource (url: string | null): Promise<void> {
    firstProgressAt = null
    return keepPositionAcrossSourceChange(options.mediaElement?.value, () => {
      streamUrl.value = url
    })
  }

  function fallBackToWebPlayback (owner: StreamSession) {
    if (session !== owner) {
      return
    }
    owner.stop()
    session = null
    const wasRemote = options.isRemoteActive?.() ?? false
    void setSource(null)
    if (wasRemote) {
      showGlobalNotification('Cast.notAvailable')
    }
  }

  function close () {
    session?.stop()
    session = null
    cancelPendingRestore(options.mediaElement?.value)
    streamUrl.value = null
    firstProgressAt = null
  }

  /**
   * Requests the signed source for an entry. Rejects with the API error when
   * the token is refused, leaving `streamUrl` at `null`.
   */
  async function open (entryId: string): Promise<void> {
    close()
    const opened: StreamSession = createStreamSession({
      entryId,
      onRenewed: async urls => {
        if (session === opened) {
          await setSource(options.pickUrl(urls))
        }
      },
      onUnavailable: () => fallBackToWebPlayback(opened),
    })
    session = opened
    try {
      const urls = await opened.start()
      if (session === opened) {
        firstProgressAt = null
        streamUrl.value = options.pickUrl(urls)
      }
    } catch (error) {
      if (session === opened) {
        close()
      }
      throw error
    }
  }

  /**
   * The player failed while playing the signed source. Returns true when the
   * source was changed (to a fresh token or to the cookie-backed URL), so the
   * caller knows the failure is being handled.
   */
  async function onPlaybackError (): Promise<boolean> {
    const current = session
    if (!current || streamUrl.value === null) {
      return false
    }

    const previous = streamUrl.value
    const urls = await current.renewAfterRejection()
    if (session !== current) {
      return true
    } // fell back while waiting, or closed

    const next = urls ? options.pickUrl(urls) : null
    if (next === null || next === previous) {
      fallBackToWebPlayback(current)
    } else {
      await setSource(next)
    }
    return true
  }

  /** The player reports a time update while playing the current source. */
  function onPlaybackProgress () {
    if (streamUrl.value === null || !session) {
      return
    }
    const now = Date.now()
    if (firstProgressAt === null) {
      firstProgressAt = now
    } else if (now - firstProgressAt >= PROGRESS_CONFIRMATION_MS) {
      session.reportPlaying()
    }
  }

  return { streamUrl, open, close, onPlaybackError, onPlaybackProgress }
}
