<script setup lang="ts">
import { Box, Clock, Download, FolderOpen, Hammer, LoaderCircle, Pencil, Search, Star, Trash2, Upload, UserRound } from '@lucide/vue'
import { computed, inject, ref, shallowRef, useTemplateRef, watch } from 'vue'
import type { Thumbnails } from '../../asset-explorer/thumbnails'
import type { RustFiles } from '../../rust-files/use-rust-files'
import { dragPrefab } from './drag-prefab'
import AddedNotes from './AddedNotes.vue'
import PrefabGrid from './PrefabGrid.vue'
import PrefabThumb from './PrefabThumb.vue'
import { downloadText } from '../../lib/download'
import { editorKey } from '../editor'
import { favourites, recent, toggleFavourite } from '../model/favourites'
import { KINDS, keepKind, keepOnly, keptKind, keptOnly, type Only } from '../model/kinds'
import { itemNames, searchNamed } from '../model/prefabs'
import { type CustomPrefab, customPrefabs, exportCustomPrefab, readCustomPrefabs, removeCustomPrefab } from '../model/custom-prefabs'
import { type AddedPrefab, addPrefabFiles, PREFAB_FILES } from '../model/import-prefabs'

defineProps<{ thumbnails: Thumbnails | null; files: RustFiles }>()
const emit = defineEmits<{ open: [] }>()
const editor = inject(editorKey)!
const { place, prefabs } = editor
void readCustomPrefabs()

const tab = ref<'game' | 'favourites' | 'recent' | 'own'>('game')
const kind = ref(keptKind())
/** Until somebody picks a kind, a search goes through all of them. */
let isOwnKind = false
const query = ref('')
const only = ref(keptOnly())
const known = computed(() => new Set(editor.placeable.value))
const listed = computed(() => {
  if (tab.value === 'favourites') return favourites.value.filter((x) => known.value.has(x))
  if (tab.value === 'recent') return recent.value.filter((x) => known.value.has(x))
  return recognisable(editor.placeable.value.filter(KINDS[kind.value].has))
})
const named = computed(() => searchNamed(listed.value, query.value))
const found = computed(() => {
  const { value: entities } = prefabs.entities
  return entities && only.value !== 'all' ? named.value.filter((x) => entities.has(x) === (only.value === 'entities')) : named.value
})
watch(query, (value, before) => value && !before && !isOwnKind && (kind.value = 0))

/** What the game has a name for comes first. Whole places and volumes have no picture, so they come last. */
function recognisable(paths: string[]) {
  const [named, others, bare]: string[][] = [[], [], []]
  for (const x of paths) (itemNames.value[x] ? named : /\/autospawn\/|volumes_and_triggers/.test(x) ? bare : others).push(x)
  return [...named, ...others, ...bare]
}
/** What is in the hand, or all that is scattered together. */
const chosen = computed(() => new Set(place.isScatter ? place.mix.map((x) => x.path) : [place.path]))
const isOwnChosen = (x: CustomPrefab) => (place.isScatter ? place.mix.some((y) => y.custom?.id === x.id) : place.custom?.id === x.id)

const marked = computed(() => new Set(favourites.value))
const ownFound = computed(() => customPrefabs.value.filter((x) => x.name.toLowerCase().includes(query.value.trim().toLowerCase())))

function pickKind(index: number) {
  tab.value = 'game'
  kind.value = index
  isOwnKind = true
  keepKind(index)
}

function pickOnly(value: Only) {
  only.value = value
  keepOnly(value)
}

const input = useTemplateRef('input')
const problem = ref('')
const isReading = ref(false)
/** What there is to say about those from other tools. */
const added = shallowRef<AddedPrefab[]>([])

async function addFiles(files: File[]) {
  if (!files.length || isReading.value) return
  problem.value = ''
  added.value = []
  isReading.value = true
  tab.value = 'own'
  try {
    added.value = await addPrefabFiles(files, editor.bases.known)
  } catch (ex) {
    problem.value = (ex as Error).message
  }
  isReading.value = false
}
function importFiles() {
  const files = [...(input.value?.files ?? [])]
  input.value!.value = ''
  void addFiles(files)
}

const isOver = ref(false)
const hasFiles = (event: DragEvent) => !!event.dataTransfer?.types.includes('Files')
function drag(event: DragEvent) {
  if (tab.value !== 'own' || !hasFiles(event)) return
  event.preventDefault()
  event.stopPropagation()
  isOver.value = true
}
function drop(event: DragEvent) {
  isOver.value = false
  if (tab.value !== 'own' || !hasFiles(event)) return
  event.preventDefault()
  event.stopPropagation()
  void addFiles([...event.dataTransfer!.files])
}

const save = (x: CustomPrefab) => downloadText(`${x.name}.json`, exportCustomPrefab(x), 'application/json')
async function saveBase(x: CustomPrefab) {
  problem.value = ''
  try {
    await editor.bases.download(x)
  } catch (ex) {
    problem.value = (ex as Error).message
  }
}
function remove(x: CustomPrefab) {
  if (place.custom?.id === x.id) place.custom = null
  removeCustomPrefab(x.id)
}
</script>

<template>
  <div class="library" :class="{ over: isOver }" @dragenter="drag" @dragover="drag" @dragleave.self="isOver = false" @drop="drop">
    <div class="bar head">
      <div class="search"><Search :size="13" /><input v-model="query" class="field" type="search" placeholder="Search prefabs" aria-label="Search prefabs" /></div>
      <nav aria-label="Kinds of prefabs">
        <button v-for="(x, i) in KINDS" :key="x.name" type="button" class="kind" :aria-pressed="tab === 'game' && kind === i" @click="pickKind(i)">{{ x.name }}</button>
        <select class="field kinds" :class="{ on: tab === 'game' }" aria-label="Kind" :value="tab === 'game' ? kind : -1" @change="pickKind(Number(($event.target as HTMLSelectElement).value))"><option v-if="tab !== 'game'" :value="-1" disabled>Pick a kind</option><option v-for="(x, i) in KINDS" :key="x.name" :value="i">{{ x.name }}</option></select>
        <span class="line" />
        <button type="button" :aria-pressed="tab === 'favourites'" title="Point at a prefab and click its star to keep it here" @click="tab = 'favourites'"><Star :size="13" /><span>Favourites</span></button>
        <button type="button" :aria-pressed="tab === 'recent'" title="What you placed last" @click="tab = 'recent'"><Clock class="small" :size="13" /><span>Used last</span></button>
        <button type="button" :aria-pressed="tab === 'own'" title="What you saved from your maps" @click="tab = 'own'"><UserRound class="small" :size="13" /><span>Your own</span></button>
      </nav>
      <div class="end">
        <template v-if="tab === 'own'">
          <button type="button" class="import" title="Prefabs somebody shared, bases of the CopyPaste plugin or copied in Rust itself (.data), and prefabs and monuments made with RustEdit: ZIP, .asset, or .prefab with all files next to it" :disabled="isReading" @click="input?.click()"><LoaderCircle v-if="isReading" class="spin" :size="13" /><Upload v-else :size="13" /> Import</button>
          <input ref="input" type="file" :accept="PREFAB_FILES" multiple hidden @change="importFiles" />
        </template>
        <template v-else-if="prefabs.isKnown.value">
          <select v-if="prefabs.entities.value" class="field only" :class="{ on: only !== 'all' }" aria-label="Prefabs or entities" title="Entities are what plugins can spawn and destroy. The other prefabs are a part of the map that stays" :value="only" @change="pickOnly(($event.target as HTMLSelectElement).value as Only)"><option value="all">All</option><option value="prefabs">Prefabs</option><option value="entities">Entities</option></select>
          <small class="count">{{ found.length.toLocaleString('en-US') }}</small>
        </template>
      </div>
    </div>
    <template v-if="tab !== 'own'">
      <div v-if="!prefabs.isKnown.value" class="empty"><p>{{ files.library.value || files.step.value ? 'Reading Rust’s prefabs' : 'Everything Rust has can be placed here: monuments, buildings, rocks, trees. The editor reads them from the folder Rust is installed in.' }}</p><button v-if="!files.library.value && !files.step.value" type="button" class="button small primary" @click="emit('open')"><FolderOpen :size="13" /> Open Rust’s folder</button></div>
      <PrefabGrid v-else-if="found.length" :paths="found" :chosen="chosen" :marked="marked" :thumbnails="thumbnails" @choose="(path) => editor.choose(path)" @mark="toggleFavourite" @grab="(path, event) => dragPrefab(event, editor, () => editor.take(path))" />
      <div v-else-if="named.length" class="empty"><p>{{ only === 'entities' ? 'There are no entities here, only prefabs that plugins can’t spawn or destroy.' : 'Everything here is an entity.' }}</p><button type="button" class="button small" @click="pickOnly('all')">Show all</button></div>
      <div v-else-if="tab !== 'game' && !query" class="empty"><p>{{ tab === 'recent' ? 'What you place shows up here.' : 'Point at a prefab and click its star. Those you mark are kept here, for every map.' }}</p></div>
      <div v-else class="empty"><p>No prefab here has that in its path.</p><button type="button" class="button small" @click="(query = tab === 'game' ? '' : query), pickKind(0)">{{ tab === 'game' ? 'Show all' : 'Search all prefabs' }}</button></div>
    </template>
    <template v-else>
      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
      <AddedNotes v-if="added.length" class="added" :added="added" @close="added = []" />
      <div v-if="!customPrefabs.length && !isReading" class="empty"><p>Select some objects on the map and choose “Save as prefab”. They show up here, ready to be placed on any map.</p><p>Bases of the CopyPaste plugin and those copied in Rust itself work too, and prefabs and monuments made with RustEdit. Drop their files here.</p></div>
      <ul v-else-if="customPrefabs.length" class="own">
        <li v-for="x in ownFound" :key="x.id">
          <button type="button" :aria-pressed="isOwnChosen(x)" @click="editor.choose(x)" @pointerdown="dragPrefab($event, editor, () => editor.take(x))"><span class="picture"><PrefabThumb :custom="x" :thumbnails="thumbnails" :icon="Box" /></span><strong :title="x.name">{{ x.name }}</strong><small>{{ x.objects.length.toLocaleString('en-US') }} {{ x.objects.length === 1 ? 'object' : 'objects' }}{{ x.land ? ', with land' : '' }}</small></button>
          <button type="button" class="icon" :aria-label="`Edit ${x.name}`" title="Edit it by itself" :disabled="editor.stage.value?.saved.value?.id === x.id" @click="editor.openAlone(x)"><Pencil :size="14" /></button>
          <button type="button" class="icon" :aria-label="`Download ${x.name}`" title="Download, to share it" @click="save(x)"><Download :size="14" /></button>
          <button v-if="editor.bases.has(x)" type="button" class="icon" :aria-label="`Download ${x.name} for CopyPaste`" title="Download it for the CopyPaste plugin" @click="saveBase(x)"><Hammer :size="14" /></button>
          <button type="button" class="icon" :aria-label="`Delete ${x.name}`" title="Delete" @click="remove(x)"><Trash2 :size="14" /></button>
        </li>
      </ul>
    </template>
  </div>
</template>

<style scoped>
.library {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  container-type: inline-size;
}

.bar {
  display: flex;
  flex: none;
  align-items: center;
  height: 36px;
  /* Room for the buttons of the drawer. */
  padding: 0 var(--dots, 5px) 0 6px;
}

.search {
  position: relative;
  flex: none;
  width: 210px;
  margin-right: 8px;
}

.search svg {
  position: absolute;
  top: 6px;
  left: 8px;
  color: var(--faint);
}

.search input.field.field.field,
.kinds.field.field.field,
.only.field.field.field {
  height: 26px;
  min-height: 26px;
}

.search input.field.field.field {
  padding-left: 28px;
}

nav {
  display: flex;
  align-items: center;
  gap: 1px;
  min-width: 0;
}

nav button,
.import {
  display: flex;
  flex: none;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 9px;
  color: var(--muted);
  font-weight: 540;
  white-space: nowrap;
}

nav button:hover,
.import:hover {
  background: var(--hover);
  color: var(--text);
}

nav button[aria-pressed='true'] {
  background: var(--picked);
  color: #fff;
}

.line {
  flex: none;
  width: 1px;
  height: 16px;
  margin: 0 6px;
  background: var(--line-strong);
}

nav .small,
.kinds.field.field.field {
  display: none;
}

.end {
  display: flex;
  flex: none;
  align-items: center;
  margin-left: auto;
}

.only.field.field.field {
  width: auto;
  /* Room for the arrow. */
  padding-right: 22px;
  font-weight: 540;
}

.only.on.field.field.field {
  background-color: var(--picked);
  color: #fff;
}

.count {
  /* The same for most numbers, so the filter stays in its place. */
  min-width: 48px;
  padding: 0 8px;
  color: var(--faint);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

/* The kinds that don't fit next to each other become a list to pick from. */
@container (max-width: 1560px) {
  .search {
    width: 150px;
  }

  nav button {
    padding: 0 6px;
  }
}

@container (max-width: 1290px) {
  .kind {
    display: none;
  }

  .kinds.field.field.field {
    display: block;
    width: 150px;
    font-weight: 540;
  }

  .kinds.on.field.field.field {
    background-color: var(--picked);
    color: #fff;
  }
}

/* As a panel at the side it needs a second row. */
@container (max-width: 730px) {
  .bar {
    flex-wrap: wrap;
    height: auto;
    padding-bottom: 5px;
  }

  .search {
    flex: 1;
    width: auto;
    min-width: 90px;
    margin: 5px 4px 4px 0;
  }

  nav {
    order: 1;
    width: 100%;
  }

  .kinds.field.field.field {
    flex: 1;
    width: 0;
  }

  .line {
    margin: 0 2px;
  }
}

/* Only their pictures. The tooltips say what they are. */
@container (max-width: 330px) or ((min-width: 1290.1px) and (max-width: 1420px)) {
  nav button span {
    display: none;
  }

  nav .small {
    display: block;
  }
}

@container (max-width: 330px) {
  .search {
    min-width: 70px;
  }

  .count {
    display: none;
  }

  nav button {
    padding: 0 8px;
  }
}

.problem {
  padding: 0 12px 6px;
}

.library.over {
  box-shadow: inset 0 0 0 2px var(--ember);
}

.added {
  flex: none;
  max-height: 45%;
  margin: 0 6px 6px;
}

.empty {
  display: grid;
  gap: 9px;
  justify-items: center;
  max-width: 330px;
  margin: auto;
  padding: 12px;
  color: var(--muted);
  text-align: center;
}

.own {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(270px, 1fr));
  gap: 4px;
  align-content: start;
  margin: 0;
  padding: 0 6px 6px;
  overflow-y: auto;
  list-style: none;
  scrollbar-width: thin;
  scrollbar-color: var(--line-strong) transparent;
}

.own li {
  display: flex;
  align-items: center;
  background: var(--well);
}

.own li > button:first-child {
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr);
  column-gap: 9px;
  flex: 1;
  min-width: 0;
  padding: 0;
  line-height: 1.35;
  text-align: left;
  user-select: none;
}

.own li > button:first-child:hover {
  background: var(--raised);
}

.own li > button[aria-pressed='true'] {
  background: #2c3a1c;
  box-shadow: inset 0 0 0 2px var(--ember);
}

.own strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.own .picture {
  display: grid;
  grid-row: 1 / 3;
  place-items: center;
  width: 96px;
  height: 72px;
  background: #0003;
  color: var(--faint);
}

.own .picture img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.own strong {
  align-self: end;
}

.own small {
  color: var(--faint);
  font-size: 12px;
}
</style>
