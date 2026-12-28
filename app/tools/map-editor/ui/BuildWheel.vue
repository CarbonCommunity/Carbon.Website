<script setup lang="ts">
import '../../layout-designer/fonts/fonts.css'
import { computed, inject, ref, useTemplateRef, watch } from 'vue'
import { editorKey } from '../editor'
import { anglesOf, sliceAt } from '../model/wheel'
import GameIcon from './GameIcon.vue'
import { useWheelMotion } from './wheel-motion'

/** The menu of the building plan and the hammer, drawn like the game's own. All sizes are those it has on a screen 1080 pixels high. */
const editor = inject(editorKey)!
const { build } = editor
const { wheel, skinOf } = build

const [OUTER, INNER] = [365, 239]
/** The part that is picked sticks out, and leaves a gap in the middle. */
const [PICKED_OUTER, PICKED_INNER] = [375, 245]
const ICONS_AT = 302
const ICON = 74

const parts = computed(() => anglesOf(wheel.value?.slices ?? []))
const slice = computed(() => wheel.value?.slices[wheel.value.picked] ?? null)
const point = (angle: number, far: number) => {
  const a = (angle * Math.PI) / 180
  return `${(Math.sin(a) * far).toFixed(2)} ${(-Math.cos(a) * far).toFixed(2)}`
}
const target = computed(() => (wheel.value ? parts.value[wheel.value.picked] : null))
const sweep = useWheelMotion(target, useTemplateRef<HTMLElement>('disc'))
const picked = computed(() => {
  if (!sweep.value) return ''
  const { from, to } = sweep.value
  const isWide = to - from > 180 ? 1 : 0
  return `M${point(from, PICKED_OUTER)}A${PICKED_OUTER} ${PICKED_OUTER} 0 ${isWide} 1 ${point(to, PICKED_OUTER)}L${point(to, PICKED_INNER)}A${PICKED_INNER} ${PICKED_INNER} 0 ${isWide} 0 ${point(from, PICKED_INNER)}Z`
})
const placed = computed(() => (wheel.value?.slices ?? []).map((x, i) => {
  const { from, to } = parts.value[i]
  const middle = ((from + to) / 2) * (Math.PI / 180)
  return { ...x, left: Math.sin(middle) * ICONS_AT, top: -Math.cos(middle) * ICONS_AT, size: ICON * x.size }
}))

/** Where the mouse was when it opened. Until it moves, what is in the hand stays picked. */
const start = ref<{ x: number; y: number } | null>(null)
watch(() => !!wheel.value, () => (start.value = null))

function move(event: PointerEvent) {
  if (!wheel.value || wheel.value.pull) return
  start.value ??= { x: event.clientX, y: event.clientY }
  if (Math.hypot(event.clientX - start.value.x, event.clientY - start.value.y) < 6) return
  aim(event)
}

function aim(event: { clientX: number; clientY: number; currentTarget: EventTarget | null }) {
  const { left, top, width, height } = (event.currentTarget as HTMLElement).getBoundingClientRect()
  build.pick(sliceAt(wheel.value!.slices, event.clientX - left - width / 2, event.clientY - top - height / 2))
}

function click(event: MouseEvent) {
  aim(event as MouseEvent & { currentTarget: EventTarget })
  build.finishWheel(editor.document.value)
}
</script>

<template>
  <Transition name="wheel" :duration="{ enter: 100, leave: 50 }"><div v-if="wheel && slice" class="build-wheel" role="dialog" :aria-label="wheel.kind === 'blocks' ? 'Building blocks' : 'Materials'" @pointermove="move" @click="click" @pointerdown.right="wheel = null" @contextmenu.prevent @wheel.prevent="build.pick((wheel.picked + ($event.deltaY > 0 ? 1 : -1) + wheel.slices.length) % wheel.slices.length)">
    <div class="behind" />
    <div ref="disc" class="wheel">
      <svg viewBox="-380 -380 760 760" aria-hidden="true">
        <circle class="inside" :r="INNER" />
        <circle class="ring" :r="(OUTER + INNER) / 2" :stroke-width="OUTER - INNER" />
        <path class="picked" :d="picked" />
      </svg>
      <GameIcon v-for="(x, i) in placed" :key="x.id" class="slice" :class="{ picked: i === wheel.picked }" :path="x.icon" :style="{ '--x': x.left, '--y': x.top, '--size': x.size }" />
      <div class="middle">
        <GameIcon class="large" :path="slice.icon" />
        <strong :class="{ long: slice.name.length > 16 }">{{ slice.name }}</strong>
        <p>{{ slice.about }}</p>
        <div v-if="skinOf && skinOf.count > 1" class="skins"><button type="button" title="The skin before (Q)" @click.stop="build.nextSkin(-1)"><kbd>Q</kbd></button><span>{{ skinOf.name }}</span><button type="button" title="The next skin (E)" @click.stop="build.nextSkin(1)"><kbd>E</kbd></button></div>
        <ul><li v-for="x in slice.cost" :key="x.item"><b>{{ x.amount.toLocaleString('en-US') }}</b> x {{ x.item }}</li></ul>
      </div>
    </div>
  </div></Transition>
</template>

<style scoped>
.build-wheel {
  --cream: #f7ebe1;
  --red: #cd412b;

  position: absolute;
  inset: 0;
  z-index: 6;
  display: grid;
  place-items: center;
  overflow: hidden;
  container-type: size;
  font-family: 'Roboto Condensed', sans-serif;
  user-select: none;
  cursor: default;
}

.behind {
  position: absolute;
  inset: 0;
  background: rgb(8 7 6 / 0.58);
  backdrop-filter: blur(5px);
}

/* Half as high as the map, and --u is a pixel of the game in it. The game's own is larger, but there it's all there is on the screen. */
.wheel {
  --u: calc(min(max(50cqh, 400px), 96cqh, 94cqw) / 760);

  position: relative;
  width: calc(var(--u) * 760);
  aspect-ratio: 1;
}

/* The way the game's own opens and closes, frame by frame from a recording: large and see-through at first, with one bounce, and gone at once. */
.wheel-enter-active .wheel {
  animation: open 100ms linear, appear 70ms linear;
}

.wheel-enter-active .behind {
  animation: appear-behind 100ms linear;
}

.wheel-leave-active {
  pointer-events: none;
}

.wheel-leave-active .wheel {
  visibility: hidden;
}

.wheel-leave-active .behind {
  animation: appear-behind 50ms linear reverse forwards;
}

@keyframes open {
  0% { scale: 1.5; }
  16% { scale: 1.4; }
  33% { scale: 1.07; }
  50% { scale: 1.115; }
  67% { scale: 1.07; }
  83% { scale: 1.022; }
}

@keyframes appear {
  from { opacity: 0.35; }
}

@keyframes appear-behind {
  from { opacity: 0; }
}

@media (prefers-reduced-motion: reduce) {
  .wheel-enter-active .wheel {
    animation: none;
  }
}

svg {
  position: absolute;
  inset: 0;
}

.inside {
  fill: rgb(28 27 24 / 0.6);
}

.ring {
  fill: none;
  stroke: var(--cream);
}

path.picked {
  fill: var(--red);
}

.slice {
  position: absolute;
  top: calc(50% + var(--u) * (var(--y) - var(--size) / 2));
  left: calc(50% + var(--u) * (var(--x) - var(--size) / 2));
  width: calc(var(--u) * var(--size));
  aspect-ratio: 1;
  color: var(--red);
}

.slice.picked {
  color: var(--cream);
}

.middle {
  position: absolute;
  top: calc(50% - var(--u) * 206);
  left: 50%;
  display: grid;
  justify-items: center;
  width: calc(var(--u) * 440);
  color: var(--cream);
  text-align: center;
  translate: -50%;
}

.large {
  width: calc(var(--u) * 150);
  aspect-ratio: 1;
  color: var(--red);
  opacity: 0.86;
}

strong {
  font-size: calc(var(--u) * 50);
  font-weight: 700;
  line-height: 1.12;
  white-space: nowrap;
}

strong.long {
  font-size: calc(var(--u) * 42);
}

p {
  display: grid;
  align-content: start;
  max-width: calc(var(--u) * 270);
  min-height: calc(var(--u) * 66);
  margin: calc(var(--u) * 4) 0 0;
  color: rgb(247 235 225 / 0.66);
  font-size: max(13px, var(--u) * 24);
  font-weight: 700;
  line-height: 1.25;
}

/* Longer texts than the game has room for. */
p:has(+ *) {
  text-wrap: balance;
}

.skins {
  display: grid;
  grid-template-columns: auto minmax(calc(var(--u) * 150), auto) auto;
  align-items: center;
  margin-top: calc(var(--u) * 8);
  font-size: max(13px, var(--u) * 21);
  font-weight: 700;
}

.skins button {
  padding: calc(var(--u) * 5);
  background: none;
}

.skins kbd {
  display: grid;
  place-items: center;
  width: max(20px, var(--u) * 28);
  height: max(20px, var(--u) * 28);
  border: 0;
  background: var(--cream);
  color: #2b2724;
  font: inherit;
  font-size: max(12px, var(--u) * 18);
  box-shadow: none;
}

.skins button:hover kbd {
  background: var(--red);
  color: var(--cream);
}

ul {
  display: grid;
  gap: calc(var(--u) * 2);
  margin: calc(var(--u) * 6) 0 0;
  padding: 0;
  color: rgb(247 235 225 / 0.72);
  font-size: max(12px, var(--u) * 18);
  list-style: none;
}

li b {
  color: var(--cream);
  font-weight: 400;
}
</style>
