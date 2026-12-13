<!--
  ShakaVideoPlayer — Reusable video player powered by Shaka Player (Google).

  FEATURES:
  - Plays raw video files (MP4, WebM) via direct URL
  - Plays HLS (.m3u8) and DASH (.mpd) manifests with adaptive bitrate
  - Authenticated CDN playback via credentials (cookies)
  - Poster/thumbnail support
  - Error state with retry
  - Responsive 16:9 container

  FUTURE-READY:
  - DRM (Widevine/FairPlay) — add `drmConfig` prop when needed
  - HLS transcoding — just change src from raw URL to .m3u8 manifest
-->
<template>
  <div
    ref="containerRef"
    class="shaka-player-container bg-black position-relative"
    :class="[containerClass, { 'shaka-is-buffering': showSpinner, 'shaka-hide-spinner': isBuffering && !showSpinner }]"
  >
    <!-- Player error overlay -->
    <div
      v-if="playerError"
      class="position-absolute w-100 h-100 d-flex flex-column align-center justify-center"
      style="z-index: 10; background: rgba(0, 0, 0, 0.85);"
    >
      <v-icon
        class="mb-3"
        color="error"
        size="48"
        style="cursor: pointer;"
        @click="showErrorDetail = true"
      >
        mdi-alert-circle-outline
      </v-icon>
      <p class="text-body-2 text-white text-center mb-4 px-4">
        {{ playerError }}
      </p>
      <v-btn
        color="primary"
        prepend-icon="mdi-refresh"
        size="small"
        variant="flat"
        @click="retry"
      >
        {{ $t('Common.retry') }}
      </v-btn>
    </div>

    <!-- Floating Google Chromecast button (shown only on Chromium when Cast devices exist) -->
    <v-btn
      v-if="showCastButton && !isCasting"
      :aria-label="$t('Cast.castToDevice')"
      class="shaka-cast-fab position-absolute"
      :color="isCastConnecting ? 'primary' : undefined"
      :icon="isCastConnecting ? 'mdi-cast-connected' : 'mdi-cast'"
      :loading="isCastConnecting"
      size="small"
      :title="$t('Cast.castToDevice')"
      variant="flat"
      @click.stop="emit('cast-click')"
    />

    <!-- Google Chromecast active remote playback overlay -->
    <div
      v-if="isCasting"
      class="shaka-cast-overlay position-absolute w-100 h-100 d-flex flex-column justify-space-between pa-4 pa-sm-6"
    >
      <div
        v-if="poster"
        class="shaka-cast-backdrop position-absolute"
        :style="{ backgroundImage: `url(${poster})` }"
      />

      <!-- Top status header -->
      <div class="d-flex align-center justify-space-between position-relative" style="z-index: 2;">
        <div class="d-flex align-center ga-2 text-white">
          <v-icon color="primary" size="22">mdi-cast-connected</v-icon>
          <span class="text-body-2 font-weight-medium">
            {{ $t('Cast.playingOn', { device: castDeviceName || 'Chromecast' }) }}
          </span>
        </div>
        <v-btn
          color="white"
          prepend-icon="mdi-cast-off"
          size="small"
          variant="tonal"
          @click="emit('cast-disconnect')"
        >
          {{ $t('Cast.disconnect') }}
        </v-btn>
      </div>

      <!-- Center artwork/title -->
      <div class="d-flex flex-column align-center justify-center text-center my-auto px-4 position-relative" style="z-index: 2;">
        <v-icon class="mb-2" color="primary" size="44">mdi-cast-connected</v-icon>
        <div v-if="castTitle" class="text-subtitle-1 text-sm-h6 font-weight-bold text-white text-truncate" style="max-width: 90%;">
          {{ castTitle }}
        </div>
      </div>

      <!-- Bottom interactive transport bar -->
      <div class="position-relative" style="z-index: 2;">
        <v-slider
          :aria-label="$t('Cast.playingOn', { device: castDeviceName || 'Chromecast' })"
          color="primary"
          hide-details
          :max="Math.max(castDuration, 1)"
          :min="0"
          :model-value="castScrubbing ? castScrubValue : castCurrentTime"
          thumb-size="14"
          track-color="rgba(255,255,255,0.28)"
          track-size="5"
          @end="onCastSeekEnd"
          @start="onCastSeekStart"
          @update:model-value="onCastSeekMove"
        />
        <div class="d-flex align-center justify-space-between mt-1 text-white">
          <div class="d-flex align-center ga-1">
            <v-btn
              color="white"
              density="comfortable"
              :icon="castIsPaused ? 'mdi-play' : 'mdi-pause'"
              variant="text"
              @click="emit('cast-toggle-play')"
            />
            <span class="text-caption">
              {{ formatCastTime(castScrubbing ? castScrubValue : castCurrentTime) }} / {{ formatCastTime(castDuration) }}
            </span>
          </div>

          <div class="d-flex align-center ga-1" style="min-width: 130px; max-width: 180px;">
            <v-btn
              :aria-label="castIsMuted ? $t('Cast.unmute') : $t('Cast.mute')"
              color="white"
              density="comfortable"
              :icon="castIsMuted || castVolume === 0 ? 'mdi-volume-off' : 'mdi-volume-high'"
              size="small"
              variant="text"
              @click="emit('cast-toggle-mute')"
            />
            <v-slider
              class="flex-grow-1"
              color="white"
              hide-details
              :max="1"
              :min="0"
              :model-value="castIsMuted ? 0 : castVolume"
              :step="0.05"
              thumb-size="12"
              track-color="rgba(255,255,255,0.28)"
              track-size="4"
              @update:model-value="val => emit('cast-volume', Number(val))"
            />
          </div>
        </div>
      </div>
    </div>

    <!-- Error detail dialog (for debugging on mobile) -->
    <v-dialog v-model="showErrorDetail" max-width="500" scrollable>
      <v-card>
        <v-card-title class="d-flex align-center">
          <v-icon class="mr-2" color="error" size="small">mdi-bug-outline</v-icon>
          Error Details
        </v-card-title>
        <v-card-text>
          <pre class="text-caption" style="white-space: pre-wrap; word-break: break-all;">{{ errorDetail }}</pre>
        </v-card-text>
        <v-card-actions>
          <v-btn size="small" variant="text" @click="copyErrorDetail">{{ copied ? 'Copied!' : 'Copy' }}</v-btn>
          <v-spacer />
          <v-btn size="small" variant="text" @click="showErrorDetail = false">Close</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- HTML5 video element — Shaka attaches to this -->
    <video
      ref="videoRef"
      class="shaka-video w-100 h-100"
      :crossorigin="crossorigin"
      playsinline
      :poster="poster"
      x-webkit-airplay="allow"
      @canplay="onCanPlay"
      @ended="onEnded"
      @loadeddata="onLoadedData"
      @pause="onPause"
      @play="onPlay"
      @playing="onPlaying"
      @seeked="onSeeked"
      @timeupdate="onTimeUpdate"
      @waiting="onWaiting"
    />
  </div>
</template>

<script setup lang="ts">
  import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

  import { isStreamUrl, mediaTargetKey } from '@/config/env'

  import 'shaka-player/dist/controls.css'

  interface Props {
    /** Media URL — raw file, HLS manifest (.m3u8), or DASH manifest (.mpd) */
    src: string
    /** Poster/thumbnail image URL */
    poster?: string
    /** Whether to auto-play when loaded */
    autoplay?: boolean
    /** crossorigin attribute for authenticated CDN requests */
    crossorigin?: '' | 'anonymous' | 'use-credentials'
    /** Expose Shaka's native AirPlay ('remote') control on iOS/iPadOS/macOS Safari only */
    enableAirPlay?: boolean
    /** Show Google Chromecast button when Chromium Cast devices are available */
    showCastButton?: boolean
    /** True while this entry is actively playing on a Chromecast receiver */
    isCasting?: boolean
    /** True while connecting to a Chromecast receiver */
    isCastConnecting?: boolean
    /** Friendly name of the connected Chromecast receiver */
    castDeviceName?: string
    /** Title displayed on the Chromecast active overlay */
    castTitle?: string
    /** Remote Chromecast pause state */
    castIsPaused?: boolean
    /** Remote Chromecast current time (seconds) */
    castCurrentTime?: number
    /** Remote Chromecast duration (seconds) */
    castDuration?: number
    /** Remote Chromecast volume (0..1) */
    castVolume?: number
    /** Remote Chromecast mute state */
    castIsMuted?: boolean
    /** Additional CSS class for the container */
    containerClass?: string
  }

  const props = withDefaults(defineProps<Props>(), {
    poster: undefined,
    autoplay: false,
    crossorigin: 'use-credentials',
    enableAirPlay: false,
    showCastButton: false,
    isCasting: false,
    isCastConnecting: false,
    castDeviceName: '',
    castTitle: '',
    castIsPaused: false,
    castCurrentTime: 0,
    castDuration: 0,
    castVolume: 1,
    castIsMuted: false,
    containerClass: 'rounded-0 rounded-md-lg overflow-hidden',
  })

  const emit = defineEmits<{
    play: []
    pause: []
    ended: []
    timeupdate: [currentTime: number, duration: number]
    error: [message: string]
    /**
     * Playback of a token-signed source failed for good. The parent must
     * change `src` — to a fresh token or to the cookie-backed URL — and the
     * player then resumes at the same position.
     */
    'stream-rejected': []
    'cast-click': []
    'cast-toggle-play': []
    'cast-seek': [seconds: number]
    'cast-volume': [level: number]
    'cast-toggle-mute': []
    'cast-disconnect': []
  }>()

  const containerRef = ref<HTMLDivElement>()
  const videoRef = ref<HTMLVideoElement>()
  const playerError = ref<string | null>(null)
  const errorDetail = ref<string>('')
  const showErrorDetail = ref(false)
  const copied = ref(false)
  const castScrubbing = ref(false)
  const castScrubValue = ref(0)

  function formatCastTime (seconds: number): string {
    const safe = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0
    const hrs = Math.floor(safe / 3600)
    const mins = Math.floor((safe % 3600) / 60)
    const secs = safe % 60
    if (hrs > 0) {
      return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`
    }
    return `${mins}:${secs.toString().padStart(2, '0')}`
  }

  function onCastSeekStart () {
    castScrubValue.value = props.castCurrentTime
    castScrubbing.value = true
  }

  function onCastSeekMove (val: number) {
    castScrubValue.value = val
  }

  function onCastSeekEnd () {
    const target = castScrubValue.value
    castScrubbing.value = false
    emit('cast-seek', target)
  }

  // Pause local <video> immediately whenever Chromecast takes over playback
  watch(() => props.isCasting, casting => {
    if (casting && videoRef.value && !videoRef.value.paused) {
      videoRef.value.pause()
    }
  })
  /**
   * True while the player is loading the source or buffering during playback.
   * Used to hide Shaka's big centered play button while the spinner is visible
   * (otherwise both overlap — most noticeable on mobile where autoplay is
   * blocked and the video stays paused after load).
   */
  const isBuffering = ref(false)

  /**
   * Whether the underlying <video> is currently paused. Starts paused (autoplay
   * may be blocked) and is kept in sync via the native play/pause/playing events.
   */
  const isPaused = ref(true)

  /**
   * Whether at least one frame is decoded and ready to display. Once true, a
   * paused player can always be started, so the centered play button must stay
   * reachable regardless of Shaka's buffering signal.
   */
  const hasFrame = ref(false)

  /**
   * Show the loading spinner (and hide the centered play button) only while the
   * player is genuinely loading: either the very first load before any frame is
   * ready, or an active rebuffer while playing. When the player is paused with a
   * frame ready (e.g. right after seeking into an unbuffered region) we must NOT
   * hide the play button — doing so deadlocks the UI: Shaka keeps the buffering
   * state set while paused, and the user can no longer click play to clear it.
   */
  const showSpinner = computed(() => isBuffering.value && (!isPaused.value || !hasFrame.value))

  /*
   * Shaka Player types are declared globally via `declare namespace shaka { ... }`
   * but the compiled vs UI d.ts files conflict when resolved through package.json "types".
   * Since Shaka is loaded dynamically for tree-shaking, we use `any` for module-level refs.
   * This is the recommended approach for dynamic Shaka imports in TypeScript.
   */
  let shakaLib: any = null
  let player: any = null
  let uiOverlay: any = null

  /*
   * ---- Mid-playback network recovery ------------------------------------
   * Shaka's default `streaming.failureCallback` only auto-retries LIVE
   * streams; on VOD any segment/playlist fetch that exhausts its retry
   * attempts (e.g. Shaka error 1003 NETWORK.TIMEOUT) becomes a CRITICAL
   * error and streaming halts for good. iOS/iPadOS — especially as an
   * installed PWA — routinely wedges in-flight connections when the app is
   * suspended, the screen locks, or WebKit reuses a dead connection pool,
   * so requests hang and time out even though the media is fine. We mark
   * those failures RECOVERABLE and keep retrying with capped backoff, and
   * we kick an immediate retry when the app returns to the foreground or
   * the network comes back.
   */

  /** Last known playback position — used to resume after a full re-init. */
  let lastPlaybackTime = 0
  /** Consecutive automatic recovery attempts since playback last progressed. */
  let recoveryAttempts = 0
  let recoveryTimer: ReturnType<typeof setTimeout> | null = null
  /** Give up on silent auto-recovery after this many attempts (~1 min) and
   *  show the error overlay; foreground/online events still auto-retry. */
  const MAX_AUTO_RECOVERY_ATTEMPTS = 8
  /** Re-entrancy guard: ignore retry clicks while an init is in flight. */
  let initializing = false

  function clearRecoveryTimer () {
    if (recoveryTimer !== null) {
      clearTimeout(recoveryTimer)
      recoveryTimer = null
    }
  }

  /**
   * Transient network failures worth retrying in place:
   * - 1003 TIMEOUT / 1002 HTTP_ERROR: request hung or the connection died
   *   (the iOS PWA suspend/wedge case).
   * - 1001 BAD_HTTP_STATUS only for 429/5xx (server hiccup, rate limit).
   * Auth failures (401/403) and non-network errors stay fatal.
   */
  function isRecoverableNetworkError (error: { category?: number, code?: number, data?: unknown }): boolean {
    if (!error || !shakaLib || error.category !== shakaLib.util.Error.Category.NETWORK) return false
    const codes = shakaLib.util.Error.Code
    if (error.code === codes.TIMEOUT || error.code === codes.HTTP_ERROR) return true
    if (error.code === codes.BAD_HTTP_STATUS) {
      const status = Array.isArray(error.data) ? error.data[1] : undefined
      return status === 429 || (typeof status === 'number' && status >= 500)
    }
    return false
  }

  /**
   * `streaming.failureCallback` — invoked by Shaka when streaming fails after
   * its own per-request retries. Downgrading severity to RECOVERABLE keeps
   * the streaming engine alive (position, buffer and UI state intact) and
   * `retryStreaming()` re-attempts from where playback stopped.
   */
  function onStreamingFailure (error: { severity?: number, category?: number, code?: number, data?: unknown }) {
    if (!isRecoverableNetworkError(error) || recoveryAttempts >= MAX_AUTO_RECOVERY_ATTEMPTS) {
      return // stays CRITICAL → onPlayerError shows the overlay
    }
    error.severity = shakaLib.util.Error.Severity.RECOVERABLE
    isBuffering.value = true
    const delay = Math.min(15_000, 1000 * 2 ** recoveryAttempts)
    recoveryAttempts++
    clearRecoveryTimer()
    recoveryTimer = setTimeout(() => {
      recoveryTimer = null
      if (player && !playerError.value) player.retryStreaming()
    }, delay)
  }

  /**
   * The app came back to the foreground / the network returned. On iOS this
   * is the moment a wedged connection can finally be replaced, so retry
   * immediately instead of waiting out the backoff — and if the fatal
   * overlay is showing, re-init automatically, resuming at the last position.
   */
  function nudgeRecovery () {
    if (document.visibilityState === 'hidden') return
    if (playerError.value) {
      void retry()
      return
    }
    if (recoveryTimer !== null && player) {
      clearRecoveryTimer()
      player.retryStreaming()
    }
  }

  /** Load shaka-player ES module (lazy) */
  async function loadShaka () {
    if (shakaLib) return shakaLib
    const mod = await import('shaka-player/dist/shaka-player.ui')
    shakaLib = mod.default ?? mod
    return shakaLib
  }

  /**
   * Initialize Shaka Player and attach to video element.
   * @param resumeAt Resume playback at this position (seconds) — used by
   *                 retry so recovery continues where the error happened.
   */
  async function initPlayer (resumeAt = 0) {
    if (initializing) return
    initializing = true
    playerError.value = null
    isBuffering.value = true
    hasFrame.value = false
    isPaused.value = true
    recoveryAttempts = 0
    clearRecoveryTimer()

    try {
      const lib = await loadShaka()

      // Install polyfills (call once per page, safe to call multiple times)
      lib.polyfill.installAll()

      if (!lib.Player.isBrowserSupported()) {
        throw new Error('Your browser does not support video playback.')
      }

      // Destroy previous instance if any (e.g., on src change)
      await destroyPlayer()

      // Create player and attach to video element
      const p = new lib.Player()
      await p.attach(videoRef.value!)
      player = p

      // Configure networking: send credentials only for authenticated CDN requests
      if (props.crossorigin === 'use-credentials') {
        player.getNetworkingEngine()?.registerRequestFilter((_type: number, request: { allowCrossSiteCredentials: boolean }) => {
          request.allowCrossSiteCredentials = true
        })
      }

      // Configure player defaults
      player.configure({
        streaming: {
          // Buffer goals — reasonable defaults for direct file playback
          bufferingGoal: 30,
          rebufferingGoal: 2,
          // Retry parameters
          retryParameters: {
            maxAttempts: 3,
            baseDelay: 1000,
            backoffFactor: 2,
            fuzzFactor: 0.5,
          },
          // Self-heal transient network failures instead of dying (VOD
          // failures are fatal by default in Shaka; see recovery block above).
          failureCallback: onStreamingFailure,
        },
      })

      // Attach Shaka UI controls
      const overlay = new lib.ui.Overlay(
        player,
        containerRef.value!,
        videoRef.value!,
      )

      // Configure UI controls (include 'remote' ONLY on Apple AirPlay devices so
      // Chromium does not render a duplicate generic RemotePlayback button)
      overlay.configure({
        addSeekBar: true,
        controlPanelElements: [
          'play_pause',
          'time_and_duration',
          'spacer',
          'mute',
          'volume',
          ...(props.enableAirPlay ? ['remote'] : []),
          'fullscreen',
          'overflow_menu',
        ],
        overflowMenuButtons: [
          'quality',
          'playback_rate',
          'picture_in_picture',
        ],
      })

      uiOverlay = overlay

      // Error listener
      player.addEventListener('error', onPlayerError)
      // Buffering listener — keep the play button hidden while the spinner shows
      player.addEventListener('buffering', onBuffering)

      // Load the media source (resuming at the last position on retry)
      await player.load(props.src, resumeAt > 0.25 ? resumeAt : undefined)

      // Auto-play immediately after load (unless already casting to TV)
      if (videoRef.value && !props.isCasting) {
        try {
          await videoRef.value.play()
        } catch {
          // Autoplay blocked by browser policy — user must click play manually
        }
      }
    } catch (error: unknown) {
      if (handOverStreamFailure(error)) return
      const message = error instanceof Error ? error.message : 'Failed to initialize video player'
      playerError.value = message
      errorDetail.value = formatErrorDetail(error)
      emit('error', message)
      console.error('[ShakaVideoPlayer] Init error:', error)
    } finally {
      initializing = false
    }
  }

  /**
   * A token-signed source that fails for good is the parent's to fix: its
   * token may have been rejected, and the parent can renew it or change to
   * the cookie-backed URL. Either way `src` changes and the watcher below
   * reloads at the same position, so no error overlay is shown here.
   */
  function handOverStreamFailure (error: unknown): boolean {
    if (!isStreamUrl(props.src)) return false
    console.warn('[ShakaVideoPlayer] Signed source failed, asking the page for another:', formatErrorDetail(error))
    isBuffering.value = true
    emit('stream-rejected')
    return true
  }

  /** Handle Shaka error events */
  function onPlayerError (event: Event) {
    const detail = (event as CustomEvent).detail
    // RECOVERABLE = the failure callback scheduled an automatic retry:
    // keep the spinner up, never surface the fatal overlay for it.
    if (detail?.severity === shakaLib?.util.Error.Severity.RECOVERABLE) {
      console.warn('[ShakaVideoPlayer] Recoverable network error, auto-retrying:', detail)
      return
    }
    if (handOverStreamFailure(detail)) return
    const code = detail?.code ?? 'UNKNOWN'
    const message = `Playback error (code: ${code})`
    playerError.value = message
    errorDetail.value = formatErrorDetail(detail)
    emit('error', message)
    console.error('[ShakaVideoPlayer] Shaka error:', detail)
  }

  /** Track Shaka buffering state to hide the centered play button while loading */
  function onBuffering (event: Event) {
    isBuffering.value = !!(event as Event & { buffering?: boolean }).buffering
  }

  /** Build a human-readable string with full error info for debugging */
  function formatErrorDetail (error: unknown): string {
    const lines: string[] = [
      `Timestamp: ${new Date().toISOString()}`,
      `Source: ${props.src}`,
      `User-Agent: ${navigator.userAgent}`,
      '',
    ]

    if (error && typeof error === 'object') {
      const e = error as Record<string, unknown>
      if (e.code != null) lines.push(`Code: ${e.code}`)
      if (e.category != null) lines.push(`Category: ${e.category}`)
      if (e.severity != null) lines.push(`Severity: ${e.severity}`)
      if (e.message) lines.push(`Message: ${e.message}`)
      if (e.data) {
        try {
          lines.push(`Data: ${JSON.stringify(e.data, null, 2)}`)
        } catch {
          lines.push(`Data: ${String(e.data)}`)
        }
      }
      if (e.name) lines.push(`Name: ${e.name}`)
      if (e.stack) lines.push(`\nStack:\n${e.stack}`)
    } else {
      lines.push(`Error: ${String(error)}`)
    }

    // Stream tokens are bearer credentials; never expose them in copyable text
    return lines.join('\n').replace(/\/stream\/[^/\s"]+\//g, '/stream/<redacted>/')
  }

  /** Copy error detail to clipboard */
  async function copyErrorDetail () {
    try {
      await navigator.clipboard.writeText(errorDetail.value)
      copied.value = true
      setTimeout(() => {
        copied.value = false
      }, 2000)
    } catch {
      // Fallback: select text if clipboard API is unavailable
    }
  }

  /** Forward timeupdate events */
  function onTimeUpdate () {
    if (videoRef.value) {
      if (videoRef.value.currentTime > 0) {
        lastPlaybackTime = videoRef.value.currentTime
      }
      emit('timeupdate', videoRef.value.currentTime, videoRef.value.duration || 0)
    }
  }

  /** Retry loading the current source, resuming at the last known position */
  async function retry () {
    await initPlayer(lastPlaybackTime)
  }

  /** Cleanly destroy the Shaka player instance */
  async function destroyPlayer () {
    clearRecoveryTimer()
    try {
      if (uiOverlay) {
        uiOverlay.destroy()
        uiOverlay = null
      }
    } catch {
      uiOverlay = null
    }
    if (player) {
      player.removeEventListener('error', onPlayerError)
      player.removeEventListener('buffering', onBuffering)
      try {
        await player.destroy()
      } catch {
        // Ignore teardown errors if the element was mid-AirPlay disconnect
      }
      player = null
    }
  }

  // Expose methods for parent component usage
  defineExpose({
    /** Seek to a specific time in seconds */
    seekTo: (time: number) => {
      if (videoRef.value) videoRef.value.currentTime = time
    },
    /** Read current playback position in seconds */
    getCurrentTime: () => videoRef.value?.currentTime ?? lastPlaybackTime,
    /** Pause playback */
    pause: () => videoRef.value?.pause(),
    /** Resume playback */
    play: () => videoRef.value?.play(),
    /** True while the video is playing on a remote receiver (AirPlay) */
    isRemotePlaybackActive: () => {
      const video = videoRef.value as (HTMLVideoElement & { webkitCurrentPlaybackTargetIsWireless?: boolean }) | undefined
      return Boolean(video?.webkitCurrentPlaybackTargetIsWireless) || video?.remote?.state === 'connected'
    },
  })

  // Watch for src / crossorigin / AirPlay control changes
  watch(
    [() => props.src, () => props.crossorigin, () => props.enableAirPlay],
    async ([newSrc, newCross, newAirPlay], [oldSrc, oldCross, oldAirPlay]) => {
      if (!newSrc) return
      // The same content under another authorization (a renewed token, or the
      // cookie-backed URL instead of the signed one): keep the position.
      const sameContent = mediaTargetKey(newSrc) === mediaTargetKey(oldSrc)
      if (newCross !== oldCross || newAirPlay !== oldAirPlay) {
        await initPlayer(sameContent ? lastPlaybackTime : 0)
        return
      }
      if (newSrc !== oldSrc) {
        const resumeAt = sameContent ? lastPlaybackTime : 0
        const wasPlaying = sameContent && !!videoRef.value && !videoRef.value.paused
        lastPlaybackTime = resumeAt
        recoveryAttempts = 0
        clearRecoveryTimer()
        if (player) {
          try {
            playerError.value = null
            await player.load(newSrc, resumeAt > 0.25 ? resumeAt : undefined)
            if (wasPlaying && !props.isCasting) {
              await videoRef.value?.play().catch(() => {})
            }
          } catch {
            // If load fails, try full re-init
            await initPlayer(resumeAt)
          }
        } else {
          await initPlayer(resumeAt)
        }
      }
    },
  )

  onMounted(() => {
    initPlayer()
    // iOS suspends the PWA's network stack in the background; when the app
    // returns to the foreground (or connectivity comes back) retry right
    // away instead of waiting out the backoff — and revive a fatally-errored
    // player automatically at the last position.
    window.addEventListener('online', nudgeRecovery)
    window.addEventListener('pageshow', nudgeRecovery)
    document.addEventListener('visibilitychange', nudgeRecovery)
  })

  /** True when this player's <video> is the active Picture-in-Picture element */
  function isInPictureInPicture (): boolean {
    const video = videoRef.value
    if (!video) return false
    if (document.pictureInPictureElement === video) return true
    // Safari/iOS uses a non-standard presentation mode flag
    return (video as { webkitPresentationMode?: string }).webkitPresentationMode === 'picture-in-picture'
  }

  /**
   * Keep a Picture-in-Picture video playing across SPA navigation.
   *
   * When the user navigates away while PiP is open, Vue would unmount this
   * component and remove the <video> from the DOM, which closes the PiP window.
   * To avoid that, we move the <video> into a hidden, persistent host appended
   * to <body> *before* Vue tears the component down. Vue unmounts nested
   * children without removing them individually, so once the node is reparented
   * it survives and the PiP keeps playing. We keep the Shaka player alive and
   * tear everything down only when the user finally closes PiP.
   *
   * @returns true if the video was handed off (caller must skip destroyPlayer).
   */
  function handoffToPictureInPicture (): boolean {
    const video = videoRef.value
    if (!video || !isInPictureInPicture()) return false

    const host = document.createElement('div')
    host.dataset.pipOrphan = 'true'
    host.style.cssText = 'position:fixed;left:-99999px;top:0;width:1px;height:1px;overflow:hidden;'
    document.body.append(host)
    host.append(video)

    let cleaned = false
    const cleanup = async () => {
      if (cleaned) return
      cleaned = true
      video.removeEventListener('leavepictureinpicture', cleanup)
      // Make sure the PiP window is actually closed (it may still be open when
      // cleanup is triggered programmatically rather than by the user).
      try {
        if (document.pictureInPictureElement === video) {
          await document.exitPictureInPicture()
        } else if ((video as { webkitPresentationMode?: string }).webkitPresentationMode === 'picture-in-picture') {
          (video as { webkitSetPresentationMode?: (mode: string) => void }).webkitSetPresentationMode?.('inline')
        }
      } catch { /* PiP already closed */ }
      await destroyPlayer()
      host.remove()
    }
    // Expose cleanup so a freshly-mounted player can close this orphan when it
    // starts playing.
    ;(host as { _pipCleanup?: () => Promise<void> })._pipCleanup = cleanup
    video.addEventListener('leavepictureinpicture', cleanup)
    return true
  }

  /**
   * Close any Picture-in-Picture window that survived a previous navigation
   * (an orphaned <video> parked in <body>). Called when a fresh player starts
   * playing so the old PiP doesn't keep running alongside the new video.
   */
  async function closeOrphanedPipPlayers () {
    const hosts = document.querySelectorAll('[data-pip-orphan="true"]')
    for (const host of hosts) {
      await (host as { _pipCleanup?: () => Promise<void> })._pipCleanup?.()
    }
  }

  /** Video started playing — clear the spinner and close any orphaned PiP */
  function onPlaying () {
    isBuffering.value = false
    isPaused.value = false
    hasFrame.value = true
    // Playback progressed — reset the auto-recovery backoff window.
    recoveryAttempts = 0
    // A handed-off (orphaned) <video> keeps Vue's leftover @playing listener
    // attached even after unmount, because we keep the node alive in <body>.
    // Guard against it: only a live, in-page player should close previous
    // orphans — otherwise the orphan would close (and stop) itself.
    if (videoRef.value?.closest('[data-pip-orphan="true"]')) return
    void closeOrphanedPipPlayers()
  }

  /** Native play event — the user (or autoplay) started playback */
  function onPlay () {
    isPaused.value = false
    emit('play')
  }

  /** Native pause event — keep the play button reachable while paused */
  function onPause () {
    isPaused.value = true
    emit('pause')
  }

  /** Playback ended — treat as paused so the replay/play button is shown */
  function onEnded () {
    isPaused.value = true
    isBuffering.value = false
    emit('ended')
  }

  /** Enough data buffered to play — a frame is ready, drop the spinner */
  function onCanPlay () {
    hasFrame.value = true
    isBuffering.value = false
  }

  /** First frame decoded — mark it ready so the play button stays available */
  function onLoadedData () {
    hasFrame.value = true
    isBuffering.value = false
  }

  /**
   * A seek finished. The target frame is now displayed, so a paused player must
   * be startable again. Clear the buffering flag whenever the media can already
   * play through, and always record that a frame is available.
   */
  function onSeeked () {
    const video = videoRef.value
    if (!video) return
    hasFrame.value = true
    // HAVE_FUTURE_DATA (3) or better means we can resume without rebuffering.
    if (video.paused || video.readyState >= 3) {
      isBuffering.value = false
    }
  }

  /** The element ran out of buffered data and is waiting — show the spinner */
  function onWaiting () {
    isBuffering.value = true
  }

  onBeforeUnmount(async () => {
    window.removeEventListener('online', nudgeRecovery)
    window.removeEventListener('pageshow', nudgeRecovery)
    document.removeEventListener('visibilitychange', nudgeRecovery)
    // If the video is in Picture-in-Picture, keep it alive across navigation
    // instead of destroying it.
    if (handoffToPictureInPicture()) return
    await destroyPlayer()
  })
</script>

<style scoped>
  .shaka-player-container {
    aspect-ratio: 16 / 9;
    width: 100%;
    position: relative;
  }

  .shaka-video {
    display: block;
    object-fit: contain;
    background: black;
  }

  .shaka-cast-fab {
    top: 12px;
    right: 12px;
    z-index: 6;
    background: rgba(16, 19, 26, 0.72) !important;
    color: #ffffff !important;
    backdrop-filter: blur(6px);
  }

  .shaka-cast-overlay {
    inset: 0;
    z-index: 8;
    background: #10131a;
    overflow: hidden;
  }

  .shaka-cast-backdrop {
    inset: 0;
    background-position: center;
    background-size: cover;
    filter: blur(22px) brightness(0.32);
    transform: scale(1.1);
    z-index: 1;
  }
</style>

<style>
  /*
   * Shaka UI overrides — keep the player controls visually consistent
   * with the EarnLumens dark theme. These are global because Shaka
   * injects its UI elements outside scoped component boundaries.
   */
  .shaka-player-container .shaka-controls-container {
    /* Ensure controls sit above poster/overlays */
    z-index: 2;
  }

  /*
   * While loading/buffering, Shaka shows its spinner. Hide the big centered
   * play button during that window so it doesn't overlap the spinner. Most
   * visible on mobile (iOS/Android), where autoplay is blocked and the video
   * stays paused after load — once buffering ends the play button reappears
   * so the user can tap to start.
   *
   * Driven by `showSpinner`, which is only true while the player is genuinely
   * loading (first load, or an active rebuffer during playback) — never while
   * paused with a frame ready. That keeps the play button reachable after a
   * seek, instead of leaving the frame visible with no way to resume.
   */
  .shaka-player-container.shaka-is-buffering .shaka-play-button-container,
  .shaka-player-container.shaka-is-buffering .shaka-play-button {
    display: none !important;
  }

  /*
   * Paused with a frame ready (e.g. after seeking into an unbuffered region):
   * Shaka may still report a buffering state, but we don't want a spinner here.
   * Hide it so the user sees only the centered play button and can resume.
   */
  .shaka-player-container.shaka-hide-spinner .shaka-spinner-container {
    display: none !important;
  }
</style>
