<!--
  Video Detail Page (Watch)

  RESPONSIVE LAYOUT:
  - Mobile (< 960px): Single column with app bar, player, metadata stacked vertically
  - Desktop (>= 960px): Two-column layout with player+metadata on left (8 cols), recommendations on right (4 cols)

  LOCKED CONTENT HANDLING:
  - If entry.locked === true, immediately redirect to /preview/{id}
  - This ensures paid content is never accidentally shown on the watch page
  - The preview page will handle the paywall/checkout flow

  STATES:
  - Loading: Skeleton placeholders for all sections
  - Error: Alert with retry button
  - Not Found: Empty state with navigation options
  - Success: Full video detail view
-->
<template>
  <v-container class="pa-0" fluid>
    <!-- MOBILE: Top App Bar (visible on xs/sm only) -->
    <v-toolbar
      class="d-md-none"
      color="surface"
      density="compact"
      flat
    >
      <v-btn
        :aria-label="$t('Common.goBack')"
        icon="mdi-arrow-left"
        variant="text"
        @click="goBack"
      />

      <v-toolbar-title v-if="entry" class="text-body-1">
        {{ entry.title }}
      </v-toolbar-title>
      <v-toolbar-title v-else>
        <v-skeleton-loader type="text" width="200" />
      </v-toolbar-title>

      <template #append>
        <v-btn
          :aria-label="$t('Common.share')"
          icon="mdi-share-variant"
          variant="text"
          @click="onShare"
        />
        <v-menu>
          <template #activator="{ props: menuProps }">
            <v-btn
              v-bind="menuProps"
              :aria-label="$t('Common.moreOptions')"
              icon="mdi-dots-vertical"
              variant="text"
            />
          </template>
          <v-list density="compact">
            <v-list-item prepend-icon="mdi-flag" :title="$t('Common.report')" @click="reportDialog = true" />
            <v-list-item v-if="authStore.isAuthenticated" prepend-icon="mdi-certificate-outline" :title="$t('OriginalFirst.claimMenu')" @click="claimDialog = true" />
          </v-list>
        </v-menu>
      </template>
    </v-toolbar>

    <!-- LOADING STATE -->
    <template v-if="loading">
      <v-row class="ma-0" no-gutters>
        <!-- Left Column / Main Content -->
        <v-col
          cols="12"
          lg="8"
          md="8"
          xl="9"
        >
          <v-container class="pa-0 pa-md-4" fluid>
            <!-- Player Skeleton -->
            <v-skeleton-loader class="rounded-0 rounded-md-lg" type="image" />

            <!-- Title Skeleton -->
            <v-sheet class="pa-4">
              <v-skeleton-loader type="heading" />

              <!-- Author Row Skeleton -->
              <div class="d-flex align-center mt-4">
                <v-skeleton-loader class="me-4" type="avatar" />
                <div class="flex-grow-1">
                  <v-skeleton-loader type="text" width="150" />
                  <v-skeleton-loader class="mt-1" type="text" width="100" />
                </div>
                <v-skeleton-loader type="button" width="100" />
              </div>

              <!-- Actions Skeleton -->
              <div class="d-flex ga-2 mt-4">
                <v-skeleton-loader type="chip" />
                <v-skeleton-loader type="chip" />
                <v-skeleton-loader type="chip" />
              </div>

              <!-- Description Skeleton -->
              <v-skeleton-loader class="mt-4" type="paragraph" />
            </v-sheet>
          </v-container>
        </v-col>

        <!-- Right Column / Recommendations (Desktop only) -->
        <v-col
          class="d-none d-md-block"
          cols="12"
          lg="4"
          md="4"
          xl="3"
        >
          <v-container class="pa-4" fluid>
            <v-skeleton-loader class="mb-4" type="text" width="150" />
            <v-skeleton-loader
              v-for="n in 5"
              :key="n"
              class="mb-2"
              type="list-item-avatar-two-line"
            />
          </v-container>
        </v-col>
      </v-row>
    </template>

    <!-- ERROR STATE -->
    <template v-else-if="error">
      <v-container class="fill-height">
        <v-row align="center" justify="center">
          <v-col
            cols="12"
            lg="4"
            md="6"
            sm="8"
          >
            <v-alert
              class="mb-4"
              prominent
              type="error"
              variant="tonal"
            >
              <v-alert-title>Failed to load video</v-alert-title>
              {{ errorMessage }}
            </v-alert>
            <div class="d-flex ga-2 justify-center">
              <v-btn
                color="primary"
                prepend-icon="mdi-refresh"
                variant="flat"
                @click="fetchEntry"
              >
                Retry
              </v-btn>
              <v-btn
                prepend-icon="mdi-home"
                variant="outlined"
                @click="goHome"
              >
                Go Home
              </v-btn>
            </div>
          </v-col>
        </v-row>
      </v-container>
    </template>

    <!-- NOT FOUND STATE -->
    <!-- BLOCKED STATE (moderation takedown, H3) -->
    <template v-else-if="blocked">
      <ContentBlockedNotice :dispute-id="blockedDisputeId" @back="goBack" @home="goHome" />
    </template>

    <template v-else-if="notFound">
      <v-container class="fill-height">
        <v-row align="center" justify="center">
          <v-col
            class="text-center"
            cols="12"
            lg="4"
            md="6"
            sm="8"
          >
            <v-icon color="grey" size="120">mdi-video-off-outline</v-icon>
            <h2 class="text-h5 mt-4 mb-2">Video not found</h2>
            <p class="text-body-2 text-medium-emphasis mb-6">
              The video you're looking for doesn't exist or has been removed.
            </p>
            <div class="d-flex ga-2 justify-center">
              <v-btn
                color="primary"
                prepend-icon="mdi-arrow-left"
                variant="flat"
                @click="goBack"
              >
                Go Back
              </v-btn>
              <v-btn
                prepend-icon="mdi-home"
                variant="outlined"
                @click="goHome"
              >
                Go Home
              </v-btn>
            </div>
          </v-col>
        </v-row>
      </v-container>
    </template>

    <!-- SUCCESS STATE -->
    <template v-else-if="entry">
      <v-row class="ma-0" no-gutters>
        <!-- Left Column / Main Content -->
        <v-col
          cols="12"
          lg="8"
          md="8"
          xl="9"
        >
          <v-container class="pa-0 pa-md-4" fluid>
            <EntryStatusBanner :status="entry.status" :viewer-access="entry.viewerAccess" />
            <!-- Video Player (Shaka Player) -->
            <ShakaVideoPlayer
              v-if="mediaUrl"
              ref="playerRef"
              :cast-current-time="remoteCurrentTime"
              :cast-device-name="castDeviceName"
              :cast-duration="remoteDuration || entry.durationSec || 0"
              :cast-is-muted="remoteIsMuted"
              :cast-is-paused="remoteIsPaused"
              :cast-title="entry.title"
              :cast-volume="remoteVolume"
              :crossorigin="hlsCrossorigin"
              :enable-air-play="isAirPlayCapable"
              :is-cast-connecting="isCastConnecting"
              :is-casting="isCastingThisEntry"
              :poster="entry.thumbnailUrl"
              :show-cast-button="isChromecastCapable && (isCastAvailable || isCasting)"
              :src="mediaUrl"
              @cast-click="onCastButtonClick"
              @cast-disconnect="stopCasting"
              @cast-seek="castSeekTo"
              @cast-toggle-mute="castToggleMute"
              @cast-toggle-play="castTogglePlayPause"
              @cast-volume="castSetVolume"
              @stream-rejected="airPlaySource.onPlaybackError"
              @timeupdate="airPlaySource.onPlaybackProgress"
            />

            <!-- Video Metadata -->
            <v-sheet class="pa-4" color="transparent">
              <!-- Title (Desktop: includes back button) -->
              <div class="d-none d-md-flex align-center mb-2">
                <v-btn
                  :aria-label="$t('Common.goBack')"
                  class="me-2"
                  density="comfortable"
                  icon="mdi-arrow-left"
                  variant="text"
                  @click="goBack"
                />
                <h1 class="text-h5 font-weight-bold flex-grow-1">
                  {{ entry.title }}
                </h1>
                <v-btn
                  :aria-label="$t('Common.share')"
                  icon="mdi-share-variant"
                  variant="text"
                  @click="onShare"
                />
                <v-menu>
                  <template #activator="{ props: menuProps }">
                    <v-btn
                      v-bind="menuProps"
                      :aria-label="$t('Common.moreOptions')"
                      icon="mdi-dots-vertical"
                      variant="text"
                    />
                  </template>
                  <v-list density="compact">
                    <v-list-item prepend-icon="mdi-flag" :title="$t('Common.report')" @click="reportDialog = true" />
                    <v-list-item v-if="authStore.isAuthenticated" prepend-icon="mdi-certificate-outline" :title="$t('OriginalFirst.claimMenu')" @click="claimDialog = true" />
                  </v-list>
                </v-menu>
              </div>

              <!-- Title (Mobile only) -->
              <h1 class="text-h6 font-weight-bold d-md-none">
                {{ entry.title }}
              </h1>

              <!-- Views, Votes & Date -->
              <div class="text-body-2 text-medium-emphasis mt-1">
                <span>{{ formatViewCount(entry.viewCount ?? 0) }} views</span>
                <template v-if="voteCount > 0">
                  <span class="mx-1">•</span>
                  <span>{{ $t('rating.basedOn', { count: formatCount(voteCount) }, voteCount) }}</span>
                </template>
                <span class="mx-1">•</span>
                <span>{{ formatDate(entry.publishedAt) }}</span>
              </div>

              <!-- Original First: remix attribution -->
              <div v-if="entry.remix" class="d-flex align-center flex-wrap ga-2 mt-2">
                <v-chip color="deep-purple" label size="small" variant="tonal">
                  <v-icon size="14" start>mdi-sync</v-icon>
                  {{ $t('OriginalFirst.remixBadge') }}
                </v-chip>
                <span v-if="entry.originalAuthorUsername" class="text-caption text-medium-emphasis">
                  {{ $t('OriginalFirst.originalBy') }}
                  <router-link class="text-decoration-none" :to="`/${entry.originalAuthorUsername}`">@{{ entry.originalAuthorUsername }}</router-link>
                </span>
                <router-link v-if="entry.originalEntryId" class="text-caption text-decoration-none" :to="`/watch/${entry.originalEntryId}`">
                  {{ $t('OriginalFirst.viewOriginal') }}
                </router-link>
              </div>

              <!-- Author Row -->
              <v-sheet class="d-flex align-center mt-4 pa-3 rounded-lg" color="surface">
                <router-link class="me-3 flex-shrink-0" :to="`/${entry.authorName}`">
                  <v-avatar size="48">
                    <v-img
                      v-if="avatarUrl"
                      cover
                      :src="avatarUrl"
                      @error="avatarBroken = true"
                    />
                    <v-icon v-else>mdi-account</v-icon>
                  </v-avatar>
                </router-link>
                <div class="flex-grow-1" style="min-width: 0">
                  <div class="d-flex align-center">
                    <router-link class="text-body-1 font-weight-medium text-truncate text-decoration-none" style="color: inherit" :to="`/${entry.authorName}`">{{ entry.authorName }}</router-link>
                    <v-avatar
                      v-if="entryBadgeSrc"
                      class="ms-1 flex-shrink-0"
                      color="transparent"
                      size="18"
                    >
                      <v-img :src="entryBadgeSrc" />
                    </v-avatar>
                  </div>
                  <span v-if="creatorRoleKey" class="text-body-2 text-medium-emphasis">
                    {{ $t(creatorRoleKey) }}
                  </span>
                </div>
                <CxSubscribeButton
                  v-if="entry.authorId"
                  class="flex-shrink-0 ms-2"
                  :size="$vuetify.display.smAndDown ? 'small' : 'default'"
                  :target-user-id="entry.authorId"
                />
              </v-sheet>

              <!-- Action Buttons -->
              <div class="d-flex flex-wrap align-center ga-2 mt-4">
                <RatingPill
                  :can-rate="canRate"
                  :target-id="entryId"
                  target-type="entry"
                  @update:count="voteCount = $event"
                />
                <v-btn
                  :aria-label="$t('Common.share')"
                  class="d-md-none"
                  prepend-icon="mdi-share-variant"
                  rounded="pill"
                  variant="tonal"
                  @click="onShare"
                >
                  {{ $t('Common.share') }}
                </v-btn>
                <CxFavoriteButton
                  :item-id="entryId"
                  item-type="ENTRY"
                  variant="tonal"
                />
                <v-btn
                  v-if="!isOwnContent"
                  :aria-label="$t('Common.tipCreator')"
                  prepend-icon="mdi-hand-coin-outline"
                  rounded="pill"
                  variant="tonal"
                  @click="tipDialog = true"
                >
                  {{ $t('Common.tip') }}
                </v-btn>
                <ResellerButton
                  :author-id="entry.authorId"
                  :entry-id="entryId"
                  :reseller-enabled="entry.isPaid && (entry.resellerEnabled ?? false)"
                />
              </div>

              <!-- Description -->
              <v-card class="mt-4" color="surface" variant="flat">
                <v-card-text>
                  <div
                    :class="{ 'text-truncate-multiline': !descriptionExpanded }"
                  >
                    {{ description }}
                  </div>
                  <v-btn
                    v-if="description.length > 200"
                    class="mt-2 px-0"
                    density="comfortable"
                    variant="text"
                    @click="descriptionExpanded = !descriptionExpanded"
                  >
                    {{ descriptionExpanded ? $t('Common.showLess') : $t('Common.readMore') }}
                  </v-btn>
                </v-card-text>
              </v-card>

              <!-- Tags -->
              <div v-if="tags.length > 0" class="d-flex flex-wrap ga-2 mt-4">
                <v-chip
                  v-for="tag in tags"
                  :key="tag"
                  color="primary"
                  label
                  size="small"
                  variant="tonal"
                >
                  #{{ tag }}
                </v-chip>
              </div>

              <!-- Mobile: Recommendations Section -->
              <div class="d-md-none mt-6">
                <h2 class="text-subtitle-1 font-weight-bold mb-3">{{ $t('Common.upNext') }}</h2>
                <RecommendationsList :author-name="entry.authorName" :current-id="entryId" />
              </div>
            </v-sheet>
          </v-container>
        </v-col>

        <!-- Right Column / Recommendations (Desktop only) -->
        <v-col
          class="d-none d-md-block"
          cols="12"
          lg="4"
          md="4"
          xl="3"
        >
          <v-container class="pa-4 pt-md-6" fluid>
            <h2 class="text-subtitle-1 font-weight-bold mb-3">{{ $t('Common.upNext') }}</h2>
            <RecommendationsList :author-name="entry.authorName" :current-id="entryId" />
          </v-container>
        </v-col>
      </v-row>
    </template>
  </v-container>

  <ReportDialog v-model="reportDialog" :entry-id="entryId" />
  <ClaimOriginalDialog v-model="claimDialog" :entry-id="entryId" @granted="fetchEntry" />
  <TipDialog v-model="tipDialog" :target="tipTarget" />
</template>

<script setup lang="ts">
  import type { PublicEntryModel } from '@/api/types/entry.types'

  import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue'
  import { useRoute, useRouter } from 'vue-router'

  import { api } from '@/api/api'
  import CxFavoriteButton from '@/components/CxFavoriteButton.vue'
  import CxSubscribeButton from '@/components/CxSubscribeButton.vue'
  import ClaimOriginalDialog from '@/components/entry/ClaimOriginalDialog.vue'
  import ContentBlockedNotice from '@/components/entry/ContentBlockedNotice.vue'
  import EntryStatusBanner from '@/components/entry/EntryStatusBanner.vue'
  import ShakaVideoPlayer from '@/components/media/ShakaVideoPlayer.vue'
  import RatingPill from '@/components/rating/RatingPill.vue'
  import ReportDialog from '@/components/report/ReportDialog.vue'
  import ResellerButton from '@/components/reseller/ResellerButton.vue'
  import TipDialog from '@/components/checkout/TipDialog.vue'
  import { useAirPlayStreamSource } from '@/composables/useAirPlayStreamSource'
  import { RemotePlaybackDeniedError, useChromecast } from '@/composables/useChromecast'
  import { useMediaSession } from '@/composables/useMediaSession'
  import { useRemotePlaybackCapability } from '@/composables/useRemotePlaybackCapability'
  import { cdnHlsUrl, cdnMediaUrl } from '@/config/env'
  import { getCreatorRoleI18nKey, getProfileBadgeSrc } from '@/lib/profileBadge'
  import { showGlobalNotification } from '@/services/globalNotification'
  import { useAuthStore } from '@/stores/auth'
  import { usePurchasesStore } from '@/stores/purchases'
  import { useTenantStore } from '@/stores/tenant'

  // Lazy-load recommendations component (internal to this page)
  const RecommendationsList = defineAsyncComponent(() =>
    import('./RecommendationsList.vue'),
  )

  const route = useRoute()
  const router = useRouter()
  const purchasesStore = usePurchasesStore()
  const authStore = useAuthStore()
  const tenantStore = useTenantStore()
  const { isAirPlayCapable, isChromecastCapable } = useRemotePlaybackCapability()
  const {
    isCastAvailable,
    isCasting,
    isConnecting: isCastConnecting,
    deviceName: castDeviceName,
    castEntryId,
    remoteIsPaused,
    remoteCurrentTime,
    remoteDuration,
    remoteVolume,
    remoteIsMuted,
    startOrManageCast,
    togglePlayPause: castTogglePlayPause,
    seekTo: castSeekTo,
    setVolume: castSetVolume,
    toggleMute: castToggleMute,
    stopCasting,
  } = useChromecast()
  const playerRef = ref<InstanceType<typeof ShakaVideoPlayer> | null>(null)
  // Signed, cookie-free source for AirPlay. The player restores the position
  // itself when it changes (renewed token, or fallback to the cookie URL).
  let airPlayPrefersHls = false
  const airPlaySource = useAirPlayStreamSource({
    pickUrl: urls => (urls.hlsReady || airPlayPrefersHls) ? urls.hlsUrl : urls.mediaUrl,
    isRemoteActive: () => playerRef.value?.isRemotePlaybackActive() ?? false,
  })
  const airPlayStreamUrl = airPlaySource.streamUrl
  const isCastingThisEntry = computed(() =>
    isChromecastCapable.value && isCasting.value && Boolean(entry.value) && castEntryId.value === entry.value?.id,
  )

  // Route param - cast to handle typed router union
  const entryId = computed(() => {
    const params = route.params as { id?: string }
    return params.id ?? ''
  })

  // State
  const entry = ref<PublicEntryModel | null>(null)
  const entryBadgeSrc = computed(() => getProfileBadgeSrc(entry.value?.profileBadge))
  const creatorRoleKey = computed(() => getCreatorRoleI18nKey(entry.value?.profileBadge, tenantStore.isMainTenant))
  const loading = ref(true)
  const error = ref(false)
  const errorMessage = ref('')
  const notFound = ref(false)
  const blocked = ref(false)
  const blockedDisputeId = ref<string | null>(null)

  // UI State
  const voteCount = ref(0)
  const descriptionExpanded = ref(false)
  const avatarBroken = ref(false)
  const reportDialog = ref(false)
  const claimDialog = ref(false)
  const tipDialog = ref(false)

  /** Avatar URL — cleared when the OAuth provider image fails to load */
  const avatarUrl = computed(() =>
    avatarBroken.value ? undefined : entry.value?.authorAvatarUrl,
  )

  // Real data from entry
  const description = computed(() => entry.value?.description ?? '')
  const tags = computed(() => entry.value?.tags ?? [])

  /**
   * Whether the current user may rate this entry. Mirrors the backend gate:
   * authenticated, not the creator, and either the content is free or already
   * unlocked/purchased. Ineligible users still see the aggregate + reviews.
   */
  const canRate = computed(() => {
    if (!authStore.isAuthenticated || !entry.value) return false
    if (entry.value.authorId && entry.value.authorId === authStore.user?.id) return false
    return !entry.value.isPaid || purchasesStore.isUnlocked(entryId.value)
  })

  /** Hide the tip action on the viewer's own content (a creator can't tip themselves). */
  const isOwnContent = computed(() =>
    !!entry.value?.authorId && entry.value.authorId === authStore.user?.id,
  )

  /** Target passed to the tip dialog. */
  const tipTarget = computed(() =>
    entry.value
      ? {
        id: entry.value.id,
        type: entry.value.type,
        creatorName: entry.value.authorName,
        creatorAvatar: avatarUrl.value,
      }
      : null,
  )

  // CDN URL for actual media content — on Apple AirPlay devices, feed the
  // signed /cdn/stream/<token>/... URL upfront so Shaka 5 ManagedMediaSource
  // registers a cookie-free secondary <source> for Apple TV handoff.
  const mediaUrl = computed(() => {
    if (!entry.value) return undefined
    if (isAirPlayCapable.value && airPlayStreamUrl.value) {
      return airPlayStreamUrl.value
    }
    return entry.value.hlsReady
      ? cdnHlsUrl(entry.value.id)
      : cdnMediaUrl(entry.value.id)
  })

  // /cdn/stream/<token>/... is credential-less ('anonymous'); /cdn/media/* uses cookies
  const hlsCrossorigin = computed<'' | 'anonymous' | 'use-credentials'>(() =>
    isAirPlayCapable.value && airPlayStreamUrl.value ? 'anonymous' : 'use-credentials',
  )

  useMediaSession({
    metadata: computed(() => entry.value
      ? {
        title: entry.value.title,
        artist: entry.value.authorName,
        album: tenantStore.displayName,
        thumbnailUrl: entry.value.thumbnailUrl,
        thumbnailSrcset: entry.value.thumbnailSrcset,
      }
      : null),
    onPlay: () => {
      if (isCastingThisEntry.value) {
        if (remoteIsPaused.value) castTogglePlayPause()
      } else {
        void playerRef.value?.play()
      }
    },
    onPause: () => {
      if (isCastingThisEntry.value) {
        if (!remoteIsPaused.value) castTogglePlayPause()
      } else {
        playerRef.value?.pause()
      }
    },
    onSeekBackward: offset => {
      if (isCastingThisEntry.value) {
        castSeekTo(Math.max(0, remoteCurrentTime.value - offset))
      } else {
        const cur = playerRef.value?.getCurrentTime() ?? 0
        playerRef.value?.seekTo(Math.max(0, cur - offset))
      }
    },
    onSeekForward: offset => {
      if (isCastingThisEntry.value) {
        castSeekTo(remoteCurrentTime.value + offset)
      } else {
        const cur = playerRef.value?.getCurrentTime() ?? 0
        playerRef.value?.seekTo(cur + offset)
      }
    },
    onSeekTo: sec => {
      if (isCastingThisEntry.value) {
        castSeekTo(sec)
      } else {
        playerRef.value?.seekTo(sec)
      }
    },
  })

  async function launchCastForEntry (item: PublicEntryModel, startTime: number) {
    try {
      playerRef.value?.pause()
      await startOrManageCast({
        entryId: item.id,
        title: item.title,
        authorName: item.authorName,
        thumbnailUrl: item.thumbnailUrl,
        mediaType: 'video',
        hlsReady: item.hlsReady,
        startTime,
        onDisconnectResume: lastTime => {
          if (lastTime > 0) {
            playerRef.value?.seekTo(lastTime)
          }
        },
        onUnavailable: () => showGlobalNotification('Cast.notAvailable'),
      })
    } catch (err) {
      console.error('[WatchPage] Failed to start Chromecast session:', err)
      showGlobalNotification(err instanceof RemotePlaybackDeniedError ? 'Cast.notAvailable' : 'Cast.errorLoading')
    }
  }

  async function onCastButtonClick () {
    if (!entry.value) return
    if (isCastingThisEntry.value) {
      stopCasting()
      return
    }
    const startAt = playerRef.value?.getCurrentTime() ?? 0
    await launchCastForEntry(entry.value, startAt)
  }

  // Fetch entry data
  async function fetchEntry () {
    loading.value = true
    error.value = false
    notFound.value = false
    blocked.value = false
    blockedDisputeId.value = null
    errorMessage.value = ''
    airPlaySource.close()

    try {
      const data = await api.entries.getById(entryId.value)

      // LOCKED CONTENT: verify entitlement server-side
      if (data.isPaid) {
        const { verifyEntitlement } = await import('@/lib/verifyEntitlement')
        const hasAccess = await verifyEntitlement(entryId.value)
        if (!hasAccess) {
          purchasesStore.removeUnlock(entryId.value)
          router.replace(`/preview/${entryId.value}`)
          return
        }
        // Ensure the store reflects the entitlement (e.g. collection purchase)
        if (!purchasesStore.isUnlocked(entryId.value)) {
          purchasesStore.markUnlocked(entryId.value, { type: data.type, title: data.title })
        }
      }

      // Validate entry type is video
      if (data.type !== 'video') {
        // Redirect to appropriate page based on type
        const typeRoutes: Record<string, string> = {
          audio: '/listen',
          image: '/view',
          entry: '/read',
        }
        const targetRoute = typeRoutes[data.type] || '/read'
        router.replace(`${targetRoute}/${entryId.value}`)
        return
      }

      if (isAirPlayCapable.value) {
        try {
          airPlayPrefersHls = Boolean(data.hlsReady)
          await airPlaySource.open(data.id)
        } catch (tokenErr: unknown) {
          const tokenStatus = tokenErr && typeof tokenErr === 'object' && 'status' in tokenErr
            ? (tokenErr as { status: number }).status
            : undefined
          if (tokenStatus === 451) {
            blocked.value = true
            return
          }
          // Graceful fallback: local playback still works via cookie-backed /cdn/media/*
          console.warn('[WatchPage] AirPlay stream token unavailable, falling back to local URL:', tokenErr)
        }
      }

      entry.value = data
      avatarBroken.value = false

      // Seamless TV handoff when navigating to another video via Recommendations while casting
      if (isChromecastCapable.value && isCasting.value && castEntryId.value !== data.id) {
        void launchCastForEntry(data, 0)
      }
    } catch (error_: unknown) {
      console.error('[WatchPage] Failed to fetch entry:', error_)

      const status = error_ && typeof error_ === 'object' && 'status' in error_
        ? (error_ as { status: number }).status
        : undefined
      if (status === 451) {
        // Moderation takedown: never a generic "not found" (H3)
        blocked.value = true
        const data = (error_ as { data?: { disputeId?: string } }).data
        blockedDisputeId.value = data?.disputeId ?? null
      } else if (status === 404) {
        notFound.value = true
      } else {
        error.value = true
        errorMessage.value = error_ instanceof Error ? error_.message : 'An unexpected error occurred'
      }
    } finally {
      loading.value = false
    }
  }

  // Navigation
  function goBack () {
    if (window.history.length > 1) {
      router.back()
    } else {
      router.push('/')
    }
  }

  function goHome () {
    router.push('/')
  }

  function onShare () {
    if (navigator.share) {
      navigator.share({
        title: entry.value?.title,
        url: window.location.href,
      })
    } else {
      // Fallback: copy to clipboard
      navigator.clipboard.writeText(window.location.href)
    }
  }

  // Formatters
  const ONE_MILLION = 10 ** 6
  const ONE_THOUSAND = 1000

  function formatViewCount (count: number): string {
    if (count >= ONE_MILLION) {
      return `${(count / ONE_MILLION).toFixed(1)}M`
    }
    if (count >= ONE_THOUSAND) {
      return `${(count / ONE_THOUSAND).toFixed(1)}K`
    }
    return count.toString()
  }

  function formatCount (count: number): string {
    if (count >= ONE_THOUSAND) {
      return `${(count / ONE_THOUSAND).toFixed(1)}K`
    }
    return count.toString()
  }

  function formatDate (date: string | Date): string {
    const d = date instanceof Date ? date : new Date(date)
    return d.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    })
  }

  // Watch for route changes (same page, different ID)
  watch(entryId, () => {
    if (entryId.value) {
      fetchEntry()
    }
  })

  // Initial load
  onMounted(() => {
    fetchEntry()
  })

  onBeforeUnmount(() => {
    airPlaySource.close()
  })
</script>

<route lang="json">
{
  "path": "/watch/:id"
}
</route>
