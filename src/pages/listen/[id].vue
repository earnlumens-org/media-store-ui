<!--
  Audio Detail Page (Listen)

  RESPONSIVE LAYOUT:
  - Mobile (< 960px): Single column with app bar, player, metadata stacked vertically
  - Desktop (>= 960px): Two-column layout with player+metadata on left, recommendations on right

  LOCKED CONTENT HANDLING:
  - If entry.locked === true, immediately redirect to /preview/:id
  - This ensures paid content is never accidentally shown on the listen page

  STATES:
  - Loading: Skeleton placeholders for all sections
  - Error: Alert with retry button
  - Not Found: Empty state with navigation options
  - Success: Full audio detail view with inline player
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
          <v-container class="pa-4" fluid>
            <!-- Player Skeleton -->
            <div class="d-flex flex-column align-center">
              <v-skeleton-loader class="rounded-xl" height="240" type="image" width="240" />
              <v-skeleton-loader class="mt-4" type="heading" width="200" />
              <v-skeleton-loader class="mt-2" type="text" width="120" />
              <v-skeleton-loader class="mt-4" type="text" width="100%" />
              <div class="d-flex ga-4 mt-4">
                <v-skeleton-loader type="avatar" />
                <v-skeleton-loader type="avatar" />
                <v-skeleton-loader type="avatar" />
              </div>
            </div>

            <!-- Author Row Skeleton -->
            <div class="d-flex align-center mt-6">
              <v-skeleton-loader class="me-4" type="avatar" />
              <div class="flex-grow-1">
                <v-skeleton-loader type="text" width="150" />
                <v-skeleton-loader class="mt-1" type="text" width="100" />
              </div>
              <v-skeleton-loader type="button" width="100" />
            </div>

            <!-- Description Skeleton -->
            <v-skeleton-loader class="mt-4" type="paragraph" />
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
              <v-alert-title>Failed to load audio</v-alert-title>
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
            <v-icon color="grey" size="120">mdi-music-off</v-icon>
            <h2 class="text-h5 mt-4 mb-2">Audio not found</h2>
            <p class="text-body-2 text-medium-emphasis mb-6">
              The audio you're looking for doesn't exist or has been removed.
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
          <v-container class="pa-4" fluid>
            <EntryStatusBanner :status="entry.status" :viewer-access="entry.viewerAccess" />
            <!-- Desktop: Back button row -->
            <div class="d-none d-md-flex align-center mb-4">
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

            <!-- Inline Player -->
            <v-card class="pa-6" color="surface" variant="flat">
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
                elevation="8"
                height="240"
                width="240"
              >
                <v-img
                  v-if="entry.thumbnailUrl"
                  class="h-100"
                  cover
                  sizes="240px"
                  :src="entry.thumbnailUrl"
                  :srcset="entry.thumbnailSrcset"
                >
                  <template #placeholder>
                    <v-sheet
                      class="h-100 d-flex align-center justify-center"
                      color="red-lighten-4"
                    >
                      <v-icon color="grey-darken-2" size="80">mdi-music</v-icon>
                    </v-sheet>
                  </template>
                </v-img>
                <v-sheet
                  v-else
                  class="h-100 d-flex align-center justify-center"
                  color="red-lighten-4"
                >
                  <v-icon color="grey-darken-2" size="80">mdi-music</v-icon>
                </v-sheet>
              </v-sheet>

              <!-- Title & Author (Mobile only) -->
              <div class="text-center mt-4 d-md-none">
                <h1 class="text-h6 font-weight-bold">{{ entry.title }}</h1>
                <div class="d-flex align-center justify-center">
                  <router-link class="text-body-2 text-medium-emphasis text-decoration-none" style="color: inherit" :to="`/${entry.authorName}`">{{ entry.authorName }}</router-link>
                  <v-avatar
                    v-if="entryBadgeSrc"
                    class="ms-1 flex-shrink-0"
                    color="transparent"
                    size="16"
                  >
                    <v-img :src="entryBadgeSrc" />
                  </v-avatar>
                </div>
              </div>

              <!-- AirPlay / Chromecast active indicator -->
              <div v-if="isCastingThisEntry" class="d-flex justify-center mt-3">
                <v-chip
                  closable
                  color="primary"
                  prepend-icon="mdi-cast-connected"
                  size="small"
                  variant="tonal"
                  @click:close="stopCasting"
                >
                  {{ $t('Cast.playingOn', { device: castDeviceName || 'Chromecast' }) }}
                </v-chip>
              </div>
              <div v-else-if="isAirPlayActive" class="d-flex justify-center mt-3">
                <v-chip color="primary" prepend-icon="mdi-broadcast" size="small" variant="tonal">
                  {{ $t('Cast.airplayActive') }}
                </v-chip>
              </div>

              <!-- Progress Slider -->
              <div class="mt-6 mx-auto" :style="{ maxWidth: '400px' }">
                <v-slider
                  v-model="currentTime"
                  color="primary"
                  hide-details
                  :max="duration"
                  :min="0"
                  thumb-size="14"
                  track-size="6"
                  @end="onSliderEnd"
                  @start="onSliderStart"
                />
                <div class="d-flex justify-space-between text-caption text-medium-emphasis mt-1">
                  <span>{{ formatTime(currentTime) }}</span>
                  <span>{{ formatTime(duration) }}</span>
                </div>
              </div>

              <!-- Main Controls -->
              <div class="d-flex align-center justify-center ga-2 mt-4">
                <v-btn
                  aria-label="Skip back 15 seconds"
                  icon="mdi-rewind-15"
                  variant="text"
                  @click="skipBack"
                />

                <v-btn
                  :aria-label="effectiveIsPlaying ? 'Pause' : 'Play'"
                  color="primary"
                  :icon="effectiveIsPlaying ? 'mdi-pause' : 'mdi-play'"
                  size="x-large"
                  variant="flat"
                  @click="togglePlay"
                />

                <v-btn
                  aria-label="Skip forward 15 seconds"
                  icon="mdi-fast-forward-15"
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

                <!-- Share (mobile) -->
                <v-btn
                  :aria-label="$t('Common.share')"
                  class="d-md-none"
                  icon="mdi-share-variant"
                  size="small"
                  variant="text"
                  @click="onShare"
                />

                <!-- Favorite -->
                <CxFavoriteButton
                  :item-id="entryId"
                  item-type="ENTRY"
                  size="small"
                  variant="icon"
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
            </v-card>

            <!-- Author Row -->
            <v-sheet class="d-flex align-center mt-6 pa-3 rounded-lg" color="surface">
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
                <span v-if="creatorRoleKey" class="text-body-2 text-medium-emphasis">{{ $t(creatorRoleKey) }}</span>
              </div>
              <v-btn
                v-if="!isOwnContent"
                :aria-label="$t('Common.tipCreator')"
                class="flex-shrink-0 ms-2"
                prepend-icon="mdi-hand-coin-outline"
                rounded="pill"
                :size="$vuetify.display.smAndDown ? 'small' : 'default'"
                variant="tonal"
                @click="tipDialog = true"
              >
                {{ $t('Common.tip') }}
              </v-btn>
              <CxSubscribeButton
                v-if="entry.authorId"
                class="flex-shrink-0 ms-2"
                :size="$vuetify.display.smAndDown ? 'small' : 'default'"
                :target-user-id="entry.authorId"
              />
            </v-sheet>

            <!-- Rating -->
            <div class="d-flex align-center flex-wrap ga-2 mt-4">
              <RatingPill
                :can-rate="canRate"
                :target-id="entryId"
                target-type="entry"
                @update:count="voteCount = $event"
              />
              <ResellerButton
                :author-id="entry.authorId"
                :entry-id="entryId"
                :reseller-enabled="entry.isPaid && (entry.resellerEnabled ?? false)"
              />
            </div>

            <!-- Description -->
            <v-card class="mt-4" color="surface" variant="flat">
              <v-card-text>
                <div class="text-body-2 text-medium-emphasis mb-2">
                  <span>{{ formatViewCount(entry.viewCount ?? 0) }} views</span>
                  <template v-if="voteCount > 0">
                    <span class="mx-1">•</span>
                    <span>{{ $t('rating.basedOn', { count: formatCount(voteCount) }, voteCount) }}</span>
                  </template>
                  <span class="mx-1">•</span>
                  <span>{{ $t('Common.published', { date: formatDate(entry.publishedAt) }) }}</span>
                </div>
                <!-- Original First: remix attribution -->
                <div v-if="entry.remix" class="d-flex align-center flex-wrap ga-2 mb-2">
                  <v-chip color="deep-purple" label size="small" variant="tonal">
                    <v-icon size="14" start>mdi-sync</v-icon>
                    {{ $t('OriginalFirst.remixBadge') }}
                  </v-chip>
                  <span v-if="entry.originalAuthorUsername" class="text-caption text-medium-emphasis">
                    {{ $t('OriginalFirst.originalBy') }}
                    <router-link class="text-decoration-none" :to="`/${entry.originalAuthorUsername}`">@{{ entry.originalAuthorUsername }}</router-link>
                  </span>
                  <router-link v-if="entry.originalEntryId" class="text-caption text-decoration-none" :to="`/listen/${entry.originalEntryId}`">
                    {{ $t('OriginalFirst.viewOriginal') }}
                  </router-link>
                </div>
                <div :class="{ 'text-truncate-multiline': !descriptionExpanded }">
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
              <AudioRecommendationsList :author-name="entry.authorName" :current-id="entryId" />
            </div>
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
            <AudioRecommendationsList :author-name="entry.authorName" :current-id="entryId" />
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
  import TipDialog from '@/components/checkout/TipDialog.vue'
  import CxFavoriteButton from '@/components/CxFavoriteButton.vue'
  import CxSubscribeButton from '@/components/CxSubscribeButton.vue'
  import ClaimOriginalDialog from '@/components/entry/ClaimOriginalDialog.vue'
  import ContentBlockedNotice from '@/components/entry/ContentBlockedNotice.vue'
  import EntryStatusBanner from '@/components/entry/EntryStatusBanner.vue'
  import RatingPill from '@/components/rating/RatingPill.vue'
  import ReportDialog from '@/components/report/ReportDialog.vue'
  import ResellerButton from '@/components/reseller/ResellerButton.vue'
  import { useAirPlayAudio } from '@/composables/useAirPlayAudio'
  import { useAirPlayStreamSource } from '@/composables/useAirPlayStreamSource'
  import { RemotePlaybackDeniedError, useChromecast } from '@/composables/useChromecast'
  import { useMediaSession } from '@/composables/useMediaSession'
  import { useRemotePlaybackCapability } from '@/composables/useRemotePlaybackCapability'
  import { cdnMediaUrl } from '@/config/env'
  import { getCreatorRoleI18nKey, getProfileBadgeSrc } from '@/lib/profileBadge'
  import { showGlobalNotification } from '@/services/globalNotification'
  import { useAuthStore } from '@/stores/auth'
  import { usePurchasesStore } from '@/stores/purchases'
  import { useTenantStore } from '@/stores/tenant'

  // Lazy-load recommendations component
  const AudioRecommendationsList = defineAsyncComponent(() =>
    import('./AudioRecommendationsList.vue'),
  )

  const route = useRoute()
  const router = useRouter()
  const purchasesStore = usePurchasesStore()
  const authStore = useAuthStore()
  const tenantStore = useTenantStore()

  // Route param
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

  /** Eligibility to rate — mirrors the backend gate (see watch page). */
  const canRate = computed(() => {
    if (!authStore.isAuthenticated || !entry.value) return false
    if (entry.value.authorId && entry.value.authorId === authStore.user?.id) return false
    return !entry.value.isPaid || purchasesStore.isUnlocked(entryId.value)
  })

  // Player state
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
    startOrManageCast,
    togglePlayPause: castTogglePlayPause,
    seekTo: castSeekTo,
    stopCasting,
  } = useChromecast()
  const airPlayStreamUrl = airPlaySource.streamUrl
  const isPlaying = ref(false)
  const isCastingThisEntry = computed(() =>
    isChromecastCapable.value && isCasting.value && Boolean(entry.value) && castEntryId.value === entry.value?.id,
  )
  const effectiveIsPlaying = computed(() =>
    isCastingThisEntry.value ? !remoteIsPaused.value : isPlaying.value,
  )
  const currentTime = ref(0)
  const playbackSpeed = ref(1)
  const isSeeking = ref(false)
  const audioDuration = ref(0)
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

  // Playback speed options
  const playbackSpeeds = [0.5, 0.75, 1, 1.25, 1.5, 2]

  // Duration: prefer remote Cast duration when casting, else audio element's actual duration
  const duration = computed(() =>
    (isCastingThisEntry.value && remoteDuration.value > 0)
      ? remoteDuration.value
      : (audioDuration.value || entry.value?.durationSec || 0),
  )

  watch(remoteCurrentTime, newRemoteTime => {
    if (isCastingThisEntry.value && !isSeeking.value) {
      currentTime.value = newRemoteTime
    }
  })

  // Real data from entry
  const description = computed(() => entry.value?.description ?? '')
  const tags = computed(() => entry.value?.tags ?? [])

  // CDN URL for actual media content (signed /cdn/stream/<token>/... on AirPlay devices)
  const mediaUrl = computed(() => {
    if (!entry.value) return undefined
    if (isAirPlayCapable.value && airPlayStreamUrl.value) {
      return airPlayStreamUrl.value
    }
    return cdnMediaUrl(entry.value.id)
  })

  const audioCrossorigin = computed<'' | 'anonymous' | 'use-credentials'>(() =>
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
  })

  async function launchAudioCast (item: PublicEntryModel, startTime: number) {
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
      console.error('[ListenPage] Failed to start Chromecast audio:', err)
      showGlobalNotification(err instanceof RemotePlaybackDeniedError ? 'Cast.notAvailable' : 'Cast.errorLoading')
    }
  }

  async function onCastAudioClick () {
    if (!entry.value) return
    if (isCastingThisEntry.value) {
      stopCasting()
      return
    }
    await launchAudioCast(entry.value, currentTime.value)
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

      // Validate entry type is audio
      if (data.type !== 'audio') {
        const typeRoutes: Record<string, string> = {
          video: '/watch',
          image: '/view',
          entry: '/read',
        }
        const targetRoute = typeRoutes[data.type] || '/read'
        router.replace(`${targetRoute}/${entryId.value}`)
        return
      }

      if (isAirPlayCapable.value) {
        try {
          await airPlaySource.open(data.id)
        } catch (tokenErr: unknown) {
          const tokenStatus = tokenErr && typeof tokenErr === 'object' && 'status' in tokenErr
            ? (tokenErr as { status: number }).status
            : undefined
          if (tokenStatus === 451) {
            blocked.value = true
            return
          }
          console.warn('[ListenPage] AirPlay stream token unavailable, falling back to local URL:', tokenErr)
        }
      }

      entry.value = data
      avatarBroken.value = false

      if (isChromecastCapable.value && isCasting.value && castEntryId.value !== data.id) {
        void launchAudioCast(data, 0)
      }
    } catch (error_: unknown) {
      console.error('[ListenPage] Failed to fetch entry:', error_)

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

  function formatDate (date: string | Date): string {
    const d = date instanceof Date ? date : new Date(date)
    return d.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    })
  }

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
    console.error('[ListenPage] Audio playback error:', e)
    isPlaying.value = false
  }

  function onShare () {
    if (navigator.share) {
      navigator.share({
        title: entry.value?.title,
        url: window.location.href,
      })
    } else {
      navigator.clipboard.writeText(window.location.href)
    }
  }

  // Sync playback speed to audio element
  watch(playbackSpeed, speed => {
    if (audioRef.value) {
      audioRef.value.playbackRate = speed
    }
  })

  // Watch for route changes
  watch(entryId, () => {
    if (entryId.value) {
      // Reset player state on track change
      isPlaying.value = false
      currentTime.value = 0
      audioDuration.value = 0
      fetchEntry()
    }
  })

  // Initial load
  onMounted(() => {
    fetchEntry()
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

<route lang="json">
{
  "path": "/listen/:id"
}
</route>
