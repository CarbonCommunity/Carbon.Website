<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import ClipPlayer from './ClipPlayer.vue'
import type { ClipName } from './clips'

/** A short clip of the real editor with its steps, next to the feature that is pointed at. It never gets in the way of the pointer. */
const { clip, name, beside, of } = defineProps<{ clip: ClipName; name: string; /** The whole list. */ beside: DOMRect; /** The feature in it. */ of: DOMRect }>()
const emit = defineEmits<{ close: [] }>()

const GAP = 12

const card = ref<HTMLElement>()
const place = ref({ left: '0px', top: '0px' })
/** Beside the list when there's room, otherwise over or under the feature. */
function put() {
  if (!card.value) return
  const { offsetWidth: width, offsetHeight: height } = card.value
  const [most, tallest] = [document.documentElement.clientWidth, window.innerHeight]
  const within = (at: number, size: number, all: number) => Math.max(GAP, Math.min(at, all - size - GAP))
  const isBeside = beside.right + GAP * 2 + width <= most
  const left = isBeside ? beside.right + GAP : within(of.left - 10, width, most)
  const above = of.top - GAP - height
  const isAbove = of.top > tallest - of.bottom
  const top = isBeside ? within(of.top + of.height / 2 - height / 2, height, tallest) : within(isAbove ? above : of.bottom + GAP, height, tallest)
  place.value = { left: `${left}px`, top: `${top}px` }
}
watch(
  () => [clip, of],
  () => void nextTick(put),
)

const close = () => emit('close')
onMounted(() => {
  card.value?.showPopover?.()
  put()
  addEventListener('resize', close)
  addEventListener('scroll', close, { capture: true, passive: true })
})
onBeforeUnmount(() => {
  removeEventListener('resize', close)
  removeEventListener('scroll', close, { capture: true })
})
</script>

<template>
  <div ref="card" class="clip" popover="manual" role="status" :aria-label="`How to: ${name}`" :style="place">
    <ClipPlayer :name="clip" />
  </div>
</template>

<style scoped>
.clip {
  position: fixed;
  inset: auto;
  width: min(560px, 100vw - 24px);
  margin: 0;
  padding: 0;
  overflow: hidden;
  border: 1px solid rgb(255 255 255 / 0.16);
  background: rgb(26 28 24);
  box-shadow: 0 14px 44px rgb(0 0 0 / 0.5);
  color: var(--text);
  pointer-events: none;
  animation: come 0.14s ease-out;
}

/* Room for a larger one, between the list and the new map. */
@media (min-width: 1800px) and (min-height: 901px) {
  .clip {
    width: 760px;
  }
}

@keyframes come {
  from {
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .clip {
    animation: none;
  }
}
</style>
