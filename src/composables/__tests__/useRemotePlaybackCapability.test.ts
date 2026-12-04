import { describe, expect, it } from 'vitest'

import { detectRemotePlaybackMode } from '../useRemotePlaybackCapability'

describe('detectRemotePlaybackMode (CAST/PLAN.md §3.4)', () => {
  it('detects airplay on iPhone Safari', () => {
    expect(detectRemotePlaybackMode({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
      vendor: 'Apple Computer, Inc.',
      maxTouchPoints: 5,
      hasWebkitPicker: true,
      isChromeGlobal: false,
    })).toBe('airplay')
  })

  it('detects airplay on iPhone Chrome (CriOS — WebKit under the hood, no Cast SDK)', () => {
    expect(detectRemotePlaybackMode({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.6478.108 Mobile/15E148 Safari/604.1',
      vendor: 'Apple Computer, Inc.',
      maxTouchPoints: 5,
      hasWebkitPicker: true,
      isChromeGlobal: false,
    })).toBe('airplay')
  })

  it('detects airplay on iPhone standalone PWA (no Safari token in UA)', () => {
    expect(detectRemotePlaybackMode({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
      vendor: 'Apple Computer, Inc.',
      maxTouchPoints: 5,
      hasWebkitPicker: true,
      isChromeGlobal: false,
    })).toBe('airplay')
  })

  it('detects airplay on iPadOS 13+ desktop-mode UA (Macintosh + maxTouchPoints: 5)', () => {
    expect(detectRemotePlaybackMode({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
      vendor: 'Apple Computer, Inc.',
      maxTouchPoints: 5,
      hasWebkitPicker: true,
      isChromeGlobal: false,
    })).toBe('airplay')
  })

  it('detects airplay on macOS Safari when webkitShowPlaybackTargetPicker is available', () => {
    expect(detectRemotePlaybackMode({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Safari/605.1.15',
      vendor: 'Apple Computer, Inc.',
      maxTouchPoints: 0,
      hasWebkitPicker: true,
      isChromeGlobal: false,
    })).toBe('airplay')
  })

  it('detects chromecast on macOS Chrome (never airplay)', () => {
    expect(detectRemotePlaybackMode({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
      vendor: 'Google Inc.',
      maxTouchPoints: 0,
      hasWebkitPicker: false,
      isChromeGlobal: true,
    })).toBe('chromecast')
  })

  it('detects chromecast on Windows Edge and Windows Chrome', () => {
    expect(detectRemotePlaybackMode({
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36 Edg/128.0.0.0',
      vendor: 'Google Inc.',
      maxTouchPoints: 0,
      hasWebkitPicker: false,
      isChromeGlobal: true,
    })).toBe('chromecast')

    expect(detectRemotePlaybackMode({
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
      vendor: 'Google Inc.',
      maxTouchPoints: 0,
      hasWebkitPicker: false,
      isChromeGlobal: true,
    })).toBe('chromecast')
  })

  it('detects chromecast on Android Chrome', () => {
    expect(detectRemotePlaybackMode({
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.6613.88 Mobile Safari/537.36',
      vendor: 'Google Inc.',
      maxTouchPoints: 5,
      hasWebkitPicker: false,
      isChromeGlobal: true,
    })).toBe('chromecast')
  })

  it('returns none on Firefox across macOS, Windows and Android', () => {
    expect(detectRemotePlaybackMode({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:129.0) Gecko/20100101 Firefox/129.0',
      vendor: '',
      maxTouchPoints: 0,
      hasWebkitPicker: false,
      isChromeGlobal: false,
    })).toBe('none')

    expect(detectRemotePlaybackMode({
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:129.0) Gecko/20100101 Firefox/129.0',
      vendor: '',
      maxTouchPoints: 0,
      hasWebkitPicker: false,
      isChromeGlobal: false,
    })).toBe('none')

    expect(detectRemotePlaybackMode({
      userAgent: 'Mozilla/5.0 (Android 14; Mobile; rv:129.0) Gecko/129.0 Firefox/129.0',
      vendor: '',
      maxTouchPoints: 5,
      hasWebkitPicker: false,
      isChromeGlobal: false,
    })).toBe('none')
  })

  it('returns none on Chromium over insecure non-localhost HTTP', () => {
    expect(detectRemotePlaybackMode({
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
      vendor: 'Google Inc.',
      maxTouchPoints: 0,
      hasWebkitPicker: false,
      isChromeGlobal: true,
      isSecureOrLocalhost: false,
    })).toBe('none')
  })
})
