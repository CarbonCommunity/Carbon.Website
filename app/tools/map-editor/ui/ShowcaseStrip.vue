<script setup lang="ts">
import { Camera, ChevronDown, ChevronRight, Clapperboard, Copy, Download, Ellipsis, FileUp, FolderInput, FolderOutput, FolderPlus, Pencil, Play, Plus, RefreshCw, SlidersHorizontal, Square, Trash2 } from '@lucide/vue'
import { computed, inject, nextTick, ref, shallowRef, useTemplateRef } from 'vue'
import { MOVES } from '../model/camera-path'
import { lengthOf, PICTURE_SIZES, type Scene, sizeOf, VIDEO_SIZES } from '../model/showcase'
import { showcaseKey } from '../model/showcase-host'
import type { FolderGroup } from '../model/showcase-folders'
import { dragInStrip } from './drag-shot'
import PopMenu, { type PopItem } from './PopMenu.vue'
import { type Item, useShots } from './use-shots'

/** All shots, or all scenes, with their folders. Below the map it is one long row, elsewhere it goes down. */
defineProps<{ isFlat: boolean; hasSettings: boolean }>()
/** What is picked here has its settings in the tool's panel. */
const emit = defineEmits<{ settings: [] }>()
const { showcase, studio, shelf } = inject(showcaseKey)!
const { data, items, folders, groups, picks, used, word, show, pick, keepShot, addScene, setToView, rename, duplicate, remove, toFolder, addFolder, renameFolder, orderFolder, removeFolder, switchScenes, play, make } = useShots()
const root = useTemplateRef('root')
const strip = useTemplateRef('strip')

const time = (seconds: number) => `${Math.round(seconds * 10) / 10} s`
const secondsOf = (list: Item[]) => (list as Scene[]).filter((x) => !x.isOff).reduce((sum, x) => sum + x.seconds, 0)
/** The number a scene has in the video. */
const numbers = computed(() => new Map(used.value.map((x, i) => [x.id, i + 1])))
const isOff = (x: Item) => 'keys' in x && !!x.isOff
const thumbOf = (x: Item) => ('keys' in x ? x.keys.find((key) => key.thumb)?.thumb : x.thumb)

// ---------- Folders ----------

const foldKey = (id: number) => `${shelf.key.value} ${showcase.isVideo ? 'scenes' : 'shots'} ${id}`
const isFolded = ({ folder }: FolderGroup<Item>) => !!folder && showcase.folded.has(foldKey(folder.id))
function fold(id: number, isShut = !showcase.folded.has(foldKey(id))) {
  const next = new Set(showcase.folded)
  if (isShut) next.add(foldKey(id))
  else next.delete(foldKey(id))
  showcase.folded = next
}
/** Without folders there is nothing to tell apart. The place for those in none also comes while something is dragged, to put it there. */
const shown = computed(() => groups.value.filter((x) => x.folder || x.items.length || !folders.value.length || !!dragged.value?.items))
/** In the order people see them, for picking several with Shift. */
const seen = computed(() => shown.value.flatMap((x) => (isFolded(x) ? [] : x.items)))

// ---------- Names ----------

const naming = ref<{ kind: 'item' | 'folder'; id: number } | null>(null)
const isNaming = (kind: 'item' | 'folder', id: number) => naming.value?.kind === kind && naming.value.id === id
async function startNaming(kind: 'item' | 'folder', id: number) {
  naming.value = { kind, id }
  await nextTick()
  const input = root.value?.querySelector<HTMLInputElement>('input.naming')
  input?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  input?.focus()
  input?.select()
}
function endNaming(event: Event, isKept: boolean) {
  const { value: own } = naming
  if (!own) return
  // Taking the field away takes the focus from it, which would end it again.
  naming.value = null
  if (!isKept) return
  const { value } = event.target as HTMLInputElement
  if (own.kind === 'item') rename(own.id, value)
  else renameFolder(own.id, value)
}
function newFolder(ids?: ReadonlySet<number>) {
  void startNaming('folder', addFolder(ids))
}

// ---------- Lists that open ----------

const menu = shallowRef<{ label: string; items: PopItem[]; at: { x: number; y: number }; opener: HTMLElement | null } | null>(null)
function openMenu(event: MouseEvent, label: string, list: PopItem[], isAtPointer = false) {
  const opener = event.currentTarget as HTMLElement
  // Another click on what opened it closes it.
  if (!isAtPointer && menu.value?.opener === opener) return void (menu.value = null)
  const box = opener.getBoundingClientRect()
  menu.value = { label, items: list, opener: isAtPointer ? null : opener, at: isAtPointer ? { x: event.clientX, y: event.clientY } : { x: box.left, y: box.bottom } }
}

const movesTo = (folder?: number | null): PopItem[] => [
  ...MOVES.map((x) => ({ name: x.name, about: x.about, run: () => void addScene(x, folder) })),
  { name: 'My own move', about: 'Starts at this view. Add the other keyframes yourself', starts: true, run: () => void addScene(null, folder) },
]

function placesFor(ids: ReadonlySet<number>): PopItem[] {
  const own = items.value.filter((x) => ids.has(x.id))
  return [
    ...folders.value.filter((folder) => own.some((x) => x.folder !== folder.id)).map((folder, i) => ({ name: `Move to ${folder.name}`, icon: FolderInput, starts: !i, run: () => toFolder(ids, folder.id) })),
    ...(own.some((x) => x.folder !== undefined) ? [{ name: 'Take out of the folder', icon: FolderOutput, run: () => toFolder(ids, null) }] : []),
    { name: ids.size > 1 ? `New folder with these ${ids.size}` : 'New folder with it', icon: FolderPlus, run: () => newFolder(ids) },
  ]
}

function openItemMenu(event: MouseEvent, x: Item, isAtPointer = false) {
  if (!picks.value.has(x.id)) pick(x)
  const ids = new Set(picks.value)
  const own = items.value.filter((y) => ids.has(y.id))
  const isMany = ids.size > 1
  const { isVideo } = showcase
  openMenu(event, isMany ? `${ids.size} ${word(ids.size)}` : x.name, [
    { name: 'Rename', key: 'F2', icon: Pencil, isOff: isMany, run: () => void startNaming('item', x.id) },
    { name: 'Duplicate', icon: Copy, run: () => duplicate(ids) },
    { name: 'Set to this view', icon: RefreshCw, isOff: isMany || !showcase.isAway, run: () => void setToView() },
    ...placesFor(ids),
    ...(isVideo
      ? [
          { name: 'Play', icon: Play, starts: true, run: () => play(own as Scene[]) },
          own.some(isOff) ? { name: 'Put into the video', icon: Clapperboard, run: () => switchScenes(ids, true) } : { name: 'Leave out of the video', icon: Clapperboard, run: () => switchScenes(ids, false) },
          { name: isMany ? 'Make a video of these' : 'Make a video of it', icon: Clapperboard, isOff: !studio.value, run: () => make(own.map((y) => ({ ...y, isOff: undefined }) as Scene), isMany ? undefined : x.name) },
        ]
      : [{ name: isMany ? `Make these ${ids.size} pictures` : 'Make this picture', icon: Camera, starts: true, isOff: !studio.value, run: () => make(own) }]),
    { name: isMany ? `Delete these ${ids.size}` : 'Delete', key: 'Del', icon: Trash2, starts: true, run: () => remove(ids) },
  ], isAtPointer)
}

function openFolderMenu(event: MouseEvent, { folder, items: own }: FolderGroup<Item>, isAtPointer = false) {
  if (!folder) return
  const ids = new Set(own.map((x) => x.id))
  const at = folders.value.indexOf(folder)
  const isEmpty = !own.length
  const films = (own as Scene[]).filter((x) => !x.isOff)
  openMenu(event, folder.name, [
    { name: 'Rename', icon: Pencil, run: () => void startNaming('folder', folder.id) },
    { name: 'Move forward', icon: FolderOutput, isOff: at === 0, run: () => orderFolder(folder.id, folders.value[at - 1].id) },
    { name: 'Move back', icon: FolderInput, isOff: at === folders.value.length - 1, run: () => orderFolder(folder.id, folders.value[at + 2]?.id ?? null) },
    ...(showcase.isVideo
      ? [
          { name: 'Play', icon: Play, starts: true, isOff: !films.length, run: () => play(films) },
          { name: 'Make a video of this folder', icon: Clapperboard, isOff: !films.length || !studio.value, run: () => make(films, folder.name) },
          { name: 'Put all into the video', isOff: !own.some(isOff), run: () => switchScenes(ids, true) },
          { name: 'Leave all out of the video', isOff: !films.length, run: () => switchScenes(ids, false) },
        ]
      : [{ name: `Make the pictures of this folder`, icon: Camera, starts: true, isOff: isEmpty || !studio.value, run: () => make(own) }]),
    { name: 'Delete the folder', about: isEmpty ? undefined : `Its ${word(2)} stay`, icon: Trash2, starts: true, run: () => removeFolder(folder.id, false) },
    ...(isEmpty ? [] : [{ name: `Delete it with ${own.length === 1 ? `its ${word()}` : `its ${own.length} ${word(own.length)}`}`, icon: Trash2, run: () => removeFolder(folder.id, true) }]),
  ], isAtPointer)
}

/** Everything that can be made besides all of them. */
function openMakeMenu(event: MouseEvent) {
  const own = items.value.filter((x) => picks.value.has(x.id))
  const { isVideo } = showcase
  openMenu(event, 'What to make', [
    ...(own.length ? [{ name: own.length > 1 ? `Only the ${own.length} that are picked` : `Only ${own[0].name}`, icon: isVideo ? Clapperboard : Camera, run: () => make(isVideo ? own.map((x) => ({ ...x, isOff: undefined }) as Scene) : own, own.length > 1 ? undefined : own[0].name) }] : []),
    ...groups.value.filter((x) => x.folder && x.items.some((y) => !isOff(y))).map(({ folder, items: all }, i) => {
      const some = all.filter((x) => !isOff(x))
      return { name: `Only ${folder!.name}`, about: `${some.length} ${isVideo ? word(some.length) : some.length === 1 ? 'picture' : 'pictures'}`, icon: isVideo ? Clapperboard : Camera, starts: !i, run: () => make(some, folder!.name) }
    }),
  ])
}

// ---------- Dragging ----------

/** What is in someone's hand: some of the cards, or a folder. */
const dragged = shallowRef<{ items?: ReadonlySet<number>; folder?: number } | null>(null)
/** Where it goes when it is let go. `before` is a card, or a folder when one of those is dragged. */
const drop = shallowRef<{ folder: number | null; before: number | null } | null>(null)
const idOf = (value: string | undefined) => (value ? Number(value) : null)

function grabItem(event: PointerEvent, x: Item) {
  const ids = picks.value.has(x.id) ? new Set(picks.value) : new Set([x.id])
  dragInStrip(event, {
    strip: strip.value!, count: ids.size,
    onStart: () => (dragged.value = { items: ids }),
    onOver: (target, x) => {
      const group = target?.closest<HTMLElement>('[data-folder]')
      if (!group) return void (drop.value = null)
      const card = target!.closest<HTMLElement>('[data-item]')
      let before = idOf(card?.dataset.item)
      if (card) {
        const box = card.getBoundingClientRect()
        if (x > box.left + box.width / 2) before = idOf((card.nextElementSibling as HTMLElement | null)?.dataset.item)
      }
      drop.value = { folder: idOf(group.dataset.folder), before }
    },
    onEnd: (isDropped) => {
      if (isDropped && drop.value) toFolder(ids, drop.value.folder, drop.value.before)
      dragged.value = drop.value = null
    },
  })
}

function grabFolder(event: PointerEvent, id: number, isFlat: boolean) {
  if (naming.value) return
  dragInStrip(event, {
    strip: strip.value!, count: 1,
    onStart: () => (dragged.value = { folder: id }),
    onOver: (target, x, y) => {
      const group = target?.closest<HTMLElement>('[data-folder]')
      if (!group) return void (drop.value = null)
      const over = idOf(group.dataset.folder)
      const at = folders.value.findIndex((one) => one.id === over)
      const box = group.getBoundingClientRect()
      const isAfter = over !== null && (isFlat ? x > box.left + box.width / 2 : y > box.top + box.height / 2)
      drop.value = { folder: null, before: folders.value[isAfter ? at + 1 : Math.max(0, at)]?.id ?? null }
    },
    onEnd: (isDropped) => {
      if (isDropped && drop.value) orderFolder(id, drop.value.before)
      dragged.value = drop.value = null
    },
  })
}
const landsBefore = (x: Item) => !!dragged.value?.items && drop.value?.before === x.id
const landsIn = ({ folder }: FolderGroup<Item>) => !!dragged.value?.items && !!drop.value && drop.value.before === null && drop.value.folder === (folder?.id ?? null)
const folderLands = ({ folder }: FolderGroup<Item>) => dragged.value?.folder !== undefined && !!folder && drop.value?.before === folder.id
const landsLast = computed(() => dragged.value?.folder !== undefined && !!drop.value && drop.value.before === null)

// ---------- The rest ----------

/** A wheel that only goes up and down goes along the row. */
function roll(event: WheelEvent, isFlat: boolean) {
  const { value: own } = strip
  if (!isFlat || !own || event.deltaX || event.shiftKey || event.ctrlKey || own.scrollWidth <= own.clientWidth) return
  event.preventDefault()
  own.scrollLeft += event.deltaMode ? event.deltaY * 32 : event.deltaY
}

const input = useTemplateRef('input')
/** Phones don't know what these files are, and would let nobody pick one. */
const accept = matchMedia('(pointer: coarse)').matches ? undefined : `${shelf.files?.ending},.json`
function take() {
  const file = input.value?.files?.[0]
  // So the same one can be picked again.
  input.value!.value = ''
  if (file) shelf.files!.open(file)
}

function press(event: KeyboardEvent) {
  if ((event.target as Element).closest('input') || !picks.value.size) return
  if (event.key === 'Delete') remove(new Set(picks.value))
  else if (event.key === 'F2' && picks.value.size === 1) void startNaming('item', [...picks.value][0])
  else return
  event.preventDefault()
  event.stopPropagation()
}

const makes = computed(() => {
  if (showcase.isVideo) return 'Make the video'
  const { length } = data.value.shots
  return length > 1 ? `Make all ${length} pictures` : 'Make the picture'
})
const canMake = computed(() => !!studio.value && (showcase.isVideo ? used.value.length > 0 : data.value.shots.length > 0))
const hasChoice = computed(() => picks.value.size > 0 || groups.value.some((x) => x.folder && x.items.length))
const file = computed(() => (showcase.isVideo ? `${sizeOf(VIDEO_SIZES, data.value.video.size).name}, ${data.value.video.fps} fps${used.value.length ? `, ${time(lengthOf(data.value))}` : ''}` : `${sizeOf(PICTURE_SIZES, data.value.pictures.size).name}, ${data.value.pictures.type.toUpperCase()}`))

function openSettings(tab: typeof showcase.tab) {
  showcase.tab = tab
  emit('settings')
}
function openOutro() {
  showcase.shared = 'outro'
  openSettings('all')
}
</script>

<template>
  <div ref="root" class="shots-panel" :class="{ flat: isFlat }" @keydown="press">
    <div class="bar head">
      <div class="kinds" role="group" aria-label="What to work on">
        <button type="button" :aria-pressed="!showcase.isVideo" @click="show(false)">Pictures</button>
        <button type="button" :aria-pressed="showcase.isVideo" @click="show(true)">Video</button>
      </div>
      <button v-if="!showcase.isVideo" type="button" class="do main" :disabled="!studio" title="What the frame shows now becomes a new shot" @click="keepShot()"><Camera :size="14" /> Keep this view</button>
      <button v-else type="button" class="do main" :disabled="!studio" aria-haspopup="menu" title="A camera move that has to do with what the frame shows now" @click="openMenu($event, 'New scene', movesTo())"><Plus :size="14" /> New scene <ChevronDown :size="12" /></button>
      <button type="button" class="do" title="New folder" @click="newFolder()"><FolderPlus :size="14" /><span>New folder</span></button>
      <template v-if="shelf.files">
        <button type="button" class="do" :disabled="!data.shots.length && !data.scenes.length" title="Export all shots and scenes to a file. Nothing else keeps them" @click="shelf.files.save()"><Download :size="14" /><span>Export</span></button>
        <button type="button" class="do" title="Import shots and scenes from a file that was exported here. Those that are here stay" @click="input?.click()"><FileUp :size="14" /><span>Import</span></button>
        <input ref="input" type="file" :accept="accept" hidden @change="take" />
      </template>
      <template v-if="picks.size > 1">
        <span class="line" />
        <span class="many">{{ picks.size }} picked</span>
        <button type="button" class="do" title="Move them" aria-haspopup="menu" @click="openMenu($event, 'Move them', placesFor(new Set(picks)))"><FolderInput :size="14" /><span>Move</span></button>
        <button type="button" class="do" title="Delete them" @click="remove(new Set(picks))"><Trash2 :size="14" /><span>Delete</span></button>
      </template>
      <div class="end">
        <button v-if="showcase.isVideo" type="button" class="do" :disabled="!used.length" title="Play all scenes that are in the video" @click="showcase.isPlaying ? studio?.stop() : play()"><component :is="showcase.isPlaying ? Square : Play" :size="13" /><span>{{ showcase.isPlaying ? 'Stop' : 'Play all' }}</span></button>
        <button v-if="!hasSettings" type="button" class="do" :title="`Settings of the ${word()} that is picked, of all of them, and of the file`" @click="openSettings('item')"><SlidersHorizontal :size="13" /> Settings</button>
        <button v-else type="button" class="do" title="Size, quality and kind of file" @click="openSettings('file')"><SlidersHorizontal :size="13" /><span>{{ file }}</span></button>
        <button type="button" class="do main" :disabled="!canMake" @click="make()"><component :is="showcase.isVideo ? Clapperboard : Camera" :size="14" /> {{ makes }}</button>
        <button type="button" class="do main more" :disabled="!canMake || !hasChoice" aria-haspopup="menu" aria-label="Make only some" title="Make only some" @click="openMakeMenu"><ChevronDown :size="13" /></button>
      </div>
    </div>

    <div ref="strip" class="groups" @wheel="roll($event, isFlat)">
      <p v-if="!items.length && !folders.length" class="empty">{{ showcase.isVideo ? 'Look at what the scene is about, and pick a move under New scene. Scenes play in the order they have here.' : shelf.files ? 'Move the camera until the frame shows what you want, and press Keep this view. Shots are only in this page, so export them to keep them.' : 'Move the camera until the frame shows what you want, and press Keep this view. Shots are saved in the map.' }}</p>
      <section v-for="g in shown" v-else :key="g.folder?.id ?? 0" class="group" :class="{ into: landsIn(g), lands: folderLands(g), gone: dragged?.folder !== undefined && dragged.folder === g.folder?.id }" :data-folder="g.folder?.id ?? ''" :aria-label="g.folder?.name ?? 'In no folder'">
        <header v-if="folders.length || dragged?.items">
          <template v-if="g.folder">
            <input v-if="isNaming('folder', g.folder.id)" class="field naming" type="text" maxlength="60" aria-label="Name of the folder" :value="g.folder.name" @blur="endNaming($event, true)" @keydown.enter.prevent.stop="endNaming($event, true)" @keydown.esc.prevent.stop="endNaming($event, false)" />
            <button v-else type="button" class="title" :aria-expanded="!isFolded(g)" :title="`${g.folder.name}. Double click to rename it, drag to move it`" @click="fold(g.folder.id)" @dblclick="startNaming('folder', g.folder.id)" @pointerdown="grabFolder($event, g.folder.id, isFlat)" @contextmenu.prevent="openFolderMenu($event, g, true)"><component :is="isFolded(g) ? ChevronRight : ChevronDown" :size="13" /><strong>{{ g.folder.name }}</strong><small>{{ g.items.length }}{{ showcase.isVideo && g.items.length ? `, ${time(secondsOf(g.items))}` : '' }}</small></button>
          </template>
          <span v-else class="title"><strong>In no folder</strong><small>{{ g.items.length }}</small></span>
          <button v-if="!showcase.isVideo" type="button" class="small" :disabled="!studio" :aria-label="`Keep this view ${g.folder ? `in ${g.folder.name}` : 'in no folder'}`" title="Keep this view here" @click="keepShot(g.folder?.id ?? null)"><Plus :size="13" /></button>
          <button v-else type="button" class="small" :disabled="!studio" aria-haspopup="menu" :aria-label="`New scene ${g.folder ? `in ${g.folder.name}` : 'in no folder'}`" title="New scene here" @click="openMenu($event, 'New scene', movesTo(g.folder?.id ?? null))"><Plus :size="13" /></button>
          <button v-if="g.folder" type="button" class="small" aria-haspopup="menu" :aria-label="`More for ${g.folder.name}`" title="More" @click="openFolderMenu($event, g)"><Ellipsis :size="13" /></button>
        </header>
        <button v-if="g.folder && isFolded(g)" type="button" class="stack" :title="`Unfold ${g.folder.name}`" @click="fold(g.folder.id)">
          <img v-if="g.items.some(thumbOf)" :src="thumbOf(g.items.find(thumbOf)!)" alt="" draggable="false" /><b>{{ g.items.length }}</b>
        </button>
        <p v-else-if="!g.items.length" class="hollow">{{ dragged?.items ? 'Let go here' : `Drag ${word(2)} here` }}</p>
        <ul v-else>
          <li v-for="x in g.items" :key="x.id" :data-item="x.id" :class="{ lands: landsBefore(x), gone: dragged?.items?.has(x.id) }">
            <button type="button" class="shot" :class="{ off: isOff(x), current: x.id === (showcase.isVideo ? showcase.scene : showcase.shot) }" :aria-pressed="picks.has(x.id)" :title="x.name" @click="pick(x, $event, seen)" @pointerdown="grabItem($event, x)" @contextmenu.prevent="openItemMenu($event, x, true)">
              <img v-if="thumbOf(x)" :src="thumbOf(x)" alt="" draggable="false" /><i v-else><component :is="showcase.isVideo ? Clapperboard : Camera" :size="18" /></i>
              <span class="name" @dblclick.stop="startNaming('item', x.id)"><b v-if="numbers.has(x.id) && showcase.isVideo">{{ numbers.get(x.id) }}</b><span>{{ x.name }}</span><small v-if="'keys' in x">{{ time(x.seconds) }}</small></span>
            </button>
            <input v-if="isNaming('item', x.id)" class="field naming" type="text" maxlength="60" aria-label="Name" :value="x.name" @blur="endNaming($event, true)" @keydown.enter.prevent.stop="endNaming($event, true)" @keydown.esc.prevent.stop="endNaming($event, false)" />
            <label v-if="'keys' in x" class="use" :title="x.isOff ? 'Not in the video. It stays in this list' : 'In the video'"><input type="checkbox" :checked="!x.isOff" :aria-label="`${x.name} is in the video`" @change="switchScenes(new Set([x.id]), ($event.target as HTMLInputElement).checked)" /></label>
            <button type="button" class="dots" aria-haspopup="menu" :aria-label="`More for ${x.name}`" title="More" @click="openItemMenu($event, x)"><Ellipsis :size="14" /></button>
          </li>
        </ul>
      </section>
      <section v-if="showcase.isVideo && data.outro.isOn && items.length" class="group last" :class="{ lands: landsLast }">
        <header v-if="folders.length || dragged?.items"><span class="title"><strong>At the end</strong></span></header>
        <ul><li><button type="button" class="shot" title="Change the outro" @click="openOutro"><i class="outro" :style="{ background: data.outro.isOverScene ? undefined : data.outro.background }">Outro</i><span class="name"><span>Outro</span><small>{{ time(data.outro.seconds) }}</small></span></button></li></ul>
      </section>
      <span v-else-if="landsLast" class="landing" />
    </div>
    <PopMenu v-if="menu" :key="menu.label" :label="menu.label" :items="menu.items" :at="menu.at" :opener="menu.opener" @close="menu = null" />
  </div>
</template>

<style scoped>
.shots-panel {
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
  gap: 4px;
  height: 36px;
  /* Room for the buttons of the drawer. */
  padding: 0 var(--dots, 6px) 0 6px;
}

.kinds {
  display: flex;
  flex: none;
  margin-right: 4px;
  background: var(--well);
}

.kinds button {
  height: 26px;
  padding: 0 12px;
  color: var(--muted);
  font-weight: 560;
}

.kinds button:hover {
  background: var(--hover);
  color: var(--text);
}

.kinds button[aria-pressed='true'] {
  background: var(--picked);
  color: #fff;
}

.do {
  display: flex;
  flex: none;
  align-items: center;
  gap: 6px;
  height: 26px;
  padding: 0 9px;
  color: var(--muted);
  font-weight: 540;
  white-space: nowrap;
}

.do:not(:disabled):hover {
  background: var(--hover);
  color: var(--text);
}

.do.main {
  background: var(--ember-deep);
  color: #fff;
}

.do.main:not(:disabled):hover {
  background: color-mix(in srgb, var(--ember-deep) 78%, #fff);
}

.do:disabled {
  opacity: 0.45;
}

.do.more {
  margin-left: -3px;
  padding: 0 6px;
}

.line {
  flex: none;
  width: 1px;
  height: 16px;
  margin: 0 4px;
  background: var(--line-strong);
}

.many {
  flex: none;
  color: var(--text);
  font-variant-numeric: tabular-nums;
}

.end {
  display: flex;
  flex: none;
  gap: 4px;
  margin-left: auto;
}

/* ---------- The folders ---------- */

.groups {
  position: relative;
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 10px;
  min-height: 0;
  padding: 2px 6px 6px;
  overflow: hidden auto;
  scrollbar-width: thin;
  scrollbar-color: var(--line-strong) transparent;
}

.flat .groups {
  flex-direction: row;
  gap: 14px;
  overflow: auto hidden;
}

.group {
  position: relative;
  display: flex;
  flex: none;
  flex-direction: column;
  gap: 3px;
}

.flat .group {
  min-width: 144px;
  height: 100%;
}

.group.into {
  outline: 1px solid var(--ember);
  outline-offset: 2px;
  background: var(--ember-tint);
}

.gone {
  opacity: 0.4;
}

/* Where what is dragged would go. */
.lands::before,
.landing {
  position: absolute;
  z-index: 2;
  background: var(--ember);
  content: '';
}

.lands::before {
  inset: 0 auto 0 -3px;
  width: 3px;
}

.group.lands::before {
  left: -9px;
}

.shots-panel:not(.flat) .group.lands::before {
  inset: -7px 0 auto;
  width: auto;
  height: 3px;
}

.landing {
  position: static;
  flex: none;
  align-self: stretch;
  min-width: 3px;
  min-height: 3px;
}

header {
  display: flex;
  flex: none;
  align-items: center;
  height: 22px;
}

.title {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 5px;
  min-width: 0;
  height: 22px;
  padding-right: 6px;
  text-align: left;
}

/* It sticks to the left while the rest of a long folder goes by. */
.flat header {
  position: sticky;
  left: 0;
  width: 144px;
}

.title svg {
  flex: none;
  color: var(--faint);
}

.title strong {
  overflow: hidden;
  font-weight: 620;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.title small {
  flex: none;
  color: var(--faint);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

button.title:hover strong {
  color: #fff;
}

.small {
  display: grid;
  flex: none;
  place-items: center;
  width: 20px;
  height: 20px;
  color: var(--faint);
}

.small:hover:not(:disabled) {
  background: var(--hover);
  color: var(--text);
}

.naming.field.field.field {
  height: 22px;
  min-height: 22px;
}

ul {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}

/* As many rows as there is room for. */
.flat ul {
  flex: 1;
  grid-auto-columns: 144px;
  grid-auto-flow: column;
  grid-template-rows: repeat(auto-fill, 102px);
  grid-template-columns: none;
  min-height: 0;
}

li {
  position: relative;
  margin: 0;
}

.shot {
  position: relative;
  display: flex;
  flex-direction: column;
  width: 100%;
  background: var(--well);
  text-align: left;
  user-select: none;
}

.flat .shot {
  height: 102px;
}

.shot > :is(img, i) {
  display: grid;
  flex: 1;
  place-items: center;
  width: 100%;
  min-height: 0;
  aspect-ratio: 16 / 9;
  color: var(--faint);
  font-style: normal;
  object-fit: cover;
}

.shot > .outro {
  background: #0c0d09;
  color: var(--muted);
}

.name {
  display: flex;
  flex: none;
  align-items: center;
  gap: 5px;
  width: 100%;
  height: 21px;
  padding: 0 6px;
}

.name span {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.name b {
  color: var(--ember);
  font-weight: 660;
  font-variant-numeric: tabular-nums;
}

.name small {
  color: var(--faint);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.shot:hover {
  background: var(--raised);
}

.shot[aria-pressed='true'] {
  background: var(--picked);
  color: #fff;
}

.shot[aria-pressed='true'] .name :is(b, small) {
  color: #c9d6b2;
}

/* The one whose settings are shown. */
.shot.current::after {
  position: absolute;
  inset: 0;
  border: 2px solid var(--ember);
  content: '';
  pointer-events: none;
}

.shot.off > :is(img, i, .name) {
  opacity: 0.45;
}

li > .naming.field.field.field {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
}

.dots,
.use {
  position: absolute;
  top: 4px;
  display: grid;
  place-items: center;
  width: 22px;
  height: 20px;
  background: rgb(14 15 12 / 0.75);
  color: #fff;
}

.dots {
  right: 4px;
  opacity: 0;
}

.dots:hover {
  background: var(--ember-deep);
}

li:hover > .dots,
.dots:focus-visible,
.dots[aria-expanded='true'] {
  opacity: 1;
}

@media (hover: none) {
  .dots {
    opacity: 1;
  }
}

.use {
  left: 4px;
  width: 20px;
  cursor: pointer;
}

.use input {
  width: 13px;
  height: 13px;
  margin: 0;
  accent-color: var(--ember-deep);
  cursor: pointer;
}

.stack {
  position: relative;
  display: grid;
  place-items: center;
  height: 40px;
  background: var(--well);
}

.flat .stack {
  width: 144px;
  height: 102px;
}

.stack img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  opacity: 0.3;
}

.stack b {
  position: relative;
  font-size: 18px;
  font-weight: 640;
}

.stack:hover img {
  opacity: 0.45;
}

.hollow,
.empty {
  color: var(--faint);
  text-align: center;
}

.hollow {
  display: grid;
  place-items: center;
  height: 60px;
  padding: 0 8px;
  border: 1px dashed var(--line-strong);
}

.flat .hollow {
  width: 144px;
  height: 102px;
}

.empty {
  max-width: 420px;
  margin: auto;
  padding: 8px;
  color: var(--muted);
}

/* ---------- With less room ---------- */

@container (max-width: 1050px) {
  .do:not(.main) span {
    display: none;
  }
}

@container (max-width: 640px) {
  .bar {
    flex-wrap: wrap;
    height: auto;
    padding-top: 5px;
    padding-bottom: 5px;
  }

  .end {
    margin-left: 0;
  }
}
</style>
