import { onScopeDispose, toValue, watchEffect, type MaybeRefOrGetter } from 'vue'

export interface MediaSessionMetadataInput {
  title: string
  artist?: string
  album?: string
  thumbnailUrl?: string
  thumbnailSrcset?: string
}

export interface UseMediaSessionOptions {
  metadata: MaybeRefOrGetter<MediaSessionMetadataInput | null | undefined>
  onPlay?: () => void
  onPause?: () => void
  onSeekBackward?: (seekOffsetSec: number) => void
  onSeekForward?: (seekOffsetSec: number) => void
  onSeekTo?: (seekTimeSec: number) => void
  onPreviousTrack?: () => void
  onNextTrack?: () => void
}

const REGISTERED_ACTIONS: MediaSessionAction[] = [
  'play',
  'pause',
  'seekbackward',
  'seekforward',
  'seekto',
  'previoustrack',
  'nexttrack',
]

function buildArtworkList (meta: MediaSessionMetadataInput): MediaImage[] {
  const artwork: MediaImage[] = []

  if (meta.thumbnailSrcset) {
    const parts = meta.thumbnailSrcset.split(',')
    for (const raw of parts) {
      const tokens = raw.trim().split(/\s+/)
      const url = tokens[0]
      const widthMatch = tokens[1]?.match(/^(\d+)w$/)
      if (url && widthMatch) {
        const w = widthMatch[1]
        artwork.push({
          src: url,
          sizes: `${w}x${w}`,
          type: url.endsWith('.webp') ? 'image/webp' : undefined,
        })
      }
    }
  }

  if (meta.thumbnailUrl) {
    artwork.push({
      src: meta.thumbnailUrl,
      sizes: '512x512',
    })
  }

  return artwork
}

function safeSetActionHandler (
  session: MediaSession,
  action: MediaSessionAction,
  handler: MediaSessionActionHandler | null,
) {
  try {
    session.setActionHandler(action, handler)
  } catch {
    // Some browsers throw TypeError for unsupported MediaSession actions
  }
}

/**
 * Integrates Lock Screen / Control Center / Notification Shade metadata and
 * transport controls via the standard W3C Media Session API.
 */
export function useMediaSession (options: UseMediaSessionOptions) {
  const isSupported = typeof navigator !== 'undefined'
    && 'mediaSession' in navigator
    && typeof MediaMetadata !== 'undefined'

  if (!isSupported) {
    return { isSupported: false }
  }

  const session = navigator.mediaSession

  watchEffect(() => {
    const meta = toValue(options.metadata)
    if (!meta || !meta.title) {
      return
    }
    try {
      session.metadata = new MediaMetadata({
        title: meta.title,
        artist: meta.artist || '',
        album: meta.album || 'EarnLumens',
        artwork: buildArtworkList(meta),
      })
    } catch {
      // Ignore invalid URL edge cases
    }
  })

  if (options.onPlay) {
    safeSetActionHandler(session, 'play', () => options.onPlay?.())
  }
  if (options.onPause) {
    safeSetActionHandler(session, 'pause', () => options.onPause?.())
  }
  if (options.onSeekBackward) {
    safeSetActionHandler(session, 'seekbackward', details => {
      options.onSeekBackward?.(details.seekOffset ?? 15)
    })
  }
  if (options.onSeekForward) {
    safeSetActionHandler(session, 'seekforward', details => {
      options.onSeekForward?.(details.seekOffset ?? 15)
    })
  }
  if (options.onSeekTo) {
    safeSetActionHandler(session, 'seekto', details => {
      if (typeof details.seekTime === 'number' && Number.isFinite(details.seekTime)) {
        options.onSeekTo?.(details.seekTime)
      }
    })
  }
  if (options.onPreviousTrack) {
    safeSetActionHandler(session, 'previoustrack', () => options.onPreviousTrack?.())
  }
  if (options.onNextTrack) {
    safeSetActionHandler(session, 'nexttrack', () => options.onNextTrack?.())
  }

  onScopeDispose(() => {
    for (const action of REGISTERED_ACTIONS) {
      safeSetActionHandler(session, action, null)
    }
    try {
      session.metadata = null
    } catch {
      // Ignore cleanup errors
    }
  })

  return { isSupported: true }
}
