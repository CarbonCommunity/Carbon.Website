<script setup lang="ts">
import { Star } from '@lucide/vue'
import { computed } from 'vue'
import { favourites, toggleFavourite } from '../map-editor/model/favourites'
import { isUseful } from '../map-editor/model/kinds'
import { titleOf } from './kinds'

/** Marks a prefab. The Map Editor has the same favourites, but leaves out what can't be on a map. */
const props = defineProps<{ path: string }>()

const isMarked = computed(() => favourites.value.includes(props.path))
const title = computed(() => {
  if (isMarked.value) return 'Take it out of the favourites'
  return isUseful(props.path) ? 'Keep it with the favourites, also in the Map Editor' : 'Keep it with the favourites. The Map Editor doesn’t list it, as it isn’t made for maps'
})
</script>

<template>
  <button type="button" class="star" :aria-pressed="isMarked" :aria-label="isMarked ? `Take ${titleOf(path)} out of the favourites` : `Keep ${titleOf(path)} with the favourites`" :title="title" @click="toggleFavourite(path)"><Star :size="15" /></button>
</template>

<style scoped>
.star[aria-pressed='true'] {
  /* As in the Map Editor. */
  color: #b49c62;
}

.star[aria-pressed='true'] svg {
  fill: currentcolor;
}
</style>
