<script setup lang="ts">
import { Pause, Play } from '@lucide/vue'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import { type ClipName, clipOf } from './clips'

/** A short clip of the real editor with its steps, of which the one that is shown is lit. It only loads and plays while somebody can see it. */
const { name, canPause = false } = defineProps<{ name: ClipName; canPause?: boolean }>()
const shown = computed(() => clipOf(name))

const screen = useTemplateRef('screen')
const video = useTemplateRef('video')
const isSeen = ref(false)
const isPlaying = ref(true)
const time = ref(0)
const length = ref(0)
const now = computed(() => (length.value ? shown.value.steps.findLastIndex((x) => x.at <= time.value) : -1))

function tick(event: Event) {
  const { currentTime, duration } = event.target as HTMLVideoElement
  time.value = currentTime
  length.value = duration || 0
}
async function toggle() {
  isPlaying.value = !isPlaying.value
  await nextTick()
  if (isPlaying.value) void video.value?.play().catch(() => (isPlaying.value = false))
  else video.value?.pause()
}
watch([() => name, isSeen], () => (time.value = length.value = 0))

let watching: IntersectionObserver | undefined
onMounted(() => {
  isPlaying.value = !matchMedia('(prefers-reduced-motion: reduce)').matches
  watching = new IntersectionObserver((entries) => (isSeen.value = entries.at(-1)!.isIntersecting))
  watching.observe(screen.value!)
})
onBeforeUnmount(() => watching?.disconnect())
</script>

<template>
  <div class="player">
    <div ref="screen" class="screen">
      <img :src="shown.picture" alt="" width="960" height="540" loading="lazy" decoding="async" />
      <video v-if="isSeen && (isPlaying || canPause)" ref="video" :key="name" :src="shown.clip" :autoplay="isPlaying" :preload="isPlaying ? 'auto' : 'none'" width="960" height="540" loop muted playsinline disablepictureinpicture aria-hidden="true" @timeupdate="tick" />
      <button v-if="canPause" type="button" class="toggle" :title="isPlaying ? 'Pause' : 'Play'" :aria-label="isPlaying ? 'Pause' : 'Play'" @click="toggle"><component :is="isPlaying ? Pause : Play" :size="16" /></button>
      <i v-if="length" class="done" :style="{ transform: `scaleX(${time / length})` }" />
    </div>
    <ol>
      <li v-for="(x, i) in shown.steps" :key="x.text" :class="{ now: i === now }"><b>{{ i + 1 }}</b><span>{{ x.text }}</span><kbd v-if="x.key">{{ x.key }}</kbd></li>
    </ol>
  </div>
</template>

<style scoped>
.screen {
  position: relative;
  aspect-ratio: 16 / 9;
  background: var(--bg-sunken);
}

.screen :is(img, video) {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  border: 0;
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

.toggle {
  position: absolute;
  right: 10px;
  bottom: 10px;
  display: grid;
  width: 34px;
  height: 34px;
  place-items: center;
  border: 1px solid rgb(255 255 255 / 0.2);
  background: var(--glass, rgb(24 22 21 / 0.7));
  color: var(--text);
}

.toggle:hover {
  border-color: rgb(255 255 255 / 0.45);
}

.player ol {
  display: grid;
  gap: 1px;
  margin: 0;
  padding: 9px 12px 11px;
  list-style: none;
}

.player li {
  display: flex;
  align-items: center;
  gap: 9px;
  margin: 0;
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
  background: var(--ember-deep);
  color: #fff;
}

kbd {
  min-width: 20px;
  padding: 0 5px;
  border: 1px solid rgb(255 255 255 / 0.22);
  background: none;
  font: inherit;
  font-size: 12px;
  line-height: 18px;
  text-align: center;
}
</style>
