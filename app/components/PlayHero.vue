<script setup lang="ts">
import type { Activity, Game, RecentPlay } from '../../shared/library'
import { duration } from '../../shared/insights'
import { createShuffle, gameFact, playFacts } from '../../shared/play-facts'

const props = defineProps<{
  total: number
  games: Game[]
  top: Game[]
  activity: Activity[]
  recentPlay?: RecentPlay
}>()
const emit = defineEmits<{ select: [game: Game] }>()
const root = ref<HTMLElement>()
const facts = computed(() => playFacts(props.total, props.top, props.games.length, props.activity))
const played = computed(() => props.games.filter((game) => game.minutes > 0))
const drawFact = createShuffle()
let drawGame = createShuffle()
const seed = useState('play-fact-start', () => Math.random())
// A new qualifying sync leads the rotation once. Count it as the first
// game draw so the shuffled highlights still cover the other titles.
const reading = ref(false)
const turn = ref(0)
const selected = ref(0)
let expiry: ReturnType<typeof setTimeout> | undefined
function startRotation() {
  clearTimeout(expiry)
  reading.value = false
  const recent = props.recentPlay
  const games = played.value
  const index = recent ? games.findIndex((game) => game.id === recent.gameId) : -1
  if (recent && index >= 0) {
    drawGame = createShuffle()
    // Pick the midpoint of this game's slot for the first draw only.
    selected.value = drawGame(games.length, (index + 0.5) / games.length)
    turn.value = -1
  } else {
    turn.value = 0
    selected.value = drawFact(facts.value.length, seed.value)
  }
}
function scheduleExpiry() {
  clearTimeout(expiry)
  if (turn.value !== -1 || !props.recentPlay) return
  const remaining = props.recentPlay.expiresAt - Date.now()
  if (remaining <= 0) advance()
  else expiry = setTimeout(advance, remaining)
}
startRotation()
watch(
  () => props.recentPlay?.expiresAt,
  () => {
    if (props.recentPlay) {
      startRotation()
      scheduleExpiry()
    } else if (turn.value === -1) advance()
  }
)
const fact = computed(() => {
  const games = played.value
  if (turn.value === -1 && props.recentPlay && games[selected.value]) {
    return {
      theme: 'game' as const,
      game: games[selected.value],
      lead: props.recentPlay.basis === 'today' ? 'You played for ' : '',
      highlight: duration(props.recentPlay.minutes),
      end: props.recentPlay.basis === 'today' ? ' today.' : ' added since your previous sync.'
    }
  }
  if (turn.value % 2 && games.length) {
    // Vary the fact when the same game comes around on the next pass.
    const pass = Math.floor(turn.value / (2 * games.length))
    const variant = selected.value + Math.floor(seed.value * 1000) + pass
    return gameFact(games[selected.value % games.length]!, props.total, variant)
  }
  return facts.value[selected.value % facts.value.length]!
})
function advance() {
  clearTimeout(expiry)
  if (turn.value === -1) reading.value = false
  turn.value++
  selected.value =
    turn.value % 2 && played.value.length ? drawGame(played.value.length) : drawFact(facts.value.length)
}
const average = computed(() => Math.round(props.total / props.games.length))
const paused = ref(false)
const reduced = ref(false)
const inView = ref(false)
const hidden = ref(true)
const canRotate = computed(() => props.total > 0)
const playing = computed(
  () => canRotate.value && !paused.value && !reading.value && !hidden.value && inView.value
)
let observer: IntersectionObserver | undefined
let motion: MediaQueryList
function visibility() {
  hidden.value = document.hidden
  if (!hidden.value) scheduleExpiry()
}
function preference() {
  reduced.value = motion.matches
  if (reduced.value) paused.value = true
}
onMounted(() => {
  motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  preference()
  visibility()
  motion.addEventListener('change', preference)
  document.addEventListener('visibilitychange', visibility)
  observer = new IntersectionObserver(([entry]) => {
    inView.value = !!entry?.isIntersecting
  })
  observer.observe(root.value!)
})
onBeforeUnmount(() => {
  clearTimeout(expiry)
  observer?.disconnect()
  document.removeEventListener('visibilitychange', visibility)
  motion.removeEventListener('change', preference)
})
watch([playing, turn], ([active], _, cleanup) => {
  if (!active) return
  const timer = setTimeout(advance, 10000)
  cleanup(() => clearTimeout(timer))
})
</script>

<template>
  <section ref="root" class="hero" aria-label="Playtime highlights">
    <Transition name="illustration">
      <div :key="fact.theme" class="art">
        <PlayScene :fact="fact" :top="top" :animate="playing && !reduced" />
      </div>
    </Transition>
    <div class="kicker"><UIcon name="i-lucide-clock-3" />Total playtime</div>
    <div class="total">
      {{ Math.floor(total / 60).toLocaleString('en-US') }}<small>h</small> {{ total % 60 }}<small>m</small>
    </div>
    <div class="caption" :aria-live="paused ? 'polite' : 'off'" aria-atomic="true">
      <Transition name="story">
        <div :key="turn" class="story">
          <button
            v-if="fact.game"
            class="title"
            :title="fact.game.title"
            @focus="reading = true"
            @blur="reading = false"
            @click="emit('select', fact.game)"
          >
            <b v-if="turn === -1" class="latest">Last played</b>
            <span>{{ fact.game.title }}</span
            ><UIcon name="i-lucide-chevron-right" />
          </button>
          <p>
            {{ fact.lead }}<strong>{{ fact.highlight }}</strong
            >{{ fact.end }}
          </p>
        </div>
      </Transition>
    </div>
    <div class="baseline">
      <div class="stat">
        <strong>{{ games.length }}</strong
        ><span>Games played</span>
      </div>
      <div class="stat">
        <strong>{{ duration(average) }}</strong
        ><span>Avg. per game</span>
      </div>
      <div v-if="canRotate" class="controls">
        <button
          :aria-label="paused ? 'Play facts' : 'Pause facts'"
          :title="paused ? 'Play facts' : 'Pause facts'"
          @click="paused = !paused"
        >
          <UIcon :name="paused ? 'i-lucide-play' : 'i-lucide-pause'" />
        </button>
        <button aria-label="Next playtime fact" title="Next playtime fact" @click="advance">
          <UIcon name="i-lucide-chevron-right" />
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.hero {
  position: relative;
  isolation: isolate;
  overflow: hidden;
  min-width: 0;
  container-type: inline-size;
  --sky: #eef3ff;
  --haze: #eef3ffc9;
  --shade: #ebf0ff88;
  --copy: #404665;
  --emphasis: #953250;
  --rule: #31356226;
  --buttons: #ffffffed;
  --hover: #30345c12;
  color: #1e2342;
  background: var(--sky);
  box-shadow: inset 0 0 0 1px var(--rule);
  border-radius: 19px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 26px 30px;
}
html.dark .hero {
  --sky: #14112c;
  --haze: #14112cb8;
  --shade: #110e29c9;
  --copy: #e0deef;
  --emphasis: #ffe397;
  --rule: #ffffff38;
  --buttons: #0f0d27df;
  --hover: #ffffff1f;
  color: white;
}
.art {
  position: absolute;
  z-index: -2;
  inset: 0 0 0 auto;
  width: 58%;
  mask-image: linear-gradient(to right, transparent, #000 42%);
}
.hero::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  background:
    linear-gradient(90deg, var(--sky) 40%, var(--haze) 54%, transparent 70%),
    linear-gradient(0deg, var(--shade), transparent 32%);
}
.kicker,
.baseline,
.controls,
.controls button,
.title {
  display: flex;
  align-items: center;
}
.kicker {
  gap: 7px;
  font-size: 14px;
  font-weight: 520;
  color: var(--copy);
}
.kicker .iconify {
  font-size: 17px;
}
.total {
  font-size: clamp(40px, 9cqw, 59px);
  line-height: 1.09;
  letter-spacing: -0.055em;
  font-weight: 680;
  margin: 7px 0 10px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.total small {
  font-size: 0.55em;
  font-weight: 530;
  letter-spacing: -0.03em;
  margin-left: 0.09em;
}
.caption {
  width: 57%;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-items: center;
  min-height: 4.35em;
  font-size: clamp(15px, 2.6cqw, 17px);
  line-height: 1.42;
  color: var(--copy);
  margin-bottom: 15px;
}
.story {
  grid-area: 1/1;
  min-width: 0;
  max-width: 100%;
  overflow-wrap: anywhere;
}
.story p {
  text-wrap: pretty;
}
.story strong {
  font-weight: 650;
  color: var(--emphasis);
}
.title {
  max-width: 100%;
  font-size: 0.93em;
  font-weight: 620;
  gap: 3px;
  margin-bottom: 2px;
  color: inherit;
}
.latest {
  flex: none;
  font-size: 0.78em;
  line-height: 1.5;
  border-radius: 5px;
  padding: 1px 6px;
  margin-right: 4px;
  color: var(--emphasis);
  background: color-mix(in srgb, var(--emphasis) 10%, transparent);
}
.title span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.title:hover span {
  text-decoration: underline;
}
.baseline {
  margin-top: auto;
  gap: 20px;
}
.stat {
  display: grid;
  gap: 2px;
}
.stat + .stat {
  padding-left: 20px;
  border-left: 1px solid var(--rule);
}
.stat span {
  font-size: 12px;
  color: var(--copy);
}
.stat strong {
  font-size: 21px;
  line-height: 1.2;
  font-weight: 620;
  letter-spacing: -0.035em;
}
.controls {
  margin-left: auto;
  background: var(--buttons);
  border: 1px solid var(--rule);
  border-radius: 99px;
}
.controls button {
  width: 40px;
  height: 38px;
  justify-content: center;
  border-radius: 99px;
  font-size: 17px;
}
.controls button:hover {
  background: var(--hover);
}
.controls button:focus-visible,
.title:focus-visible {
  outline-color: var(--emphasis);
}
.illustration-enter-active,
.illustration-leave-active {
  transition: opacity 0.55s;
}
.illustration-enter-from,
.illustration-leave-to,
.story-enter-from,
.story-leave-to {
  opacity: 0;
}
.story-enter-active {
  transition:
    opacity 0.24s 0.16s,
    transform 0.32s 0.16s;
}
.story-leave-active {
  transition: opacity 0.16s;
  pointer-events: none;
}
.story-enter-from {
  transform: translateY(5px);
}
@container (max-width:510px) {
  .total {
    font-size: clamp(31px, 8.5cqw, 43px);
  }
  .caption {
    min-height: 5.8em;
  }
  .art {
    width: 62%;
  }
}
@media (max-width: 1050px) {
  .hero {
    padding: 23px;
  }
}
@media (max-width: 620px) {
  .hero {
    padding: 20px;
  }
  .controls button {
    width: 44px;
    height: 44px;
  }
}
@container (max-width:425px) {
  .art {
    width: 63%;
    height: min(42cqw, 154px);
    bottom: auto;
    mask-image: linear-gradient(to right, transparent, #000 45%);
  }
  .art::after {
    content: '';
    position: absolute;
    inset: 0;
    background: linear-gradient(transparent 45%, var(--sky) 98%);
  }
  .caption {
    width: 100%;
    margin-top: clamp(24px, 10cqw, 41px);
    min-height: 4.4em;
    margin-bottom: 16px;
  }
  .total {
    font-size: clamp(27px, 9.5cqw, 40px);
  }
  .baseline {
    gap: 12px;
  }
  .stat + .stat {
    padding-left: 12px;
  }
  .stat strong {
    font-size: 18px;
  }
  .stat span {
    font-size: 11px;
  }
  .kicker {
    font-size: 13px;
  }
}
@container (max-width:295px) {
  .baseline {
    gap: 8px;
  }
  .stat + .stat {
    padding-left: 8px;
  }
  .stat span {
    font-size: 10px;
  }
  .stat strong {
    font-size: 16px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .story-enter-active,
  .story-leave-active,
  .illustration-enter-active,
  .illustration-leave-active {
    transition: none;
  }
}
</style>
