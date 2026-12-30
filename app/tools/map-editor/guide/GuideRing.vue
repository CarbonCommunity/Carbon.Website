<script setup lang="ts">
import { onBeforeUnmount, ref, useTemplateRef, watch } from 'vue'
import type { Guide } from './guide'

/** Around what a step is about, wherever that is right now. */
const { guide } = defineProps<{ guide: Guide }>()
const { lesson, ask, isDone, isFinished } = guide

const ring = ref<{ left: string; top: string; width: string; height: string } | null>(null)
const root = useTemplateRef('root')

/** Windows can be moved, closed and scrolled at any time, so where things are is looked up again and again while it matters. */
function aim() {
  const found = ask.value.at && !isDone.value && !isFinished.value ? [...(root.value?.closest('.map-editor')?.querySelectorAll(ask.value.at) ?? [])].map((x) => x.getBoundingClientRect()).find((x) => x.width > 0 && x.height > 0) : undefined
  if (!found) return void (ring.value = null)
  // Windows at the edge of the screen keep their ring inside it.
  const [left, top] = [Math.max(3, found.left - 4), Math.max(3, found.top - 4)]
  const next = { left: `${Math.round(left)}px`, top: `${Math.round(top)}px`, width: `${Math.round(Math.min(innerWidth - 3, found.right + 4) - left)}px`, height: `${Math.round(Math.min(innerHeight - 3, found.bottom + 4) - top)}px` }
  if (JSON.stringify(next) !== JSON.stringify(ring.value)) ring.value = next
}
let timer: ReturnType<typeof setInterval> | undefined
watch(() => !!lesson.value, (isOn) => {
  clearInterval(timer)
  if (isOn) timer = setInterval(aim, 120)
  else ring.value = null
}, { immediate: true })
watch(ask, aim, { flush: 'post' })
onBeforeUnmount(() => clearInterval(timer))
</script>

<template>
  <span ref="root" class="around"><Transition name="ring"><span v-if="ring" class="ring" :style="ring" /></Transition></span>
</template>

<style scoped>
/* No box of its own, so that nothing below is covered. */
.around {
  display: contents;
}

.ring {
  position: fixed;
  z-index: 85;
  border: 2px solid var(--ember);
  pointer-events: none;
  transition: left 0.22s var(--ease), top 0.22s var(--ease), width 0.22s var(--ease), height 0.22s var(--ease);
}

.ring::after {
  position: absolute;
  inset: -2px;
  box-shadow: 0 0 0 5px rgb(147 184 79 / 0.32);
  content: '';
  animation: breathe 1.8s ease-in-out infinite;
}

@keyframes breathe {
  50% {
    opacity: 0.15;
  }
}

.ring-enter-from,
.ring-leave-to {
  opacity: 0;
}
</style>
