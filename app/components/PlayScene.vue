<script setup lang="ts">
import type { PlayFact } from '../../shared/play-facts'
import type { Game } from '../../shared/library'
import { createScene } from '../utils/play-scenes'

const props = defineProps<{ fact: PlayFact; top: Game[]; animate: boolean }>()
const canvas = ref<HTMLCanvasElement>()
const colorMode = useColorMode()
const covers = computed(() =>
  props.fact.game ? [props.fact.game] : props.fact.theme === 'favorites' ? props.top : []
)

// The parent keys the scene by fact. Suspend drawing between slides and
// offscreen, and keep a fully drawn frame for people who prefer less motion.
let frame: ReturnType<typeof createScene>
let timer: ReturnType<typeof setInterval> | undefined
let tick = 0
function update() {
  clearInterval(timer)
  if (!frame || !props.animate) return
  timer = setInterval(() => frame?.(++tick / 12), 1000 / 12)
}
function draw() {
  if (!frame) tick = props.animate ? 0 : 12
  frame = createScene(canvas.value!, props.fact, colorMode.value === 'dark')
  frame?.(tick / 12)
  update()
}
onMounted(draw)
watch([() => props.fact, () => colorMode.value], draw)
watch(() => props.animate, update)
onBeforeUnmount(() => clearInterval(timer))
</script>

<template>
  <div class="scene" aria-hidden="true">
    <canvas ref="canvas" width="200" height="144" />
    <div v-if="covers.length" class="sleeves" :class="{ trio: covers.length === 3, moving: animate }">
      <Cover v-for="game in covers" :key="game.id" :game="game" />
    </div>
  </div>
</template>

<style scoped>
.scene,
canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
canvas {
  image-rendering: pixelated;
}
.sleeves {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  transform: translate(11%, -6%);
  animation: float 4s ease-in-out infinite;
  animation-play-state: paused;
}
.moving {
  animation-play-state: running;
}
.sleeves :deep(.cover) {
  grid-area: 1/1;
  width: 40%;
  border-radius: 12%;
  box-shadow:
    0 8px 14px #100a2f66,
    0 0 0 2px #ffffff54;
  transform: rotate(5deg);
  background: var(--paper);
  color: var(--secondary-ink);
}
.trio :deep(.cover) {
  width: 32%;
}
.trio :deep(.cover:first-child) {
  z-index: 1;
  transform: translateY(-6%);
}
.trio :deep(.cover:nth-child(2)) {
  transform: translate(-54%, 8%) rotate(-15deg);
}
.trio :deep(.cover:nth-child(3)) {
  transform: translate(54%, 8%) rotate(15deg);
}
@keyframes float {
  50% {
    transform: translate(11%, -9%);
  }
}
@media (prefers-reduced-motion: reduce) {
  .sleeves {
    animation: none;
  }
}
</style>
