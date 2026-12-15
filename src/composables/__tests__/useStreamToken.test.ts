import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { isStreamTokenDenial, RENEW_LEAD_SECONDS, useStreamToken } from '../useStreamToken'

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
const T0 = 1_800_000_000
const TWO_HOURS = 7200

const nowSec = () => Math.floor(Date.now() / 1000)

/** The API as it behaves: each call issues a new token that lives `ttl` seconds. */
function issueTokens (ttl = TWO_HOURS, prefix = 'v2') {
  let n = 0
  createStreamTokenMock.mockImplementation(async () => ({
    token: `${prefix}.payload${++n}.mac`,
    hlsReady: true,
    contentType: 'video/mp4',
    expiresAt: nowSec() + ttl,
  }))
}

function apiError (status: number) {
  return Object.assign(new Error(`HTTP ${status}`), { status })
}

function newSession () {
  const onRenewed = vi.fn()
  const onUnavailable = vi.fn()
  const session = useStreamToken().createStreamSession({ entryId: ENTRY, onRenewed, onUnavailable })
  return { session, onRenewed, onUnavailable }
}

describe('stream token session', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(T0 * 1000)
    createStreamTokenMock.mockReset()
    useStreamToken().invalidateStreamToken()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  describe('renewal before expiry', () => {
    it('asks for a new token ahead of the expiry and hands the new URLs to the player', async () => {
      issueTokens()
      const { session, onRenewed, onUnavailable } = newSession()

      const first = await session.start()
      expect(first.token).toBe('v2.payload1.mac')
      expect(first.hlsUrl).toBe(`https://cdn.test/stream/v2.payload1.mac/media/${ENTRY}/hls/master.m3u8`)

      // One second before the renewal point: nothing yet
      await vi.advanceTimersByTimeAsync((TWO_HOURS - RENEW_LEAD_SECONDS - 1) * 1000)
      expect(createStreamTokenMock).toHaveBeenCalledTimes(1)
      expect(onRenewed).not.toHaveBeenCalled()

      await vi.advanceTimersByTimeAsync(1000)
      expect(createStreamTokenMock).toHaveBeenCalledTimes(2)
      expect(onRenewed).toHaveBeenCalledTimes(1)
      expect(onRenewed.mock.calls[0][0].token).toBe('v2.payload2.mac')
      expect(onRenewed.mock.calls[0][0].mediaUrl).toBe(`https://cdn.test/stream/v2.payload2.mac/media/${ENTRY}`)
      // The old token had not expired when the new one arrived
      expect(nowSec()).toBeLessThan(first.expiresAt)
      expect(onUnavailable).not.toHaveBeenCalled()
    })

    it('keeps a playback longer than several token lifetimes supplied without a gap', async () => {
      issueTokens()
      const { session, onRenewed, onUnavailable } = newSession()
      let current = await session.start()
      onRenewed.mockImplementation(urls => {
        // At every hand-over the token in use is still valid
        expect(nowSec()).toBeLessThan(current.expiresAt)
        current = urls
      })

      await vi.advanceTimersByTimeAsync(7 * 3600 * 1000)

      expect(onRenewed).toHaveBeenCalledTimes(3)
      expect(nowSec()).toBeLessThan(current.expiresAt)
      expect(onUnavailable).not.toHaveBeenCalled()
    })

    it('works the same with the longer-lived v1 tokens', async () => {
      issueTokens(4 * 3600, 'v1')
      const { session, onRenewed } = newSession()
      expect((await session.start()).token).toBe('v1.payload1.mac')

      await vi.advanceTimersByTimeAsync((4 * 3600 - RENEW_LEAD_SECONDS) * 1000)
      expect(onRenewed).toHaveBeenCalledTimes(1)
      expect(onRenewed.mock.calls[0][0].token).toBe('v1.payload2.mac')
    })

    it('ends remote playback when the renewal is denied, and does not ask again', async () => {
      issueTokens()
      const { session, onRenewed, onUnavailable } = newSession()
      await session.start()

      const denial = apiError(403)
      createStreamTokenMock.mockRejectedValue(denial)
      await vi.advanceTimersByTimeAsync((TWO_HOURS - RENEW_LEAD_SECONDS) * 1000)
      expect(onUnavailable).toHaveBeenCalledTimes(1)
      expect(onUnavailable).toHaveBeenCalledWith(denial)

      await vi.advanceTimersByTimeAsync(24 * 3600 * 1000)
      expect(createStreamTokenMock).toHaveBeenCalledTimes(2)
      expect(onUnavailable).toHaveBeenCalledTimes(1)
      expect(onRenewed).not.toHaveBeenCalled()
    })

    it('tries again after a renewal that merely failed, only while the token is still valid', async () => {
      issueTokens()
      const { session, onRenewed, onUnavailable } = newSession()
      await session.start()

      createStreamTokenMock.mockRejectedValue(apiError(503))
      await vi.advanceTimersByTimeAsync((TWO_HOURS - RENEW_LEAD_SECONDS) * 1000)
      expect(createStreamTokenMock).toHaveBeenCalledTimes(2)

      // Retried once a minute; the API comes back on the third attempt
      await vi.advanceTimersByTimeAsync(60_000)
      expect(createStreamTokenMock).toHaveBeenCalledTimes(3)
      issueTokens()
      await vi.advanceTimersByTimeAsync(60_000)
      expect(onRenewed).toHaveBeenCalledTimes(1)
      expect(onUnavailable).not.toHaveBeenCalled()
    })

    it('stops trying once the token has expired while the API keeps failing', async () => {
      issueTokens()
      const { session, onUnavailable } = newSession()
      await session.start()

      createStreamTokenMock.mockRejectedValue(apiError(503))
      await vi.advanceTimersByTimeAsync(TWO_HOURS * 1000)
      const calls = createStreamTokenMock.mock.calls.length
      expect(calls).toBeLessThanOrEqual(1 + RENEW_LEAD_SECONDS / 60)

      await vi.advanceTimersByTimeAsync(24 * 3600 * 1000)
      expect(createStreamTokenMock).toHaveBeenCalledTimes(calls)
      expect(onUnavailable).not.toHaveBeenCalled()
    })

    it('does not time a renewal by a device clock that makes a fresh token look expired', async () => {
      // The API issues a 2 h token, but this device's clock is 3 h ahead of it
      createStreamTokenMock.mockImplementation(async () => ({
        token: 'v2.payload.mac', hlsReady: false, contentType: 'audio/mpeg', expiresAt: nowSec() - 3600,
      }))
      const { session, onRenewed } = newSession()
      await session.start()

      await vi.advanceTimersByTimeAsync(24 * 3600 * 1000)
      expect(createStreamTokenMock).toHaveBeenCalledTimes(1)
      expect(onRenewed).not.toHaveBeenCalled()
    })

    it('renews at once a cached token that is already inside the renewal window', async () => {
      issueTokens()
      const { getStreamToken } = useStreamToken()
      await getStreamToken(ENTRY)
      // 16 min left: still reusable, but past the renewal point
      await vi.advanceTimersByTimeAsync((TWO_HOURS - 16 * 60) * 1000)

      const { session, onRenewed } = newSession()
      expect((await session.start()).token).toBe('v2.payload1.mac')
      await vi.advanceTimersByTimeAsync(6 * 60 * 1000)
      expect(onRenewed).toHaveBeenCalledTimes(1)
      expect(onRenewed.mock.calls[0][0].token).toBe('v2.payload2.mac')
    })

    it('does nothing after stop()', async () => {
      issueTokens()
      const { session, onRenewed } = newSession()
      await session.start()
      session.stop()

      await vi.advanceTimersByTimeAsync(24 * 3600 * 1000)
      expect(createStreamTokenMock).toHaveBeenCalledTimes(1)
      expect(onRenewed).not.toHaveBeenCalled()
      expect(await session.renewAfterRejection()).toBeNull()
    })
  })

  describe('rejection of the token', () => {
    it('discards the token, asks for a new one and returns it for a single retry', async () => {
      issueTokens()
      const { session, onUnavailable } = newSession()
      await session.start()

      const retry = await session.renewAfterRejection()
      expect(retry?.token).toBe('v2.payload2.mac')
      expect(createStreamTokenMock).toHaveBeenCalledTimes(2)
      // The rejected token is gone from the cache: nobody else is handed it
      expect((await useStreamToken().getStreamToken(ENTRY)).token).toBe('v2.payload2.mac')
      expect(onUnavailable).not.toHaveBeenCalled()
    })

    it('recovers a v1 token rejected after the format cut-over with the v2 the API now issues', async () => {
      issueTokens(4 * 3600, 'v1')
      const { session } = newSession()
      expect((await session.start()).token).toMatch(/^v1\./)

      issueTokens(TWO_HOURS, 'v2')
      expect((await session.renewAfterRejection())?.token).toMatch(/^v2\./)
    })

    it('does not loop: a second rejection without playback in between is final', async () => {
      issueTokens()
      const { session, onUnavailable } = newSession()
      await session.start()

      expect(await session.renewAfterRejection()).not.toBeNull()
      await vi.advanceTimersByTimeAsync(5 * 60 * 1000)

      for (let i = 0; i < 10; i++) {
        expect(await session.renewAfterRejection()).toBeNull()
      }
      expect(createStreamTokenMock).toHaveBeenCalledTimes(2)
      expect(onUnavailable).toHaveBeenCalledTimes(1)

      // No timer is left that would ask again later
      await vi.advanceTimersByTimeAsync(24 * 3600 * 1000)
      expect(createStreamTokenMock).toHaveBeenCalledTimes(2)
    })

    it('reports the denial when the new request is refused, and asks only once', async () => {
      issueTokens()
      const { session, onUnavailable } = newSession()
      await session.start()

      const denial = apiError(403)
      createStreamTokenMock.mockRejectedValue(denial)
      expect(await session.renewAfterRejection()).toBeNull()
      expect(onUnavailable).toHaveBeenCalledTimes(1)
      expect(onUnavailable).toHaveBeenCalledWith(denial)

      expect(await session.renewAfterRejection()).toBeNull()
      expect(createStreamTokenMock).toHaveBeenCalledTimes(2)
      expect(onUnavailable).toHaveBeenCalledTimes(1)
    })

    it('allows a new retry only after playback has progressed, and not within 30 s of the last one', async () => {
      issueTokens()
      const { session, onUnavailable } = newSession()
      await session.start()

      expect(await session.renewAfterRejection()).not.toBeNull()
      session.reportPlaying()

      // Hours later the token is rejected again (e.g. the entry was archived)
      await vi.advanceTimersByTimeAsync(3600 * 1000)
      expect((await session.renewAfterRejection())?.token).toBeTruthy()
      expect(onUnavailable).not.toHaveBeenCalled()

      // Rejected again 10 s later, even though the player reported progress
      session.reportPlaying()
      await vi.advanceTimersByTimeAsync(10_000)
      expect(await session.renewAfterRejection()).toBeNull()
      expect(onUnavailable).toHaveBeenCalledTimes(1)
    })

    it('keeps renewing ahead of expiry after a successful retry', async () => {
      issueTokens()
      const { session, onRenewed } = newSession()
      await session.start()
      await vi.advanceTimersByTimeAsync(3600 * 1000)

      await session.renewAfterRejection()
      session.reportPlaying()
      await vi.advanceTimersByTimeAsync((TWO_HOURS - RENEW_LEAD_SECONDS) * 1000)
      expect(onRenewed).toHaveBeenCalledTimes(1)
      expect(onRenewed.mock.calls[0][0].token).toBe('v2.payload3.mac')
    })
  })

  it('start() rejects with the API error when the token is refused', async () => {
    const denial = apiError(403)
    createStreamTokenMock.mockRejectedValue(denial)
    const { session, onUnavailable } = newSession()
    await expect(session.start()).rejects.toBe(denial)
    expect(onUnavailable).not.toHaveBeenCalled()
  })

  it.each([
    [400, true], [401, true], [403, true], [404, true], [451, true],
    [408, false], [429, false], [500, false], [503, false],
  ])('treats HTTP %i as a denial: %s', (status, expected) => {
    expect(isStreamTokenDenial(apiError(status))).toBe(expected)
  })

  it('does not treat a network failure as a denial', () => {
    expect(isStreamTokenDenial(new TypeError('Failed to fetch'))).toBe(false)
    expect(isStreamTokenDenial(undefined)).toBe(false)
  })
})
