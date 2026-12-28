<script lang="ts">
import CLIPS from './feature-clips.json'

export type ClipName = keyof typeof CLIPS
interface Step {
  /** When it begins (s). */
  at: number
  text: string
  key?: string
}
</script>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

/** A short clip of the real editor with its steps, next to the feature that is pointed at. It never gets in the way of the pointer. */
const { clip, name, beside, of } = defineProps<{ clip: ClipName; name: string; /** The whole list. */ beside: DOMRect; /** The feature in it. */ of: DOMRect }>()
const emit = defineEmits<{ close: [] }>()

const GAP = 12
const steps = computed<Step[]>(() => CLIPS[clip].steps)
const address = (kind: string) => `/map-editor/${clip}.${kind}?${CLIPS[clip].version}`

const isStill = matchMedia('(prefers-reduced-motion: reduce)').matches
const time = ref(0)
const length = ref(0)
const now = computed(() => (isStill ? -1 : steps.value.findLastIndex((x) => x.at <= time.value)))
function tick(event: Event) {
  const video = event.target as HTMLVideoElement
  time.value = video.currentTime
  length.value = video.duration || 0
}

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
  () => {
    time.value = 0
    void nextTick(put)
  },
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
    <div class="screen">
      <img v-if="isStill" :src="address('webp')" alt="" width="960" height="540" />
      <video v-else :key="clip" :src="address('webm')" :poster="address('webp')" width="960" height="540" autoplay loop muted playsinline disablepictureinpicture aria-hidden="true" @timeupdate="tick" />
      <i v-if="length" class="done" :style="{ transform: `scaleX(${time / length})` }" />
    </div>
    <ol>
      <li v-for="(x, i) in steps" :key="x.text" :class="{ now: i === now, past: i < now }"><b>{{ i + 1 }}</b><span>{{ x.text }}</span><kbd v-if="x.key">{{ x.key }}</kbd></li>
    </ol>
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

.screen {
  position: relative;
  aspect-ratio: 16 / 9;
  background: #14170f;
}

.screen img,
.screen video {
  display: block;
  width: 100%;
  height: 100%;
}

.done {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  height: 2px;
  background: var(--ember);
  transform-origin: left;
}

ol {
  display: grid;
  gap: 1px;
  margin: 0;
  padding: 9px 12px 11px;
  list-style: none;
}

li {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 3px 0;
  color: var(--muted);
  font-size: 14px;
  line-height: 1.35;
  transition: color 0.15s;
}

li b {
  flex: none;
  width: 20px;
  background: rgb(255 255 255 / 0.08);
  font-size: 12px;
  font-weight: 640;
  line-height: 20px;
  text-align: center;
  transition: background 0.15s;
}

li.now {
  color: var(--text);
}

li.now b {
  background: #4a6b22;
  color: #fff;
}

kbd {
  min-width: 20px;
  padding: 0 5px;
  border: 1px solid rgb(255 255 255 / 0.22);
  font: inherit;
  font-size: 12px;
  line-height: 18px;
  text-align: center;
}

@media (prefers-reduced-motion: reduce) {
  .clip {
    animation: none;
  }
}
</style>
