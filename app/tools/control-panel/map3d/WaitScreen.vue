<script setup lang="ts">
import { Check, Circle, LoaderCircle } from '@lucide/vue'
import { computed, onMounted, useTemplateRef } from 'vue'
import { bytes, number } from '../format'
import { clock } from './demos/demo'
import type { WaitProgress } from './render/wait-progress'

/** Covers the map until all of it is loaded, for people who turned that on. */
const props = defineProps<{ progress: WaitProgress }>()
defineEmits<{ skip: [] }>()
const percent = computed(() => Math.floor(props.progress.part * 100))
/** The keys would move the camera behind it. */
const skip = useTemplateRef('skip')
onMounted(() => skip.value?.focus({ preventScroll: true }))

const steps = computed(() => {
  const { hasGround, isPlaced, kinds, pieces, hasPieces, near, hasNear, server, places } = props.progress
  const hasKinds = isPlaced && kinds.total > 0 && kinds.done === kinds.total
  const stateOf = (isDone: boolean, isRunning = true) => (isDone ? 'done' : isRunning ? 'running' : 'waiting')
  return [
    { text: 'Ground, roads and grass', detail: '', state: stateOf(hasGround) },
    { text: 'Where everything stands', detail: '', state: stateOf(isPlaced) },
    { text: 'What objects are made of', detail: kinds.total ? `${number(kinds.done)} of ${number(kinds.total)} kinds` : '', state: stateOf(hasKinds, kinds.total > 0) },
    { text: 'Objects on the whole map', detail: pieces.total ? `${number(pieces.done)} of ${number(pieces.total)} parts` : '', state: stateOf(hasPieces, pieces.total > 0) },
    ...(server ? [{ text: 'Doors, recyclers and more from the server', detail: server === 'late' ? 'Follows later' : '', state: stateOf(server === 'here', server === 'asking') }] : []),
    { text: 'Detail around you', detail: hasPieces && !hasNear && near ? `${number(near)} to go` : '', state: stateOf(hasNear, hasPieces) },
    { text: 'A first look around', detail: places ? `${places.done} of ${places.total} places` : '', state: stateOf(false, hasNear) },
  ]
})

const figures = computed(() => {
  const { models, materials, textures, memory, seconds } = props.progress
  return [
    { name: 'Models', value: number(models) },
    { name: 'Textures', value: number(textures) },
    { name: 'Materials', value: number(materials) },
    { name: 'Memory', value: bytes(memory.used) },
    { name: 'Memory limit', value: bytes(memory.budget) },
    { name: 'Time', value: clock(seconds * 1000) },
  ]
})
const latest = computed(() => props.progress.latest.replace(/^assets\/(bundled\/prefabs\/|prefabs\/)?/, '').replace(/\.prefab.*$/, ''))
</script>

<template>
  <div class="wait-screen">
    <div class="box">
      <h2>Loading the whole map <b>{{ percent }}%</b></h2>
      <span class="bar" role="progressbar" aria-label="Loading the whole map" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="percent"><i :style="{ transform: `scaleX(${progress.part})` }" /></span>
      <ol>
        <li v-for="step in steps" :key="step.text" :class="step.state">
          <Check v-if="step.state === 'done'" :size="14" />
          <LoaderCircle v-else-if="step.state === 'running'" :size="14" class="spin" />
          <Circle v-else :size="14" />
          <span>{{ step.text }}</span>
          <small>{{ step.detail }}</small>
        </li>
      </ol>
      <dl>
        <div v-for="figure in figures" :key="figure.name"><dt>{{ figure.name }}</dt><dd>{{ figure.value }}</dd></div>
      </dl>
      <p class="latest" :title="progress.latest" translate="no">{{ latest || '…' }}</p>
      <p>Once it’s done, the map stutters less while you fly around. Keep this page in view, or loading pauses.</p>
      <button ref="skip" type="button" class="button small" title="The rest loads as you fly to it" @click="$emit('skip')">Start now</button>
    </div>
  </div>
</template>

<style scoped>
.wait-screen {
  position: absolute;
  z-index: 70;
  inset: 0;
  display: grid;
  place-items: center;
  padding: 16px;
  overflow: auto;
  background: rgb(14 15 12 / 0.6);
  backdrop-filter: blur(14px);
}

.box {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
  width: min(460px, 100%);
  padding: 16px;
  border: 1px solid var(--line-strong);
  background: var(--menu);
  color: var(--text);
}

h2 {
  display: flex;
  gap: 12px;
  justify-content: space-between;
  font-size: 15px;
  font-weight: 640;
}

b,
small,
dd {
  font-variant-numeric: tabular-nums;
}

.bar {
  display: block;
  height: 4px;
  overflow: hidden;
  background: var(--line);
}

.bar i {
  display: block;
  height: 100%;
  background: var(--ember);
  transform-origin: left;
  transition: transform 0.3s linear;
}

ol {
  display: grid;
  margin: 0;
  padding: 0;
  gap: 5px;
  font-size: 13px;
  line-height: 1.4;
  list-style: none;
}

li {
  display: grid;
  grid-template-columns: 14px minmax(0, 1fr) auto;
  gap: 0 9px;
  align-items: center;
}

li.waiting {
  color: var(--faint);
}

li.done {
  color: var(--muted);
}

li.done svg {
  color: var(--good);
}

li.running svg {
  color: var(--ember);
}

.spin {
  animation: spin 1s linear infinite;
}

@keyframes spin {
  to {
    rotate: 1turn;
  }
}

small {
  color: var(--muted);
  font-size: 12px;
}

dl {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  margin: 0;
  gap: 1px;
  border: 1px solid var(--line);
  background: var(--line);
}

dl div {
  display: flex;
  gap: 8px;
  align-items: baseline;
  justify-content: space-between;
  padding: 5px 8px;
  background: var(--menu);
}

dt {
  overflow: hidden;
  color: var(--muted);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

dd {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
}

p {
  color: var(--muted);
  font-size: 13px;
  line-height: 1.45;
}

.latest {
  overflow: hidden;
  font-family: var(--mono);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.button {
  justify-self: start;
}
</style>
