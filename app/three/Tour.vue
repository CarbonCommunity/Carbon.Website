<script lang="ts">
export interface Stop {
  name: string
  text: string
  /** Address of its picture. */
  picture: string
  /** Address of a clip to play in place of the picture. */
  clip?: string
  /** What happens in the clip, and when it begins (s). */
  steps?: { at: number; text: string; key?: string }[]
}
</script>

<script setup lang="ts">
import { Pause, Play } from '@lucide/vue'
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'

/** A list of what a tool can do, next to a large picture or clip of the one that is picked. */
const { stops } = defineProps<{ label: string; stops: Stop[] }>()

const picked = ref(0)
const stop = computed(() => stops[picked.value]!)
const hasSteps = computed(() => stops.some((x) => x.steps))

const screen = ref<HTMLElement>()
const video = ref<HTMLVideoElement>()
/** Clips only load and play while somebody can see them. The other pictures wait for that too. */
const isSeen = ref(false)
const wasSeen = ref(false)
const isPlaying = ref(true)
const time = ref(0)
const now = computed(() => (isSeen.value ? (stop.value.steps?.findLastIndex((x) => x.at <= time.value) ?? -1) : -1))

function pick(index: number) {
  time.value = 0
  picked.value = index
}
async function toggle() {
  isPlaying.value = !isPlaying.value
  await nextTick()
  if (isPlaying.value) void video.value?.play().catch(() => (isPlaying.value = false))
  else video.value?.pause()
}

let watching: IntersectionObserver | undefined
onMounted(() => {
  isPlaying.value = !matchMedia('(prefers-reduced-motion: reduce)').matches
  watching = new IntersectionObserver(([entry]) => {
    isSeen.value = entry!.isIntersecting
    wasSeen.value ||= isSeen.value
    if (!isSeen.value) time.value = 0
  })
  watching.observe(screen.value!)
})
onBeforeUnmount(() => watching?.disconnect())
</script>

<template>
  <div class="tour">
    <div class="list" role="group" :aria-label="label">
      <button v-for="(x, index) in stops" :key="x.name" type="button" :aria-pressed="picked === index" @click="pick(index)">
        <strong>{{ x.name }}</strong>
        <span>{{ x.text }}</span>
      </button>
    </div>
    <div class="shown">
      <div ref="screen" class="screen">
        <template v-for="(x, index) in stops" :key="x.name">
          <img v-if="wasSeen || picked === index" :src="x.picture" :alt="x.name" :class="{ on: picked === index }" width="1600" height="900" loading="lazy" decoding="async" />
        </template>
        <video v-if="isSeen && stop.clip" ref="video" :key="stop.clip" :src="stop.clip" :autoplay="isPlaying" :preload="isPlaying ? 'auto' : 'none'" loop muted playsinline disablepictureinpicture aria-hidden="true" @timeupdate="time = ($event.target as HTMLVideoElement).currentTime" />
        <button v-if="stop.clip" type="button" class="toggle" :title="isPlaying ? 'Pause' : 'Play'" :aria-label="isPlaying ? 'Pause' : 'Play'" @click="toggle"><component :is="isPlaying ? Pause : Play" :size="16" /></button>
      </div>
      <p class="about">{{ stop.text }}</p>
      <!-- The steps of all clips share one cell, so the page keeps its height. -->
      <div v-if="hasSteps" class="how">
        <ol v-for="(x, index) in stops" :key="x.name" :class="{ on: picked === index }">
          <li v-for="(step, i) in x.steps" :key="step.text" :class="{ now: picked === index && i === now }">
            <b>{{ i + 1 }}</b><span>{{ step.text }}</span><kbd v-if="step.key">{{ step.key }}</kbd>
          </li>
        </ol>
      </div>
    </div>
  </div>
</template>

<style scoped>
.tour {
  display: grid;
  grid-template-columns: minmax(260px, 340px) minmax(0, 1fr);
  gap: 32px;
  align-items: start;
  margin-top: 44px;
}

.list {
  border-top: 1px solid var(--line-strong);
}

.list button {
  display: block;
  width: 100%;
  padding: 13px 0;
  border-bottom: 1px solid var(--line-strong);
  text-align: left;
  transition: padding 0.2s var(--ease);
}

.list strong {
  display: block;
  color: var(--muted);
  font-size: 18px;
  font-stretch: 108%;
  font-weight: 620;
  line-height: 1.35;
  transition: color 0.15s;
}

.list span {
  display: block;
  margin-top: 3px;
  color: var(--faint);
  font-size: 14.5px;
  line-height: 1.45;
  transition: color 0.15s;
}

.list button:hover strong,
.list [aria-pressed='true'] strong {
  color: var(--text);
}

.list [aria-pressed='true'] {
  padding-left: 16px;
  box-shadow: inset 3px 0 var(--ember);
}

.list [aria-pressed='true'] span {
  color: var(--muted);
}

.shown {
  min-width: 0;
}

.screen {
  position: relative;
  aspect-ratio: 16 / 9;
  overflow: hidden;
  border: 1px solid var(--line-strong);
  background: var(--bg-sunken);
  box-shadow: var(--lift);
}

.screen img,
.screen video {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.screen img {
  opacity: 0;
  transition: opacity 0.25s;
}

.screen .on {
  opacity: 1;
}

.toggle {
  position: absolute;
  right: 12px;
  bottom: 12px;
  display: grid;
  width: 36px;
  height: 36px;
  place-items: center;
  border: 1px solid rgb(255 255 255 / 0.2);
  background: var(--glass);
  color: var(--text);
}

.toggle:hover {
  border-color: rgb(255 255 255 / 0.45);
}

.about {
  display: none;
}

.how {
  display: grid;
  margin-top: 16px;
}

.how ol {
  display: flex;
  flex-wrap: wrap;
  grid-area: 1 / 1;
  gap: 8px 22px;
  margin: 0;
  padding: 0;
  list-style: none;
  visibility: hidden;
}

.how .on {
  visibility: visible;
}

.how li {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--faint);
  font-size: 14.5px;
  line-height: 1.4;
  transition: color 0.15s;
}

.how b {
  flex: none;
  width: 20px;
  background: rgb(255 255 255 / 0.08);
  font-size: 12px;
  font-weight: 640;
  line-height: 20px;
  text-align: center;
  transition: background 0.15s;
}

.how .now {
  color: var(--text);
}

.how .now b {
  background: var(--ember-deep);
  color: #fff;
}

.how kbd {
  min-width: 20px;
  padding: 0 5px;
  border: 1px solid var(--line-strong);
  font: inherit;
  font-size: 12px;
  line-height: 18px;
  text-align: center;
}

/* On a phone the names are in one line to swipe through, above the picture. */
@media (max-width: 960px) {
  .tour {
    grid-template-columns: minmax(0, 1fr);
    gap: 0;
    margin-top: 32px;
  }

  .about {
    display: block;
    min-height: 3.1em;
    margin-top: 14px;
    color: var(--muted);
    font-size: 16px;
    line-height: 1.55;
  }

  .how {
    margin-top: 12px;
  }

  .how ol {
    display: grid;
    align-content: start;
    gap: 7px;
  }

  .list {
    display: flex;
    gap: 8px;
    margin: 0 -20px 14px;
    padding: 0 20px;
    overflow-x: auto;
    border: 0;
    scrollbar-width: none;
  }

  .list button {
    flex: none;
    width: auto;
    padding: 9px 14px;
    border: 1px solid var(--line-strong);
    background: var(--surface);
  }

  .list [aria-pressed='true'] {
    padding-left: 14px;
    border-color: var(--ember);
    box-shadow: none;
  }

  .list strong {
    font-size: 15px;
    white-space: nowrap;
  }

  .list span {
    display: none;
  }
}
</style>
