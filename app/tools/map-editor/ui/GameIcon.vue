<script setup lang="ts">
import { computed, inject } from 'vue'
import { editorKey } from '../editor'

/** A picture out of the game's files in the color of the text around it, as its menus draw them. */
const props = defineProps<{ path: string }>()
const { build } = inject(editorKey)!
const url = computed(() => build.pictures.get(props.path))
</script>

<template>
  <span class="game-icon" :style="url ? { maskImage: `url(${url})` } : { visibility: 'hidden' }" />
</template>

<style scoped>
.game-icon {
  display: block;
  background: currentcolor;
  mask: center / contain no-repeat;
}
</style>
