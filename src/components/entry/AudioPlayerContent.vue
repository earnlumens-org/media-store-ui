<!--
  Audio Player Content (Internal component)

  Shared content between bottom sheet and dialog variants.
  Contains the actual player UI and controls.
-->
<template>
  <!-- Header -->
  <v-toolbar color="transparent" density="compact">
    <v-btn
      aria-label="Close"
      icon="mdi-chevron-down"
      variant="text"
      @click="$emit('close')"
    />

    <v-toolbar-title class="text-body-1">
      <template v-if="entry">{{ entry.title }}</template>
      <v-skeleton-loader v-else type="text" width="150" />
    </v-toolbar-title>

    <template #append>
      <v-btn
        v-if="entry && !entry.locked"
        aria-label="Open details"
        icon="mdi-open-in-new"
        variant="text"
        @click="$emit('open-details')"
      />
    </template>
  </v-toolbar>

  <v-divider />

  <!-- Loading State -->
  <template v-if="loading">
    <v-card-text class="text-center pa-6">
      <v-skeleton-loader class="mx-auto rounded-lg" height="200" type="image" width="200" />
      <v-skeleton-loader class="mt-4 mx-auto" type="heading" width="180" />
      <v-skeleton-loader class="mt-2 mx-auto" type="text" width="120" />
      <div class="d-flex justify-center ga-4 mt-6">
        <v-skeleton-loader type="avatar" />
        <v-skeleton-loader type="avatar" />
        <v-skeleton-loader type="avatar" />
      </div>
    </v-card-text>
  </template>

  <!-- Error State -->
  <template v-else-if="error">
    <v-card-text class="text-center pa-6">
      <v-icon color="error" size="64">mdi-alert-circle-outline</v-icon>
      <p class="text-body-1 mt-4">{{ errorMessage }}</p>
      <v-btn
        class="mt-4"
        color="primary"
        prepend-icon="mdi-refresh"
        variant="flat"
        @click="$emit('close')"
      >
        Close
      </v-btn>
    </v-card-text>
  </template>

  <!-- Locked Content State -->
  <template v-else-if="entry?.locked">
    <v-card-text class="text-center pa-6">
      <!-- Artwork with lock overlay -->
      <v-sheet
        class="mx-auto rounded-xl d-flex align-center justify-center position-relative overflow-hidden"
        color="red-lighten-4"
        height="200"
        width="200"
      >
        <v-img
          v-if="entry.thumbnailUrl"
          class="w-100 h-100 position-absolute opacity-40"
          cover
          sizes="100vw"
          :src="entry.thumbnailUrl"
          :srcset="entry.thumbnailSrcset"
        />
        <v-icon color="grey-darken-2" size="80">mdi-lock</v-icon>
      </v-sheet>

      <h3 class="text-h6 mt-4">{{ entry.title }}</h3>
      <div class="d-flex align-center justify-center">
        <router-link class="text-body-2 text-medium-emphasis text-decoration-none" style="color: inherit" :to="`/${entry.authorName}`">{{ entry.authorName }}</router-link>
        <v-avatar
          v-if="getProfileBadgeSrc(entry.profileBadge)"
          class="ms-1 flex-shrink-0"
          color="transparent"
          size="16"
        >
          <v-img :src="getProfileBadgeSrc(entry.profileBadge)" />
        </v-avatar>
      </div>

      <v-alert
        class="mt-4 text-left"
        density="compact"
        type="info"
        variant="tonal"
      >
        This audio is premium content. Unlock it to start listening.
      </v-alert>

      <v-btn
        block
        class="mt-4"
        color="primary"
        prepend-icon="mdi-lock-open-variant"
        size="large"
        variant="flat"
        @click="$emit('navigate-preview')"
      >
        Unlock Content
      </v-btn>
    </v-card-text>
  </template>

  <!-- Success State - Player -->
  <template v-else-if="entry">
    <v-card-text class="pa-4">
      <!-- Hidden native audio element -->
      <audio
        ref="audioRef"
        :crossorigin="audioCrossorigin"
        preload="metadata"
        :src="mediaUrl"
        x-webkit-airplay="allow"
        @ended="onEnded"
        @error="onAudioError"
        @loadedmetadata="onLoadedMetadata"
        @pause="onAudioPause"
        @play="onAudioPlay"
        @timeupdate="onTimeUpdate"
      />

      <!-- Artwork -->
      <v-sheet
        class="mx-auto rounded-xl overflow-hidden"
        elevation="4"
        height="200"
        width="200"
      >
        <v-img
          v-if="entry.thumbnailUrl"
          class="h-100"
          cover
          sizes="200px"
          :src="entry.thumbnailUrl"
          :srcset="entry.thumbnailSrcset"
        >
          <template #placeholder>
            <v-sheet
              class="h-100 d-flex align-center justify-center"
              color="red-lighten-4"
            >
              <v-icon color="grey-darken-2" size="64">mdi-music</v-icon>
            </v-sheet>
          </template>
        </v-img>
        <v-sheet
          v-else
          class="h-100 d-flex align-center justify-center"
          color="red-lighten-4"
        >
          <v-icon color="grey-darken-2" size="64">mdi-music</v-icon>
        </v-sheet>
      </v-sheet>

      <!-- Title & Author -->
      <div class="text-center mt-4">
        <h3 class="text-h6 font-weight-bold">{{ entry.title }}</h3>
        <div class="d-flex align-center justify-center">
          <router-link class="text-body-2 text-medium-emphasis text-decoration-none" style="color: inherit" :to="`/${entry.authorName}`">{{ entry.authorName }}</router-link>
          <v-avatar
            v-if="getProfileBadgeSrc(entry.profileBadge)"
            class="ms-1 flex-shrink-0"
            color="transparent"
            size="16"
          >
            <v-img :src="getProfileBadgeSrc(entry.profileBadge)" />
          </v-avatar>
        </div>
      </div>

      <!-- AirPlay / Chromecast active indicator -->
      <div v-if="isCastingThisEntry" class="d-flex justify-center mt-2">
        <v-chip
          closable
          color="primary"
          prepend-icon="mdi-cast-connected"
          size="x-small"
          variant="tonal"
          @click:close="stopCasting"
        >
          {{ $t('Cast.playingOn', { device: castDeviceName || 'Chromecast' }) }}
        </v-chip>
      </div>
      <div v-else-if="isAirPlayActive" class="d-flex justify-center mt-2">
        <v-chip color="primary" prepend-icon="mdi-broadcast" size="x-small" variant="tonal">
          {{ $t('Cast.airplayActive') }}
        </v-chip>
      </div>

      <!-- Progress Slider -->
      <div class="mt-4">
        <v-slider
          v-model="currentTime"
          color="primary"
          hide-details
          :max="duration"
          :min="0"
          thumb-size="12"
          track-size="4"
          @end="onSliderEnd"
          @start="onSliderStart"
        />
        <div class="d-flex justify-space-between text-caption text-medium-emphasis mt-1">
          <span>{{ formatTime(currentTime) }}</span>
          <span>{{ formatTime(duration) }}</span>
        </div>
      </div>

      <!-- Main Controls -->
      <div class="d-flex align-center justify-center ga-2 mt-2">
        <!-- Skip Back 15s -->
        <v-btn
          aria-label="Skip back 15 seconds"
          icon="mdi-rewind-15"
          size="small"
          variant="text"
          @click="skipBack"
        />

        <!-- Previous (only with queue) -->
        <v-btn
          v-if="hasQueue"
          aria-label="Previous track"
          :disabled="!canGoPrev"
          icon="mdi-skip-previous"
          variant="text"
          @click="$emit('prev')"
        />

        <!-- Play/Pause -->
        <v-btn
          :aria-label="effectiveIsPlaying ? 'Pause' : 'Play'"
          color="primary"
          :icon="effectiveIsPlaying ? 'mdi-pause' : 'mdi-play'"
          size="x-large"
          variant="flat"
          @click="togglePlay"
        />

        <!-- Next (only with queue) -->
        <v-btn
          v-if="hasQueue"
          aria-label="Next track"
          :disabled="!canGoNext"
          icon="mdi-skip-next"
          variant="text"
          @click="$emit('next')"
        />

        <!-- Skip Forward 15s -->
        <v-btn
          aria-label="Skip forward 15 seconds"
          icon="mdi-fast-forward-15"
          size="small"
          variant="text"
          @click="skipForward"
        />
      </div>

      <!-- Secondary Controls -->
      <div class="d-flex align-center justify-center ga-1 mt-4">
        <!-- Playback Speed -->
        <v-menu>
          <template #activator="{ props: menuProps }">
            <v-btn
              v-bind="menuProps"
              size="small"
              variant="text"
            >
              {{ playbackSpeed }}x
            </v-btn>
          </template>
          <v-list density="compact">
            <v-list-item
              v-for="speed in playbackSpeeds"
              :key="speed"
              :active="playbackSpeed === speed"
              @click="playbackSpeed = speed"
            >
              <v-list-item-title>{{ speed }}x</v-list-item-title>
            </v-list-item>
          </v-list>
        </v-menu>

        <v-divider class="mx-2" vertical />

        <!-- Share -->
        <v-btn
          :aria-label="$t('Common.share')"
          icon="mdi-share-variant"
          size="small"
          variant="text"
          @click="onShare"
        />

        <!-- Save/Bookmark -->
        <v-btn
          :aria-label="isSaved ? $t('Common.removeFromSaved') : $t('Common.save')"
          :color="isSaved ? 'primary' : undefined"
          :icon="isSaved ? 'mdi-bookmark' : 'mdi-bookmark-outline'"
          size="small"
          variant="text"
          @click="isSaved = !isSaved"
        />

        <!-- Google Chromecast (shown only on Chromium when Cast devices are available or connected) -->
        <v-btn
          v-if="isChromecastCapable && (isCastAvailable || isCasting)"
          :aria-label="isCastingThisEntry ? $t('Cast.disconnect') : $t('Cast.castToDevice')"
          :color="isCastingThisEntry ? 'primary' : undefined"
          :icon="isCastingThisEntry || isCastConnecting ? 'mdi-cast-connected' : 'mdi-cast'"
          :loading="isCastConnecting"
          size="small"
          :title="isCastingThisEntry ? $t('Cast.disconnect') : $t('Cast.castToDevice')"
          variant="text"
          @click="onCastAudioClick"
        />

        <!-- Apple AirPlay (shown only on Apple devices when a receiver is available or active) -->
        <v-btn
          v-if="isAirPlayCapable && (isAirPlayAvailable || isAirPlayActive)"
          :aria-label="$t('Cast.airplay')"
          :color="isAirPlayActive ? 'primary' : undefined"
          icon
          size="small"
          :title="$t('Cast.airplay')"
          variant="text"
          @click="openAirPlayPicker"
        >
          <svg aria-hidden="true" fill="currentColor" height="20" viewBox="0 0 24 24" width="20">
            <path d="M6 22h12l-6-6-6 6zM21 3H3c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h4v-2H3V5h18v12h-4v2h4c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2z" />
          </svg>
        </v-btn>
      </div>
    </v-card-text>
  </template>
</template>

<script setup lang="ts">
  import type { EntryModel } from '@/api/api'

  import { computed, onBeforeUnmount, ref, watch } from 'vue'

  import { useAirPlayAudio } from '@/composables/useAirPlayAudio'
  import { useAirPlayStreamSource } from '@/composables/useAirPlayStreamSource'
  import { RemotePlaybackDeniedError, useChromecast } from '@/composables/useChromecast'
  import { useMediaSession } from '@/composables/useMediaSession'
  import { useRemotePlaybackCapability } from '@/composables/useRemotePlaybackCapability'
  import { cdnMediaUrl } from '@/config/env'
  import { getProfileBadgeSrc } from '@/lib/profileBadge'
  import { showGlobalNotification } from '@/services/globalNotification'
  import { useTenantStore } from '@/stores/tenant'

  interface Props {
    entry: EntryModel | null
    loading: boolean
    error: boolean
    errorMessage: string
    queueIds?: string[]
    currentIndex?: number
  }

  const props = withDefaults(defineProps<Props>(), {
    queueIds: () => [],
    currentIndex: 0,
  })

  const emit = defineEmits<{
    'close': []
    'open-details': []
    'navigate-preview': []
    'prev': []
    'next': []
  }>()

  // Player state
  const tenantStore = useTenantStore()
  const audioRef = ref<HTMLAudioElement | null>(null)
  const { isAirPlayCapable, isChromecastCapable } = useRemotePlaybackCapability()
  const { isAirPlayAvailable, isAirPlayActive, openAirPlayPicker } = useAirPlayAudio(audioRef, {
    enabled: isAirPlayCapable,
  })
  // Signed, cookie-free source for AirPlay; keeps the position when it changes.
  const airPlaySource = useAirPlayStreamSource({
    pickUrl: urls => urls.mediaUrl,
    mediaElement: audioRef,
    isRemoteActive: () => isAirPlayActive.value,
  })
  const {
    isCastAvailable,
    isCasting,
    isConnecting: isCastConnecting,
    deviceName: castDeviceName,
    castEntryId,
    remoteIsPaused,
    remoteCurrentTime,
    remoteDuration,
    remoteFinishedSeq,
    startOrManageCast,
    togglePlayPause: castTogglePlayPause,
    seekTo: castSeekTo,
    stopCasting,
  } = useChromecast()
  const airPlayStreamUrl = airPlaySource.streamUrl
  const airPlayUrlReady = ref(!isAirPlayCapable.value)
  const isPlaying = ref(false)
  const isCastingThisEntry = computed(() =>
    isChromecastCapable.value && isCasting.value && Boolean(props.entry && !props.entry.locked) && castEntryId.value === props.entry?.id,
  )
  const effectiveIsPlaying = computed(() =>
    isCastingThisEntry.value ? !remoteIsPaused.value : isPlaying.value,
  )
  const currentTime = ref(0)
  const playbackSpeed = ref(1)
  const isSaved = ref(false)
  const isSeeking = ref(false)
  const audioDuration = ref(0)

  watch(
    () => [props.entry?.id, props.entry?.locked] as const,
    async ([id, locked]) => {
      airPlaySource.close()
      if (!isAirPlayCapable.value || !id || locked) {
        airPlayUrlReady.value = true
        return
      }
      airPlayUrlReady.value = false
      try {
        await airPlaySource.open(id)
      } catch {
        // Graceful fallback to local cookie-backed URL
      } finally {
        if (props.entry?.id === id) {
          airPlayUrlReady.value = true
        }
      }
    },
    { immediate: true },
  )

  // CDN URL for actual media content (atomic signed URL on AirPlay devices)
  const mediaUrl = computed(() => {
    if (!props.entry || props.entry.locked) return undefined
    if (isAirPlayCapable.value) {
      if (!airPlayUrlReady.value) return undefined
      if (airPlayStreamUrl.value) return airPlayStreamUrl.value
    }
    return cdnMediaUrl(props.entry.id)
  })

  const audioCrossorigin = computed<'' | 'anonymous' | 'use-credentials'>(() =>
    isAirPlayCapable.value && airPlayStreamUrl.value ? 'anonymous' : 'use-credentials',
  )

  // Playback speed options
  const playbackSpeeds = [0.5, 0.75, 1, 1.25, 1.5, 2]

  // Duration: prefer remote Cast duration when casting, else audio element's actual duration
  const duration = computed(() =>
    (isCastingThisEntry.value && remoteDuration.value > 0)
      ? remoteDuration.value
      : (audioDuration.value || props.entry?.durationSec || 0),
  )

  // Queue state
  const hasQueue = computed(() => props.queueIds.length > 1)
  const canGoPrev = computed(() => props.currentIndex > 0)
  const canGoNext = computed(() => props.currentIndex < props.queueIds.length - 1)

  watch(remoteCurrentTime, newRemoteTime => {
    if (isCastingThisEntry.value && !isSeeking.value) {
      currentTime.value = newRemoteTime
    }
  })

  // Auto-advance queue when Chromecast finishes playing the current track (IDLE + FINISHED)
  watch(remoteFinishedSeq, () => {
    if (isCastingThisEntry.value && hasQueue.value && canGoNext.value) {
      emit('next')
    }
  })

  async function launchSheetAudioCast (startTime: number) {
    if (!props.entry || props.entry.locked) return
    const item = props.entry
    try {
      audioRef.value?.pause()
      await startOrManageCast({
        entryId: item.id,
        title: item.title,
        authorName: item.authorName,
        thumbnailUrl: item.thumbnailUrl,
        mediaType: 'audio',
        startTime,
        onDisconnectResume: lastTime => {
          if (audioRef.value && lastTime > 0) {
            audioRef.value.currentTime = lastTime
            currentTime.value = lastTime
          }
        },
        onUnavailable: () => showGlobalNotification('Cast.notAvailable'),
      })
    } catch (err) {
      console.error('[AudioPlayerContent] Failed to start Chromecast audio:', err)
      showGlobalNotification(err instanceof RemotePlaybackDeniedError ? 'Cast.notAvailable' : 'Cast.errorLoading')
    }
  }

  async function onCastAudioClick () {
    if (!props.entry || props.entry.locked) return
    if (isCastingThisEntry.value) {
      stopCasting()
      return
    }
    await launchSheetAudioCast(currentTime.value)
  }

  // If queue advances to a new unlocked track while casting, hand it off automatically to TV
  watch(
    () => [props.entry?.id, props.entry?.locked] as const,
    ([newId, locked], [oldId]) => {
      if (
        isChromecastCapable.value
        && isCasting.value
        && newId
        && newId !== oldId
        && !locked
        && castEntryId.value !== newId
      ) {
        currentTime.value = 0
        void launchSheetAudioCast(0)
      }
    },
  )

  useMediaSession({
    metadata: computed(() => (props.entry && !props.entry.locked)
      ? {
        title: props.entry.title,
        artist: props.entry.authorName,
        album: tenantStore.displayName,
        thumbnailUrl: props.entry.thumbnailUrl,
        thumbnailSrcset: props.entry.thumbnailSrcset,
      }
      : null),
    onPlay: () => {
      if (isCastingThisEntry.value) {
        if (remoteIsPaused.value) castTogglePlayPause()
      } else {
        void audioRef.value?.play()
      }
    },
    onPause: () => {
      if (isCastingThisEntry.value) {
        if (!remoteIsPaused.value) castTogglePlayPause()
      } else {
        audioRef.value?.pause()
      }
    },
    onSeekBackward: offset => {
      if (isCastingThisEntry.value) {
        castSeekTo(Math.max(0, remoteCurrentTime.value - offset))
        return
      }
      const audio = audioRef.value
      if (!audio) return
      audio.currentTime = Math.max(0, audio.currentTime - offset)
      currentTime.value = audio.currentTime
    },
    onSeekForward: offset => {
      if (isCastingThisEntry.value) {
        castSeekTo(Math.min(duration.value || Infinity, remoteCurrentTime.value + offset))
        return
      }
      const audio = audioRef.value
      if (!audio) return
      audio.currentTime = Math.min(duration.value || Infinity, audio.currentTime + offset)
      currentTime.value = audio.currentTime
    },
    onSeekTo: sec => {
      if (isCastingThisEntry.value) {
        castSeekTo(sec)
        return
      }
      const audio = audioRef.value
      if (!audio) return
      audio.currentTime = sec
      currentTime.value = sec
    },
    onPreviousTrack: () => {
      if (hasQueue.value && canGoPrev.value) emit('prev')
    },
    onNextTrack: () => {
      if (hasQueue.value && canGoNext.value) emit('next')
    },
  })

  // Format time as MM:SS or HH:MM:SS
  function formatTime (seconds: number): string {
    const hrs = Math.floor(seconds / 3600)
    const mins = Math.floor((seconds % 3600) / 60)
    const secs = Math.floor(seconds % 60)

    if (hrs > 0) {
      return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`
    }
    return `${mins}:${secs.toString().padStart(2, '0')}`
  }

  // Controls
  function togglePlay () {
    if (isCastingThisEntry.value) {
      castTogglePlayPause()
      return
    }
    const audio = audioRef.value
    if (!audio) return
    if (isPlaying.value) {
      audio.pause()
    } else {
      audio.play()
    }
  }

  function skipBack () {
    if (isCastingThisEntry.value) {
      const target = Math.max(0, currentTime.value - 15)
      currentTime.value = target
      castSeekTo(target)
      return
    }
    const audio = audioRef.value
    if (!audio) return
    audio.currentTime = Math.max(0, audio.currentTime - 15)
    currentTime.value = audio.currentTime
  }

  function skipForward () {
    if (isCastingThisEntry.value) {
      const target = Math.min(duration.value || Infinity, currentTime.value + 15)
      currentTime.value = target
      castSeekTo(target)
      return
    }
    const audio = audioRef.value
    if (!audio) return
    audio.currentTime = Math.min(duration.value, audio.currentTime + 15)
    currentTime.value = audio.currentTime
  }

  // Slider interaction handlers
  function onSliderStart () {
    isSeeking.value = true
  }

  function onSliderEnd () {
    if (isCastingThisEntry.value) {
      castSeekTo(currentTime.value)
      isSeeking.value = false
      return
    }
    const audio = audioRef.value
    if (audio) {
      audio.currentTime = currentTime.value
    }
    isSeeking.value = false
  }

  // Audio element event handlers
  function onTimeUpdate () {
    airPlaySource.onPlaybackProgress()
    if (!audioRef.value || isSeeking.value) return
    currentTime.value = audioRef.value.currentTime
  }

  function onLoadedMetadata () {
    if (!audioRef.value) return
    audioDuration.value = audioRef.value.duration
  }

  function onEnded () {
    isPlaying.value = false
    currentTime.value = 0
  }

  function onAudioPlay () {
    isPlaying.value = true
  }

  function onAudioPause () {
    isPlaying.value = false
  }

  async function onAudioError (e: Event) {
    // A signed source that fails is retried once with a fresh token, then
    // replaced by the cookie-backed URL.
    if (await airPlaySource.onPlaybackError()) return
    console.error('[AudioPlayer] Playback error:', e)
    isPlaying.value = false
  }

  function onShare () {
    if (props.entry && navigator.share) {
      navigator.share({
        title: props.entry.title,
        url: `${window.location.origin}/listen/${props.entry.id}`,
      })
    } else if (props.entry) {
      navigator.clipboard.writeText(`${window.location.origin}/listen/${props.entry.id}`)
    }
  }

  // Sync playback speed to audio element
  watch(playbackSpeed, speed => {
    if (audioRef.value) {
      audioRef.value.playbackRate = speed
    }
  })

  // Cleanup audio on unmount
  onBeforeUnmount(() => {
    airPlaySource.close()
    const audio = audioRef.value
    if (audio) {
      audio.pause()
      audio.src = ''
    }
  })
</script>
