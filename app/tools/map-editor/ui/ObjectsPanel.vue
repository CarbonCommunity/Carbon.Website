<script setup lang="ts">
import { ChevronRight, Crosshair, Eye, EyeOff, Lock, MapPin, Route, Search, SquareDashed, StickyNote, UserRound, Waypoints } from '@lucide/vue'
import { type Component, computed, inject, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { gridSquare } from '../../control-panel/map3d/world/places'
import { editorKey } from '../editor'
import { customPrefabs, readCustomPrefabs } from '../model/custom-prefabs'
import type { MapPathItem } from '../model/document'
import { type FilterId, FILTERS, find } from '../model/find'
import { KINDS, kindOf, OTHER } from '../model/kinds'
import { isLabelled, MARKER_ID } from '../model/named'
import type { MapObject } from '../model/objects'
import { noteName, notesIn } from '../model/notes'
import { groupsIn, OwnFinder, type PlacedOwn } from '../model/own-placed'
import { readableName } from '../model/prefabs'
import { lengthOf, routeColor, routeKind, routeLabel } from '../model/routes'
import { zonesIn, zoneText } from '../model/zones'

/**
 * Everything on the map in folders: objects by what they are, then roads and rivers, then what Carbon adds. What somebody
 * added is apart from what came with the map, so it's easy to keep track of on one the game generated.
 */
const editor = inject(editorKey)!
const GO = 'Double click, or F, to go there'
const query = ref('')
/** What somebody opened or closed. The others are the way their folder says. */
const isOpen = reactive<Record<string, boolean>>({})
void readCustomPrefabs()

interface Row {
  id: string
  name: string
  note: string
  title: string
  count?: number
  color?: string
  isPicked: boolean
  /** Objects have a number for the line they are in. How many there are of them, and how many can't be seen or clicked. */
  line?: number
  size?: number
  hidden?: number
  locked?: number
  /** Picking it goes there right away. */
  flies?: boolean
  pick: () => void
}
interface Folder {
  id: string
  name: string
  icon: Component
  isAdded: boolean
  isOpen: boolean
  count: number
  rows: Row[]
  /** For what can be selected and hidden all at once. */
  lines?: Set<number>
  size?: number
  hidden?: number
}

/** Everything goes by this number of the document, but no more often than a list can be read: a brush changes the map all the time. */
const revision = ref(0)
let timer: ReturnType<typeof setTimeout> | undefined
watch([editor.document, () => editor.document.value?.revision.value], ([document], [before]) => {
  if (document !== before) revision.value++
  else timer ??= setTimeout(() => {
    timer = undefined
    revision.value++
  }, 120)
})
onBeforeUnmount(() => clearTimeout(timer))

const filter = ref<FilterId>('all')
const isReading = ref(false)
/** What the filter lets through. Null for all of it. */
const passed = shallowRef<MapObject[] | null>(null)
watch(() => {
  const { value: id } = filter
  return [id, revision.value, id === 'selected' && editor.selection.value, id === 'hidden' && editor.hidden.value, id === 'locked' && editor.locked.value, editor.prefabs.isKnown.value]
}, () => void sift(), { immediate: true })

async function sift() {
  const { value: id } = filter
  const document = editor.document.value
  if (id === 'all' || !document) return void (passed.value = null)
  if (id === 'near') return void (passed.value = editor.nearCamera())
  const picked = { selected: editor.selection, hidden: editor.hidden, locked: editor.locked }[id as string]
  if (picked) return void (passed.value = [...picked.value].flatMap((key) => document.objects.get(key) ?? []))
  const look = () => find(id, document, editor.prefabs, (x) => editor.knownBoundsOf(x))
  passed.value = look()
  if (id !== 'air' && id !== 'buried') return
  // Only what may be loose has to be measured, and once it was, it is known.
  isReading.value = true
  await editor.readShapes(new Set(passed.value.flatMap((x) => editor.prefabs.pathOf(x.prefab) ?? [])))
  if (filter.value !== id || editor.document.value !== document) return
  isReading.value = false
  passed.value = look()
}
watch(filter, () => (isReading.value = false), { flush: 'sync' })
// The camera moves all the time, and nobody reads a list while flying.
watch(filter, (id, _, onCleanup) => {
  if (id !== 'near') return
  const timer = setInterval(() => {
    const near = editor.document.value ? editor.nearCamera() : []
    const before = passed.value
    if (near.length !== before?.length || near.some((x, i) => x !== before[i])) passed.value = near
  }, 700)
  onCleanup(() => clearInterval(timer))
})

/*
 * The line an object is in, as a number, since there can be hundreds of thousands of them. What came with the map goes by its
 * prefab. More on top of that is for what was added, for the prefabs somebody saved, and for each place with a name.
 */
const ADDED = 2 ** 32
const OWN = 2 ** 33
const PLACE = 2 ** 34

const finder = computed(() => (void editor.prefabs.isKnown.value, new OwnFinder((x) => editor.prefabs.shown(x), editor.betterOwn)))
/** Somebody's own monuments and prefabs. Everything in the same group belongs to them. */
const things = computed(() => {
  void revision.value
  const all = editor.document.value?.objects.values() ?? []
  const places: MapObject[] = []
  const lineOf = new Map<number, number>()
  const owns = new Map<number, { name: string; placed: PlacedOwn[] }>()
  const names = new Map<number, string>()
  const groups = groupsIn((function* () {
    for (const object of all) {
      if (object.prefab === MARKER_ID && isLabelled(object)) places.push(object)
      yield object
    }
  })())
  for (const own of finder.value.find(groups, customPrefabs.value)) {
    const line = OWN + customPrefabs.value.indexOf(own.prefab)
    lineOf.set(own.place.key, line)
    names.set(own.place.key, own.prefab.name)
    const known = owns.get(line)
    if (known) known.placed.push(own)
    else owns.set(line, { name: own.prefab.name, placed: [own] })
  }
  // One with a name on the map goes by that.
  for (const { key, group } of places) if (group !== undefined) lineOf.set(group, PLACE + key)
  return { places, owns, lineOf, names }
})
function lineOf({ key, prefab, category, group, isAdded: isNew }: MapObject) {
  // Of a prefab that is open by itself all is somebody's own.
  const isAdded = isNew && !editor.stage.value
  if (prefab === MARKER_ID && isLabelled({ category } as MapObject)) return PLACE + key
  return (group !== undefined && things.value.lineOf.get(group)) || (isAdded ? ADDED + prefab : prefab)
}

/** Counting takes a while on big maps, so it's apart from what is picked. */
const counts = computed(() => {
  void revision.value
  void editor.prefabs.isKnown.value
  const counts = new Map<number, number>()
  for (const object of passed.value ?? editor.document.value?.objects.values() ?? []) {
    const line = lineOf(object)
    counts.set(line, (counts.get(line) ?? 0) + 1)
  }
  const kinds = [true, false].flatMap((isAdded) => [...KINDS.slice(1), OTHER].map((kind) => ({ kind, isAdded, rows: [] as { line: number; count: number; path: string; name: string }[] })))
  for (const [line, count] of counts) {
    if (line >= OWN) continue
    const isAdded = line >= ADDED
    const prefab = isAdded ? line - ADDED : line
    const path = editor.prefabs.pathOf(prefab) ?? ''
    const kind = path ? kindOf(path) : OTHER
    kinds.find((x) => x.kind === kind && x.isAdded === isAdded)!.rows.push({ line, count, path, name: path ? readableName(path) : `Prefab ${prefab}` })
  }
  for (const { rows } of kinds) rows.sort((a, b) => a.name.localeCompare(b.name))
  return { kinds: kinds.filter((x) => x.rows.length), lines: counts }
})

/** How many of each line are hidden or locked. */
function countOf(keys: ReadonlySet<number>) {
  const counts = new Map<number, number>()
  const objects = editor.document.value?.objects
  for (const key of keys) {
    const object = objects?.get(key)
    if (!object) continue
    const line = lineOf(object)
    counts.set(line, (counts.get(line) ?? 0) + 1)
  }
  return counts
}
const hiddenOf = computed(() => (void revision.value, countOf(editor.hidden.value)))
const lockedOf = computed(() => (void revision.value, countOf(editor.locked.value)))

const chosen = computed(() => new Set(editor.selected.value.map(lineOf)))
const folders = computed<Folder[]>(() => {
  const document = editor.document.value
  if (!document) return []
  void revision.value
  const out: Folder[] = []
  const { kinds, lines } = counts.value
  const { places, owns, names } = things.value
  const objectRow = (line: number, x: Pick<Row, 'name' | 'note' | 'title' | 'flies' | 'pick'> & { count?: number }): Row => ({ id: `o${line}`, count: 1, size: lines.get(line)!, isPicked: chosen.value.has(line), line, hidden: hiddenOf.value.get(line), locked: lockedOf.value.get(line), ...x })
  const add = (name: string, icon: Component, isAdded: boolean, rows: Row[], isOpen = false) => {
    const objects = rows.filter((x) => x.line !== undefined)
    const sum = (of: 'count' | 'size' | 'hidden') => rows.reduce((sum, x) => sum + (x[of] ?? 0), 0)
    if (rows.length) out.push({ id: `${isAdded ? 'added' : 'rest'} ${name}`, name, icon, isAdded, isOpen, rows, count: objects.length ? sum('count') : rows.length, ...(objects.length ? { lines: new Set(objects.map((x) => x.line!)), size: sum('size'), hidden: sum('hidden') } : {}) })
  }
  add('Custom monuments', MapPin, true, places.filter((x) => lines.has(PLACE + x.key)).map((x) => {
    const name = (x.group !== undefined && names.get(x.group)) || ''
    return objectRow(PLACE + x.key, { name: x.category, note: name && name !== x.category ? name : gridSquare(x.position, document.size), title: `${name ? `Your prefab ${name}, in ` : ''}${gridSquare(x.position, document.size)}\nClick to go there`, flies: true, pick: () => goTo([x]) })
  }).sort((a, b) => a.name.localeCompare(b.name)), true)
  add('Your prefabs', UserRound, true, [...owns].flatMap(([line, { name, placed }]) => {
    const all = placed.filter((x) => things.value.lineOf.get(x.place.key) === line)
    if (!lines.has(line) || !all.length) return []
    return [objectRow(line, { name, note: all.length > 1 ? '' : gridSquare(all[0].place.position, document.size), title: `One of your own prefabs\nClick to go ${all.length > 1 ? 'to the next one' : 'there'}`, count: all.length, flies: true, pick: () => goTo(all.map((x) => x.objects[0])) })]
  }).sort((a, b) => a.name.localeCompare(b.name)), true)
  for (const { kind, isAdded, rows } of kinds) add(kind.name, kind.icon, isAdded, rows.map((x) => objectRow(x.line, { name: x.name, note: x.path.split('/').at(-2)?.replaceAll('_', ' ') ?? '', title: `${x.path}\n${x.count > 1 ? 'Click to select the next one. ' : ''}${GO}`, count: x.count, pick: () => next(x.line) })), kind.name === 'Monuments')
  if (passed.value) return [...out.filter((x) => x.isAdded), ...out.filter((x) => !x.isAdded)]
  for (const isAdded of [true, false]) {
    add('Roads, rivers and tracks', Route, isAdded, [...document.paths.values()].filter((x) => !!x.isAdded === isAdded).map((x) => ({
      id: `p${x.key}`, name: x.name, note: `${routeLabel(routeKind(x))}, ${Math.round(lengthOf(x.nodes)).toLocaleString('en-US')} m`, title: GO, color: routeColor(routeKind(x)), isPicked: editor.tool.value === 'paths' && editor.route.key === x.key, pick: () => pickPath(x),
    })))
  }
  const routes = [...document.logic.values()].flatMap((x) => (x.kind === 'cargo' || x.kind === 'bradley' || x.kind === 'route' ? [x] : []))
  add('Routes', Waypoints, true, routes.map((x) => ({
    id: `l${x.key}`, name: x.kind === 'cargo' ? 'Cargo ship' : x.name, note: x.kind === 'cargo' ? 'Route' : x.kind === 'route' ? 'NPCs' : 'Patrol', title: GO, isPicked: editor.tool.value === 'logic' && editor.logic.key === x.key, pick: () => {
      editor.tool.value = 'logic'
      Object.assign(editor.logic, { tab: x.kind === 'route' ? 'npcs' : x.kind, key: x.key })
    },
  })))
  add('Zones', SquareDashed, true, zonesIn(document.logic.values()).map((x) => ({
    id: `z${x.key}`, name: x.name, note: zoneText(x), title: GO, color: x.color, isPicked: editor.tool.value === 'logic' && editor.logic.key === x.key, pick: () => {
      editor.tool.value = 'logic'
      Object.assign(editor.logic, { tab: 'zones', key: x.key })
    },
  })))
  add('Notes', StickyNote, true, notesIn(document.logic.values()).map((x) => ({
    id: `n${x.key}`, name: noteName(x), note: gridSquare(x.position, document.size), title: GO, color: x.color, isPicked: editor.tool.value === 'notes' && editor.notes.key === x.key, pick: () => {
      editor.tool.value = 'notes'
      editor.notes.key = x.key
    },
  })))
  // What was added first, and only then what came with the map.
  return [...out.filter((x) => x.isAdded), ...out.filter((x) => !x.isAdded)]
})

const words = computed(() => query.value.toLowerCase().split(/\s+/).filter(Boolean))
const shown = computed(() => folders.value.flatMap((folder) => {
  if (!words.value.length) return [folder]
  const rows = folder.rows.filter((x) => words.value.every((w) => `${x.name} ${x.title}`.toLowerCase().includes(w)))
  return rows.length ? [{ ...folder, rows }] : []
}))
const total = computed(() => folders.value.reduce((sum, x) => sum + (x.size ?? x.count), 0))
const allOf = (lines: ReadonlySet<number>) => [...(passed.value ?? editor.document.value!.objects.values())].filter((x) => lines.has(lineOf(x)))

/** One line of the list. Only those on screen exist. */
type Shown = { id: string; folder: Folder | null; row: Row | null; part?: Part }
/** One of the two halves of the list, once there is something in both. */
interface Part {
  name: string
  title: string
  size: number
  hidden: number
  lines: Set<number>
}
function partOf(isAdded: boolean): Part {
  const all = folders.value.filter((x) => x.isAdded === isAdded && x.lines)
  const sum = (of: 'size' | 'hidden') => all.reduce((sum, x) => sum + (x[of] ?? 0), 0)
  return { name: isAdded ? 'Added and custom' : 'Rest of the map', title: isAdded ? 'What was put on this map since it was made or opened, and monuments somebody gave a name' : 'What came with the map', size: sum('size'), hidden: sum('hidden'), lines: new Set(all.flatMap((x) => [...x.lines!])) }
}
const parts = computed(() => (!editor.stage.value && folders.value.some((x) => x.isAdded) && folders.value.some((x) => !x.isAdded) ? [partOf(true), partOf(false)] : null))
/** What was added is all there to see at once, unless nothing came with the map. */
const isShownOpen = (folder: Folder) => isOpen[folder.id] ?? (folder.isOpen || (folder.isAdded && !!(parts.value || passed.value)))
const HEIGHT = 21
const list = useTemplateRef('list')
const height = ref(400)
const scroll = ref(0)
const lines = computed(() => shown.value.flatMap((folder, i): Shown[] => {
  const isFirst = parts.value && shown.value[i - 1]?.isAdded !== folder.isAdded
  const part = isFirst ? parts.value![folder.isAdded ? 0 : 1] : undefined
  return [...(part ? [{ id: part.name, folder: null, row: null, part }] : []), { id: folder.id, folder, row: null }, ...(isShownOpen(folder) || words.value.length ? folder.rows.map((row) => ({ id: row.id, folder, row })) : [])]
}))
const first = computed(() => Math.max(0, Math.min(lines.value.length - 1, Math.floor(scroll.value / HEIGHT)) - 8))
const visible = computed(() => lines.value.slice(first.value, first.value + Math.ceil(height.value / HEIGHT) + 16))
const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(([{ contentRect }]) => {
  const wasSeen = isInView(height.value)
  height.value = contentRect.height
  // A drawer that opened below it doesn't cover what is selected.
  if (wasSeen) reveal()
})
onMounted(() => {
  observer?.observe(list.value!)
  height.value = list.value!.clientHeight
  void nextTick(reveal)
})
onBeforeUnmount(() => observer?.disconnect())

// ---------- What is selected, in view ----------

const pickedLine = computed(() => lines.value.findIndex((x) => x.row?.isPicked))
const isInView = (tall: number) => pickedLine.value >= 0 && pickedLine.value * HEIGHT >= scroll.value && (pickedLine.value + 1) * HEIGHT <= scroll.value + tall

/** To the middle, with others around it. */
function reveal() {
  if (pickedLine.value < 0 || isInView(height.value) || !list.value) return
  list.value.scrollTop = Math.max(0, (pickedLine.value + 0.5) * HEIGHT - height.value / 2)
  scroll.value = list.value.scrollTop
}
// Not below the pointer: the second click of a double click would hit another one.
watch(() => editor.selection.value, () => !list.value?.matches(':hover') && reveal(), { flush: 'post' })

/** One after the other with each click. */
function next(line: number) {
  const { value: untouchable } = editor.untouchable
  const all = allOf(new Set([line])).filter((x) => !untouchable.has(x.key))
  if (!all.length) return
  const [key] = editor.selection.value
  const at = all[(all.findIndex((x) => x.key === key) + 1) % all.length]
  editor.tool.value = 'select'
  editor.selectOnly([at.key])
}

/** Goes to the one after what is selected, with all of its group. There are few of these, and people look for the place. */
function goTo(all: MapObject[]) {
  const at = all[(all.findIndex((x) => editor.selection.value.has(x.key)) + 1) % all.length]
  editor.tool.value = 'select'
  editor.select([at.key])
  // A name by itself says nothing about how large the place is.
  if (at.group === undefined) editor.focus(at.position, 120)
  else editor.focusSelection()
}

/** The second click of a double click is still about the same one. */
function click(row: Row, event: MouseEvent) {
  if (event.detail < 2) row.pick()
}

/** Hidden and locked ones are left alone. */
function selectAll(objects: Iterable<MapObject>) {
  const { value: untouchable } = editor.untouchable
  editor.tool.value = 'select'
  editor.selection.value = new Set([...objects].flatMap((x) => (untouchable.has(x.key) ? [] : [x.key])))
}

function flipHidden(lines: ReadonlySet<number>, isHidden: boolean) {
  const keys = [...editor.document.value!.objects.values()].filter((x) => lines.has(lineOf(x))).map((x) => x.key)
  if (isHidden) editor.show(keys)
  else editor.hide(keys)
}

const unlock = (line: number) => editor.unlock(allOf(new Set([line])).map((x) => x.key))

function pickPath(path: MapPathItem) {
  editor.tool.value = 'paths'
  editor.route.key = path.key
}
</script>

<template>
  <div class="tree">
    <div class="search"><span class="find"><Search :size="13" /><input v-model="query" class="field" type="search" :placeholder="editor.stage.value ? 'Search' : 'Search this map'" aria-label="Search" /></span>
      <select v-model="filter" class="field only" :class="{ on: filter !== 'all' }" aria-label="Show only" title="Show only some of what is on the map"><option v-for="x in FILTERS" :key="x.id" :value="x.id">{{ x.name }}</option></select>
    </div>
    <div v-if="passed" class="passed"><span>{{ isReading ? 'Measuring' : passed.length.toLocaleString('en-US') }} {{ isReading ? '' : passed.length === 1 ? 'object' : 'objects' }}</span><button v-if="passed.length && filter !== 'hidden' && filter !== 'locked'" type="button" @click="selectAll(passed)">Select them</button><button v-else-if="passed.length" type="button" @click="filter === 'hidden' ? editor.show(editor.hidden.value) : editor.unlock(editor.locked.value)">{{ filter === 'hidden' ? 'Show them all' : 'Unlock them all' }}</button><button type="button" @click="filter = 'all'">Show the whole list</button></div>
    <div ref="list" class="rows" @scroll.passive="scroll = list!.scrollTop">
      <div :style="{ height: `${lines.length * HEIGHT}px` }"><div :style="{ transform: `translateY(${first * HEIGHT}px)` }">
        <template v-for="{ id, folder, row: x, part } in visible" :key="id">
          <div v-if="part" class="row-item part" :title="part.title">
            <span>{{ part.name }}</span>
            <template v-if="part.size">
              <button type="button" class="mark" :class="{ on: part.hidden === part.size }" :aria-label="`${part.hidden === part.size ? 'Show' : 'Hide'} ${part.name}`" :title="part.hidden === part.size ? 'Show all of these' : 'Hide all of these'" @click="flipHidden(part.lines, part.hidden === part.size)"><EyeOff v-if="part.hidden === part.size" :size="12" /><Eye v-else :size="12" /></button>
              <button type="button" class="all" :title="`Select all ${part.size.toLocaleString('en-US')} objects`" @click="selectAll(allOf(part.lines))">{{ part.size.toLocaleString('en-US') }}</button>
            </template>
          </div>
          <div v-else-if="folder && !x" class="row-item head">
            <button type="button" class="folder" :aria-expanded="isShownOpen(folder) || !!words.length" @click="isOpen[folder.id] = !isShownOpen(folder)"><ChevronRight class="arrow" :size="12" /><component :is="folder.icon" class="kind" :size="13" /><span>{{ folder.name }}</span></button>
            <button v-if="folder.lines" type="button" class="mark" :class="{ on: folder.hidden === folder.size }" :aria-label="`${folder.hidden === folder.size ? 'Show' : 'Hide'} ${folder.name}`" :title="folder.hidden === folder.size ? 'Show all of these' : 'Hide all of these'" @click="flipHidden(folder.lines, folder.hidden === folder.size)"><EyeOff v-if="folder.hidden === folder.size" :size="12" /><Eye v-else :size="12" /></button>
            <button v-if="folder.lines" type="button" class="all" :title="`Select all ${folder.count.toLocaleString('en-US')}`" @click="selectAll(allOf(folder.lines))">{{ folder.count.toLocaleString('en-US') }}</button>
            <small v-else>{{ folder.count.toLocaleString('en-US') }}</small>
          </div>
          <div v-else-if="x" class="row-item" :class="{ picked: x.isPicked, unseen: x.hidden && x.hidden >= x.size! }">
            <button type="button" :title="x.title" @click="click(x, $event)" @dblclick="x.flies || editor.focusSelection()"><i v-if="x.color" :style="{ background: x.color }" /><span>{{ x.name }}</span><em>{{ x.note }}</em></button>
            <template v-if="x.line !== undefined">
              <button v-if="x.locked" type="button" class="mark on" :aria-label="`Unlock ${x.name}`" :title="`Unlock ${x.locked.toLocaleString('en-US')}`" @click="unlock(x.line)"><Lock :size="11" /></button>
              <button type="button" class="mark" :class="{ on: x.hidden }" :aria-label="`${x.hidden ? 'Show' : 'Hide'} ${x.name}`" :title="x.hidden ? `Show ${x.hidden.toLocaleString('en-US')}` : 'Hide'" @click="flipHidden(new Set([x.line]), !!x.hidden)"><EyeOff v-if="x.hidden" :size="12" /><Eye v-else :size="12" /></button>
            </template>
            <button v-if="x.line !== undefined && x.count! > 1" type="button" class="all" :title="`Select all ${x.count!.toLocaleString('en-US')}`" @click="selectAll(allOf(new Set([x.line])))">{{ x.count!.toLocaleString('en-US') }}</button>
            <button v-else type="button" class="go" :aria-label="`Go to ${x.name}`" title="Go there" @click="x.pick(), x.flies || editor.focusSelection()"><Crosshair :size="12" /></button>
          </div>
        </template>
      </div></div>
      <p v-if="!shown.length" class="nothing">{{ passed && !passed.length ? 'There is nothing like that here.' : total ? 'Nothing on this map is called that.' : 'The map is empty. Drag prefabs onto it, or shape the land with the tools on the left.' }}</p>
    </div>
    <footer><span>{{ total.toLocaleString('en-US') }} {{ passed ? 'in the list' : editor.stage.value ? 'in the prefab' : 'on the map' }}</span><button v-if="editor.selected.value.length" type="button" title="Deselect (Esc)" @click="editor.select([])">{{ editor.selected.value.length.toLocaleString('en-US') }} selected</button><span v-else>Nothing selected</span></footer>
  </div>
</template>

<style scoped>
.tree {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.search {
  display: flex;
  flex: none;
  gap: 4px;
  padding: 0 6px 6px;
}

.search select.field.only.only {
  flex: none;
  width: 88px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--muted);
}

.search .only.on.on.on {
  background-color: var(--picked);
  color: #fff;
}

.find {
  position: relative;
  flex: 1;
  min-width: 0;
}

.passed {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  gap: 2px 10px;
  padding: 0 11px 5px;
  color: var(--muted);
  font-size: 12px;
}

.passed button {
  color: var(--ember);
}

.passed button:hover {
  text-decoration: underline;
}

.search svg {
  position: absolute;
  top: 6px;
  left: 8px;
  color: var(--faint);
}

.search .field.field.field.field {
  height: 26px;
  min-height: 26px;
}

.search input.field.field.field {
  padding-left: 28px;
}

.rows {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: var(--line-strong) transparent;
}

.folder,
.row-item > button:first-child {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-width: 0;
  height: 21px;
  padding: 0 3px 0 9px;
  text-align: left;
  white-space: nowrap;
}

.folder.folder {
  flex: 1;
  width: 0;
  font-weight: 640;
}

.folder:hover,
.row-item:hover {
  background: var(--raised);
}

.folder span {
  flex: 1;
}

.arrow {
  color: var(--faint);
  transition: transform 0.1s;
}

.folder[aria-expanded='true'] .arrow {
  transform: rotate(90deg);
}

.kind {
  color: var(--folder);
}

small,
em,
.all {
  color: var(--faint);
  font-size: 12px;
  font-style: normal;
  font-variant-numeric: tabular-nums;
}

.row-item {
  position: relative;
  display: flex;
  align-items: center;
}

.row-item.picked {
  background: var(--picked);
}

.row-item:not(.head) > button:first-child {
  flex: 1 1 auto;
  width: auto;
  padding-left: 30px;
}

.row-item span {
  flex: 0 1 auto;
  overflow: hidden;
  color: var(--listed);
  text-overflow: ellipsis;
}

.row-item.picked span {
  color: #fff;
}

.row-item i {
  flex: none;
  width: 9px;
  height: 3px;
}

.row-item.picked em {
  color: #c9d6b2;
}

em {
  flex: 1 1000 auto;
  overflow: hidden;
  text-align: right;
  text-overflow: ellipsis;
}

.all {
  flex: none;
  min-width: 38px;
  height: 21px;
  padding: 0 11px 0 4px;
  color: var(--muted);
  text-align: right;
}

.all:hover {
  color: var(--text);
  text-decoration: underline;
}

/* Gives its room to a long name until it is pointed at. */
.go {
  flex: 0 100000 38px;
  min-width: 11px;
  overflow: hidden;
}

.row-item:hover .go,
.go:focus-visible {
  min-width: 38px;
}

.go,
.mark {
  display: grid;
  place-items: center;
  height: 21px;
  color: var(--faint);
  opacity: 0;
}

.mark {
  flex: none;
  width: 20px;
}

/* Over the end of the line, so the names of all lines end at the same place. */
.row-item:not(.head) .mark {
  position: absolute;
  right: 38px;
  background: var(--panel);
}

.row-item:not(.head) .mark + .mark {
  right: 38px;
}

.row-item:not(.head) .mark:has(+ .mark) {
  right: 58px;
}

.row-item:hover .mark.mark {
  background: var(--raised);
}

.row-item.picked .mark.mark {
  background: var(--picked);
}

.row-item:has(.mark.on) em {
  padding-right: 20px;
}

.row-item:has(.mark.on + .mark) em {
  padding-right: 40px;
}

.mark.on {
  opacity: 1;
}

.go:hover,
.mark:hover {
  color: var(--text);
}

.go:focus-visible,
.mark:focus-visible,
.row-item:hover .mark,
.row-item:hover .go {
  opacity: 1;
}

/* The two halves of the list. */
.part {
  height: 21px;
  padding-left: 11px;
  color: var(--faint);
  font-size: 12px;
}

.row-item.part > span {
  flex: 1;
  color: inherit;
}

.head small {
  padding: 0 11px 0 4px;
  color: var(--muted);
}

.unseen span {
  opacity: 0.5;
}

.nothing {
  padding: 10px 11px;
  color: var(--faint);
  line-height: 1.45;
}

footer {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  height: 26px;
  padding: 0 11px;
  border-top: 1px solid var(--line);
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}

footer button:hover {
  color: var(--text);
}
</style>
