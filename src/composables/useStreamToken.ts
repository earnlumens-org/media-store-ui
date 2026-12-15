import type { StreamTokenResponseDto } from '@/api/modules/entry.api'

import { api } from '@/api/api'
import { cdnStreamHlsUrl, cdnStreamMediaUrl } from '@/config/env'

/** Minimum remaining validity (15 min) required to reuse an in-memory stream token. */
const MIN_REMAINING_SECONDS = 15 * 60

/** A playback session asks for a new token this long before the current one expires. */
export const RENEW_LEAD_SECONDS = 10 * 60

/** After a renewal that failed without being a denial, try again this often. */
const RENEW_RETRY_SECONDS = 60

/** A second rejection this soon after a retry is the same denial, not a new incident. */
const REJECTION_SPACING_MS = 30_000

const tokenCache = new Map<string, StreamTokenResponseDto>()
const inflightRequests = new Map<string, Promise<StreamTokenResponseDto>>()

export interface StreamUrls extends StreamTokenResponseDto {
  hlsUrl: string
  mediaUrl: string
}

export interface StreamSessionOptions {
  entryId: string
  /**
   * The token was renewed ahead of its expiry. The consumer must move the
   * playing source to the new URLs, keeping the position.
   */
  onRenewed: (urls: StreamUrls) => void | Promise<void>
  /**
   * Remote playback cannot continue: a renewal was denied, or the token was
   * rejected again after the single retry. Called at most once.
   */
  onUnavailable: (error: unknown) => void
}

export interface StreamSession {
  /** Requests the token and arms the renewal. Rejects with the API error if the request fails. */
  start: () => Promise<StreamUrls>
  /**
   * The player reports that its stream URL was rejected. The token is
   * discarded and requested again, once. Resolves with the new URLs, or with
   * `null` when no retry is left or the new request failed; `onUnavailable`
   * has then been called.
   */
  renewAfterRejection: () => Promise<StreamUrls | null>
  /** The player reports that playback progressed with the current token. */
  reportPlaying: () => void
  stop: () => void
}

function nowSeconds (): number {
  return Math.floor(Date.now() / 1000)
}

/** A 4xx other than 408/429 is an answer, not an incident: asking again will not change it. */
export function isStreamTokenDenial (error: unknown): boolean {
  const status = error && typeof error === 'object' && 'status' in error
    ? (error as { status: unknown }).status
    : undefined
  return typeof status === 'number' && status >= 400 && status < 500 && status !== 408 && status !== 429
}

/**
 * In-memory cache and auto-renewal helper for `HMAC-SHA512` stream tokens
 * (`POST /api/media/stream-tokens/{entryId}`). Tokens are never persisted to
 * `localStorage` or `sessionStorage`. The token is opaque to the client:
 * whatever format the API issues is passed on untouched.
 */
export function useStreamToken () {
  async function getStreamToken (entryId: string, forceRefresh = false): Promise<StreamTokenResponseDto> {
    const nowSec = nowSeconds()

    if (!forceRefresh) {
      const cached = tokenCache.get(entryId)
      if (cached && cached.expiresAt - nowSec > MIN_REMAINING_SECONDS) {
        return cached
      }
    }

    const existing = inflightRequests.get(entryId)
    if (existing && !forceRefresh) {
      return existing
    }

    const req = api.entries.createStreamToken(entryId)
      .then(resp => {
        tokenCache.set(entryId, resp)
        return resp
      })
      .finally(() => {
        if (inflightRequests.get(entryId) === req) {
          inflightRequests.delete(entryId)
        }
      })

    inflightRequests.set(entryId, req)
    return req
  }

  function toUrls (entryId: string, resp: StreamTokenResponseDto): StreamUrls {
    return {
      ...resp,
      hlsUrl: cdnStreamHlsUrl(resp.token, entryId),
      mediaUrl: cdnStreamMediaUrl(resp.token, entryId),
    }
  }

  async function resolveStreamUrls (entryId: string, forceRefresh = false): Promise<StreamUrls> {
    return toUrls(entryId, await getStreamToken(entryId, forceRefresh))
  }

  function invalidateStreamToken (entryId?: string) {
    if (entryId) {
      tokenCache.delete(entryId)
    } else {
      tokenCache.clear()
    }
  }

  /**
   * Keeps one playback supplied with a valid token.
   *
   * - **Before expiry.** A new token is requested {@link RENEW_LEAD_SECONDS}
   *   ahead and handed to `onRenewed`. If that request is denied, remote
   *   playback ends (`onUnavailable`); if it merely fails, it is tried again
   *   while the current token is still valid.
   * - **On rejection.** The token is discarded and requested again, and the
   *   player retries with it — once. The retry is available again only after
   *   playback has progressed, so a token that keeps being rejected ends in
   *   `onUnavailable` instead of a loop.
   */
  function createStreamSession (options: StreamSessionOptions): StreamSession {
    const { entryId } = options
    let stopped = false
    let unavailable = false
    let timer: ReturnType<typeof setTimeout> | null = null
    let retrySpent = false
    let lastRejectionRetryAt = Number.NEGATIVE_INFINITY

    function clearTimer () {
      if (timer !== null) {
        clearTimeout(timer)
        timer = null
      }
    }

    function fail (error: unknown) {
      clearTimer()
      if (stopped || unavailable) {
        return
      }
      unavailable = true
      invalidateStreamToken(entryId)
      options.onUnavailable(error)
    }

    function schedule (delaySeconds: number) {
      clearTimer()
      if (stopped || unavailable) {
        return
      }
      timer = setTimeout(() => {
        timer = null
        void renewAhead()
      }, delaySeconds * 1000)
    }

    /**
     * Arms the renewal for a token. `fresh` means it has just been issued: if
     * it already looks close to expiry, this device's clock cannot be trusted
     * to time a renewal, and the session relies on the rejection path instead.
     */
    function arm (expiresAt: number, fresh: boolean) {
      const untilRenewal = expiresAt - nowSeconds() - RENEW_LEAD_SECONDS
      if (untilRenewal > 0) {
        schedule(untilRenewal)
      } else if (fresh) {
        clearTimer()
      } else {
        schedule(0)
      }
    }

    async function renewAhead () {
      if (stopped || unavailable) {
        return
      }
      const current = tokenCache.get(entryId)
      let urls: StreamUrls
      try {
        urls = await resolveStreamUrls(entryId, true)
      } catch (error) {
        if (stopped) {
          return
        }
        if (isStreamTokenDenial(error)) {
          fail(error)
        } else if (current && current.expiresAt - nowSeconds() > RENEW_RETRY_SECONDS) {
          schedule(RENEW_RETRY_SECONDS)
        }
        return
      }
      if (stopped || unavailable) {
        return
      }
      arm(urls.expiresAt, true)
      await options.onRenewed(urls)
    }

    async function start (): Promise<StreamUrls> {
      const cached = tokenCache.get(entryId)
      const urls = await resolveStreamUrls(entryId)
      if (!stopped) {
        arm(urls.expiresAt, cached?.token !== urls.token)
      }
      return urls
    }

    async function renewAfterRejection (): Promise<StreamUrls | null> {
      if (stopped || unavailable) {
        return null
      }
      const now = Date.now()
      if (retrySpent || now - lastRejectionRetryAt < REJECTION_SPACING_MS) {
        fail(new Error('Stream token rejected again after a retry'))
        return null
      }
      retrySpent = true
      lastRejectionRetryAt = now
      clearTimer()
      invalidateStreamToken(entryId)

      let urls: StreamUrls
      try {
        urls = await resolveStreamUrls(entryId, true)
      } catch (error) {
        fail(error)
        return null
      }
      if (stopped || unavailable) {
        return null
      }
      arm(urls.expiresAt, true)
      return urls
    }

    function reportPlaying () {
      retrySpent = false
    }

    function stop () {
      stopped = true
      clearTimer()
    }

    return { start, renewAfterRejection, reportPlaying, stop }
  }

  return {
    getStreamToken,
    resolveStreamUrls,
    invalidateStreamToken,
    createStreamSession,
  }
}
