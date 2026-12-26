<script setup lang="ts">
import { Maximize } from '@lucide/vue'
import { onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef } from 'vue'
import type { AssetClient } from '../rust-files/client'
import type { InterfaceData } from '../rust-files/interface'
import { InterfaceView, isShownFirst } from '../rust-files/render/interface-view'
import InterfaceTree from './InterfaceTree.vue'
import { sizeText } from './interface-size'
import { titleOf } from './kinds'
import type { Thumbnails } from './thumbnails'

/** An interface of the game to look at up close, with what it is made of below it. */
const props = defineProps<{ path: string; client: AssetClient; thumbnails: Thumbnails }>()
const emit = defineEmits<{ facts: [facts: [string, string][]] }>()

/** How far a pointer moves before it isn't a click. */
const STILL = 4

const canvas = useTemplateRef('canvas')
const state = ref<'loading' | 'shown' | 'empty' | 'failed'>('loading')
const problem = ref('')
const progress = ref({ done: 0, total: 0 })
const data = shallowRef<InterfaceData | null>(null)
/** What someone turned on or off, by the number of the node. */
const changes = shallowRef<ReadonlyMap<number, boolean>>(new Map())
const selected = ref(-1)
const outline = shallowRef<ReturnType<InterfaceView['outline']>>(null)
const size = shallowRef<[number, number] | null>(null)
const isMoved = ref(false)
let view: InterfaceView | null = null
let observer: ResizeObserver | undefined
let isGone = false

const isOn = (index: number) => changes.value.get(index) ?? isShownFirst(data.value!.nodes[index]!)
const onProgress = (done: number, total: number) => (progress.value = { done, total })

function follow() {
  outline.value = selected.value < 0 ? null : (view?.outline(selected.value) ?? null)
  size.value = selected.value < 0 ? null : (view?.sizeOf(selected.value) ?? null)
  isMoved.value = !!view && !view.isFitted
}

async function show() {
  state.value = 'loading'
  problem.value = ''
  props.thumbnails.pause(true)
  try {
    if (!view) {
      view = new InterfaceView(canvas.value!, props.client)
      view.onMove = follow
    }
    data.value ??= await props.client.interface(props.path)
    if (isGone) return
    if (!data.value) {
      state.value = 'empty'
      return
    }
    const isSeen = await view.show(data.value, isOn, onProgress)
    if (isGone || isSeen === undefined) return
    state.value = isSeen ? 'shown' : 'empty'
    const [width, height] = view.sizeOf(0) ?? [0, 0]
    const count = data.value.nodes.length
    emit('facts', [...(width && height ? [['Size', sizeText([width, height])] as [string, string]] : []), ['Objects', count.toLocaleString('en-US')]])
  } catch (ex) {
    if (isGone) return
    problem.value = ex instanceof Error ? ex.message : String(ex)
    state.value = 'failed'
  } finally {
    if (!isGone) props.thumbnails.pause(false)
  }
}

async function change(next: ReadonlyMap<number, boolean>) {
  changes.value = next
  const isSeen = await view?.update(isOn, onProgress)
  if (isGone || isSeen === undefined) return
  state.value = isSeen ? 'shown' : 'empty'
}

function select(index: number) {
  selected.value = index
  follow()
}

const placeOf = (event: MouseEvent) => {
  const { left, top } = canvas.value!.getBoundingClientRect()
  return [event.clientX - left, event.clientY - top] as const
}

function onWheel(event: WheelEvent) {
  if (state.value !== 'shown') return
  event.preventDefault()
  view?.zoomBy(Math.exp(-event.deltaY * (event.deltaMode ? 0.05 : 0.0016)), ...placeOf(event))
}

const pointers = new Map<number, readonly [number, number]>()
let travelled = 0

function onDown(event: PointerEvent) {
  if (!pointers.size) travelled = 0
  pointers.set(event.pointerId, placeOf(event))
  canvas.value!.setPointerCapture(event.pointerId)
}

function onDrag(event: PointerEvent) {
  const before = pointers.get(event.pointerId)
  if (!before || !view) return
  const now = placeOf(event)
  const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1]
  travelled += Math.hypot(now[0] - before[0], now[1] - before[1])
  pointers.set(event.pointerId, now)
  if (travelled < STILL) return
  if (other) {
    const far = (at: readonly [number, number]) => Math.max(1, Math.hypot(at[0] - other[0], at[1] - other[1]))
    view.zoomBy(far(now) / far(before), (now[0] + other[0]) / 2, (now[1] + other[1]) / 2)
  } else view.pan(now[0] - before[0], now[1] - before[1])
}

function onUp(event: PointerEvent) {
  if (!pointers.delete(event.pointerId) || pointers.size || travelled >= STILL || event.type === 'pointercancel') return
  select(view?.nodeAt(...placeOf(event)) ?? -1)
}

const KEYS: Record<string, (view: InterfaceView) => void> = {
  ArrowLeft: (x) => x.pan(40, 0),
  ArrowRight: (x) => x.pan(-40, 0),
  ArrowUp: (x) => x.pan(0, 40),
  ArrowDown: (x) => x.pan(0, -40),
  '+': (x) => x.zoomBy(1.25),
  '=': (x) => x.zoomBy(1.25),
  '-': (x) => x.zoomBy(0.8),
  '0': (x) => x.fit(),
}

function onKey(event: KeyboardEvent) {
  const run = KEYS[event.key]
  if (!run || !view || event.ctrlKey || event.metaKey || event.altKey) return
  event.preventDefault()
  run(view)
}

onMounted(() => {
  observer = new ResizeObserver(() => view?.resize())
  observer.observe(canvas.value!)
  void show()
})
onBeforeUnmount(() => {
  isGone = true
  observer?.disconnect()
  view?.dispose()
  props.thumbnails.pause(false)
})
</script>

<template>
  <div class="stage">
    <canvas
      ref="canvas"
      :class="{ shown: state === 'shown' }"
      role="img"
      :aria-label="`The interface ${titleOf(path)}. The arrow keys move it, plus and minus zoom.`"
      :tabindex="state === 'shown' ? 0 : -1"
      @wheel="onWheel"
      @pointerdown="onDown"
      @pointermove="onDrag"
      @pointerup="onUp"
      @pointercancel="onUp"
      @keydown="onKey"
    />
    <i v-if="outline && state === 'shown'" class="outline" :style="{ left: `${outline.left}px`, top: `${outline.top}px`, width: `${outline.width}px`, height: `${outline.height}px` }" />
    <button v-if="isMoved && state === 'shown'" type="button" class="fit" aria-label="Show all of it" title="Show all of it" @click="view?.fit()"><Maximize :size="15" /></button>
    <div v-if="state === 'loading'" class="loading" role="status">
      <div class="bar"><i :style="{ transform: `scaleX(${progress.total ? progress.done / progress.total : 0.04})` }" /></div>
      <p>{{ progress.total ? `${progress.done} of ${progress.total} pictures` : 'Reading it' }}</p>
    </div>
    <p v-else-if="state === 'empty'" class="message">{{ data ? 'Nothing in it shows by itself. The game fills it in, or turns parts of it on.' : 'There is no interface in it.' }}</p>
    <p v-else-if="state === 'failed'" class="message" role="alert">It couldn’t be drawn. {{ problem }} <button type="button" @click="show">Try again</button></p>
  </div>
  <InterfaceTree v-if="data && state !== 'loading' && state !== 'failed'" :data="data" :changes="changes" :selected="selected" :size="size" @change="change" @select="select" />
</template>

<style scoped>
.stage {
  position: relative;
  display: grid;
  height: clamp(260px, 42dvh, 460px);
  overflow: hidden;
  border-bottom: 1px solid var(--line);
  background: radial-gradient(circle at 50% 42%, #55504a, #2b2826 78%);
  color: rgb(255 255 255 / 0.75);
  font-size: 13.5px;
}

canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: grab;
  touch-action: none;
  transition: opacity 0.25s;
}

canvas.shown {
  opacity: 1;
}

canvas:active {
  cursor: grabbing;
}

canvas:focus-visible {
  outline-offset: -3px;
}

.outline {
  position: absolute;
  outline: 1px solid var(--ember);
  box-shadow: 0 0 0 2px rgb(0 0 0 / 0.5);
  pointer-events: none;
}

.fit {
  position: absolute;
  right: 10px;
  bottom: 10px;
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: var(--radius);
  background: rgb(15 14 14 / 0.6);
}

.fit:hover {
  background: var(--bg-sunken);
}

.loading {
  position: relative;
  display: grid;
  gap: 7px;
  align-self: end;
  padding: 0 20px 16px;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
}

.bar {
  height: 3px;
  overflow: hidden;
  background: rgb(255 255 255 / 0.16);
}

.bar i {
  display: block;
  height: 100%;
  background: var(--ember);
  transform-origin: left;
  transition: transform 0.2s;
}

.message {
  position: relative;
  place-self: center;
  max-width: 34ch;
  text-align: center;
}

.message button {
  text-decoration: underline;
}
</style>
