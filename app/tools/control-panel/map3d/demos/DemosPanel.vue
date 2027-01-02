<script setup lang="ts">
import { Circle, Download, Ellipsis, FileUp, Pencil, Play, Square, Trash2 } from '@lucide/vue'
import { onMounted, shallowRef, useTemplateRef } from 'vue'
import PopMenu, { type PopItem } from '../../../map-editor/ui/PopMenu.vue'
import { bytes, date, plural } from '../../format'
import { clock, type Demo, sizeOf } from './demo'
import { letGo } from './let-go'
import type { Demos } from './use-demos'

/** The list of demos, with the button that records one. */
const { demos } = defineProps<{ demos: Demos; /** What players say can be recorded. */ mayHear: boolean }>()
/** It's heard on the map while it's on, and recorded. */
const voices = defineModel<boolean>('voices', { required: true })
const input = useTemplateRef('input')
/** Phones don't know what a .carbondemo is, and would let nobody pick one. */
const accept = matchMedia('(pointer: coarse)').matches ? undefined : '.carbondemo'

onMounted(() => demos.refresh())

const isOpen = (demo: Demo) => demos.playing?.id === demo.id
const isElsewhere = (demo: Demo) => demos.hasMap && !demos.isOfThisMap(demo)
const cannotPlay = (demo: Demo) => demos.isRecording || demos.isSettling || !demos.isOfThisMap(demo)

function hintFor(demo: Demo) {
  if (isElsewhere(demo)) return 'It was recorded on another map, so it can’t be played on this one'
  if (demos.isRecording) return 'Stop recording first'
  return `${isOpen(demo) ? 'Go back to live' : 'Play it'}\n${plural(demo.people, 'player')}, ${plural(demo.events, 'event')}`
}

function take() {
  const file = input.value?.files?.[0]
  // So the same one can be picked again.
  input.value!.value = ''
  if (file) void demos.openFile(file)
}

const menu = shallowRef<{ demo: Demo; items: PopItem[]; at: { x: number; y: number }; opener: HTMLElement } | null>(null)
function openMenu(event: MouseEvent, demo: Demo) {
  const opener = event.currentTarget as HTMLElement
  // Another click on what opened it closes it.
  if (menu.value?.opener === opener) return void (menu.value = null)
  const box = opener.getBoundingClientRect()
  menu.value = {
    demo,
    opener,
    at: { x: box.left, y: box.bottom },
    items: [
      { name: 'Rename', icon: Pencil, run: () => void demos.rename(demo) },
      { name: 'Download', about: 'A file to keep, or to open on another computer', icon: Download, run: () => void demos.download(demo) },
      { name: 'Delete', icon: Trash2, starts: true, run: () => void demos.remove(demo) },
    ],
  }
}
</script>

<template>
  <div class="panel-body" @click="letGo">
    <button v-if="demos.isRecording" type="button" class="button main recording" @click="demos.toggleRecording"><Square fill="currentColor" /> Stop recording <span class="numbers">{{ clock(demos.recordedTime) }}<template v-if="demos.recordedSize"> · {{ bytes(demos.recordedSize) }}</template></span></button>
    <button v-else type="button" class="button main record" :disabled="!!demos.whyNoRecording || demos.isSettling" @click="demos.toggleRecording"><Circle fill="currentColor" /> Record</button>
    <label v-if="mayHear && !demos.playing" class="check" title="Records what players around the camera say, and plays it now too. It’s the same as Voices under View (Shift K)"><input v-model="voices" type="checkbox" /> With the voices of players</label>
    <p v-if="demos.problem" class="problem" role="alert">{{ demos.problem }}</p>
    <p v-else-if="demos.whyNoRecording" class="note">{{ demos.whyNoRecording }}</p>

    <ul v-if="demos.list.length">
      <li v-for="x in demos.list" :key="x.id" :class="{ open: isOpen(x) }">
        <button type="button" class="go" :disabled="cannotPlay(x)" :title="hintFor(x)" :aria-pressed="isOpen(x)" @click="isOpen(x) ? demos.close() : demos.play(x)">
          <component :is="isOpen(x) ? Square : Play" :size="14" fill="currentColor" />
          <span>
            <b>{{ x.name }}</b>
            <small>{{ date(x.date / 1000) }}</small>
            <small>{{ clock(x.duration) }} · {{ bytes(sizeOf(x)) }}<template v-if="x.hasVoices"> · voices</template><template v-if="x.server"> · {{ x.server }}</template></small>
            <small v-if="isElsewhere(x)" class="elsewhere">Another map</small>
          </span>
        </button>
        <button type="button" class="more" aria-haspopup="menu" :aria-expanded="menu?.demo.id === x.id" :aria-label="`Rename, download or delete ${x.name}`" title="Rename, download or delete" @click="openMenu($event, x)"><Ellipsis :size="16" /></button>
      </li>
    </ul>
    <p v-else-if="demos.isListRead" class="note">A demo is a recording of what happens on the live map, to play it back later. It only has what was around the camera while recording.</p>

    <div v-if="demos.reading !== null" class="reading">
      <p class="note" role="status">Reading the file, {{ Math.floor(demos.reading * 100) }}%</p>
      <button type="button" class="button" @click="demos.cancelOpening">Cancel</button>
    </div>
    <button v-else type="button" class="button file" title="A .carbondemo file that was downloaded from here" @click="input?.click()"><FileUp /> Open a file</button>
    <input ref="input" type="file" :accept="accept" hidden @change="take" />
    <p v-if="demos.list.length" class="note">Demos are only in this browser. Download those you want to keep or share. The names, Steam IDs and places of the players are in there, and what they say if you record voices.</p>
    <PopMenu v-if="menu" :items="menu.items" :label="menu.demo.name" :at="menu.at" :opener="menu.opener" @close="menu = null" />
  </div>
</template>

<style scoped>
.map-editor .panel-body.panel-body .button.record svg {
  color: var(--bad);
}

.map-editor .panel-body.panel-body .button.recording,
.map-editor .panel-body.panel-body .button.recording:hover {
  background: #7c3029 var(--gloss);
  color: #fff;
}

.map-editor .panel-body.panel-body .button.recording svg {
  color: #fff;
}

.numbers {
  margin-left: auto;
  font-variant-numeric: tabular-nums;
  font-weight: 540;
}

ul {
  margin: 5px -11px;
  padding: 0;
  border-block: 1px solid var(--line);
  list-style: none;
}

li {
  display: flex;
  align-items: stretch;
}

li + li {
  border-top: 1px solid var(--line);
}

li:hover {
  background: var(--hover);
}

li.open {
  background: var(--picked);
}

.go {
  display: flex;
  flex: 1;
  gap: 9px;
  min-width: 0;
  padding: 5px 0 6px 11px;
  text-align: left;
}

/* What it says is still worth reading. */
.go:disabled {
  opacity: 1;
  cursor: default;
}

.go > svg {
  flex: none;
  margin-top: 2px;
  color: var(--muted);
}

.open .go > svg {
  color: #fff;
}

.go:disabled > svg {
  opacity: 0.35;
}

.go > span {
  min-width: 0;
}

b,
small {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

b {
  font-weight: 620;
}

small {
  color: var(--muted);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.open small {
  color: #d4dfc0;
}

small.elsewhere {
  color: var(--warn);
}

.more {
  display: grid;
  flex: none;
  place-items: center;
  width: 36px;
  color: var(--faint);
}

.more:hover,
.more[aria-expanded='true'] {
  color: var(--text);
}

.go:focus-visible,
.more:focus-visible {
  outline: 1px solid var(--ember);
  outline-offset: -1px;
}

.reading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
</style>
