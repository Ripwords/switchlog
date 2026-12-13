<script setup lang="ts">
import type { Game } from '../shared/library'

import { duration, type Breakdown } from '../shared/insights'
const group = shallowRef<Breakdown | null>(null)
const { data, error, refresh, status } = await useFetch('/api/library', { retry: 0 })
const games = computed(() => data.value?.games || [])
const entry = computed(() => ['guest', 'unlinked', 'reconnect'].includes(data.value?.state || ''))
const unavailable = computed(() => !data.value || !!error.value || data.value.state === 'unconfigured')
const total = computed(() => games.value.reduce((sum, g) => sum + g.minutes, 0))
const average = computed(() => Math.round(total.value / (games.value.length || 1)))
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
  const filtered = games.value.filter(
    (g) =>
      (!group.value || group.value.matches(g)) &&
      g.title.toLowerCase().includes(query.value.trim().toLowerCase())
  )
  if (sort.value === 'Most played') return filtered.sort(byTime)
  if (sort.value === 'Title A–Z') return filtered.sort((a, b) => a.title.localeCompare(b.title, 'en'))
  return filtered.sort((a, b) => (b.played || '').localeCompare(a.played || ''))
})
const selected = ref<Game>()
const detailOpen = ref(false)
const historyOpen = ref(false)
const changes = computed(() => data.value?.activity || [])
const day = ref('')
const activity = computed(() =>
  day.value ? changes.value.filter((change) => change.date === day.value) : changes.value
)
function showActivity(date = '') {
  day.value = date
  historyOpen.value = true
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
      return 'Nintendo refresh failed. Visits can retry after 15 minutes.'
    case 'syncing':
      return 'Checking Nintendo for new playtime…'
    default:
      return ''
  }
})
const lastSync = computed(() => {
  if (data.value?.state === 'demo') return 'Sample library'
  if (status.value === 'pending') return 'Checking…'
  if (!data.value?.synced) return data.value?.state === 'syncing' ? 'Syncing…' : 'No successful sync yet'
  return 'Synced ' + timestamp.format(new Date(data.value.synced)) + ' MYT'
})
const toast = useToast()
async function check() {
  const before = data.value?.synced
  await refresh()
  const interval = data.value?.windowMinutes ?? 360
  const windowLabel = interval % 60 ? interval + ' minutes' : interval / 60 + ' hours'
  if (data.value?.state === 'ready' && !error.value)
    toast.add({
      title: before === data.value?.synced ? 'Library is up to date' : 'Playtimes updated',
      description: 'Visits refresh Nintendo playtime after ' + windowLabel + '.',
      icon: 'i-lucide-circle-check'
    })
}
let timer: ReturnType<typeof setTimeout> | undefined
onMounted(() => {
  watch(
    () => [data.value?.state, status.value],
    () => {
      clearTimeout(timer)
      if (data.value?.state === 'syncing' && status.value === 'success')
        timer = setTimeout(() => refresh(), 3000)
    },
    { immediate: true }
  )
})
onUnmounted(() => clearTimeout(timer))
</script>

<template>
  <UApp>
    <header class="mast">
      <div class="wrap mast-inner">
        <a class="brand" href="/"><img src="/mark.svg" alt="" width="34" height="34" />Switchlog</a>
        <div v-if="!entry && !unavailable" class="sync">
          <span v-if="!message && data?.synced" class="dot" />
          {{ lastSync }}
          <button
            v-if="data?.state !== 'demo'"
            aria-label="Check for updates"
            title="Check for updates"
            :disabled="status === 'pending'"
            @click="check"
          >
            <UIcon name="i-lucide-refresh-cw" :class="{ 'animate-spin': status === 'pending' }" />
          </button>
        </div>
        <PlayerMenu
          v-if="data?.name && data.state !== 'demo'"
          :name="data.name"
          :avatar="data.avatar"
          :linked="data.state !== 'unlinked'"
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
          <button v-if="games.length" class="control" @click="showActivity()">
            <UIcon name="i-lucide-history" />Activity
          </button>
        </div>
        <p v-if="message" class="notice" role="status">{{ message }}</p>
        <template v-if="games.length">
          <div class="summary">
            <section class="hero">
              <div class="kicker"><UIcon name="i-lucide-clock-3" />Total playtime</div>
              <div class="total">
                {{ Math.floor(total / 60).toLocaleString('en-US') }}<small>h</small> {{ total % 60
                }}<small>m</small>
              </div>
              <div class="secondary">
                <div>
                  <strong>{{ games.length }}</strong
                  ><span>Games played</span>
                </div>
                <div>
                  <strong>{{ duration(average) }}</strong
                  ><span>Avg. per game</span>
                </div>
              </div>
            </section>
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
          <PlayInsights v-model="group" :games="games" :activity="changes" @day="showActivity" />
          <div class="toolbar">
            <h2>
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
          <div class="library" :class="mode === 'list' ? 'rows' : 'tiles'">
            <button v-for="game in visible" :key="game.id" class="game" @click="detail(game)">
              <Cover :game="game" />
              <b>{{ game.title }}</b>
              <span class="playtime"><UIcon name="i-lucide-clock-3" />{{ duration(game.minutes) }}</span>
              <span class="played">{{ date(game.played) }}</span>
            </button>
          </div>
          <div v-if="!visible.length" class="empty">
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
        <span>{{
          data?.state === 'demo' ? 'Local preview with sample data' : 'Nintendo Switch · Times in MYT'
        }}</span>
        <span v-if="data?.updated">Nintendo updated {{ date(data.updated) }}</span>
        <span v-else>Switchlog</span>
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
    <USlideover
      v-model:open="historyOpen"
      title="Activity"
      :description="
        day
          ? date(day) + ' · ' + duration(activity.reduce((sum, item) => sum + item.minutes, 0))
          : 'Your last 30 recorded play days, as reported by Nintendo.'
      "
    >
      <template #body>
        <button v-if="day" class="control" @click="day = ''">
          <UIcon name="i-lucide-history" />All activity
        </button>
        <p v-if="!activity.length">Nintendo hasn’t reported any recent daily activity yet.</p>
        <dl v-else>
          <div v-for="(change, index) in activity" :key="index">
            <dt>
              {{ change.title }}<small v-if="!day">{{ date(change.date) }}</small>
            </dt>
            <dd>{{ duration(change.minutes) }}</dd>
          </div>
        </dl>
      </template>
    </USlideover>
  </UApp>
</template>
