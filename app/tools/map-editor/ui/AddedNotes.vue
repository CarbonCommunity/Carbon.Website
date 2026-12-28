<script setup lang="ts">
import { X } from '@lucide/vue'
import { computed } from 'vue'
import { HAS_NEXT_CARBON } from '../model/awaited'
import { type AddedPrefab, cameWith } from '../model/import-prefabs'

/** What came along with prefabs somebody else's tool made, and what didn't. */
const props = defineProps<{ added: AddedPrefab[] }>()
const emit = defineEmits<{ close: [] }>()

function toldOf(added: AddedPrefab) {
  const { prefab, left, isBase } = added
  const texts = left.map((x) => x.text)
  if (!isBase && !prefab.land) texts.push('Not everything came along: its land, as the pictures next to the .prefab file weren’t there. Choose all of its files at once, or the ZIP file they came in.')
  const needsNext = !isBase && prefab.logic?.some((x) => x.kind === 'npc' || x.kind === 'route' || (x.kind === 'options' && x.device))
  if (needsNext && !HAS_NEXT_CARBON) texts.push('Settings of card readers, timers and NPCs are kept, but only work with the next version of Carbon.')
  return { name: prefab.name, has: cameWith(added), left: texts }
}
const all = computed(() => props.added.map(toldOf))
</script>

<template>
  <div class="added" role="status">
    <button type="button" class="icon" aria-label="Close" @click="emit('close')"><X :size="14" /></button>
    <div v-for="(x, i) in all" :key="i"><strong>{{ x.name }}</strong> <span>{{ x.has }}</span><p v-for="text in x.left" :key="text">{{ text }}</p></div>
  </div>
</template>

<style scoped>
.added {
  position: relative;
  display: grid;
  gap: 6px;
  padding: 7px 32px 7px 9px;
  overflow-y: auto;
  background: var(--well);
  color: var(--muted);
  font-size: 12px;
}

strong {
  color: var(--text);
}

.icon {
  position: absolute;
  top: 3px;
  right: 3px;
}
</style>
