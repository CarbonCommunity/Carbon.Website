<script setup lang="ts">
import { GraduationCap, X } from '@lucide/vue'
import { onBeforeUnmount, ref } from 'vue'
import type { ClipName } from './clips'
import FeatureClip from './FeatureClip.vue'
import { FEATURES } from './features'

/** What the editor can do, for whoever sees it for the first time. */
const emit = defineEmits<{ close: []; tutorials: [] }>()

/** What is pointed at, and where it is: the clip goes next to it. */
const list = ref<HTMLElement>()
const shown = ref<{ clip: ClipName; name: string; beside: DOMRect; of: DOMRect } | null>(null)
let timer: ReturnType<typeof setTimeout> | undefined
function show(event: Event, { clip, name }: (typeof FEATURES)[number], wait = 0) {
  clearTimeout(timer)
  const group = (event.currentTarget as HTMLElement).closest('.groups > li')!
  // From one to the next there's no waiting, only for the first.
  timer = setTimeout(() => (shown.value = { clip, name, beside: list.value!.getBoundingClientRect(), of: group.getBoundingClientRect() }), shown.value ? 0 : wait)
}
function hide(wait = 0) {
  clearTimeout(timer)
  timer = setTimeout(() => (shown.value = null), wait)
}
const isMouse = (event: PointerEvent) => event.pointerType !== 'touch'
/** A tap shows it and takes it away. A click with a mouse finds it there already. */
function press(event: MouseEvent, x: (typeof FEATURES)[number]) {
  if ((event as PointerEvent).pointerType === 'touch' && shown.value?.clip === x.clip) hide()
  else show(event, x)
}
function leaveWithKey(event: KeyboardEvent) {
  if (!shown.value) return
  event.stopPropagation()
  hide()
}
onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <section ref="list" class="features" aria-labelledby="features-title">
    <div class="top">
      <h2 id="features-title">What you can do here</h2>
      <p><span class="point">Point at one</span><span class="tap">Tap one</span> to see how</p>
      <button type="button" class="all" @click="(hide(), emit('tutorials'))"><GraduationCap :size="15" /> All tutorials</button>
      <button type="button" class="icon" title="Hide this list" aria-label="Hide this list" @click="emit('close')"><X :size="14" /></button>
    </div>
    <ul class="groups" @scroll.passive="hide()">
      <li v-for="x in FEATURES" :key="x.name" :class="{ shown: shown?.clip === x.clip }" @pointerenter="isMouse($event) && show($event, x, 150)" @pointerleave="isMouse($event) && hide(120)">
        <component :is="x.icon" class="sign" :size="18" aria-hidden="true" />
        <h3><button type="button" :aria-expanded="shown?.clip === x.clip" @click="press($event, x)" @focus="($event.target as HTMLElement).matches(':focus-visible') && show($event, x)" @blur="hide(120)" @keydown.esc="leaveWithKey">{{ x.name }}</button></h3>
        <ul><li v-for="line in x.can" :key="line">{{ line }}</li></ul>
      </li>
    </ul>
    <FeatureClip v-if="shown" v-bind="shown" @close="hide()" />
  </section>
</template>

<style scoped>
.features {
  display: flex;
  flex-direction: column;
  min-height: 0;
  border: 1px solid rgb(255 255 255 / 0.08);
  background: var(--behind);
  box-shadow: 0 10px 34px rgb(0 0 0 / 0.28);
  container-type: inline-size;
}

.top {
  display: flex;
  flex: none;
  align-items: center;
  gap: 10px;
  padding: 11px 10px 9px 16px;
  border-bottom: 1px solid rgb(255 255 255 / 0.07);
}

h2 {
  margin: 0;
  font-size: 16px;
  font-weight: 640;
  line-height: 1.3;
}

.top p {
  flex: 1;
  margin: 1px 0 0;
  color: var(--muted);
  font-size: 13px;
}

.all {
  display: flex;
  flex: none;
  align-items: center;
  gap: 6px;
  padding: 3px 6px;
  color: var(--ember-hover);
  font-size: 13.5px;
  font-weight: 600;
}

.all:hover {
  color: var(--text);
}

.tap {
  display: none;
}

@media (hover: none) {
  .point {
    display: none;
  }

  .tap {
    display: inline;
  }
}

ul {
  margin: 0;
  padding: 0;
  list-style: none;
}

.groups {
  display: grid;
  gap: 14px 26px;
  padding: 14px 16px;
  overflow-y: auto;
  scrollbar-width: thin;
}

@container (min-width: 500px) {
  .groups {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@container (min-width: 1150px) {
  .groups {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}

@container (min-width: 1500px) {
  .groups {
    grid-template-columns: repeat(6, minmax(0, 1fr));
  }
}

.groups > li {
  position: relative;
  display: grid;
  grid-template-columns: 18px minmax(0, 1fr);
  align-content: start;
  gap: 4px 10px;
}

/* Behind the text, so nothing moves. */
.groups > li::before {
  position: absolute;
  z-index: -1;
  inset: -7px -10px;
  background: rgb(255 255 255 / 0.07);
  content: '';
  opacity: 0;
  transition: opacity 0.12s;
}

.groups > li.shown::before {
  opacity: 1;
}

.groups {
  isolation: isolate;
}

.sign {
  margin-top: 1px;
  color: var(--ember);
}

.features .groups h3 {
  margin: 0;
  color: var(--text);
  font-size: 14.5px;
  font-weight: 620;
  line-height: 1.35;
  letter-spacing: 0;
}

.features h3 button {
  margin: 0;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

/* All of the feature can be tapped, not only its name. */
.features h3 button::after {
  position: absolute;
  inset: -7px -10px;
  content: '';
}

.groups ul {
  display: grid;
  grid-column: 2;
  gap: 2px;
  color: var(--muted);
  font-size: 13.5px;
  line-height: 1.45;
}
</style>
