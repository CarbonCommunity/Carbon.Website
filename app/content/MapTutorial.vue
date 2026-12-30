<!-- One of the Map Editor's tutorials, by its id in app/tools/map-editor/guide/tutorials.ts. -->
<script setup lang="ts">
import { GraduationCap } from '@lucide/vue'
import TutorialView from '../tools/map-editor/guide/TutorialView.vue'
import { TUTORIALS } from '../tools/map-editor/guide/tutorials'

const { id } = defineProps<{ id: string }>()
const tutorial = TUTORIALS.find((x) => x.id === id)
if (!tutorial) throw new Error(`There is no tutorial "${id}"`)
</script>

<template>
  <TutorialView class="map-tutorial" :tutorial="tutorial!">
    <a v-if="tutorial!.lesson" class="button small" :href="`/tools/map-editor/#lesson=${tutorial!.lesson.id}`"><GraduationCap :size="16" aria-hidden="true" /> Do it on your map</a>
  </TutorialView>
</template>

<style scoped>
.map-tutorial {
  margin-top: 16px;
  font-size: 15.5px;
}
</style>
