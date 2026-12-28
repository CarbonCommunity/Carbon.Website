<script setup lang="ts">
import { FileUp, LayoutTemplate, Mountain, Plus, SlidersHorizontal, Trash2 } from '@lucide/vue'
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { sceneStyle } from '@/lib/scenes'
import { tools } from '@/nav'
import { hashOf, slugOf } from '@/tools/control-panel/route'
import { factsOf } from '@/tools/control-panel/server-text'
import { savedLayouts } from '@/tools/layout-designer/state/layouts'
import { dropMap } from '@/tools/map-editor/format/kept-maps'
import { draftInfo, keptMaps } from '@/tools/map-editor/model/draft'
import { lastPicture, loadLastPicture, recentMaps } from '@/tools/map-editor/model/recent'
import FolderManager from '@/tools/rust-files/FolderManager.vue'
import { nameOf, savedServers, type ServerEntry } from '@/tools/server/servers'
import { desktop, PAGES, tellInUse } from '../tool'

/** The start page: every tool, with what somebody did last in it. */
tellInUse(false)

const PANEL = '/tools/control-panel/'
const DESIGNER = '/tools/layout-designer/'
/** Tools that keep nothing to go on with. */
const others = PAGES.filter((x) => ['asset-explorer', 'profiler', 'server-browser', 'changelog'].includes(x.id)).flatMap((x) => tools.find((y) => y.link === x.path) ?? [])

interface Listed {
  key: string
  name: string
  /** When somebody worked on it last. */
  time: number
  about: string
  picture?: string
  /** Where it opens, or the number of the file the app opens. */
  link?: string
  file?: string
  /** The map it is of, when only the editor keeps it. */
  kept?: string
}
const maps = shallowRef<Listed[]>([])
const servers = shallowRef<ServerEntry[]>([])
/** The one that was online last first. Their links go by the order they are saved in. */
const latestServers = computed(() => [...servers.value].sort((a, b) => (b.saved.LastSeen?.at ?? 0) - (a.saved.LastSeen?.at ?? 0)))
const layouts = shallowRef<ReturnType<typeof savedLayouts>>([])
const isReady = ref(false)
const problem = ref('')

let pictures: string[] = []
/** Files the app knows, files the Map Editor had open, and maps it keeps by itself. The same map can be in all three. */
async function look() {
  servers.value = savedServers()
  layouts.value = savedLayouts()
  // The Map Editor may have made a newer one since.
  lastPicture.value = null
  const [files, recent, kept, last] = await Promise.all([desktop.recentMaps(), recentMaps(), keptMaps(), draftInfo(), loadLastPicture()])
  const old = pictures
  pictures = []
  const show = (picture: Blob | null | undefined) => {
    if (!picture) return
    const url = URL.createObjectURL(picture)
    pictures.push(url)
    return url
  }
  const plain = (name: string) => name.replace(/\.map$/i, '')
  const list: Listed[] = []
  if (last) list.push({ key: 'last', name: last.name || 'Unnamed map', time: last.time, about: `Go on where you stopped, ${since(last.time)}`, picture: show(lastPicture.value), link: 'last' })
  // Saved and closed, the last one is the same as its file.
  const isListed = (name: string) => list.some((x) => x.name === name)
  for (const x of files) {
    if (last?.isChanged === false && x.name === last.name) continue
    // Pictures go by the name of the file. With two of the same name, either could be meant.
    const [found, ...others] = recent.filter((y) => plain(y.handle.name) === x.name)
    const isSure = !others.length && !files.some((y) => y !== x && y.name === x.name)
    list.push({ key: x.id, name: x.name, time: x.used, about: `${x.folder}, opened ${since(x.used)}`, picture: isSure ? show(found?.picture) : undefined, file: x.id })
  }
  for (const x of recent) {
    const name = plain(x.handle.name)
    if (files.some((y) => y.name === name) || (last?.isChanged === false && name === last.name)) continue
    list.push({ key: x.key, name, time: x.time, about: `Opened ${since(x.time)}`, picture: show(x.picture), link: `recent=${encodeURIComponent(x.key)}` })
  }
  for (const x of kept) {
    if (x.isLast && last && x.time === last.time) continue
    const isSaved = x.isChanged === false && isListed(x.name)
    if (!isSaved) list.push({ key: x.map, name: x.name || 'Unnamed map', time: x.time, about: `Kept by the editor, ${since(x.time)}`, picture: show(x.picture), link: `kept=${encodeURIComponent(x.map)}`, kept: x.map })
  }
  maps.value = list.sort((a, b) => b.time - a.time)
  isReady.value = true
  old.forEach((x) => URL.revokeObjectURL(x))
}

/** Deleting asks once more, on the button itself, as there may be no file of the map. */
const asked = ref('')
async function forget({ kept, name }: Listed) {
  if (!kept) return
  if (asked.value !== kept) return void (asked.value = kept)
  asked.value = problem.value = ''
  await dropMap(kept).catch(() => (problem.value = `${name} couldn’t be deleted.`))
  await look()
}

const ago = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
function since(time: number) {
  const minutes = Math.floor((Date.now() - time) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return ago.format(-minutes, 'minute')
  return minutes < 1440 ? ago.format(-Math.floor(minutes / 60), 'hour') : ago.format(-Math.floor(minutes / 1440), 'day')
}

const input = ref<HTMLInputElement>()
function open(file: File | undefined) {
  problem.value = ''
  if (!file) return
  if (/\.map$/i.test(file.name)) desktop.openMap(file)
  else problem.value = `${file.name} isn’t a map. Rust’s maps end in .map.`
}
function take() {
  open(input.value?.files?.[0])
  input.value!.value = ''
}

// What was done in the other windows shows as soon as somebody comes back.
onMounted(() => {
  void look()
  addEventListener('focus', look)
  addEventListener('storage', look)
})
onBeforeUnmount(() => {
  removeEventListener('focus', look)
  removeEventListener('storage', look)
  pictures.forEach((x) => URL.revokeObjectURL(x))
})
</script>

<template>
  <main @dragover.prevent @drop.prevent="open($event.dataTransfer?.files[0])">
    <h1 class="sr-only">Carbon Suite</h1>

    <div class="tools">
      <section class="scenic" :style="sceneStyle('/tools/map-editor/')" aria-labelledby="maps">
        <header>
          <Mountain :size="22" aria-hidden="true" />
          <div>
            <h2 id="maps">Map Editor</h2>
            <p>Shape the land, place prefabs, draw roads, wire things up.</p>
          </div>
          <a class="button small primary" href="/tools/map-editor/">Open</a>
        </header>
        <ul v-if="maps.length" class="maps">
          <li v-for="x in maps" :key="x.key">
            <component :is="x.link ? 'a' : 'button'" :href="x.link && `/tools/map-editor/#${x.link}`" :type="x.link ? undefined : 'button'" @click="x.file && desktop.openMap(x.file)">
              <span class="picture"><img v-if="x.picture" :src="x.picture" alt="" /><Mountain v-else :size="20" /></span>
              <span class="what"><b>{{ x.name }}</b><small>{{ x.about }}</small></span>
            </component>
            <button v-if="x.kept" type="button" class="forget" :class="{ asked: asked === x.kept }" :title="asked === x.kept ? undefined : `Delete ${x.name} and its earlier versions. A saved file stays.`" :aria-label="asked === x.kept ? undefined : `Delete ${x.name}`" @click="forget(x)" @blur="asked = ''"><template v-if="asked === x.kept">Delete it</template><Trash2 v-else :size="15" /></button>
          </li>
        </ul>
        <p v-else-if="isReady" class="none">Maps you work on show up here.</p>
        <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
        <footer>
          <button type="button" class="button small quiet" @click="input?.click()"><FileUp :size="15" /> Open a map file</button>
          <input ref="input" type="file" accept=".map" hidden @change="take" />
        </footer>
      </section>

      <section class="scenic" :style="sceneStyle(PANEL)" aria-labelledby="servers">
        <header>
          <SlidersHorizontal :size="22" aria-hidden="true" />
          <div>
            <h2 id="servers">Control Panel</h2>
            <p>Run your server: console, players, plugins, permissions, map.</p>
          </div>
          <a class="button small primary" :href="PANEL">Open</a>
        </header>
        <ul v-if="servers.length">
          <li v-for="x in latestServers" :key="x.key">
            <a :href="PANEL + hashOf(slugOf(x, servers))"><span class="what"><b>{{ nameOf(x) }}</b><small>{{ factsOf(x) }}</small></span></a>
          </li>
        </ul>
        <p v-else-if="isReady" class="none">Add your server, or look around with a demo first. Servers you saved in your browser come along with Export there and Import in the Control Panel here.</p>
        <footer>
          <a class="button small quiet" :href="PANEL + hashOf('add')"><Plus :size="15" /> Add a server</a>
          <a class="button small quiet" :href="PANEL + hashOf('demo', 'overview')">Demo server</a>
        </footer>
      </section>

      <section class="scenic" :style="sceneStyle(DESIGNER)" aria-labelledby="layouts">
        <header>
          <LayoutTemplate :size="22" aria-hidden="true" />
          <div>
            <h2 id="layouts">Layout Designer</h2>
            <p>Draw an in-game interface and copy the C# for it.</p>
          </div>
          <a class="button small primary" :href="DESIGNER">Open</a>
        </header>
        <ul v-if="layouts.length">
          <li v-for="x in layouts" :key="x.id">
            <a :href="`${DESIGNER}#/${encodeURIComponent(x.id)}`"><span class="what"><b>{{ x.name }}</b><small v-if="x.updatedAt">Changed {{ since(x.updatedAt) }}</small></span></a>
          </li>
        </ul>
        <p v-else-if="isReady" class="none">Layouts you draw show up here.</p>
      </section>
    </div>

    <nav class="others" aria-label="More tools">
      <a v-for="x in others" :key="x.link" class="scene-link" :href="x.link" :style="sceneStyle(x.link)"><component :is="x.icon" :size="20" aria-hidden="true" /><span><b>{{ x.text }}</b>{{ x.summary }}</span></a>
    </nav>

    <section class="files" aria-labelledby="files">
      <h2 id="files">Rust’s files on this computer</h2>
      <FolderManager />
    </section>
  </main>
</template>

<style scoped>
main {
  display: grid;
  gap: 12px;
  align-content: start;
  max-width: 1280px;
  min-height: calc(100dvh - var(--bar));
  margin: 0 auto;
  padding: 16px;
  font-size: 13.5px;
  font-stretch: 95%;
  line-height: 1.45;
}

.tools {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}

.others {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
}

.others a {
  display: flex;
  gap: 11px;
  padding: 11px 14px;
  color: var(--muted);
}

.others svg {
  flex: none;
  margin-top: 1px;
  color: var(--ember);
}

.others b {
  display: block;
  color: var(--text);
  font-size: 14px;
}

section {
  display: flex;
  flex-direction: column;
  min-width: 0;
  background: var(--panel);
  box-shadow: var(--lift);
}

.tools section {
  min-height: 330px;
  border-top: 2px solid var(--ember-deep);
}

header {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
}

header > svg {
  flex: none;
  color: var(--ember);
}

header > div {
  flex: 1;
  min-width: 0;
}

h2 {
  font-size: 16px;
  font-stretch: inherit;
}

header p,
.none {
  color: var(--muted);
}

.none {
  max-width: 52ch;
  padding: 10px 14px;
}

.problem {
  padding: 6px 14px;
  color: var(--warn);
}

ul {
  display: grid;
  gap: 1px;
  max-height: 343px;
  padding: 0;
  overflow-y: auto;
  list-style: none;
}

li {
  position: relative;
}

li > :first-child {
  display: flex;
  align-items: center;
  gap: 11px;
  width: 100%;
  min-height: 48px;
  padding: 5px 14px;
  background: rgb(255 255 255 / 0.025);
  text-align: left;
}

li:hover > :first-child {
  background: var(--raised);
}

li > :focus-visible {
  outline-offset: -2px;
}

.forget {
  position: absolute;
  inset: 0 0 0 auto;
  display: grid;
  place-items: center;
  min-width: 44px;
  padding: 0 14px;
  color: var(--muted);
  font-size: 12.5px;
  font-weight: 560;
  opacity: 0;
}

li:hover > .forget,
.forget:focus-visible,
.forget.asked {
  background: var(--raised);
  opacity: 1;
}

li > .forget:hover,
li > .forget.asked {
  background: #7a3226;
  color: #fff;
}

.picture {
  display: grid;
  flex: none;
  place-items: center;
  width: 38px;
  height: 38px;
  background: var(--bg-sunken);
  color: var(--faint);
}

.picture img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.what {
  display: grid;
  min-width: 0;
}

b,
small {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

b {
  font-weight: 600;
}

small {
  color: var(--muted);
  font-size: 12.5px;
}

footer {
  display: flex;
  gap: 4px;
  margin-top: auto;
  padding: 8px;
}

.files {
  gap: 6px;
  padding: 12px 14px;
  color: var(--muted);
}

.files h2 {
  color: var(--text);
  font-size: 14px;
}
</style>
