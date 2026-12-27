<script setup lang="ts">
import { Crosshair, Trash2 } from '@lucide/vue'
import { computed, inject, nextTick, reactive, useTemplateRef, watch } from 'vue'
import { gridSquare } from '../../control-panel/map3d/world/places'
import { editorKey } from '../editor'
import { changeNote, LONGEST_NOTE, LONGEST_TITLE, lookAtNote, NOTE_COLORS, noteName, notesIn, pickedNote, removeNote } from '../model/notes'

const editor = inject(editorKey)!
const { notes, document } = editor

const all = computed(() => {
  void document.value?.revision.value
  return notesIn(document.value?.logic.values() ?? [])
})
const note = computed(() => {
  void document.value?.revision.value
  return pickedNote(editor)
})

/** What is being typed. It goes into the map once the field is left, so all of it is one step to undo. */
const draft = reactive({ key: null as number | null, title: '', text: '' })
function write() {
  const { key, title, text } = draft
  const now = key === null ? null : document.value?.logic.get(key)
  if (now?.kind === 'note' && (now.title !== title || now.text !== text)) changeNote(editor, key!, 'Write note', { title, text })
}

const name = useTemplateRef('name')
const words = useTemplateRef('words')
watch(() => note.value?.key ?? null, async (key) => {
  write()
  const { value: now } = note
  Object.assign(draft, { key, title: now?.title ?? '', text: now?.text ?? '' })
  // A new one is there to be written.
  if (!now || now.title || now.text) return
  await nextTick()
  name.value?.focus()
}, { immediate: true })
// Undone here, or written by someone else.
watch(() => [note.value?.title, note.value?.text], ([title = '', text = '']) => note.value?.key === draft.key && Object.assign(draft, { title, text }))

function paint(color: string) {
  notes.color = color
  if (note.value) changeNote(editor, note.value.key, 'Color note', { color })
}
</script>

<template>
  <div class="panel-body">
    <p v-if="!note" class="note">Click the map to pin a note there. It also works on top of buildings and rocks. Click a pin to read or change it, and drag it to move it.</p>
    <div class="swatches colors" role="group" aria-label="Color">
      <button v-for="x in NOTE_COLORS" :key="x.color" type="button" :aria-label="x.name" :title="x.name" :aria-pressed="(note?.color ?? notes.color) === x.color" @click="paint(x.color)"><i :style="{ background: x.color }" /></button>
    </div>
    <template v-if="note">
      <input ref="name" v-model="draft.title" class="field" placeholder="Title" aria-label="Title" :maxlength="LONGEST_TITLE" @change="write" @keydown.enter.prevent="words?.focus()" @keydown.esc.stop="name?.blur()" />
      <textarea ref="words" v-model="draft.text" class="field words" rows="5" placeholder="What is there to know about this place?" aria-label="Note" :maxlength="LONGEST_NOTE" @change="write" @keydown.esc.stop="words?.blur()" />
      <div class="two">
        <button type="button" class="button small" title="Look at it (F)" @click="lookAtNote(editor, note)"><Crosshair :size="15" /> Look at it</button>
        <button type="button" class="button small" title="Delete it (Del)" @click="removeNote(editor)"><Trash2 :size="15" /> Delete</button>
      </div>
    </template>
    <section v-if="all.length">
      <h3>Notes on this map</h3>
      <ul class="items">
        <li v-for="x in all" :key="x.key"><button type="button" :aria-pressed="notes.key === x.key" title="Go there" @click="lookAtNote(editor, x)"><i :style="{ background: x.color }" /><span>{{ noteName(x) }}</span><small>{{ gridSquare(x.position, document!.size) }}</small></button></li>
      </ul>
      <p class="note">Notes are saved in the map file. The game doesn’t show them, but anyone who has the file can read them here.</p>
    </section>
  </div>
</template>

<style scoped>
.map-editor .panel-body.panel-body .colors {
  grid-template-columns: repeat(6, minmax(0, 1fr));
  margin-bottom: 2px;
}

.map-editor .panel-body.panel-body .colors button {
  display: grid;
  place-items: center;
  padding: 0;
}

.colors i {
  width: 12px;
  height: 12px;
}

.map-editor .panel-body.panel-body .words {
  height: auto;
  min-height: 90px;
  padding-block: 5px;
  line-height: 1.4;
  resize: vertical;
}
</style>
