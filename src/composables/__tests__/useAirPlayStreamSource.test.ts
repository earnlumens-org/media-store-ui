import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

import { fakeMediaElement } from '@/lib/__tests__/fakeMediaElement'
import { globalSnackbar, globalSnackbarMessage } from '@/services/globalNotification'

import { useAirPlayStreamSource } from '../useAirPlayStreamSource'
import { RENEW_LEAD_SECONDS, useStreamToken } from '../useStreamToken'

const createStreamTokenMock = vi.fn()

vi.mock('@/api/api', () => ({
  api: {
    entries: {
      createStreamToken: (...args: unknown[]) => createStreamTokenMock(...args),
    },
  },
}))

vi.mock('@/config/env', () => ({
  cdnStreamMediaUrl: (token: string, entryId: string) => `https://cdn.test/stream/${token}/media/${entryId}`,
  cdnStreamHlsUrl: (token: string, entryId: string) => `https://cdn.test/stream/${token}/media/${entryId}/hls/master.m3u8`,
}))

const ENTRY = 'a1b2c3d4e5f60718293a4b5c'
const OTHER = 'b2c3d4e5f60718293a4b5c6d'
const TWO_HOURS = 7200
const nowSec = () => Math.floor(Date.now() / 1000)

function issueTokens () {
  let n = 0
  createStreamTokenMock.mockImplementation(async () => ({
    token: `v2.payload${++n}.mac`,
    hlsReady: false,
    contentType: 'audio/mpeg',
    expiresAt: nowSec() + TWO_HOURS,
  }))
}

function apiError (status: number) {
  return Object.assign(new Error(`HTTP ${status}`), { status })
}

const mediaUrl = (n: number, entry = ENTRY) => `https://cdn.test/stream/v2.payload${n}.mac/media/${entry}`

describe('useAirPlayStreamSource', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(1_800_000_000_000)
    createStreamTokenMock.mockReset()
    useStreamToken().invalidateStreamToken()
    globalSnackbar.value = false
    globalSnackbarMessage.value = ''
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  function setup (remoteActive = false) {
    const audio = fakeMediaElement({ currentTime: 0, paused: true })
    const source = useAirPlayStreamSource({
      pickUrl: urls => urls.mediaUrl,
      mediaElement: ref(audio as unknown as HTMLMediaElement),
      isRemoteActive: () => remoteActive,
    })
    return { audio, source }
  }

  it('plays the signed URL, and moves to the renewed one at the same position while playing', async () => {
    issueTokens()
    const { audio, source } = setup()

    await source.open(ENTRY)
    expect(source.streamUrl.value).toBe(mediaUrl(1))

    // 1 h 50 min into a long listen
    audio.currentTime = 6590
    audio.paused = false
    await vi.advanceTimersByTimeAsync((TWO_HOURS - RENEW_LEAD_SECONDS) * 1000)

    expect(source.streamUrl.value).toBe(mediaUrl(2))
    audio.reset()
    audio.fire('loadedmetadata')
    expect(audio.currentTime).toBe(6590)
    expect(audio.play).toHaveBeenCalledTimes(1)
  })

  it('on a playback error retries once with a fresh token, keeping the position', async () => {
    issueTokens()
    const { audio, source } = setup()
    await source.open(ENTRY)
    audio.currentTime = 300
    audio.paused = false

    expect(await source.onPlaybackError()).toBe(true)
    expect(source.streamUrl.value).toBe(mediaUrl(2))
    audio.reset()
    audio.fire('loadedmetadata')
    expect(audio.currentTime).toBe(300)
    expect(createStreamTokenMock).toHaveBeenCalledTimes(2)
    expect(globalSnackbar.value).toBe(false)
  })

  it('falls back to the cookie-backed URL, silently, when the retry fails again during local playback', async () => {
    issueTokens()
    const { source } = setup(false)
    await source.open(ENTRY)

    expect(await source.onPlaybackError()).toBe(true)
    expect(await source.onPlaybackError()).toBe(true)
    expect(source.streamUrl.value).toBeNull()
    expect(globalSnackbar.value).toBe(false)

    // Errors of the cookie-backed URL are not this composable's to handle: no loop
    for (let i = 0; i < 5; i++) {
      expect(await source.onPlaybackError()).toBe(false)
    }
    expect(createStreamTokenMock).toHaveBeenCalledTimes(2)
  })

  it('tells the viewer when the new request is denied while a receiver is in use', async () => {
    issueTokens()
    const { source } = setup(true)
    await source.open(ENTRY)

    createStreamTokenMock.mockRejectedValue(apiError(403))
    expect(await source.onPlaybackError()).toBe(true)

    expect(source.streamUrl.value).toBeNull()
    expect(globalSnackbar.value).toBe(true)
    expect(globalSnackbarMessage.value).toBe('Cast.notAvailable')
    expect(createStreamTokenMock).toHaveBeenCalledTimes(2)
  })

  it('falls back when a renewal ahead of expiry is denied', async () => {
    issueTokens()
    const { audio, source } = setup(true)
    await source.open(ENTRY)
    audio.currentTime = 6000
    audio.paused = false

    createStreamTokenMock.mockRejectedValue(apiError(403))
    await vi.advanceTimersByTimeAsync((TWO_HOURS - RENEW_LEAD_SECONDS) * 1000)

    expect(source.streamUrl.value).toBeNull()
    expect(globalSnackbarMessage.value).toBe('Cast.notAvailable')
    audio.reset()
    audio.fire('loadedmetadata')
    expect(audio.currentTime).toBe(6000)
  })

  it('allows another retry after playback has kept progressing on the new source', async () => {
    issueTokens()
    const { source } = setup()
    await source.open(ENTRY)

    await source.onPlaybackError()
    // Time updates over several seconds: the retried source is really playing
    source.onPlaybackProgress()
    await vi.advanceTimersByTimeAsync(6000)
    source.onPlaybackProgress()

    await vi.advanceTimersByTimeAsync(3600 * 1000)
    await source.onPlaybackError()
    expect(source.streamUrl.value).toBe(mediaUrl(3))
  })

  it('does not take the single time update of a restored position for progress', async () => {
    issueTokens()
    const { source } = setup()
    await source.open(ENTRY)

    // Each failure is followed by one time update (the seek back to the
    // position) and nothing else, well apart from each other.
    await source.onPlaybackError()
    expect(source.streamUrl.value).toBe(mediaUrl(2))
    source.onPlaybackProgress()
    await vi.advanceTimersByTimeAsync(90_000)

    await source.onPlaybackError()
    expect(source.streamUrl.value).toBeNull()
    expect(createStreamTokenMock).toHaveBeenCalledTimes(2)

    // A burst of updates within the confirmation time does not count either
    await source.open(ENTRY)
    await source.onPlaybackError()
    for (let i = 0; i < 10; i++) {
      source.onPlaybackProgress()
      await vi.advanceTimersByTimeAsync(400)
    }
    await vi.advanceTimersByTimeAsync(90_000)
    await source.onPlaybackError()
    expect(source.streamUrl.value).toBeNull()
  })

  it('open() rejects with the API error and leaves no signed URL when the token is refused', async () => {
    const blocked = apiError(451)
    createStreamTokenMock.mockRejectedValue(blocked)
    const { source } = setup()

    await expect(source.open(ENTRY)).rejects.toBe(blocked)
    expect(source.streamUrl.value).toBeNull()
    expect(await source.onPlaybackError()).toBe(false)
    expect(globalSnackbar.value).toBe(false)
  })

  it('a renewal of a closed or replaced entry never changes the current source', async () => {
    issueTokens()
    const { source } = setup()
    await source.open(ENTRY)
    await source.open(OTHER)
    expect(source.streamUrl.value).toBe(mediaUrl(2, OTHER))

    await vi.advanceTimersByTimeAsync((TWO_HOURS - RENEW_LEAD_SECONDS) * 1000)
    // Only the open entry was renewed
    expect(createStreamTokenMock).toHaveBeenCalledTimes(3)
    expect(source.streamUrl.value).toBe(mediaUrl(3, OTHER))

    source.close()
    expect(source.streamUrl.value).toBeNull()
    await vi.advanceTimersByTimeAsync(24 * 3600 * 1000)
    expect(createStreamTokenMock).toHaveBeenCalledTimes(3)
    expect(source.streamUrl.value).toBeNull()
  })
})
