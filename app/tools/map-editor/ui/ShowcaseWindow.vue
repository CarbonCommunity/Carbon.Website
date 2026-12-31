<script setup lang="ts">
import { Download, FolderDown, FolderOpen, X } from '@lucide/vue'
import { computed, inject, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef } from 'vue'
import { desktopApp } from '../model/desktop'
import { type ShowcaseJob, showcaseKey } from '../model/showcase-host'
import type { FilmProgress, Loading, MadeFile } from '../render/studio'
import { useShowcase } from './use-showcase'

/** Makes the pictures or the video, shows how far that is, and saves what came out. */
const props = defineProps<{ job: ShowcaseJob }>()
const emit = defineEmits<{ close: [] }>()
const { showcase, studio } = inject(showcaseKey)!
const { data, logo, name } = useShowcase()

interface Made extends MadeFile {
  url: string
  isSaved: boolean
}

interface FileTarget {
  createWritable(): Promise<{ write(data: Blob): Promise<void>; close(): Promise<void> }>
}
interface FolderTarget {
  getFileHandle(name: string, options?: { create: boolean }): Promise<FileTarget>
}

const dialog = useTemplateRef('dialog')
const preview = useTemplateRef('preview')
const made = shallowRef<Made[]>([])
const text = ref('Getting ready')
const part = ref(0)
const left = ref('')
const loading = shallowRef<Loading | null>(null)
/** Since it began (s). */
const seconds = ref(0)
const clock = computed(() => `${Math.floor(seconds.value / 60)}:${String(seconds.value % 60).padStart(2, '0')}`)
const isWorking = ref(true)
const problem = ref('')
const note = ref('')
const stop = new AbortController()
const isVideo = props.job.kind === 'video'
const PREVIEW = 640
/** Between two looks at it (ms). */
const PREVIEW_EVERY = 120

const title = computed(() => (isWorking.value ? (isVideo ? 'Making the video' : 'Making pictures') : problem.value ? 'That didn’t work' : isVideo ? 'The video is ready' : made.value.length === 1 ? 'The picture is ready' : `${made.value.length} pictures are ready`))
const sizeOfFile = (x: MadeFile) => `${x.width} × ${x.height}, ${(x.blob.size / 1048576).toFixed(1)} MB`

const begun = performance.now()
let shown = 0
/** How long loading took so far (ms), how many scenes that was for, and when this one began to. */
let loadTime = 0
let loads = 0
let loadingSince = 0

function tell(progress: FilmProgress, canvas?: HTMLCanvasElement) {
  const now = performance.now()
  text.value = progress.text
  part.value = showcase.part = progress.part
  seconds.value = Math.floor((now - begun) / 1000)
  loading.value = progress.loading ?? null
  if (progress.loading) loadingSince ||= now
  else if (loadingSince) {
    loadTime += now - loadingSince
    loads++
    loadingSince = 0
  }
  // The first seconds say little about the rest. Loading and drawing don't take the same time.
  const time = (now - begun - loadTime) / 1000
  if (!progress.loading && time > 3 && progress.part > 0.03) {
    const rest = (time / progress.part) * (1 - progress.part) + (loads ? (progress.toLoad * loadTime) / loads / 1000 : 0)
    left.value = rest < 60 ? 'Less than a minute left' : `About ${Math.round(rest / 60) === 1 ? 'a minute' : `${Math.round(rest / 60)} minutes`} left`
  }
  if (!canvas || !preview.value || now - shown < PREVIEW_EVERY) return
  shown = now
  const scale = PREVIEW / Math.max(canvas.width, canvas.height)
  const [width, height] = [Math.round(canvas.width * scale), Math.round(canvas.height * scale)]
  if (preview.value.width !== width || preview.value.height !== height) Object.assign(preview.value, { width, height })
  preview.value.getContext('2d')!.drawImage(canvas, 0, 0, width, height)
}

const add = (file: MadeFile) => (made.value = [...made.value, { ...file, url: URL.createObjectURL(file.blob), isSaved: false }])

async function run() {
  const camera = studio.value
  const brand = { logo: logo.value, name: name.value }
  try {
    if (!camera) throw new Error('The 3D view isn’t there.')
    if (props.job.kind === 'pictures') await camera.pictures(props.job.shots, data.value, brand, stop.signal, tell, add)
    else add(await camera.video({ ...data.value, scenes: props.job.scenes }, brand, stop.signal, tell, props.job.name))
  } catch (ex) {
    if (!stop.signal.aborted) problem.value = ex instanceof Error ? ex.message : String(ex)
    // Pictures that are done stay.
    else if (!made.value.length) return emit('close')
  } finally {
    isWorking.value = false
    showcase.part = 0
  }
}


const mark = (files: Made[]) => (made.value = made.value.map((x) => (files.some((y) => y.url === x.url) ? { ...x, isSaved: true } : x)))

const app = desktopApp()
/** Some are in the app's Downloads folder, which it can show. */
const canShow = ref(false)
const isSaving = ref(false)

/** Puts them into the Downloads folder, without asking anything. */
const download = (files: Made[]) => attempt(async () => {
  if (isSaving.value) return
  isSaving.value = true
  try {
    for (const [i, file] of files.entries()) {
      if (app) {
        if (!(await app.saveToDownloads(file.url, file.name))) throw new Error(`Is there enough room for ${file.name} on the disk?`)
        canShow.value = true
      } else {
        // Browsers drop some of many at once.
        if (i) await new Promise((resolve) => setTimeout(resolve, 300))
        Object.assign(document.createElement('a'), { href: file.url, download: file.name }).click()
      }
      mark([file])
    }
    note.value = app ? `${files.length > 1 ? `${files.length} pictures are` : isVideo ? 'The video is' : 'The picture is'} in your Downloads folder.` : files.length > 1 ? 'If your browser asks, allow it to download several files.' : ''
  } finally {
    isSaving.value = false
  }
})

/** Whether people can pick where a file goes. */
const canPick = 'showSaveFilePicker' in window

async function write(target: FileTarget, file: Made) {
  const stream = await target.createWritable()
  await stream.write(file.blob)
  await stream.close()
}

async function attempt(run: () => Promise<void>) {
  note.value = ''
  try {
    await run()
  } catch (ex) {
    if (!(ex instanceof DOMException && ex.name === 'AbortError')) note.value = `It couldn’t be saved. ${(ex as Error).message}`
  }
}

const save = (file: Made) => attempt(async () => {
  const pick = (window as unknown as { showSaveFilePicker?(options: object): Promise<FileTarget> }).showSaveFilePicker
  if (!pick) return
  await write(await pick.call(window, { suggestedName: file.name, types: [{ description: isVideo ? 'Video' : 'Picture', accept: { [file.blob.type]: [`.${file.name.split('.').at(-1)}`] } }] }), file)
  mark([file])
})

const saveAll = () => attempt(async () => {
  const pick = (window as unknown as { showDirectoryPicker?(options: object): Promise<FolderTarget> }).showDirectoryPicker
  if (!pick) return
  const folder = await pick.call(window, { mode: 'readwrite' })
  for (const file of made.value) await write(await folder.getFileHandle(await freeIn(folder, file.name), { create: true }), file)
  note.value = 'All of them are in the folder.'
  mark(made.value)
})

/** What is in the folder already stays. */
async function freeIn(folder: FolderTarget, wanted: string) {
  const at = wanted.lastIndexOf('.')
  let next = wanted
  for (let number = 2; await folder.getFileHandle(next).then(() => true, (ex) => ex.name !== 'NotFoundError'); number++) next = `${wanted.slice(0, at)} (${number})${wanted.slice(at)}`
  return next
}

function close() {
  if (isWorking.value) return stop.abort()
  if (made.value.some((x) => !x.isSaved) && !confirm(isVideo ? 'Close without saving the video?' : 'Close without saving all of the pictures?')) return
  emit('close')
}

onMounted(() => {
  dialog.value!.showModal()
  void run()
})
onBeforeUnmount(() => {
  stop.abort()
  for (const x of made.value) URL.revokeObjectURL(x.url)
})
</script>

<template>
  <dialog ref="dialog" class="making" aria-labelledby="making-title" @cancel.prevent="close" @keydown.stop>
    <header>
      <h2 id="making-title">{{ title }}</h2>
      <button v-if="!isWorking" type="button" class="icon" aria-label="Close" @click="close"><X :size="15" /></button>
    </header>
    <div v-if="isWorking" class="work">
      <div class="view">
        <canvas ref="preview" :width="PREVIEW" height="360" aria-hidden="true" />
        <div v-if="loading" class="loading">
          <p>{{ loading.text }}</p>
          <div class="bar" role="progressbar" aria-label="Loading" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="Math.round(loading.part * 100)"><i :style="{ width: `${loading.part * 100}%` }" /></div>
          <p v-if="loading.note">{{ loading.note }}</p>
        </div>
      </div>
      <div class="bar" role="progressbar" :aria-label="title" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="Math.round(part * 100)"><i :style="{ width: `${part * 100}%` }" /></div>
      <footer><p>{{ loading ? `Getting ${text} ready` : text }}<small>{{ clock }}</small><small v-if="left">{{ left }}</small></p><button type="button" class="button" @click="stop.abort()">Stop</button></footer>
    </div>
    <template v-else>
      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
      <div v-if="isVideo && made[0]" class="film">
        <video :src="made[0].url" controls autoplay loop muted playsinline />
      </div>
      <ul v-else-if="made.length" :class="{ one: made.length === 1 }">
        <li v-for="x in made" :key="x.url">
          <a :href="x.url" target="_blank" title="Look at it in full size"><img :src="x.url" :alt="x.name" /></a>
          <p><b>{{ x.name }}</b><small>{{ sizeOfFile(x) }}</small></p>
          <span class="ways">
            <button v-if="canPick" type="button" class="button" title="Pick where it goes" @click="save(x)">Save as…</button>
            <button type="button" class="button" :class="{ main: made.length === 1 }" title="Into your Downloads folder" :disabled="isSaving" @click="download([x])"><Download :size="14" /> {{ x.isSaved ? 'Saved' : 'Download' }}</button>
          </span>
        </li>
      </ul>
      <p v-if="made.some((x) => x.isReduced)" class="reduced">There wasn’t enough memory for all of it in this quality, so things far away are simpler.</p>
      <footer v-if="made.length && (isVideo || made.length > 1 || note)">
        <p role="status">{{ note || (isVideo ? sizeOfFile(made[0]) : '') }}</p>
        <button v-if="canShow" type="button" class="button" @click="app?.showDownload()"><FolderOpen :size="14" /> Show it</button>
        <template v-if="isVideo">
          <button v-if="canPick" type="button" class="button" title="Pick where it goes" @click="save(made[0])">Save as…</button>
          <button type="button" class="button main" title="Into your Downloads folder" :disabled="isSaving" @click="download(made)"><Download :size="14" /> {{ made[0].isSaved ? 'Download again' : 'Download' }}</button>
        </template>
        <template v-else-if="made.length > 1">
          <button v-if="canPick" type="button" class="button" title="Pick a folder for them" @click="saveAll"><FolderDown :size="14" /> Save to a folder…</button>
          <button type="button" class="button main" title="Into your Downloads folder" :disabled="isSaving" @click="download(made)"><Download :size="14" /> Download all {{ made.length }}</button>
        </template>
      </footer>
    </template>
  </dialog>
</template>

<style scoped>
.making {
  flex-direction: column;
  width: min(760px, calc(100vw - 24px));
  max-height: calc(100dvh - 40px);
  margin: auto;
  padding: 0;
  border: 1px solid var(--line-strong);
  border-radius: 0;
  background: var(--surface);
  color: var(--text);
}

.making[open] {
  display: flex;
}

.making::backdrop {
  background: rgb(0 0 0 / 0.8);
}

header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 36px;
  padding: 5px 7px 5px 12px;
}

h2 {
  font-size: 14px;
  font-weight: 640;
}

.work {
  display: grid;
  min-height: 0;
}

.work canvas,
video {
  display: block;
  width: 100%;
  max-height: calc(100dvh - 180px);
  background: #0c0d09;
  object-fit: contain;
}

.view {
  position: relative;
}

.loading {
  position: absolute;
  inset: auto 0 0;
  display: grid;
  gap: 6px;
  padding: 9px 12px;
  background: rgb(12 13 9 / 0.82);
  font-variant-numeric: tabular-nums;
}

.bar {
  height: 4px;
  background: var(--well);
}

.bar i {
  display: block;
  height: 100%;
  background: var(--ember);
}

footer {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 9px 12px;
}

footer p {
  flex: 1;
  color: var(--muted);
}

footer small {
  font-variant-numeric: tabular-nums;
  margin-left: 10px;
  color: var(--faint);
  font-size: 12px;
}

.button {
  flex: none;
  gap: 6px;
  min-height: 26px;
  padding: 0 11px;
  border: 0;
  border-radius: 0;
  background: var(--raised);
  color: var(--text);
  font-size: 12.5px;
}

.button:hover {
  background: var(--line-strong);
}

.button.main {
  background: var(--ember-deep);
  color: #fff;
}

.problem {
  padding: 6px 12px 12px;
}

.reduced {
  padding: 8px 12px 0;
  color: var(--muted);
}

ul {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
  gap: 8px;
  min-height: 0;
  margin: 0;
  padding: 2px 12px 12px;
  overflow-y: auto;
  list-style: none;
}

.ways {
  display: flex;
  gap: 4px;
}

ul.one {
  grid-template-columns: 1fr;
}

li {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 6px;
  margin: 0;
}

li a {
  grid-column: 1 / -1;
}

li img {
  display: block;
  width: 100%;
  max-height: calc(100dvh - 190px);
  background: #0c0d09;
  object-fit: contain;
}

li :is(b, small) {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

li b {
  font-weight: 600;
}

li small {
  color: var(--faint);
  font-size: 12px;
}
</style>
