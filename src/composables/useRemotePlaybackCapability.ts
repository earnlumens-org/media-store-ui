import { computed } from 'vue'

export type RemotePlaybackMode = 'airplay' | 'chromecast' | 'none'

export interface RemotePlaybackEnvInfo {
  userAgent: string
  vendor: string
  maxTouchPoints: number
  hasWebkitPicker: boolean
  isChromeGlobal: boolean
  isSecureOrLocalhost?: boolean
}

/**
 * Pure, deterministic detector for OS + browser engine remote playback support
 * (CAST/PLAN.md §2.2 D-01 & §3.4):
 *   - iOS / iPadOS (all browsers + standalone PWA, including desktop-class iPad UA)
 *     and macOS Safari -> 'airplay' (never loads cast_sender.js)
 *   - Chromium browsers (Chrome, Edge, Brave, Opera) on Android, Windows, macOS,
 *     Linux and ChromeOS over HTTPS/localhost -> 'chromecast' (App ID 8526E540)
 *   - Firefox (any OS) or environments without support -> 'none'
 */
export function detectRemotePlaybackMode (env: RemotePlaybackEnvInfo): RemotePlaybackMode {
  const ua = env.userAgent || ''
  const vendor = env.vendor || ''
  const maxTouchPoints = env.maxTouchPoints ?? 0
  const isSecureOrLocalhost = env.isSecureOrLocalhost ?? true

  // 1. iPhone / iPod (Safari, Chrome iOS CriOS, Brave, Firefox iOS FxiOS, standalone PWA)
  if (/iPhone|iPod/i.test(ua)) {
    return 'airplay'
  }

  // 2. iPadOS (classic iPad UA or iPadOS 13+ desktop UA reporting Macintosh + multi-touch)
  if (/iPad/i.test(ua) || (/Macintosh/i.test(ua) && maxTouchPoints > 1)) {
    return 'airplay'
  }

  // 3. macOS Safari (Apple vendor, non-Chromium/non-Firefox UA, native WebKit picker present)
  if (
    /Macintosh/i.test(ua)
    && maxTouchPoints <= 1
    && /Apple/i.test(vendor)
    && !/Chrome|Chromium|CriOS|Edg|OPR|Firefox|FxiOS/i.test(ua)
    && env.hasWebkitPicker
  ) {
    return 'airplay'
  }

  // 4. Chromium family on Android / Windows / macOS / Linux / ChromeOS in secure context
  if (
    (/Chrome|Chromium|Edg|OPR/i.test(ua) || env.isChromeGlobal)
    && !/Firefox|FxiOS/i.test(ua)
    && isSecureOrLocalhost
  ) {
    return 'chromecast'
  }

  // 5. Firefox or unsupported browser
  return 'none'
}

function readRuntimeEnvInfo (): RemotePlaybackEnvInfo {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      userAgent: '',
      vendor: '',
      maxTouchPoints: 0,
      hasWebkitPicker: false,
      isChromeGlobal: false,
      isSecureOrLocalhost: false,
    }
  }

  const hasWebkitPicker = typeof HTMLMediaElement !== 'undefined'
    && typeof (HTMLMediaElement.prototype as unknown as { webkitShowPlaybackTargetPicker?: unknown })
      .webkitShowPlaybackTargetPicker === 'function'

  const hostname = window.location?.hostname || ''
  const isSecureOrLocalhost = Boolean(window.isSecureContext)
    || window.location?.protocol === 'https:'
    || hostname === 'localhost'
    || hostname === '127.0.0.1'

  return {
    userAgent: navigator.userAgent || '',
    vendor: navigator.vendor || '',
    maxTouchPoints: navigator.maxTouchPoints ?? 0,
    hasWebkitPicker,
    isChromeGlobal: 'chrome' in window,
    isSecureOrLocalhost,
  }
}

let cachedMode: RemotePlaybackMode | null = null

export function getRemotePlaybackMode (): RemotePlaybackMode {
  if (cachedMode === null) {
    cachedMode = detectRemotePlaybackMode(readRuntimeEnvInfo())
  }
  return cachedMode
}

export function resetRemotePlaybackModeCache (): void {
  cachedMode = null
}

export function useRemotePlaybackCapability () {
  const remoteMode = computed<RemotePlaybackMode>(() => getRemotePlaybackMode())
  const isAirPlayCapable = computed(() => remoteMode.value === 'airplay')
  const isChromecastCapable = computed(() => remoteMode.value === 'chromecast')

  return {
    remoteMode,
    isAirPlayCapable,
    isChromecastCapable,
  }
}
