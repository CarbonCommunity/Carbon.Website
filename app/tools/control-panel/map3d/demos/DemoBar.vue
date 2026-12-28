<script setup lang="ts">
import { LoaderCircle, Pause, Play, Repeat, RotateCcw, RotateCw, Video, X } from '@lucide/vue'
import { onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import { clock } from './demo'
import { letGo } from './let-go'
import TimeLine from './TimeLine.vue'
import type { Demos } from './use-demos'
import { JUMP, SPEEDS } from './use-playing'

/** Over the bottom of the map while a demo plays. */
const { demos, map, isWalking } = defineProps<{ demos: Demos; /** What the map is drawn in. Someone who moves the camera there wants to look elsewhere. */ map: HTMLElement | null; isWalking: boolean }>()
const root = useTemplateRef('root')

/** It goes on afterwards when it did before. */
let wasRunning = false
function hold(isHeld: boolean) {
  if (isHeld) wasRunning = demos.isRunning
  // Dragged to the end it stays there, as from there it would start over.
  else if (demos.time >= (demos.playing?.duration ?? 0)) return
  if (wasRunning && demos.isRunning === isHeld) demos.togglePlay()
}

const isByPointer = ref(false)
function pickSpeed(event: Event) {
  const target = event.target as HTMLSelectElement
  demos.speed = Number(target.value)
  if (isByPointer.value) target.blur()
}

/** What has a use of its own for these keys. */
const BUSY = 'dialog, select, textarea, [contenteditable], [role="menu"], [role="slider"]'
function onKey(event: KeyboardEvent) {
  const target = event.target as HTMLElement
  const isHere = !!root.value?.contains(target)
  if (event.ctrlKey || event.metaKey || event.altKey || (target !== document.body && !root.value?.closest('.map-editor')?.contains(target))) return
  // Who walks jumps with the space bar.
  if (!isHere && (isWalking || target.matches('input'))) return
  if (target.closest(BUSY)) return
  if (event.code === 'Space') {
    if (target.closest('button, a, summary')) return
    if (!event.repeat) demos.togglePlay()
  } else if (event.code === 'ArrowLeft' || event.code === 'ArrowRight') void demos.jump(event.code === 'ArrowLeft' ? -JUMP : JUMP)
  else return
  event.preventDefault()
  // Else the camera flies sideways. A and D still do that.
  event.stopImmediatePropagation()
}

const FLYING = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ArrowUp', 'ArrowDown'])
const onMapKey = (event: KeyboardEvent) => FLYING.has(event.code) && !event.ctrlKey && !event.metaKey && demos.letGo()
/** A click alone moves nothing. */
const onMapMove = (event: PointerEvent) => event.buttons && demos.letGo()
const onMapWheel = () => demos.letGo()
/** Before the map hears of them, as it keeps some for itself. */
const CAPTURE = { capture: true, passive: true }
function listen(to: HTMLElement | null, isOn: boolean) {
  const change = isOn ? 'addEventListener' : 'removeEventListener'
  to?.[change]('keydown', onMapKey as EventListener, CAPTURE)
  to?.[change]('pointermove', onMapMove as EventListener, CAPTURE)
  to?.[change]('wheel', onMapWheel, CAPTURE)
}
watch(() => map, (next, last) => {
  listen(last ?? null, false)
  listen(next, true)
}, { immediate: true })

onMounted(() => addEventListener('keydown', onKey, true))
onBeforeUnmount(() => {
  removeEventListener('keydown', onKey, true)
  listen(map, false)
})
</script>

<template>
  <section v-if="demos.playing" ref="root" class="demo-bar" aria-label="Demo" @click="letGo">
    <div class="row" :class="{ paused: !demos.isRunning }">
      <button type="button" class="play" :aria-label="demos.isRunning ? 'Pause' : 'Play'" :title="`${demos.isRunning ? 'Pause' : 'Play'} (Space)`" @click="demos.togglePlay"><LoaderCircle v-if="demos.isWaiting" class="wait" :size="17" /><Pause v-else-if="demos.isRunning" :size="17" fill="currentColor" /><Play v-else :size="17" fill="currentColor" /></button>
      <button type="button" aria-label="10 seconds back" title="10 seconds back (Left)" @click="demos.jump(-JUMP)"><RotateCcw :size="16" /></button>
      <button type="button" aria-label="10 seconds on" title="10 seconds on (Right)" @click="demos.jump(JUMP)"><RotateCw :size="16" /></button>
      <span class="time"><b>{{ clock(demos.time) }}</b> / {{ clock(demos.playing.duration) }}</span>
      <TimeLine class="when" :time="demos.time" :duration="demos.playing.duration" :marks="demos.playing.marks" @seek="demos.seek" @hold="hold" />
      <span class="name" :title="demos.playing.name">{{ demos.playing.name }}</span>
      <select class="speed" aria-label="Speed" title="Speed" :value="demos.speed" @pointerdown="isByPointer = true" @keydown="isByPointer = false" @change="pickSpeed">
        <option v-for="x in SPEEDS" :key="x" :value="x">{{ x }}×</option>
      </select>
      <button type="button" aria-label="Start over at the end" :title="demos.isLooping ? 'It starts over at the end' : 'It stops at the end'" :aria-pressed="demos.isLooping" @click="demos.isLooping = !demos.isLooping"><Repeat :size="15" /></button>
      <button type="button" class="wide" aria-label="Follow the camera" :title="demos.isFollowing ? 'You see what was seen while recording. Move the map to look around yourself' : 'See what was seen while recording'" :aria-pressed="demos.isFollowing" :disabled="!demos.playing.pose" @click="demos.isFollowing ? demos.letGo() : demos.follow()"><Video :size="16" /><span>Follow</span></button>
      <button type="button" class="wide close" aria-label="Close the demo" title="Close the demo and see the server live again" @click="demos.close"><X :size="16" /><span>Back to live</span></button>
    </div>
  </section>
</template>

<style scoped>
.demo-bar {
  position: absolute;
  z-index: 4;
  max-width: 920px;
  border: 1px solid var(--line-strong);
  background: var(--glass);
  backdrop-filter: var(--frost);
  box-shadow: 0 8px 26px rgb(0 0 0 / 0.45);
  container-type: inline-size;
  transform: translateX(-50%);
}

.row {
  display: flex;
  align-items: center;
  height: 36px;
}

.row > button {
  display: flex;
  flex: none;
  gap: 6px;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 100%;
  color: var(--muted);
}

.row > button.wide {
  width: auto;
  padding: 0 10px;
  border-left: 1px solid var(--edge);
}

.row > button.play {
  width: 40px;
  background: var(--ember-deep) var(--gloss);
  color: #fff;
}

.row > button:not(.play, :disabled):hover {
  background: var(--hover);
  color: var(--text);
}

.row > button[aria-pressed='true'] {
  background: var(--picked);
  color: #fff;
}

.row > button:disabled {
  opacity: 0.4;
}

.row > :is(button, select):focus-visible {
  outline: 1px solid var(--ember);
  outline-offset: -1px;
}

.time {
  flex: none;
  padding: 0 10px 0 6px;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.time b {
  color: var(--text);
  font-weight: 640;
}

.name {
  overflow: hidden;
  flex: 0 1 auto;
  max-width: 130px;
  padding-left: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.speed {
  flex: none;
  height: 100%;
  padding: 0 8px;
  border: 0;
  background: none;
  color: var(--text);
  font: inherit;
  font-variant-numeric: tabular-nums;
  text-align: center;
  cursor: pointer;
}

.speed:hover {
  background: var(--hover);
}

.speed option {
  background: var(--panel);
}

.wait {
  animation: turn 0.9s linear infinite;
}

@keyframes turn {
  to {
    transform: rotate(1turn);
  }
}

@container (max-width: 720px) {
  .name,
  .wide > span {
    display: none;
  }
}

/* On phones the time line has a row of its own, and everything is large enough for a thumb. */
@container (max-width: 520px) {
  .row {
    flex-wrap: wrap;
    height: auto;
  }

  .row > button,
  .speed {
    flex: 1 0 auto;
    height: 40px;
  }

  .time,
  .when {
    order: -2;
    height: 34px;
    line-height: 34px;
  }

  .time {
    padding: 0 12px;
  }

  .when {
    margin-right: 12px;
  }

  /* Ends the first row. */
  .row::before {
    flex: 0 0 100%;
    order: -1;
    content: '';
  }
}
</style>
