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
import { resetChromecastStateForTests, useChromecast } from '../useChromecast'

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
