import { computed, ref } from 'vue'

import { getCastAppId } from '@/config/env'

import { getRemotePlaybackMode } from './useRemotePlaybackCapability'
import { isStreamTokenDenial, type StreamSession, type StreamUrls, useStreamToken } from './useStreamToken'

const CAST_SENDER_SDK_URL = 'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1'

/* ── Minimal Google Cast CAF Web Sender ambient types ───────────────── */

interface CastImageInstance {
  url: string
}

interface CastMovieMetadata {
  metadataType?: number
  title?: string
  subtitle?: string
  images?: CastImageInstance[]
}

interface CastMusicTrackMetadata {
  metadataType?: number
  title?: string
  artist?: string
  albumName?: string
  images?: CastImageInstance[]
}

interface CastMediaInfoInstance {
  contentId: string
  contentType: string
  streamType?: string
  hlsSegmentFormat?: string
  hlsVideoSegmentFormat?: string
  metadata?: CastMovieMetadata | CastMusicTrackMetadata
  customData?: Record<string, unknown>
}

interface CastLoadRequestInstance {
  mediaInfo: CastMediaInfoInstance
  autoplay: boolean
  currentTime: number
}

interface CastMediaSessionInfo {
  idleReason?: string | null
  media?: {
    customData?: { entryId?: string }
  }
}

interface CastSessionInstance {
  getCastDevice: () => { friendlyName?: string } | null
  getMediaSession: () => CastMediaSessionInfo | null
  loadMedia: (request: CastLoadRequestInstance) => Promise<unknown>
}

interface CastContextInstance {
  setOptions: (options: { receiverApplicationId: string, autoJoinPolicy: string }) => void
  getCastState: () => string
  getCurrentSession: () => CastSessionInstance | null
  requestSession: () => Promise<void>
  endCurrentSession: (stopCasting: boolean) => void
  addEventListener: (type: string, handler: (event: Record<string, unknown>) => void) => void
}

interface RemotePlayerInstance {
  isConnected: boolean
  isMediaLoaded: boolean
  isPaused: boolean
  isMuted: boolean
  currentTime: number
  duration: number
  volumeLevel: number
  playerState: string | null
}

interface RemotePlayerControllerInstance {
  playOrPause: () => void
  seek: () => void
  setVolumeLevel: () => void
  muteOrUnmute: () => void
  addEventListener: (type: string, handler: () => void) => void
}

interface ChromeCastNamespace {
  AutoJoinPolicy: { ORIGIN_SCOPED: string }
  Image: new (url: string) => CastImageInstance
  media: {
    MediaInfo: new (contentId: string, contentType: string) => CastMediaInfoInstance
    LoadRequest: new (mediaInfo: CastMediaInfoInstance) => CastLoadRequestInstance
    MovieMediaMetadata: new () => CastMovieMetadata
    MusicTrackMediaMetadata: new () => CastMusicTrackMetadata
    StreamType: { BUFFERED: string }
    HlsSegmentFormat: { TS: string }
    HlsVideoSegmentFormat: { MPEG2_TS: string }
    PlayerState?: { IDLE: string, PLAYING: string, PAUSED: string, BUFFERING: string }
    IdleReason?: { FINISHED: string, CANCELLED: string, INTERRUPTED: string, ERROR: string }
  }
}

interface CastFrameworkNamespace {
  CastContext: { getInstance: () => CastContextInstance }
  CastContextEventType: {
    CAST_STATE_CHANGED: string
    SESSION_STATE_CHANGED: string
  }
  CastState: {
    NO_DEVICES_AVAILABLE: string
    NOT_CONNECTED: string
    CONNECTING: string
    CONNECTED: string
  }
  SessionState: {
    SESSION_STARTED: string
    SESSION_RESUMED: string
    SESSION_ENDED: string
  }
  RemotePlayer: new () => RemotePlayerInstance
  RemotePlayerController: new (player: RemotePlayerInstance) => RemotePlayerControllerInstance
  RemotePlayerEventType: {
    ANY_CHANGE: string
    IS_PAUSED_CHANGED: string
    CURRENT_TIME_CHANGED: string
    DURATION_CHANGED: string
    VOLUME_LEVEL_CHANGED: string
    IS_MUTED_CHANGED: string
    PLAYER_STATE_CHANGED: string
    IS_MEDIA_LOADED_CHANGED: string
  }
}

interface CastGlobalsWindow extends Window {
  __onGCastApiAvailable?: (isAvailable: boolean) => void
  chrome?: { cast?: ChromeCastNamespace }
  cast?: { framework?: CastFrameworkNamespace }
}

export interface CastMediaOptions {
  entryId: string
  title: string
  authorName?: string
  thumbnailUrl?: string
  mediaType: 'video' | 'audio'
  hlsReady?: boolean
  startTime?: number
  onDisconnectResume?: (lastTime: number) => void
  /**
   * Remote playback of this entry ended because its token could not be
   * renewed. The cast session has been closed; `onDisconnectResume` runs too.
   */
  onUnavailable?: () => void
}

/** Thrown by `startOrManageCast` when the API refuses a token for the entry. */
export class RemotePlaybackDeniedError extends Error {
  constructor (cause: unknown) {
    super('Remote playback is not available for this content')
    this.name = 'RemotePlaybackDeniedError'
    this.cause = cause
  }
}

/* ── Singleton reactive state ───────────────────────────────────────── */

const castState = ref<string>('NO_DEVICES_AVAILABLE')
const deviceName = ref<string>('')
const castEntryId = ref<string | null>(null)
const remoteIsPaused = ref<boolean>(true)
const remoteCurrentTime = ref<number>(0)
const remoteDuration = ref<number>(0)
const remoteVolume = ref<number>(1)
const remoteIsMuted = ref<boolean>(false)
const remotePlayerState = ref<string | null>(null)
const remoteIdleReason = ref<string | null>(null)
/** Monotonic counter incremented whenever an active cast track finishes naturally. */
const remoteFinishedSeq = ref<number>(0)

let sdkInitPromise: Promise<boolean> | null = null
let frameworkConfigured = false
let castContextRef: CastContextInstance | null = null
let remotePlayerRef: RemotePlayerInstance | null = null
let remoteControllerRef: RemotePlayerControllerInstance | null = null
let lastKnownRemoteTime = 0
let disconnectCallback: ((lastTime: number) => void) | undefined
let wasMediaActiveOnCurrentEntry = false
/** Keeps the token of the entry on the receiver valid, and reloads it when it changes. */
let streamSession: StreamSession | null = null
let reloadOnReceiver: ((urls: StreamUrls) => Promise<void>) | null = null
let recoveringFromRemoteError = false
/** True while startOrManageCast is loading: it handles its own load failures. */
let startingCast = false

function endStreamSession () {
  streamSession?.stop()
  streamSession = null
  reloadOnReceiver = null
  recoveringFromRemoteError = false
}

/**
 * The receiver stopped with an error while playing. A rejected token is the
 * one cause the sender can fix: ask for a new one and load it again, once.
 */
async function recoverFromRemoteError () {
  const session = streamSession
  const reload = reloadOnReceiver
  // A load in progress reports its failure to startOrManageCast, which
  // retries it: the same failure must not be handled twice.
  if (!session || !reload || recoveringFromRemoteError || startingCast) {
    return
  }
  recoveringFromRemoteError = true
  try {
    const urls = await session.renewAfterRejection()
    if (urls && streamSession === session) {
      await reload(urls)
    }
  } catch (error) {
    console.warn('[useChromecast] Could not reload after a receiver error:', error)
  } finally {
    recoveringFromRemoteError = false
  }
}

function getCastWindow (): CastGlobalsWindow | null {
  return typeof window === 'undefined' ? null : (window as CastGlobalsWindow)
}

function syncFromRemotePlayer () {
  if (!remotePlayerRef) return

  remoteIsPaused.value = Boolean(remotePlayerRef.isPaused)
  remoteIsMuted.value = Boolean(remotePlayerRef.isMuted)
  if (typeof remotePlayerRef.volumeLevel === 'number' && Number.isFinite(remotePlayerRef.volumeLevel)) {
    remoteVolume.value = remotePlayerRef.volumeLevel
  }
  if (typeof remotePlayerRef.duration === 'number' && remotePlayerRef.duration > 0) {
    remoteDuration.value = remotePlayerRef.duration
  }
  if (typeof remotePlayerRef.currentTime === 'number' && remotePlayerRef.currentTime >= 0) {
    remoteCurrentTime.value = remotePlayerRef.currentTime
    if (remotePlayerRef.currentTime > 0) {
      lastKnownRemoteTime = remotePlayerRef.currentTime
    }
  }

  const prevState = remotePlayerState.value
  const nextState = remotePlayerRef.playerState ?? null
  remotePlayerState.value = nextState

  if (nextState === 'PLAYING' || nextState === 'PAUSED' || nextState === 'BUFFERING') {
    wasMediaActiveOnCurrentEntry = true
  }
  if (nextState === 'PLAYING' && prevState !== 'PLAYING') {
    streamSession?.reportPlaying()
  }

  const session = castContextRef?.getCurrentSession()
  const mediaSession = session?.getMediaSession()
  const idleReason = mediaSession?.idleReason ?? null
  remoteIdleReason.value = idleReason

  // Recover entryId if session was resumed via ORIGIN_SCOPED
  const customEntryId = mediaSession?.media?.customData?.entryId
  if (customEntryId && !castEntryId.value) {
    castEntryId.value = customEntryId
  }

  if (
    wasMediaActiveOnCurrentEntry
    && prevState !== 'IDLE'
    && nextState === 'IDLE'
    && idleReason === 'FINISHED'
  ) {
    wasMediaActiveOnCurrentEntry = false
    remoteFinishedSeq.value += 1
  }

  if (prevState !== 'IDLE' && nextState === 'IDLE' && idleReason === 'ERROR') {
    void recoverFromRemoteError()
  }
}

function syncSessionDevice () {
  const session = castContextRef?.getCurrentSession()
  deviceName.value = session?.getCastDevice()?.friendlyName || (session ? 'Chromecast' : '')
}

function handleSessionEnded () {
  const resumeFn = disconnectCallback
  const resumeAt = lastKnownRemoteTime

  endStreamSession()

  disconnectCallback = undefined
  wasMediaActiveOnCurrentEntry = false
  castEntryId.value = null
  deviceName.value = ''
  remotePlayerState.value = null
  remoteIdleReason.value = null
  remoteIsPaused.value = true
  remoteCurrentTime.value = 0
  remoteDuration.value = 0
  lastKnownRemoteTime = 0

  if (resumeFn) {
    try {
      resumeFn(resumeAt)
    } catch (err) {
      console.warn('[useChromecast] Resume callback error:', err)
    }
  }
}

function bindCastFramework (): boolean {
  if (frameworkConfigured) return true

  const w = getCastWindow()
  const caf = w?.cast?.framework
  const chromeCast = w?.chrome?.cast
  if (!caf || !chromeCast) return false

  const context = caf.CastContext.getInstance()
  context.setOptions({
    receiverApplicationId: getCastAppId(),
    autoJoinPolicy: chromeCast.AutoJoinPolicy.ORIGIN_SCOPED,
  })

  castContextRef = context
  castState.value = context.getCastState() || caf.CastState.NO_DEVICES_AVAILABLE
  syncSessionDevice()

  context.addEventListener(caf.CastContextEventType.CAST_STATE_CHANGED, event => {
    const next = (event.castState as string | undefined) || context.getCastState()
    castState.value = next
    syncSessionDevice()
  })

  context.addEventListener(caf.CastContextEventType.SESSION_STATE_CHANGED, event => {
    const sessionState = event.sessionState as string | undefined
    syncSessionDevice()
    if (sessionState === caf.SessionState.SESSION_ENDED) {
      handleSessionEnded()
    } else if (
      sessionState === caf.SessionState.SESSION_STARTED
      || sessionState === caf.SessionState.SESSION_RESUMED
    ) {
      castState.value = caf.CastState.CONNECTED
      syncFromRemotePlayer()
    }
  })

  const player = new caf.RemotePlayer()
  const controller = new caf.RemotePlayerController(player)
  remotePlayerRef = player
  remoteControllerRef = controller

  controller.addEventListener(caf.RemotePlayerEventType.ANY_CHANGE, syncFromRemotePlayer)
  syncFromRemotePlayer()

  frameworkConfigured = true
  return true
}

function ensureCastSdkLoaded (): Promise<boolean> {
  if (getRemotePlaybackMode() !== 'chromecast') {
    return Promise.resolve(false)
  }

  if (frameworkConfigured) {
    return Promise.resolve(true)
  }

  const w = getCastWindow()
  if (!w) {
    return Promise.resolve(false)
  }

  // Already injected (e.g. unit test mock or HMR reload)
  if (w.cast?.framework && w.chrome?.cast) {
    return Promise.resolve(bindCastFramework())
  }

  if (sdkInitPromise) {
    return sdkInitPromise
  }

  sdkInitPromise = new Promise<boolean>(resolve => {
    const prevCallback = w.__onGCastApiAvailable
    w.__onGCastApiAvailable = (isAvailable: boolean) => {
      prevCallback?.(isAvailable)
      if (!isAvailable) {
        resolve(false)
        return
      }
      resolve(bindCastFramework())
    }

    const existingScript = document.querySelector<HTMLScriptElement>(
      `script[src="${CAST_SENDER_SDK_URL}"]`,
    )
    if (!existingScript) {
      const script = document.createElement('script')
      script.src = CAST_SENDER_SDK_URL
      script.async = true
      script.defer = true
      script.addEventListener('error', () => {
        sdkInitPromise = null
        resolve(false)
      })
      document.head.append(script)
    }
  })

  return sdkInitPromise
}

/** Test-only reset of singleton state so Vitest suites stay isolated. */
export function resetChromecastStateForTests () {
  castState.value = 'NO_DEVICES_AVAILABLE'
  deviceName.value = ''
  castEntryId.value = null
  remoteIsPaused.value = true
  remoteCurrentTime.value = 0
  remoteDuration.value = 0
  remoteVolume.value = 1
  remoteIsMuted.value = false
  remotePlayerState.value = null
  remoteIdleReason.value = null
  remoteFinishedSeq.value = 0
  sdkInitPromise = null
  frameworkConfigured = false
  castContextRef = null
  remotePlayerRef = null
  remoteControllerRef = null
  lastKnownRemoteTime = 0
  disconnectCallback = undefined
  wasMediaActiveOnCurrentEntry = false
  startingCast = false
  endStreamSession()
}

export function useChromecast () {
  const { createStreamSession } = useStreamToken()

  if (getRemotePlaybackMode() === 'chromecast') {
    void ensureCastSdkLoaded()
  }

  const isCastAvailable = computed(() => castState.value !== 'NO_DEVICES_AVAILABLE')
  const isCasting = computed(() => castState.value === 'CONNECTED')
  const isConnecting = computed(() => castState.value === 'CONNECTING')

  async function startOrManageCast (options: CastMediaOptions): Promise<boolean> {
    const ready = await ensureCastSdkLoaded()
    const w = getCastWindow()
    const chromeCast = w?.chrome?.cast
    if (!ready || !castContextRef || !chromeCast) {
      return false
    }

    let session = castContextRef.getCurrentSession()
    if (!session) {
      try {
        await castContextRef.requestSession()
      } catch {
        // User dismissed the native Cast device picker
        return false
      }
      session = castContextRef.getCurrentSession()
      if (!session) {
        return false
      }
    }

    castState.value = 'CONNECTED'
    syncSessionDevice()

    /** Builds the load request for a set of signed URLs and sends it to the receiver. */
    async function loadOnReceiver (stream: StreamUrls, startTime: number, autoplay: boolean) {
      const target = castContextRef?.getCurrentSession()
      if (!target) {
        throw new Error('No cast session')
      }

      const useHls = options.mediaType === 'video' && Boolean(options.hlsReady || stream.hlsReady)

      const streamUrl = useHls ? stream.hlsUrl : stream.mediaUrl
      const mimeType = useHls
        ? 'application/x-mpegurl'
        : (stream.contentType || (options.mediaType === 'audio' ? 'audio/mpeg' : 'video/mp4'))

      const mediaInfo = new chromeCast!.media.MediaInfo(streamUrl, mimeType)
      mediaInfo.streamType = chromeCast!.media.StreamType.BUFFERED
      mediaInfo.customData = { entryId: options.entryId }

      if (useHls) {
        mediaInfo.hlsSegmentFormat = chromeCast!.media.HlsSegmentFormat.TS
        mediaInfo.hlsVideoSegmentFormat = chromeCast!.media.HlsVideoSegmentFormat.MPEG2_TS
      }

      const images = options.thumbnailUrl
        ? [new chromeCast!.Image(options.thumbnailUrl)]
        : []

      if (options.mediaType === 'audio') {
        const meta = new chromeCast!.media.MusicTrackMediaMetadata()
        meta.title = options.title
        meta.artist = options.authorName || ''
        meta.images = images
        mediaInfo.metadata = meta
      } else {
        const meta = new chromeCast!.media.MovieMediaMetadata()
        meta.title = options.title
        meta.subtitle = options.authorName || ''
        meta.images = images
        mediaInfo.metadata = meta
      }

      const loadRequest = new chromeCast!.media.LoadRequest(mediaInfo)
      loadRequest.autoplay = autoplay
      loadRequest.currentTime = Math.max(0, startTime)

      await target.loadMedia(loadRequest)
      return loadRequest.currentTime
    }

    endStreamSession()
    const tokenSession = createStreamSession({
      entryId: options.entryId,
      // Renewed ahead of expiry: move the receiver to the new URL where it is.
      onRenewed: async urls => {
        if (streamSession !== tokenSession) {
          return
        }
        try {
          await loadOnReceiver(urls, lastKnownRemoteTime, !remoteIsPaused.value)
        } catch (error) {
          console.warn('[useChromecast] Could not move the receiver to the renewed token:', error)
        }
      },
      onUnavailable: () => {
        if (streamSession !== tokenSession) {
          return
        }
        endStreamSession()
        try {
          options.onUnavailable?.()
        } finally {
          castContextRef?.endCurrentSession(true)
        }
      },
    })
    streamSession = tokenSession
    reloadOnReceiver = async urls => {
      await loadOnReceiver(urls, lastKnownRemoteTime, !remoteIsPaused.value)
    }

    let stream: StreamUrls
    try {
      stream = await tokenSession.start()
    } catch (error) {
      if (streamSession === tokenSession) {
        endStreamSession()
      }
      throw isStreamTokenDenial(error) ? new RemotePlaybackDeniedError(error) : error
    }

    const startTime = Math.max(0, options.startTime ?? 0)
    wasMediaActiveOnCurrentEntry = false
    startingCast = true
    try {
      await loadOnReceiver(stream, startTime, true)
    } catch (loadError) {
      // The receiver could not load the URL. Discard the token, ask again and
      // try once more; a second failure is final.
      const renewed = await tokenSession.renewAfterRejection()
      if (!renewed || streamSession !== tokenSession) {
        if (streamSession === tokenSession) {
          endStreamSession()
        }
        throw loadError
      }
      try {
        await loadOnReceiver(renewed, startTime, true)
      } catch (retryError) {
        if (streamSession === tokenSession) {
          endStreamSession()
        }
        throw retryError
      }
    } finally {
      startingCast = false
    }

    castEntryId.value = options.entryId
    disconnectCallback = options.onDisconnectResume
    lastKnownRemoteTime = startTime
    remoteCurrentTime.value = startTime
    remoteIsPaused.value = false
    syncFromRemotePlayer()

    return true
  }

  function togglePlayPause () {
    remoteControllerRef?.playOrPause()
  }

  function seekTo (seconds: number) {
    if (!remotePlayerRef || !remoteControllerRef) return
    const clamped = Math.max(0, seconds)
    remotePlayerRef.currentTime = clamped
    lastKnownRemoteTime = clamped
    remoteCurrentTime.value = clamped
    remoteControllerRef.seek()
  }

  function setVolume (level: number) {
    if (!remotePlayerRef || !remoteControllerRef) return
    const clamped = Math.min(1, Math.max(0, level))
    remotePlayerRef.volumeLevel = clamped
    remoteVolume.value = clamped
    remoteControllerRef.setVolumeLevel()
  }

  function toggleMute () {
    remoteControllerRef?.muteOrUnmute()
  }

  function stopCasting () {
    castContextRef?.endCurrentSession(true)
  }

  return {
    isCastAvailable,
    isCasting,
    isConnecting,
    deviceName,
    castEntryId,
    remoteIsPaused,
    remoteCurrentTime,
    remoteDuration,
    remoteVolume,
    remoteIsMuted,
    remotePlayerState,
    remoteIdleReason,
    remoteFinishedSeq,
    startOrManageCast,
    togglePlayPause,
    seekTo,
    setVolume,
    toggleMute,
    stopCasting,
  }
}
