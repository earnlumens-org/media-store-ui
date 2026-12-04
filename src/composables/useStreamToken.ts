import type { StreamTokenResponseDto } from '@/api/modules/entry.api'

import { api } from '@/api/api'
import { cdnStreamHlsUrl, cdnStreamMediaUrl } from '@/config/env'

/** Minimum remaining validity (15 min) required to reuse an in-memory stream token. */
const MIN_REMAINING_SECONDS = 15 * 60

const tokenCache = new Map<string, StreamTokenResponseDto>()
const inflightRequests = new Map<string, Promise<StreamTokenResponseDto>>()

/**
 * In-memory cache and auto-renewal helper for `HMAC-SHA512` stream tokens
 * (`POST /api/media/stream-tokens/{entryId}`). Tokens are never persisted to
 * `localStorage` or `sessionStorage`.
 */
export function useStreamToken () {
  async function getStreamToken (entryId: string, forceRefresh = false): Promise<StreamTokenResponseDto> {
    const nowSec = Math.floor(Date.now() / 1000)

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
        inflightRequests.delete(entryId)
      })

    inflightRequests.set(entryId, req)
    return req
  }

  async function resolveStreamUrls (entryId: string): Promise<{
    token: string
    hlsReady: boolean
    contentType: string | null
    expiresAt: number
    hlsUrl: string
    mediaUrl: string
  }> {
    const resp = await getStreamToken(entryId)
    return {
      ...resp,
      hlsUrl: cdnStreamHlsUrl(resp.token, entryId),
      mediaUrl: cdnStreamMediaUrl(resp.token, entryId),
    }
  }

  function invalidateStreamToken (entryId?: string) {
    if (entryId) {
      tokenCache.delete(entryId)
    } else {
      tokenCache.clear()
    }
  }

  return {
    getStreamToken,
    resolveStreamUrls,
    invalidateStreamToken,
  }
}
