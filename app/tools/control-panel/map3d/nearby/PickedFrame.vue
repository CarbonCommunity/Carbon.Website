<script setup lang="ts">
import { ref, shallowRef } from 'vue'
import type { Frame } from './finder'
import { metres } from './rows'

/** The lines around what is picked in the list, over the map. They show through everything, so it can be found behind walls as well. */
defineProps<{ name: string; color: string }>()
const frame = shallowRef<Frame | null>(null)
const far = ref('')
defineExpose({
  put(next: Frame | null) {
    if (next?.lines === frame.value?.lines) return
    frame.value = next
    if (next) far.value = metres(next.far)
  },
})
</script>

<template>
  <div v-if="frame" class="picked-frame" :style="{ '--kind': color }" aria-hidden="true">
    <svg><path class="back" :d="frame.lines" /><path :d="frame.lines" /></svg>
    <p :style="{ transform: `translate(${frame.x.toFixed(1)}px, ${Math.max(26, frame.y - 6).toFixed(1)}px) translate(-50%, -100%)` }"><b>{{ name }}</b> {{ far }}</p>
  </div>
</template>

<style scoped>
.picked-frame {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
}

svg {
  position: absolute;
  width: 100%;
  height: 100%;
}

path {
  fill: none;
  stroke: var(--kind);
  stroke-linecap: square;
  stroke-width: 1.5;
}

.back {
  stroke: rgb(0 0 0 / 0.55);
  stroke-width: 3.5;
}

p {
  position: absolute;
  top: 0;
  left: 0;
  padding: 1px 7px 2px;
  border-left: 3px solid var(--kind);
  background: var(--glass);
  color: var(--muted);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

b {
  color: var(--text);
  font-weight: 620;
}
</style>
