<script setup lang="ts">
import type { Game } from '../shared/library'
import { createCalendarPages } from './utils/calendar-pages'
import { forgetSignIn } from './utils/pending-sign-in'

import { duration, type Breakdown } from '../shared/insights'
const colorMode = useColorMode()
useHead(() => ({
  meta: [{ name: 'theme-color', content: colorMode.value === 'dark' ? '#191c29' : '#ffffff' }]
}))

const group = shallowRef<Breakdown | null>(null)
const { data, error, refresh, status } = await useFetch('/api/library', { retry: 0 })
const { remaining, startCooldown } = useCooldown(data.value?.manualRetryAfter)
const manualPending = ref(false)
const syncing = computed(() => manualPending.value || data.value?.state === 'syncing')
const syncBusy = computed(() => syncing.value || status.value === 'pending')
const syncTitle = computed(() => {
  if (syncing.value) return 'Syncing with Nintendo…'
  if (remaining.value) return 'Sync again in ' + remaining.value + 's'
  return 'Sync now'
})
const calendarPages = shallowRef(createCalendarPages(data.value))
watch(data, (library) => {
  calendarPages.value = createCalendarPages(library)
  startCooldown(library?.manualRetryAfter ?? 0)
})
const games = computed(() => data.value?.games || [])
const entry = computed(() => ['guest', 'unlinked', 'reconnect'].includes(data.value?.state || ''))
const unavailable = computed(() => !data.value || !!error.value || data.value.state === 'unconfigured')
const total = computed(() => games.value.reduce((sum, g) => sum + g.minutes, 0))
const byTime = (a: Game, b: Game) => (b.minutes ?? -1) - (a.minutes ?? -1)
const top = computed(() => [...games.value].sort(byTime).slice(0, 3))
const mode = ref<'grid' | 'list'>('grid')
const query = ref('')
function clearFilters() {
  query.value = ''
  group.value = null
}
const sort = ref('Recent')
const visible = computed(() => {
  const search = query.value.trim().toLowerCase()
  const filtered = games.value.filter(
    (g) => (!group.value || group.value.matches(g)) && g.title.toLowerCase().includes(search)
  )
  if (sort.value === 'Most played') return filtered.sort(byTime)
  if (sort.value === 'Title A–Z') return filtered.sort((a, b) => a.title.localeCompare(b.title, 'en'))
  return filtered.sort((a, b) => (b.played || '').localeCompare(a.played || ''))
})
const selected = ref<Game>()
const detailOpen = ref(false)
const historyOpen = ref(false)
const changes = computed(() => data.value?.activity || [])
const calendarOpen = ref(false)
const calendarDay = ref<string>()
function showCalendar(date?: string) {
  calendarDay.value = date || changes.value[0]?.date
  calendarOpen.value = true
}
function openActivityDay(date: string) {
  historyOpen.value = false
  showCalendar(date)
}
function detail(game: Game) {
  selected.value = game
  detailOpen.value = true
}
const dates = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'Asia/Kuala_Lumpur' })
const timestamp = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Kuala_Lumpur'
})
function date(value: string | null) {
  return value ? dates.format(new Date(value)) : 'Unknown'
}
const message = computed(() => {
  switch (data.value?.state) {
    case 'failed':
      return 'Nintendo sync failed. Automatic retries resume after 15 minutes.'
    case 'syncing':
      return 'Checking Nintendo for new playtime…'
    default:
      return ''
  }
})
const lastSync = computed(() => {
  if (data.value?.state === 'demo') return 'Sample library'
  if (syncing.value) return 'Syncing…'
  if (status.value === 'pending') return 'Checking…'
  if (!data.value?.synced) return 'No successful sync yet'
  return 'Synced ' + timestamp.format(new Date(data.value.synced)) + ' MYT'
})
const toast = useToast()
async function syncNow() {
  if (syncBusy.value || remaining.value) return
  manualPending.value = true
  try {
    const library = await $fetch('/api/library/sync', {
      method: 'POST',
      headers: { 'x-switchlog': '1' },
      retry: 0
    })
    data.value = library
    if (library.state === 'ready') {
      const history = library.extended?.state
      const description =
        history === 'failed'
          ? 'Extended History could not refresh.'
          : history === 'reconnect'
            ? 'Reconnect Extended History to update your reports.'
            : history === 'syncing' || history === 'pending'
              ? 'Extended History is still updating.'
              : undefined
      toast.add({ title: 'Synced with Nintendo', description, icon: 'i-lucide-circle-check' })
    }
  } catch (error) {
    const response = (error as { response?: Response }).response
    if (response?.status === 429) {
      const wait = Number(response.headers.get('retry-after')) || 60
      startCooldown(wait)
      toast.add({ title: 'Sync again in ' + wait + 's' })
    } else if (response?.status === 401) {
      await refresh()
    } else {
      toast.add({
        title: 'Couldn’t sync with Nintendo',
        description: 'Please try again shortly.',
        color: 'error'
      })
    }
  } finally {
    manualPending.value = false
  }
}
let checkingReports = false
async function refreshReports() {
  if (checkingReports) return
  checkingReports = true
  try {
    if (data.value?.extended?.state === 'pending') {
      await $fetch('/api/extended/sync', { method: 'POST', headers: { 'x-switchlog': '1' }, body: {} })
    }
    if (!manualPending.value) await refresh({ dedupe: 'defer' })
  } catch {
    toast.add({ title: 'Extended History will retry on your next visit.' })
  } finally {
    checkingReports = false
  }
}
let timer: ReturnType<typeof setTimeout> | undefined
onMounted(() => {
  if (data.value && data.value.state !== 'guest') forgetSignIn(localStorage)
  // One timer covers both queues, even if Store and Extended History are busy together.
  watch(
    [data, status, manualPending],
    ([library, request, manual]) => {
      clearTimeout(timer)
      if (manual || request !== 'success') return
      const state = library?.extended?.state
      if (state === 'pending' || state === 'syncing' || library?.state === 'syncing')
        timer = setTimeout(refreshReports, state === 'pending' ? 500 : 3000)
    },
    { immediate: true }
  )
})
onUnmounted(() => clearTimeout(timer))
</script>

<template>
  <UApp>
    <VitePwaManifest />
    <PullToSync
      v-if="!entry && !unavailable && data?.state !== 'demo'"
      :busy="syncBusy"
      :remaining="remaining"
      :sync="syncNow"
    />
    <header class="mast">
      <div class="wrap mast-inner">
        <a class="brand" href="/"><img src="/mark.svg" alt="" width="34" height="34" />Switchlog</a>
        <div v-if="!entry && !unavailable" class="sync">
          <span v-if="!message && data?.synced" class="dot" />
          <span class="sync-label">{{ lastSync }}</span>
          <button
            v-if="data?.state !== 'demo'"
            :aria-label="syncTitle"
            :title="syncTitle"
            :disabled="syncBusy || remaining > 0"
            @click="syncNow"
          >
            <span v-if="remaining && !syncing" class="countdown">{{ remaining }}s</span>
            <UIcon v-else name="i-lucide-refresh-cw" :class="{ 'animate-spin': syncBusy }" />
          </button>
        </div>
        <UColorModeButton class="theme-toggle" />
        <PlayerMenu
          v-if="data?.name && data.state !== 'demo'"
          :name="data.name"
          :avatar="data.avatar"
          :linked="data.state !== 'unlinked'"
          @calendar="showCalendar()"
        />
      </div>
    </header>
    <main class="wrap">
      <section v-if="unavailable" class="empty" role="status">
        <h1>Switchlog is unavailable</h1>
        <p v-if="data?.state === 'unconfigured'">
          The site owner needs to finish setting up sign-in and storage.
        </p>
        <p v-else>We couldn’t load your account. Please try again.</p>
        <button class="control" :disabled="status === 'pending'" @click="refresh()">
          {{ status === 'pending' ? 'Retrying…' : 'Try again' }}
        </button>
      </section>
      <Entry v-else-if="entry" :guest="data?.state === 'guest'" :reconnect="data?.state === 'reconnect'" />
      <template v-if="!unavailable && (!entry || games.length)">
        <div class="heading">
          <h1>Play overview</h1>
          <div v-if="games.length" class="overview-actions">
            <button class="control" aria-label="Play calendar" @click="showCalendar()">
              <UIcon name="i-lucide-calendar-days" /><span>Calendar</span>
            </button>
            <button class="control" aria-label="Activity" @click="historyOpen = true">
              <UIcon name="i-lucide-history" /><span>Activity</span>
            </button>
          </div>
        </div>
        <p v-if="message" class="notice" role="status">{{ message }}</p>
        <template v-if="games.length">
          <div class="summary">
            <PlayHero
              :recent-play="data?.recentPlay"
              :total="total"
              :games="games"
              :top="top"
              :activity="changes"
              @select="detail"
            />
            <section class="ranking">
              <h2>Most played</h2>
              <button v-for="(game, index) in top" :key="game.id" @click="detail(game)">
                <Cover :game="game" />
                <span class="rank-main">
                  <span class="rank-row"
                    ><b>{{ game.title }}</b
                    ><span>{{ duration(game.minutes) }}</span></span
                  >
                  <span class="bar"
                    ><i
                      :class="'bar-' + index"
                      :style="{ width: ((game.minutes || 0) / (top[0]?.minutes || 1)) * 100 + '%' }"
                  /></span>
                </span>
              </button>
            </section>
          </div>
          <PlayStreaks
            v-if="data?.extended?.streaks"
            :streaks="data.extended.streaks"
            :activity="changes"
            @day="showCalendar"
          />
          <PlayInsights v-model="group" :games="games" :activity="changes" @day="showCalendar" />
          <div class="toolbar">
            <h2 id="library-heading">
              Game library <span>{{ visible.length }}</span>
              <button
                v-if="group"
                class="group-filter"
                @click="group = null"
                :aria-label="'Clear filter ' + group.label"
              >
                {{ group.label }} <UIcon name="i-lucide-x" />
              </button>
            </h2>
            <label class="control search">
              <UIcon name="i-lucide-search" />
              <input v-model="query" type="search" placeholder="Search games" aria-label="Search games" />
            </label>
            <label class="control sort">
              <UIcon name="i-lucide-arrow-down-wide-narrow" />
              <select v-model="sort" aria-label="Sort games">
                <option value="Recent">Last played</option>
                <option>Most played</option>
                <option>Title A–Z</option>
              </select>
              <UIcon name="i-lucide-chevron-down" />
            </label>
            <div class="switcher">
              <button aria-label="Grid view" :aria-pressed="mode === 'grid'" @click="mode = 'grid'">
                <UIcon name="i-lucide-layout-grid" />
              </button>
              <button aria-label="List view" :aria-pressed="mode === 'list'" @click="mode = 'list'">
                <UIcon name="i-lucide-list" />
              </button>
            </div>
          </div>
          <GameLibrary
            v-if="visible.length"
            :games="visible"
            :mode="mode"
            :format-date="date"
            @select="detail"
          />
          <div v-else class="empty">
            <h2>No matching games</h2>
            <button class="control" @click="clearFilters">Clear filters</button>
          </div>
        </template>
        <div v-else class="empty">
          <UIcon name="i-lucide-gamepad-2" />
          <h2>{{ data?.state === 'syncing' ? 'Loading playtimes…' : 'No playtimes to show' }}</h2>
        </div>
      </template>
      <footer>
        <button v-if="$pwa?.needRefresh" class="control" @click="$pwa.updateServiceWorker()">
          <UIcon name="i-lucide-refresh-cw" /> Update Switchlog
        </button>
        <button v-else-if="$pwa?.showInstallPrompt" class="control" @click="$pwa.install()">
          <UIcon name="i-lucide-download" /> Install Switchlog
        </button>
        <span>{{
          data?.state === 'demo' ? 'Local preview with sample data' : 'Nintendo Switch · Times in MYT'
        }}</span>
        <span v-if="data?.updated">Nintendo updated {{ date(data.updated) }}</span>
        <span v-else>Switchlog</span>
        <p class="disclaimer">
          Switchlog is an unofficial, non-commercial project. It is not affiliated with, sponsored by, or
          endorsed by Nintendo.
        </p>
      </footer>
    </main>
    <USlideover
      v-model:open="detailOpen"
      :title="selected?.title || 'Game details'"
      :description="selected?.platform === 'Switch 2' ? 'Nintendo Switch 2' : 'Nintendo Switch'"
    >
      <template #body>
        <div v-if="selected" class="detail">
          <Cover :game="selected" />
          <dl>
            <div>
              <dt>Playtime</dt>
              <dd>{{ duration(selected.minutes) }}</dd>
            </div>
            <div>
              <dt>First played</dt>
              <dd>{{ date(selected.first) }}</dd>
            </div>
            <div v-if="selected.days !== null">
              <dt>Days played</dt>
              <dd>{{ selected.days }}</dd>
            </div>
            <div>
              <dt>Last played</dt>
              <dd>{{ date(selected.played) }}</dd>
            </div>
            <div v-if="selected.minutes !== null && total">
              <dt>Share of playtime</dt>
              <dd>{{ ((100 * selected.minutes) / total).toFixed(1) }}%</dd>
            </div>
          </dl>
        </div>
      </template>
    </USlideover>
    <UModal
      v-model:open="calendarOpen"
      title="Play calendar"
      :ui="{ content: 'calendar-panel max-w-[960px] rounded-2xl', body: 'p-3 sm:p-6' }"
    >
      <template #body>
        <PlayCalendar
          :initial-day="calendarDay"
          :pages="calendarPages"
          :extended="data?.extended"
          :games="games"
          :demo="data?.state === 'demo'"
          @changed="refresh()"
        />
      </template>
    </UModal>
    <PlayActivity
      v-model:open="historyOpen"
      :first="data?.calendarFirst"
      :activity="changes"
      :games="games"
      @day="openActivityDay"
    />
  </UApp>
</template>
