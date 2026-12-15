import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const createStreamTokenMock = vi.fn()

vi.mock('@/api/api', () => ({
  api: {
    entries: {
      createStreamToken: (...args: unknown[]) => createStreamTokenMock(...args),
    },
  },
}))

import { resetRemotePlaybackModeCache } from '../useRemotePlaybackCapability'
import { useStreamToken } from '../useStreamToken'
import { RemotePlaybackDeniedError, resetChromecastStateForTests, useChromecast } from '../useChromecast'

function installMockCastSdk () {
  const contextListeners = new Map<string, Array<(e: Record<string, unknown>) => void>>()
  const remoteListeners = new Map<string, Array<() => void>>()

  let currentCastState = 'NOT_CONNECTED'
  let currentSession: {
    getCastDevice: () => { friendlyName: string }
    getMediaSession: () => { idleReason: string | null, media?: { customData?: { entryId?: string } } } | null
    loadMedia: ReturnType<typeof vi.fn>
  } | null = null
  let mediaSessionIdleReason: string | null = null
  let lastLoadedRequest: unknown = null

  const remotePlayer = {
    isConnected: false,
    isMediaLoaded: false,
    isPaused: false,
    isMuted: false,
    currentTime: 0,
    duration: 360,
    volumeLevel: 0.8,
    playerState: null as string | null,
  }

  const remoteController = {
    playOrPause: vi.fn(() => {
      remotePlayer.isPaused = !remotePlayer.isPaused
    }),
    seek: vi.fn(),
    setVolumeLevel: vi.fn(),
    muteOrUnmute: vi.fn(() => {
      remotePlayer.isMuted = !remotePlayer.isMuted
    }),
    addEventListener: vi.fn((type: string, cb: () => void) => {
      if (!remoteListeners.has(type)) remoteListeners.set(type, [])
      remoteListeners.get(type)!.push(cb)
    }),
  }

  const setOptionsMock = vi.fn()
  const loadMediaMock = vi.fn(async (req: unknown) => {
    lastLoadedRequest = req
    remotePlayer.isConnected = true
    remotePlayer.isMediaLoaded = true
    remotePlayer.playerState = 'PLAYING'
  })

  const castContext = {
    setOptions: setOptionsMock,
    getCastState: () => currentCastState,
    getCurrentSession: () => currentSession,
    requestSession: vi.fn(async () => {
      currentCastState = 'CONNECTED'
      currentSession = {
        getCastDevice: () => ({ friendlyName: 'Living Room TV' }),
        getMediaSession: () => ({ idleReason: mediaSessionIdleReason }),
        loadMedia: loadMediaMock,
      }
      for (const cb of contextListeners.get('CAST_STATE_CHANGED') ?? []) {
        cb({ castState: 'CONNECTED' })
      }
      for (const cb of contextListeners.get('SESSION_STATE_CHANGED') ?? []) {
        cb({ sessionState: 'SESSION_STARTED' })
      }
    }),
    endCurrentSession: vi.fn(() => {
      currentCastState = 'NOT_CONNECTED'
      currentSession = null
      for (const cb of contextListeners.get('CAST_STATE_CHANGED') ?? []) {
        cb({ castState: 'NOT_CONNECTED' })
      }
      for (const cb of contextListeners.get('SESSION_STATE_CHANGED') ?? []) {
        cb({ sessionState: 'SESSION_ENDED' })
      }
    }),
    addEventListener: vi.fn((type: string, cb: (e: Record<string, unknown>) => void) => {
      if (!contextListeners.has(type)) contextListeners.set(type, [])
      contextListeners.get(type)!.push(cb)
    }),
  }

  class MockImage {
    url: string
    constructor (url: string) { this.url = url }
  }
  class MockMediaInfo {
    contentId: string
    contentType: string
    streamType?: string
    hlsSegmentFormat?: string
    hlsVideoSegmentFormat?: string
    metadata?: unknown
    customData?: Record<string, unknown>
    constructor (contentId: string, contentType: string) {
      this.contentId = contentId
      this.contentType = contentType
    }
  }
  class MockLoadRequest {
    mediaInfo: MockMediaInfo
    autoplay = true
    currentTime = 0
    constructor (mediaInfo: MockMediaInfo) { this.mediaInfo = mediaInfo }
  }
  class MockMovieMetadata {
    title?: string
    subtitle?: string
    images?: MockImage[]
  }
  class MockMusicTrackMetadata {
    title?: string
    artist?: string
    images?: MockImage[]
  }

  vi.stubGlobal('window', {
    isSecureContext: true,
    location: { protocol: 'https:', hostname: 'earnlumens.org', origin: 'https://earnlumens.org' },
    chrome: {
      cast: {
        AutoJoinPolicy: { ORIGIN_SCOPED: 'origin_scoped' },
        Image: MockImage,
        media: {
          MediaInfo: MockMediaInfo,
          LoadRequest: MockLoadRequest,
          MovieMediaMetadata: MockMovieMetadata,
          MusicTrackMediaMetadata: MockMusicTrackMetadata,
          StreamType: { BUFFERED: 'BUFFERED' },
          HlsSegmentFormat: { TS: 'ts' },
          HlsVideoSegmentFormat: { MPEG2_TS: 'mpeg2_ts' },
        },
      },
    },
    cast: {
      framework: {
        CastContext: { getInstance: () => castContext },
        CastContextEventType: {
          CAST_STATE_CHANGED: 'CAST_STATE_CHANGED',
          SESSION_STATE_CHANGED: 'SESSION_STATE_CHANGED',
        },
        CastState: {
          NO_DEVICES_AVAILABLE: 'NO_DEVICES_AVAILABLE',
          NOT_CONNECTED: 'NOT_CONNECTED',
          CONNECTING: 'CONNECTING',
          CONNECTED: 'CONNECTED',
        },
        SessionState: {
          SESSION_STARTED: 'SESSION_STARTED',
          SESSION_RESUMED: 'SESSION_RESUMED',
          SESSION_ENDED: 'SESSION_ENDED',
        },
        RemotePlayer: function () { return remotePlayer },
        RemotePlayerController: function () { return remoteController },
        RemotePlayerEventType: {
          ANY_CHANGE: 'ANY_CHANGE',
          IS_PAUSED_CHANGED: 'IS_PAUSED_CHANGED',
          CURRENT_TIME_CHANGED: 'CURRENT_TIME_CHANGED',
          DURATION_CHANGED: 'DURATION_CHANGED',
          VOLUME_LEVEL_CHANGED: 'VOLUME_LEVEL_CHANGED',
          IS_MUTED_CHANGED: 'IS_MUTED_CHANGED',
          PLAYER_STATE_CHANGED: 'PLAYER_STATE_CHANGED',
          IS_MEDIA_LOADED_CHANGED: 'IS_MEDIA_LOADED_CHANGED',
        },
      },
    },
  })

  vi.stubGlobal('navigator', {
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/128.0.0.0 Safari/537.36',
    vendor: 'Google Inc.',
    maxTouchPoints: 0,
  })
  vi.stubGlobal('location', { protocol: 'https:', hostname: 'earnlumens.org', origin: 'https://earnlumens.org' })

  return {
    setOptionsMock,
    loadMediaMock,
    remotePlayer,
    remoteController,
    castContext,
    getLastRequest: () => lastLoadedRequest as MockLoadRequest,
    triggerRemoteChange: (idleReason: string | null = null) => {
      mediaSessionIdleReason = idleReason
      for (const cb of remoteListeners.get('ANY_CHANGE') ?? []) cb()
    },
  }
}

describe('useChromecast (App ID 8526E540)', () => {
  beforeEach(() => {
    createStreamTokenMock.mockReset()
    useStreamToken().invalidateStreamToken()
    resetChromecastStateForTests()
    resetRemotePlaybackModeCache()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('configures CastContext with App ID 8526E540, loads HLS TS video and resumes local player on disconnect', async () => {
    const sdk = installMockCastSdk()
    createStreamTokenMock.mockResolvedValue({
      token: 'v1.payload.mac',
      hlsReady: true,
      contentType: 'video/mp4',
      expiresAt: Math.floor(Date.now() / 1000) + 14400,
    })

    const cast = useChromecast()
    expect(sdk.setOptionsMock).toHaveBeenCalledWith({
      receiverApplicationId: '8526E540',
      autoJoinPolicy: 'origin_scoped',
    })
    expect(cast.isCastAvailable.value).toBe(true)

    const onResume = vi.fn()
    const started = await cast.startOrManageCast({
      entryId: 'a1b2c3d4e5f60718293a4b5c',
      title: 'Stellar Deep Dive',
      authorName: 'alice',
      thumbnailUrl: 'https://earnlumens.org/cdn/public/thumb.webp',
      mediaType: 'video',
      hlsReady: true,
      startTime: 42,
      onDisconnectResume: onResume,
    })

    expect(started).toBe(true)
    expect(cast.isCasting.value).toBe(true)
    expect(cast.deviceName.value).toBe('Living Room TV')
    expect(cast.castEntryId.value).toBe('a1b2c3d4e5f60718293a4b5c')

    const req = sdk.getLastRequest()
    expect(req.currentTime).toBe(42)
    expect(req.autoplay).toBe(true)
    expect(req.mediaInfo.contentType).toBe('application/x-mpegurl')
    expect(req.mediaInfo.hlsSegmentFormat).toBe('ts')
    expect(req.mediaInfo.hlsVideoSegmentFormat).toBe('mpeg2_ts')
    expect(req.mediaInfo.contentId).toContain('/stream/v1.payload.mac/media/a1b2c3d4e5f60718293a4b5c/hls/master.m3u8')

    // Transport controls update RemotePlayer & controller
    cast.seekTo(125)
    expect(sdk.remoteController.seek).toHaveBeenCalledTimes(1)
    expect(cast.remoteCurrentTime.value).toBe(125)

    cast.setVolume(0.5)
    expect(sdk.remoteController.setVolumeLevel).toHaveBeenCalledTimes(1)
    expect(cast.remoteVolume.value).toBe(0.5)

    // Disconnect invokes onDisconnectResume with last known remote position (125s)
    cast.stopCasting()
    expect(cast.isCasting.value).toBe(false)
    expect(cast.castEntryId.value).toBeNull()
    expect(onResume).toHaveBeenCalledWith(125)
  })

  it('loads audio with MusicTrackMediaMetadata and increments remoteFinishedSeq on IDLE + FINISHED', async () => {
    const sdk = installMockCastSdk()
    createStreamTokenMock.mockResolvedValue({
      token: 'v1.audiopay.mac',
      hlsReady: false,
      contentType: 'audio/mp4',
      expiresAt: Math.floor(Date.now() / 1000) + 14400,
    })

    const cast = useChromecast()
    await cast.startOrManageCast({
      entryId: 'b2c3d4e5f60718293a4b5c6d',
      title: 'Podcast Ep 1',
      authorName: 'bob',
      mediaType: 'audio',
      startTime: 0,
    })

    const req = sdk.getLastRequest()
    expect(req.mediaInfo.contentType).toBe('audio/mp4')
    expect((req.mediaInfo.metadata as { artist?: string }).artist).toBe('bob')

    expect(cast.remoteFinishedSeq.value).toBe(0)
    sdk.remotePlayer.playerState = 'IDLE'
    sdk.triggerRemoteChange('FINISHED')
    expect(cast.remoteFinishedSeq.value).toBe(1)
  })
})

describe('useChromecast: token renewal and retry', () => {
  const ENTRY = 'a1b2c3d4e5f60718293a4b5c'
  const TWO_HOURS = 7200
  const RENEW_AT = TWO_HOURS - 10 * 60
  const nowSec = () => Math.floor(Date.now() / 1000)

  /** The API as it behaves: each call issues a new 2 h token. */
  function issueTokens () {
    let n = 0
    createStreamTokenMock.mockImplementation(async () => ({
      token: `v2.payload${++n}.mac`,
      hlsReady: true,
      contentType: 'video/mp4',
      expiresAt: nowSec() + TWO_HOURS,
    }))
  }

  function apiError (status: number) {
    return Object.assign(new Error(`HTTP ${status}`), { status })
  }

  function castOptions (extra: Record<string, unknown> = {}) {
    return {
      entryId: ENTRY,
      title: 'Long documentary',
      mediaType: 'video' as const,
      hlsReady: true,
      startTime: 12,
      ...extra,
    }
  }

  /** Lets the promise chain started by a receiver event run to its end. */
  const settle = () => vi.advanceTimersByTimeAsync(0)

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(1_800_000_000_000)
    createStreamTokenMock.mockReset()
    useStreamToken().invalidateStreamToken()
    resetChromecastStateForTests()
    resetRemotePlaybackModeCache()
  })

  afterEach(() => {
    resetChromecastStateForTests()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('renews the token during playback and moves the receiver to it at the current position', async () => {
    const sdk = installMockCastSdk()
    issueTokens()
    const cast = useChromecast()
    await cast.startOrManageCast(castOptions())
    expect(sdk.getLastRequest().mediaInfo.contentId).toContain('/stream/v2.payload1.mac/')

    // 1 h 50 min later the receiver is at 6590 s, playing
    sdk.remotePlayer.currentTime = 6590
    sdk.remotePlayer.playerState = 'PLAYING'
    sdk.triggerRemoteChange()
    await vi.advanceTimersByTimeAsync(RENEW_AT * 1000)

    expect(createStreamTokenMock).toHaveBeenCalledTimes(2)
    expect(sdk.loadMediaMock).toHaveBeenCalledTimes(2)
    const reload = sdk.getLastRequest()
    expect(reload.mediaInfo.contentId).toContain(`/stream/v2.payload2.mac/media/${ENTRY}/hls/master.m3u8`)
    expect(reload.currentTime).toBe(6590)
    expect(reload.autoplay).toBe(true)
    expect(cast.isCasting.value).toBe(true)
  })

  it('keeps a paused receiver paused when it moves it to the renewed token', async () => {
    const sdk = installMockCastSdk()
    issueTokens()
    const cast = useChromecast()
    await cast.startOrManageCast(castOptions())

    sdk.remotePlayer.currentTime = 100
    sdk.remotePlayer.isPaused = true
    sdk.remotePlayer.playerState = 'PAUSED'
    sdk.triggerRemoteChange()
    await vi.advanceTimersByTimeAsync(RENEW_AT * 1000)

    expect(sdk.getLastRequest().autoplay).toBe(false)
    expect(sdk.getLastRequest().currentTime).toBe(100)
  })

  it('retries once with a fresh token when the receiver cannot load the URL', async () => {
    const sdk = installMockCastSdk()
    issueTokens()
    sdk.loadMediaMock.mockRejectedValueOnce(new Error('LOAD_FAILED'))
    const cast = useChromecast()

    expect(await cast.startOrManageCast(castOptions())).toBe(true)

    expect(createStreamTokenMock).toHaveBeenCalledTimes(2)
    expect(sdk.loadMediaMock).toHaveBeenCalledTimes(2)
    expect(sdk.getLastRequest().mediaInfo.contentId).toContain('/stream/v2.payload2.mac/')
    expect(sdk.getLastRequest().currentTime).toBe(12)
    expect(cast.castEntryId.value).toBe(ENTRY)
  })

  it('handles a failed load once, even when the receiver also reports it as an error', async () => {
    const sdk = installMockCastSdk()
    issueTokens()
    const onUnavailable = vi.fn()
    // The first load fails the way a real receiver does: its state goes to
    // IDLE with reason ERROR, and the load request is rejected.
    sdk.loadMediaMock.mockImplementationOnce(async () => {
      sdk.remotePlayer.playerState = 'BUFFERING'
      sdk.triggerRemoteChange()
      sdk.remotePlayer.playerState = 'IDLE'
      sdk.triggerRemoteChange('ERROR')
      throw new Error('LOAD_FAILED')
    })
    const cast = useChromecast()

    expect(await cast.startOrManageCast(castOptions({ onUnavailable }))).toBe(true)
    await settle()

    // One new token, one retry, and the session is still up
    expect(createStreamTokenMock).toHaveBeenCalledTimes(2)
    expect(sdk.loadMediaMock).toHaveBeenCalledTimes(2)
    expect(onUnavailable).not.toHaveBeenCalled()
    expect(sdk.castContext.endCurrentSession).not.toHaveBeenCalled()
    expect(cast.isCasting.value).toBe(true)
  })

  it('gives up after the single retry instead of looping', async () => {
    const sdk = installMockCastSdk()
    issueTokens()
    sdk.loadMediaMock.mockRejectedValue(new Error('LOAD_FAILED'))
    const cast = useChromecast()

    await expect(cast.startOrManageCast(castOptions())).rejects.toThrow('LOAD_FAILED')

    expect(createStreamTokenMock).toHaveBeenCalledTimes(2)
    expect(sdk.loadMediaMock).toHaveBeenCalledTimes(2)
    expect(cast.castEntryId.value).toBeNull()

    // Nothing is left running that would ask for tokens later
    await vi.advanceTimersByTimeAsync(24 * 3600 * 1000)
    expect(createStreamTokenMock).toHaveBeenCalledTimes(2)
  })

  it('reports a refused token as RemotePlaybackDeniedError and loads nothing', async () => {
    const sdk = installMockCastSdk()
    createStreamTokenMock.mockRejectedValue(apiError(403))
    const cast = useChromecast()

    await expect(cast.startOrManageCast(castOptions())).rejects.toBeInstanceOf(RemotePlaybackDeniedError)
    expect(sdk.loadMediaMock).not.toHaveBeenCalled()
    expect(createStreamTokenMock).toHaveBeenCalledTimes(1)
  })

  it('does not present an outage of the API as a denial', async () => {
    installMockCastSdk()
    const outage = apiError(503)
    createStreamTokenMock.mockRejectedValue(outage)
    const cast = useChromecast()

    await expect(cast.startOrManageCast(castOptions())).rejects.toBe(outage)
  })

  it('reloads once with a fresh token when the receiver stops with an error, and ends the session if it fails again', async () => {
    const sdk = installMockCastSdk()
    issueTokens()
    const onUnavailable = vi.fn()
    const onDisconnectResume = vi.fn()
    const cast = useChromecast()
    await cast.startOrManageCast(castOptions({ onUnavailable, onDisconnectResume }))

    // Playing at 2400 s, then the receiver reports an error
    sdk.remotePlayer.currentTime = 2400
    sdk.remotePlayer.playerState = 'PLAYING'
    sdk.triggerRemoteChange()
    sdk.remotePlayer.playerState = 'IDLE'
    sdk.triggerRemoteChange('ERROR')
    await settle()

    expect(createStreamTokenMock).toHaveBeenCalledTimes(2)
    expect(sdk.loadMediaMock).toHaveBeenCalledTimes(2)
    expect(sdk.getLastRequest().mediaInfo.contentId).toContain('/stream/v2.payload2.mac/')
    expect(sdk.getLastRequest().currentTime).toBe(2400)
    expect(onUnavailable).not.toHaveBeenCalled()

    // The reload never reaches PLAYING: it buffers and fails again
    sdk.remotePlayer.playerState = 'BUFFERING'
    sdk.triggerRemoteChange()
    sdk.remotePlayer.playerState = 'IDLE'
    sdk.triggerRemoteChange('ERROR')
    await settle()

    expect(createStreamTokenMock).toHaveBeenCalledTimes(2)
    expect(sdk.loadMediaMock).toHaveBeenCalledTimes(2)
    expect(onUnavailable).toHaveBeenCalledTimes(1)
    expect(sdk.castContext.endCurrentSession).toHaveBeenCalledTimes(1)
    expect(cast.isCasting.value).toBe(false)
    // The local player takes over where the receiver was
    expect(onDisconnectResume).toHaveBeenCalledWith(2400)

    // Further receiver events change nothing
    sdk.triggerRemoteChange('ERROR')
    await vi.advanceTimersByTimeAsync(24 * 3600 * 1000)
    expect(createStreamTokenMock).toHaveBeenCalledTimes(2)
    expect(onUnavailable).toHaveBeenCalledTimes(1)
  })

  it('recovers again from a later error once playback had resumed', async () => {
    const sdk = installMockCastSdk()
    issueTokens()
    const onUnavailable = vi.fn()
    const cast = useChromecast()
    await cast.startOrManageCast(castOptions({ onUnavailable }))

    for (const position of [600, 4000]) {
      sdk.remotePlayer.currentTime = position
      sdk.remotePlayer.playerState = 'PLAYING'
      sdk.triggerRemoteChange()
      await vi.advanceTimersByTimeAsync(40 * 60 * 1000)
      sdk.remotePlayer.playerState = 'IDLE'
      sdk.triggerRemoteChange('ERROR')
      await settle()
    }

    expect(sdk.loadMediaMock).toHaveBeenCalledTimes(3)
    expect(sdk.getLastRequest().currentTime).toBe(4000)
    expect(onUnavailable).not.toHaveBeenCalled()
    expect(cast.isCasting.value).toBe(true)
  })

  it('ends the session and tells the page when a renewal is denied', async () => {
    const sdk = installMockCastSdk()
    issueTokens()
    const onUnavailable = vi.fn()
    const cast = useChromecast()
    await cast.startOrManageCast(castOptions({ onUnavailable }))

    createStreamTokenMock.mockRejectedValue(apiError(403))
    await vi.advanceTimersByTimeAsync(RENEW_AT * 1000)

    expect(onUnavailable).toHaveBeenCalledTimes(1)
    expect(sdk.castContext.endCurrentSession).toHaveBeenCalledTimes(1)
    expect(sdk.loadMediaMock).toHaveBeenCalledTimes(1)
    expect(cast.isCasting.value).toBe(false)
  })

  it('stops renewing once the viewer stops casting', async () => {
    installMockCastSdk()
    issueTokens()
    const cast = useChromecast()
    await cast.startOrManageCast(castOptions())

    cast.stopCasting()
    await vi.advanceTimersByTimeAsync(24 * 3600 * 1000)
    expect(createStreamTokenMock).toHaveBeenCalledTimes(1)
  })

  it('renews only the entry on the receiver after the viewer casts another one', async () => {
    const sdk = installMockCastSdk()
    issueTokens()
    const cast = useChromecast()
    await cast.startOrManageCast(castOptions())
    await cast.startOrManageCast(castOptions({ entryId: 'b2c3d4e5f60718293a4b5c6d' }))
    expect(createStreamTokenMock).toHaveBeenCalledTimes(2)

    await vi.advanceTimersByTimeAsync(RENEW_AT * 1000)
    expect(createStreamTokenMock).toHaveBeenCalledTimes(3)
    expect(createStreamTokenMock.mock.calls[2][0]).toBe('b2c3d4e5f60718293a4b5c6d')
    expect(sdk.getLastRequest().mediaInfo.contentId).toContain('/media/b2c3d4e5f60718293a4b5c6d/')
  })
})
