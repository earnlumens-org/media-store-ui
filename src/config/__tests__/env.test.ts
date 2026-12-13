import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * These tests pin down the foundation of tenant session isolation:
 *
 *   - Every *.earnlumens.org tenant (and the apex) must resolve the API base
 *     URL to its OWN origin, never to a sibling tenant or to a hard-coded
 *     api.earnlumens.org. That keeps the refresh cookie host-only and means
 *     a leak in one tenant cannot reach another.
 *   - localhost keeps its explicit cross-origin URL so local dev does not
 *     regress. app-dev.earnlumens.org calls SAME-ORIGIN (tenants-router dev
 *     binds /api/* and /public/* on it) so the host-only refresh cookie is
 *     scoped to app-dev and reaches the cdn-worker on /cdn/*.
 *
 * If anyone ever changes env.ts to fall back to a global API host for prod
 * tenants, this suite must fail loudly — the security model relies on it.
 */

interface MutableLocation {
  hostname: string
  origin: string
  protocol?: string
  host?: string
}

function stubLocation (hostname: string, origin: string): void {
  const loc: MutableLocation = {
    hostname,
    origin,
    protocol: origin.startsWith('https:') ? 'https:' : 'http:',
    host: origin.replace(/^https?:\/\//, ''),
  }
  // env.ts reads from globalThis.location AND falls back to self.location for
  // Web Workers — stub both so we cover both code paths.
  vi.stubGlobal('location', loc)
  vi.stubGlobal('self', { location: loc })
}

async function loadEnv () {
  // env.ts memoises the resolved URL the first time getApiBaseUrl() is
  // called. resetModules() forces a fresh evaluation against the current
  // stubbed location.
  vi.resetModules()
  return await import('@/config/env')
}

beforeEach(() => {
  // Make sure no leftover VITE_API_BASE_URL override from another test or the
  // shell environment can mask runtime detection.
  vi.stubEnv('VITE_API_BASE_URL', '')
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('getApiBaseUrl — tenant session isolation', () => {
  it('apex earnlumens.org resolves to its own origin (same-origin)', async () => {
    stubLocation('earnlumens.org', 'https://earnlumens.org')
    const { getApiBaseUrl } = await loadEnv()
    expect(getApiBaseUrl()).toBe('https://earnlumens.org')
  })

  it('tenant subdomain acme.earnlumens.org resolves to its own origin', async () => {
    stubLocation('acme.earnlumens.org', 'https://acme.earnlumens.org')
    const { getApiBaseUrl } = await loadEnv()
    expect(getApiBaseUrl()).toBe('https://acme.earnlumens.org')
  })

  it('numeric tenant subdomain 750.earnlumens.org resolves to its own origin', async () => {
    stubLocation('750.earnlumens.org', 'https://750.earnlumens.org')
    const { getApiBaseUrl } = await loadEnv()
    expect(getApiBaseUrl()).toBe('https://750.earnlumens.org')
  })

  it('one tenant never resolves to a sibling tenant or to api.earnlumens.org', async () => {
    stubLocation('acme.earnlumens.org', 'https://acme.earnlumens.org')
    const { getApiBaseUrl } = await loadEnv()
    const url = getApiBaseUrl()
    expect(url).not.toContain('750.earnlumens.org')
    expect(url).not.toContain('api.earnlumens.org')
    expect(url).not.toContain('widget.earnlumens.org')
  })

  it('localhost keeps the explicit Spring backend URL (cross-origin dev)', async () => {
    stubLocation('localhost', 'http://localhost:3000')
    const { getApiBaseUrl } = await loadEnv()
    expect(getApiBaseUrl()).toBe('http://localhost:8080')
  })

  it('127.0.0.1 keeps the explicit Spring backend URL', async () => {
    stubLocation('127.0.0.1', 'http://127.0.0.1:3000')
    const { getApiBaseUrl } = await loadEnv()
    expect(getApiBaseUrl()).toBe('http://localhost:8080')
  })

  it('app-dev.earnlumens.org resolves to its own origin (same-origin, cookie scope)', async () => {
    stubLocation('app-dev.earnlumens.org', 'https://app-dev.earnlumens.org')
    const { getApiBaseUrl } = await loadEnv()
    expect(getApiBaseUrl()).toBe('https://app-dev.earnlumens.org')
  })

  it('tenant subdomain acme.app-dev.earnlumens.org resolves to its own origin', async () => {
    stubLocation('acme.app-dev.earnlumens.org', 'https://acme.app-dev.earnlumens.org')
    const { getApiBaseUrl } = await loadEnv()
    expect(getApiBaseUrl()).toBe('https://acme.app-dev.earnlumens.org')
  })

  it('VITE_API_BASE_URL override wins over runtime detection (rollback escape hatch)', async () => {
    stubLocation('acme.earnlumens.org', 'https://acme.earnlumens.org')
    vi.stubEnv('VITE_API_BASE_URL', 'https://emergency-api.example.com')
    const { getApiBaseUrl } = await loadEnv()
    expect(getApiBaseUrl()).toBe('https://emergency-api.example.com')
  })

  it('VITE_API_BASE_URL override strips a trailing slash', async () => {
    stubLocation('acme.earnlumens.org', 'https://acme.earnlumens.org')
    vi.stubEnv('VITE_API_BASE_URL', 'https://emergency-api.example.com/')
    const { getApiBaseUrl } = await loadEnv()
    expect(getApiBaseUrl()).toBe('https://emergency-api.example.com')
  })
})

describe('apiUrl — same-origin path composition for tenants', () => {
  it('builds a same-origin URL for a tenant subdomain', async () => {
    stubLocation('acme.earnlumens.org', 'https://acme.earnlumens.org')
    const { apiUrl } = await loadEnv()
    expect(apiUrl('/api/whoami')).toBe('https://acme.earnlumens.org/api/whoami')
  })

  it('prefixes a missing leading slash', async () => {
    stubLocation('acme.earnlumens.org', 'https://acme.earnlumens.org')
    const { apiUrl } = await loadEnv()
    expect(apiUrl('api/whoami')).toBe('https://acme.earnlumens.org/api/whoami')
  })
})

describe('custom domains — unknown hostnames resolve to production same-origin', () => {
  // A Pro tenant's custom domain (e.g. shop.example.com) is an "unknown"
  // hostname to env.ts: it must fall through to the production branch so
  // BOTH the API and the CDN stay same-origin. That keeps the host-only
  // refresh cookie scoped to the custom domain and lets the edge worker
  // route /api/* and /cdn/* for it. If anyone ever changes the fallback to
  // 'local' or to a hard-coded apex, custom domains break loudly here.
  beforeEach(() => {
    vi.stubEnv('VITE_CDN_BASE_URL', '')
  })

  it('custom domain resolves the API base URL to its own origin', async () => {
    stubLocation('shop.example.com', 'https://shop.example.com')
    const { getApiBaseUrl } = await loadEnv()
    expect(getApiBaseUrl()).toBe('https://shop.example.com')
  })

  it('custom domain resolves the CDN base URL to its own origin /cdn', async () => {
    stubLocation('shop.example.com', 'https://shop.example.com')
    const { getCdnBaseUrl } = await loadEnv()
    expect(getCdnBaseUrl()).toBe('https://shop.example.com/cdn')
  })

  it('custom domain composes same-origin API and CDN URLs', async () => {
    stubLocation('store.earnxlm.com', 'https://store.earnxlm.com')
    const { apiUrl, cdnMediaUrl } = await loadEnv()
    expect(apiUrl('/public/tenant/visitor')).toBe('https://store.earnxlm.com/public/tenant/visitor')
    expect(cdnMediaUrl('entry-1')).toBe('https://store.earnxlm.com/cdn/media/entry-1')
  })

  it('custom domain never leaks to the apex or another tenant', async () => {
    stubLocation('shop.example.com', 'https://shop.example.com')
    const { getApiBaseUrl, getCdnBaseUrl } = await loadEnv()
    expect(getApiBaseUrl()).not.toContain('earnlumens.org')
    expect(getCdnBaseUrl()).not.toContain('earnlumens.org')
  })
})

describe('Cast & AirPlay stream CDN URLs + Cast App ID', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_CDN_BASE_URL', '')
    vi.stubEnv('VITE_CAST_APP_ID', '')
  })

  it('defaults getCastAppId() to 8526E540 and respects VITE_CAST_APP_ID override', async () => {
    stubLocation('earnlumens.org', 'https://earnlumens.org')
    const envMod = await loadEnv()
    expect(envMod.getCastAppId()).toBe('8526E540')

    vi.stubEnv('VITE_CAST_APP_ID', '  CUSTOM12  ')
    const overridden = await loadEnv()
    expect(overridden.getCastAppId()).toBe('CUSTOM12')
  })

  it('composes path-embedded token URLs on tenant subdomains and local dev', async () => {
    stubLocation('750.earnlumens.org', 'https://750.earnlumens.org')
    const prodEnv = await loadEnv()
    expect(prodEnv.cdnStreamMediaUrl('v1.pay.mac', 'a1b2c3d4e5f60718293a4b5c'))
      .toBe('https://750.earnlumens.org/cdn/stream/v1.pay.mac/media/a1b2c3d4e5f60718293a4b5c')
    expect(prodEnv.cdnStreamHlsUrl('v1.pay.mac', 'a1b2c3d4e5f60718293a4b5c'))
      .toBe('https://750.earnlumens.org/cdn/stream/v1.pay.mac/media/a1b2c3d4e5f60718293a4b5c/hls/master.m3u8')

    stubLocation('localhost', 'http://localhost:3000')
    const localEnv = await loadEnv()
    expect(localEnv.cdnStreamHlsUrl('v1.pay.mac', 'a1b2c3d4e5f60718293a4b5c'))
      .toBe('https://cdn-dev.earnlumens.org/stream/v1.pay.mac/media/a1b2c3d4e5f60718293a4b5c/hls/master.m3u8')
  })
  it('recognises signed stream URLs and what they play, whatever the token', async () => {
    stubLocation('750.earnlumens.org', 'https://750.earnlumens.org')
    const env = await loadEnv()
    const id = 'a1b2c3d4e5f60718293a4b5c'

    const signedHls = env.cdnStreamHlsUrl('v2.payload.mac', id)
    const signedMedia = env.cdnStreamMediaUrl('v1.pay.mac', id)
    expect(env.isStreamUrl(signedHls)).toBe(true)
    expect(env.isStreamUrl(signedMedia)).toBe(true)
    expect(env.isStreamUrl(env.cdnHlsUrl(id))).toBe(false)
    expect(env.isStreamUrl(env.cdnMediaUrl(id))).toBe(false)
    expect(env.isStreamUrl(undefined)).toBe(false)

    // A renewed token and the cookie-backed URL are the same content…
    expect(env.mediaTargetKey(signedHls)).toBe(env.mediaTargetKey(env.cdnStreamHlsUrl('v2.other.mac2', id)))
    expect(env.mediaTargetKey(signedHls)).toBe(env.mediaTargetKey(env.cdnHlsUrl(id)))
    expect(env.mediaTargetKey(signedMedia)).toBe(env.mediaTargetKey(env.cdnMediaUrl(id)))
    // …another rendition or another entry is not
    expect(env.mediaTargetKey(signedHls)).not.toBe(env.mediaTargetKey(signedMedia))
    const otherEntry = env.cdnStreamMediaUrl('v1.pay.mac', 'ffffffffffffffffffffffff')
    expect(env.mediaTargetKey(signedMedia)).not.toBe(env.mediaTargetKey(otherEntry))
  })
})
