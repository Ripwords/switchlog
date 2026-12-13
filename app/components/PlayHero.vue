<script setup lang="ts">
import type { Activity, Game } from '../../shared/library'
import { duration } from '../../shared/insights'
import { factForTurn, playFacts, shuffleThemes } from '../../shared/play-facts'

const props = defineProps<{ total: number; games: Game[]; top: Game[]; activity: Activity[] }>()
const emit = defineEmits<{ select: [game: Game] }>()
const root = ref<HTMLElement>()
// Nuxt serializes the initial draw so hydration shows the same fact as SSR.
const order = useState('play-fact-order', shuffleThemes)
const seed = useState('play-game-start', () => Math.random())
const facts = computed(() =>
  playFacts(props.total, props.top, props.games.length, props.activity).sort(
    (a, b) => order.value.indexOf(a.theme) - order.value.indexOf(b.theme)
  )
)
const played = computed(() => props.games.filter((game) => game.minutes > 0))
const turn = ref(0)
const fact = computed(() => factForTurn(facts.value, played.value, props.total, turn.value, seed.value))
const average = computed(() => Math.round(props.total / props.games.length))
const paused = ref(false)
const reduced = ref(false)
const inView = ref(false)
const hidden = ref(true)
const reading = ref(false)
const canRotate = computed(() => props.total > 0)
const playing = computed(
  () => canRotate.value && !paused.value && !reading.value && !hidden.value && inView.value
)
let observer: IntersectionObserver | undefined
let motion: MediaQueryList
function visibility() {
  hidden.value = document.hidden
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
  observer?.disconnect()
  document.removeEventListener('visibilitychange', visibility)
  motion.removeEventListener('change', preference)
})
watch([playing, turn], ([active], _, cleanup) => {
  if (!active) return
  const timer = setTimeout(() => turn.value++, 10000)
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
        <button aria-label="Next playtime fact" title="Next playtime fact" @click="turn++">
          <UIcon name="i-lucide-shuffle" />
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
  color: #fff;
  background: #14112c;
  border-radius: 19px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 26px 30px;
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
    linear-gradient(90deg, #14112c 40%, #14112cb8 54%, transparent 70%),
    linear-gradient(0deg, #110e29c9, transparent 32%);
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
  color: #e8e6ff;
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
  color: #e0deef;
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
  color: #ffe397;
}
.title {
  max-width: 100%;
  font-size: 0.93em;
  font-weight: 620;
  gap: 3px;
  margin-bottom: 2px;
  color: white;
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
  border-left: 1px solid #ffffff38;
}
.stat span {
  font-size: 12px;
  color: #d6d4e2;
}
.stat strong {
  font-size: 21px;
  line-height: 1.2;
  font-weight: 620;
  letter-spacing: -0.035em;
}
.controls {
  margin-left: auto;
  background: #0f0d27bf;
  border: 1px solid #ffffff40;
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
  background: #ffffff1f;
}
.controls button:focus-visible,
.title:focus-visible {
  outline-color: #ffe397;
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
    background: linear-gradient(transparent 45%, #14112c 98%);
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
