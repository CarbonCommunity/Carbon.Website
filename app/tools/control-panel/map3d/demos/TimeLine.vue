<script setup lang="ts">
import { computed, onBeforeUnmount } from 'vue'
import { clock, type DemoMark } from './demo'

/** Where the demo is. Dragged or clicked it goes elsewhere, with marks where someone died or something exploded. All times in ms. */
const props = defineProps<{ time: number; duration: number; marks: DemoMark[] }>()
const emit = defineEmits<{ seek: [time: number]; /** While it's dragged the time shouldn't go on by itself. */ hold: [isHeld: boolean] }>()

const partOf = (at: number) => (props.duration ? Math.min(1, at / props.duration) : 0)
const title = computed(() => (props.marks.length ? 'Red marks are deaths, yellow ones explosions' : undefined))

// Let go of anywhere on the page.
function letGo() {
  removeEventListener('pointerup', letGo, true)
  removeEventListener('pointercancel', letGo, true)
  emit('hold', false)
}
function grab(event: PointerEvent) {
  if (event.button !== 0) return
  addEventListener('pointerup', letGo, true)
  addEventListener('pointercancel', letGo, true)
  emit('hold', true)
}
onBeforeUnmount(() => {
  removeEventListener('pointerup', letGo, true)
  removeEventListener('pointercancel', letGo, true)
})
</script>

<template>
  <div class="time-line" :title="title">
    <input type="range" min="0" :max="Math.max(1, duration)" step="1" :value="time" :style="{ '--part': partOf(time) }" aria-label="Time in the demo" :aria-valuetext="`${clock(time)} of ${clock(duration)}`" @pointerdown="grab" @input="emit('seek', ($event.target as HTMLInputElement).valueAsNumber)" />
    <i v-for="(x, i) in marks" :key="i" :class="x.kind" :style="{ '--at': partOf(x.at) }" />
  </div>
</template>

<style scoped>
.time-line {
  --thumb: 9px;
  position: relative;
  display: flex;
  flex: 1;
  align-items: center;
  min-width: 60px;
  height: 100%;
}

input {
  width: 100%;
  height: 100%;
  margin: 0;
  background: none;
  cursor: pointer;
  appearance: none;
  touch-action: none;
}

/* Up to the middle of the thumb, which doesn't go past the ends. */
input::-webkit-slider-runnable-track {
  height: 6px;
  background: linear-gradient(to right, var(--ember) calc(var(--thumb) / 2 + var(--part) * (100% - var(--thumb))), var(--line-strong) 0);
}

input::-moz-range-track {
  height: 6px;
  background: linear-gradient(to right, var(--ember) calc(var(--thumb) / 2 + var(--part) * (100% - var(--thumb))), var(--line-strong) 0);
}

input::-webkit-slider-thumb {
  width: var(--thumb);
  height: 18px;
  margin-top: -6px;
  background: var(--text);
  appearance: none;
}

input::-moz-range-thumb {
  width: var(--thumb);
  height: 18px;
  border: 0;
  border-radius: 0;
  background: var(--text);
}

input:focus-visible {
  outline: 1px solid var(--ember);
}

i {
  position: absolute;
  top: calc(50% - 9px);
  left: calc(var(--thumb) / 2 + var(--at) * (100% - var(--thumb)) - 1px);
  width: 2px;
  height: 5px;
  background: var(--warn);
  pointer-events: none;
}

i.death {
  background: var(--bad);
}
</style>
