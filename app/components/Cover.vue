<script setup lang="ts">
import type { Game } from '../../shared/library'
const props = defineProps<{ game: Pick<Game, 'image'> }>()
const broken = ref(false)
watch(
  () => props.game.image,
  () => {
    broken.value = false
  }
)
</script>

<template>
  <span class="cover">
    <img
      v-if="game.image && !broken"
      :src="game.image"
      alt=""
      loading="lazy"
      referrerpolicy="no-referrer"
      @error="broken = true"
    />
    <UIcon v-else name="i-lucide-gamepad-2" />
  </span>
</template>
