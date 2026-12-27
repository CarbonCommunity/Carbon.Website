<script setup lang="ts">
import { ArrowDown, ArrowUp, Camera, Clapperboard, Copy, ImageUp, Play, Plus, RefreshCw, Square, Trash2 } from '@lucide/vue'
import { computed, inject, onUnmounted, ref, useTemplateRef, watch } from 'vue'
import { editorKey } from '../editor'
import { makeLogo } from '../model/brand'
import { keysOf, type Move, MOVES } from '../model/camera-path'
import { urlOf } from '../model/pictures'
import { CORNERS, DISTANCE, FOV, freeName, type Keyframe, lengthOf, type Look, markOf, nextId, PICTURE_SIZES, ROLL, type Scene, SECONDS, shapeOf, SHAPES, type Shot, type ShowcaseData, sizeIn, sizeOf, STILL, type Still, stillNow, usedOf, VIDEO_SIZES } from '../model/showcase'
import RangeField from './RangeField.vue'
import ShowcaseTarget from './ShowcaseTarget.vue'
import { askQuality, QUALITIES, useShowcase } from './use-showcase'
import WeatherField from './WeatherField.vue'

const TABS = [['pictures', 'Pictures'], ['video', 'Video'], ['look', 'Look'], ['brand', 'Branding']] as const

const editor = inject(editorKey)!
const { showcase, view, studio } = editor
const { data, logo, name, owner, look, set, setLogo, setQuality } = useShowcase()
void askQuality(editor)
const quality = computed(() => QUALITIES.find((x) => x.id === showcase.quality)!)

const time = (seconds: number) => `${Math.round(seconds * 10) / 10} s`
/** The camera as it is, with a small picture of that. */
async function viewNow(): Promise<Keyframe | null> {
  const { value: own } = studio
  if (!own) return null
  own.stop()
  const here = own.here
  return { ...here, thumb: await own.snap() }
}

/** Keeps the moment everything stands still at, if it does. */
const stillHere = (): { still?: Still } => ({ still: showcase.still ?? undefined })

// ---------- Pictures ----------

const shot = computed(() => data.value.shots.find((x) => x.id === showcase.shot) ?? null)
const setShot = (change: Partial<Shot>, series = '') => set('Change shot', { shots: data.value.shots.map((x) => (x.id === showcase.shot ? { ...x, ...change } : x)) }, series && `${series}-${showcase.shot}`)

/** What is new looks like the frame does now. */
const lookHere = (from: Shot | Scene | null) => ({ ...(from?.look && { look: from.look }), ...(from?.mark && { mark: from.mark }) })

async function keepShot() {
  const { hour, weather } = view
  const here = await viewNow()
  if (!here) return
  const { shots } = data.value
  const id = nextId(shots)
  set('Keep shot', { shots: [...shots, { ...here, id, hour, weather, name: freeName(shots, 'Shot'), ...stillHere(), ...lookHere(shot.value) }] })
  showcase.shot = id
}

async function updateShot() {
  const { hour, weather } = view
  const here = await viewNow()
  if (here) setShot({ ...here, hour, weather, ...stillHere() })
}

function goToShot(x: Shot) {
  showcase.shot = x.id
  studio.value?.go(x, x)
}

// ---------- Video ----------

const scene = computed(() => data.value.scenes.find((x) => x.id === showcase.scene) ?? null)
const place = computed(() => data.value.scenes.findIndex((x) => x.id === showcase.scene))
const shape = computed(() => shapeOf(sizeOf(VIDEO_SIZES, data.value.video.size)))
const setSize = (size: string) => set('Change size', { video: { ...data.value.video, size } })
const used = computed(() => usedOf(data.value.scenes))
const seconds = computed(() => lengthOf(data.value))
const about = computed(() => {
  const { scenes, outro } = data.value
  if (!scenes.length) return 'Pick a move, and it becomes the first scene.'
  if (!used.value.length) return 'Switch on the scenes that should be in the video.'
  const some = used.value.length < scenes.length ? `${used.value.length} of ${scenes.length} scenes, ` : ''
  return `${some}${time(seconds.value)}${outro.isOn ? ' with the outro' : ''}, without sound. ${quality.value.about}`
})
/** Which keyframe of the scene was looked at last. */
const key = ref(0)
watch(() => showcase.scene, () => (key.value = 0))
const setScene = (change: Partial<Scene>, series = '') => set('Change scene', { scenes: data.value.scenes.map((x) => (x.id === showcase.scene ? { ...x, ...change } : x)) }, series && `${series}-${showcase.scene}`)

function addScene(keys: Keyframe[], label: string) {
  const { scenes } = data.value
  const id = nextId(scenes)
  set('Add scene', { scenes: [...scenes, { id, name: label || freeName(scenes, 'Scene'), hour: view.hour, weather: view.weather, seconds: SECONDS.usual, isEased: true, keys, ...stillHere(), ...lookHere(scene.value) }] })
  showcase.scene = id
}

async function startScene() {
  const here = await viewNow()
  if (here) addScene([here], '')
}

async function addMove(move: Move, label: string) {
  const { value: own } = studio
  const here = await viewNow()
  if (!own || !here) return
  const { scenes } = data.value
  // Only the one that is this view itself has a picture of it.
  const keys = keysOf(move, here, own.heightAt).map((x) => ({ ...x, thumb: x.position.every((v, i) => Math.abs(v - here.position[i]) < 0.01) && move !== 'pan' ? here.thumb : '' }))
  addScene(keys, scenes.some((x) => x.name === label) ? freeName(scenes, label) : label)
  playScene()
}

async function addKey() {
  const here = await viewNow()
  if (!here || !scene.value) return
  const keys = [...scene.value.keys]
  const at = Math.min(key.value + 1, keys.length)
  keys.splice(at, 0, here)
  setScene({ keys })
  key.value = at
}

async function updateKey() {
  const { hour, weather } = view
  const here = await viewNow()
  if (here && scene.value) setScene({ hour, weather, ...stillHere(), keys: scene.value.keys.map((x, i) => (i === key.value ? here : x)) })
}

function removeKey() {
  if (!scene.value) return
  setScene({ keys: scene.value.keys.filter((_, i) => i !== key.value) })
  key.value = Math.max(0, key.value - 1)
}

function goToKey(i: number) {
  const { value: own } = scene
  if (!own) return
  key.value = i
  studio.value?.go(own.keys[i], own)
}

function pickScene(x: Scene) {
  if (showcase.scene === x.id) return void (showcase.scene = null)
  showcase.scene = x.id
  if (x.keys[0]) studio.value?.go(x.keys[0], x)
}

function switchScene(id: number, isUsed: boolean) {
  set(isUsed ? 'Put scene into the video' : 'Leave scene out of the video', { scenes: data.value.scenes.map(({ isOff, ...x }) => ((x.id === id ? isUsed : !isOff) ? x : { ...x, isOff: true })) })
}

function moveScene(by: number) {
  const scenes = [...data.value.scenes]
  const [own] = scenes.splice(place.value, 1)
  scenes.splice(place.value + by, 0, own)
  set('Move scene', { scenes })
}

function copyScene() {
  const { scenes } = data.value
  const id = nextId(scenes)
  set('Duplicate scene', { scenes: scenes.toSpliced(place.value + 1, 0, { ...scene.value!, id, name: freeName(scenes, 'Scene') }) })
  showcase.scene = id
}

/** Belongs to the shot or scene that is picked, like its time of day. */
function setStill(still: Still | null) {
  showcase.still = still
  const change = { still: still ?? undefined }
  if (showcase.isVideo) return void (scene.value && setScene(change, 'still'))
  if (shot.value) setShot(change, 'still')
}
const pause = (isPaused: boolean) => setStill(isPaused ? stillNow(studio.value?.now ?? 0) : null)
// Also follows what is undone.
const picked = computed(() => (showcase.isVideo ? scene.value : shot.value))
watch(() => picked.value && JSON.stringify(picked.value.still ?? null), (still) => still && (showcase.still = JSON.parse(still)))
// What is seen is what a picture of it gets, also after scenes with other weather were played.
watch(() => editor.tool.value === 'showcase' && !showcase.isPlaying && picked.value && ([picked.value.hour, picked.value.weather ?? 'clear'] as const), (now, last) => {
  if (now && String(now) !== String(last)) [view.hour, view.weather] = now
}, { immediate: true })
// The time of day and the weather belong to it too, wherever they were picked. While scenes play, they are those of each scene.
watch([() => view.hour, () => view.weather], ([hour, weather]) => {
  const { value: own } = picked
  if (!own || editor.tool.value !== 'showcase' || showcase.isPlaying) return
  if (own.hour === hour && (own.weather ?? 'clear') === weather) return
  if (showcase.isVideo) setScene({ hour, weather }, 'sky')
  else {
    setShot({ hour, weather }, 'sky')
    clearTimeout(thumbTimer)
    thumbTimer = window.setTimeout(renewThumb, THUMB_AFTER, own.id, hour, weather)
  }
})

/** By then one weather has given way to the other (ms). */
const THUMB_AFTER = 4000
let thumbTimer = 0
/** The small picture of a shot shows its new weather too, if the camera is still there. */
async function renewThumb(id: number, hour: number, weather: string) {
  const isStill = () => {
    const { value: own } = shot
    const here = studio.value?.here
    const isThere = own && here && [...own.position, ...own.target].every((x, i) => Math.abs(x - [...here.position, ...here.target][i]) < 0.5) && own.fov === here.fov && own.roll === here.roll
    return isThere && !showcase.isVideo && !showcase.isPlaying && !showcase.job && own.id === id && own.hour === hour && (own.weather ?? 'clear') === weather
  }
  if (!isStill()) return
  const thumb = await studio.value!.snap()
  if (thumb && isStill()) setShot({ thumb }, 'sky')
}
onUnmounted(() => clearTimeout(thumbTimer))

const playScene = () => scene.value && studio.value?.play([scene.value], data.value.look)
const playAll = () => (showcase.isPlaying ? studio.value?.stop() : studio.value?.play(used.value, data.value.look, data.value.video.join, data.value.outro.isOn ? data.value.outro.seconds : 0))

// ---------- Look ----------

// Whoever picks something wants to work on that.
watch([() => showcase.shot, () => showcase.scene], () => (showcase.looksAtAll = false))

/** Changes what is only for the shot or scene that is picked. */
const setOwn = (change: Pick<Shot, 'look' | 'mark'>, series: string) => (showcase.isVideo ? setScene(change, series) : setShot(change, series))

function setLook(change: Partial<Look>, series: string) {
  const next = { ...look.value, ...change }
  if (owner.value) setOwn({ look: next }, `look-${series}`)
  else set('Change look', { look: next }, `look-${series}`)
}

// ---------- Branding ----------

const mark = computed(() => (owner.value ? markOf(data.value, owner.value, showcase.isVideo) : data.value.mark))
function setMark(change: Partial<ShowcaseData['mark']>, series = '') {
  const next = { ...mark.value, ...change }
  if (owner.value) setOwn({ mark: { ...next, onPictures: true, onVideo: true } }, series)
  else set('Change watermark', { mark: next }, series)
}
const setOutro = (change: Partial<ShowcaseData['outro']>, series = '') => set('Change outro', { outro: { ...data.value.outro, ...change } }, series)
const file = useTemplateRef('file')
const problem = ref('')

function pickMark(kind: ShowcaseData['mark']['kind']) {
  if (kind === mark.value.kind) return
  // A logo has to be larger than letters to be made out.
  setMark({ kind, ...(kind === 'none' ? {} : { size: kind === 'logo' ? 0.13 : 0.045 }) })
}

async function takeLogo(event: Event) {
  const input = event.target as HTMLInputElement
  const picked = input.files?.[0]
  input.value = ''
  if (!picked) return
  problem.value = ''
  try {
    setLogo(await makeLogo(picked))
  } catch {
    problem.value = 'This file couldn’t be read as a picture. PNG and SVG work best.'
  }
}

const textOf = (event: Event) => (event.target as HTMLInputElement).value
const isOn = (event: Event) => (event.target as HTMLInputElement).checked
</script>

<template>
  <div class="panel-body showcase">
    <div class="segments" role="group" aria-label="What to work on">
      <button v-for="[id, label] in TABS" :key="id" type="button" :aria-pressed="showcase.tab === id" @click="showcase.tab = id">{{ label }}</button>
    </div>

    <section v-if="showcase.tab === 'pictures' || showcase.tab === 'video'">
      <RangeField :model-value="showcase.fov" label="Field of view" :min="FOV.least" :max="FOV.most" unit="°" @update:model-value="(value) => (showcase.fov = value)" />
      <RangeField :model-value="showcase.roll" label="Tilt" :min="ROLL.least" :max="ROLL.most" unit="°" @update:model-value="(value) => (showcase.roll = value)" />
      <RangeField v-model="view.hour" label="Time of day" :min="0" :max="24" :step="0.25" is-clock />
      <WeatherField v-model="view.weather" />
      <label class="check" title="Trees, plants, water, rain, clouds, fire, smoke and windmills stand still. It is saved with the shot or scene that is picked"><input type="checkbox" :checked="!!showcase.still" :disabled="!studio" @change="pause(isOn($event))" /> Pause wind and motion</label>
      <RangeField v-if="showcase.still" :model-value="showcase.still.at" label="Moment" :min="0" :max="STILL.seconds" :step="STILL.step" unit="s" @update:model-value="(at) => setStill({ from: showcase.still!.from, at })" />
    </section>

    <template v-if="showcase.tab === 'pictures'">
      <section>
        <button type="button" class="button primary" :disabled="!studio" @click="keepShot"><Camera /> Keep this view</button>
        <p v-if="!data.shots.length" class="note">Move the camera until the frame shows what you want, and keep the view. All of them are saved in the map.</p>
        <ul v-else class="shots">
          <li v-for="x in data.shots" :key="x.id">
            <button type="button" :aria-pressed="showcase.shot === x.id" :title="`Go to ${x.name}`" @click="goToShot(x)"><img v-if="x.thumb" :src="x.thumb" alt="" /><i v-else><Camera :size="18" /></i><span>{{ x.name }}</span></button>
          </li>
        </ul>
        <template v-if="shot">
          <label class="named">Name <input class="field" type="text" maxlength="60" :value="shot.name" @change="setShot({ name: textOf($event).trim() || shot!.name })" /></label>
          <div class="row">
            <button type="button" class="button" title="The shot becomes what the frame shows now, with its time of day" @click="updateShot"><RefreshCw /> Set to this view</button>
            <button type="button" class="button danger" @click="set('Delete shot', { shots: data.shots.filter((x) => x.id !== shot!.id) })"><Trash2 /> Delete</button>
          </div>
        </template>
      </section>
      <section>
        <label class="named">Size <select class="field" :value="data.pictures.size" @change="set('Change size', { pictures: { ...data.pictures, size: textOf($event) } })"><option v-for="x in PICTURE_SIZES" :key="x.id" :value="x.id">{{ x.name }}, {{ x.width }} × {{ x.height }}</option></select></label>
        <div class="named"><span>File</span><div class="segments" role="group" aria-label="File"><button v-for="x in (['png', 'jpg'] as const)" :key="x" type="button" :aria-pressed="data.pictures.type === x" @click="set('Change file type', { pictures: { ...data.pictures, type: x } })">{{ x.toUpperCase() }}</button></div></div>
        <div class="named"><span>Quality</span><div class="segments" role="group" aria-label="Quality"><button v-for="x in QUALITIES" :key="x.id" type="button" :title="x.about" :aria-pressed="showcase.quality === x.id" @click="setQuality(x.id)">{{ x.name }}</button></div></div>
        <div class="row">
          <button type="button" class="button primary" :disabled="!data.shots.length || !studio" @click="showcase.job = { kind: 'pictures', shots: data.shots }"><Camera /> {{ data.shots.length > 1 ? `Make ${data.shots.length} pictures` : 'Make the picture' }}</button>
          <button v-if="shot && data.shots.length > 1" type="button" class="button" @click="showcase.job = { kind: 'pictures', shots: [shot] }">Only {{ shot.name }}</button>
        </div>
        <p class="note">{{ quality.about }}</p>
      </section>
    </template>

    <template v-else-if="showcase.tab === 'video'">
      <section>
        <div class="named"><span>Shape</span><div class="segments" role="group" aria-label="Shape"><button v-for="x in SHAPES" :key="x.id" type="button" :title="x.about" :aria-pressed="shape === x.id" @click="shape !== x.id && setSize(sizeIn(x.id, data.video.size).id)">{{ x.name }}</button></div></div>
        <template v-if="shape === 'vertical'">
          <label class="check"><input v-model="showcase.hasGuide" type="checkbox" /> Show what apps cover</label>
          <p class="note">For TikTok, Shorts and Reels. They put names and buttons over the edges, so keep what matters inside the dashed line. The line isn’t in the video.</p>
        </template>
      </section>
      <section>
        <h3>New scene from this view</h3>
        <div class="choices">
          <button v-for="x in MOVES" :key="x.id" type="button" :disabled="!studio" :title="x.about" @click="addMove(x.id, x.name)">{{ x.name }}</button>
          <button type="button" :disabled="!studio" title="Starts here. Add the other keyframes yourself" @click="startScene">My own move</button>
        </div>
      </section>
      <section v-if="data.scenes.length">
        <h3>Scenes, in this order</h3>
        <ul class="scenes">
          <li v-for="(x, i) in data.scenes" :key="x.id" :class="{ open: showcase.scene === x.id, off: x.isOff }">
            <div class="head">
              <button type="button" class="line" :aria-expanded="showcase.scene === x.id" @click="pickScene(x)"><b>{{ i + 1 }}</b><span>{{ x.name }}</span><small>{{ time(x.seconds) }}</small></button>
              <label class="check" :title="x.isOff ? 'Not in the video. It stays in the map' : 'In the video'"><input type="checkbox" :checked="!x.isOff" :aria-label="`${x.name} is in the video`" @change="switchScene(x.id, isOn($event))" /></label>
            </div>
            <div v-if="showcase.scene === x.id" class="fields">
              <div class="keys" role="group" aria-label="Keyframes">
                <button v-for="(one, k) in x.keys" :key="k" type="button" :aria-pressed="key === k" :title="`Go to keyframe ${k + 1}`" @click="goToKey(k)"><img v-if="one.thumb" :src="one.thumb" alt="" /><i v-else>{{ k + 1 }}</i></button>
                <button type="button" class="add" title="Add this view as a keyframe, after the one that is picked" aria-label="Add this view as a keyframe" @click="addKey"><Plus :size="16" /></button>
              </div>
              <p v-if="x.keys.length < 2" class="note">Move the camera to where it should go next, and add that view with +.</p>
              <div class="row">
                <button type="button" class="button" :disabled="x.keys.length < 1" @click="playScene"><Play /> Play</button>
                <button type="button" class="button" title="The keyframe becomes what the frame shows now" @click="updateKey"><RefreshCw /> Set to this view</button>
                <button type="button" class="button" :disabled="x.keys.length < 2" title="Delete the keyframe that is picked" @click="removeKey"><Trash2 /> Keyframe</button>
              </div>
              <label class="named">Name <input class="field" type="text" maxlength="60" :value="x.name" @change="setScene({ name: textOf($event).trim() || x.name })" /></label>
              <RangeField :model-value="x.seconds" label="Length" :min="SECONDS.least" :max="SECONDS.most" :step="0.5" unit="s" @update:model-value="(value) => setScene({ seconds: value }, 'seconds')" />
              <RangeField :model-value="x.hour" label="Time of day" :min="0" :max="24" :step="0.25" is-clock @update:model-value="(value) => (setScene({ hour: value }, 'hour'), (view.hour = value))" />
              <WeatherField :model-value="x.weather ?? 'clear'" @update:model-value="(value) => (setScene({ weather: value }), (view.weather = value))" />
              <label class="check"><input type="checkbox" :checked="x.isEased" @change="setScene({ isEased: isOn($event) })" /> Start and stop softly</label>
              <div class="row">
                <button type="button" class="icon" aria-label="Earlier" title="Earlier" :disabled="i === 0" @click="moveScene(-1)"><ArrowUp :size="15" /></button>
                <button type="button" class="icon" aria-label="Later" title="Later" :disabled="i === data.scenes.length - 1" @click="moveScene(1)"><ArrowDown :size="15" /></button>
                <button type="button" class="icon" aria-label="Duplicate" title="Duplicate" @click="copyScene"><Copy :size="14" /></button>
                <button type="button" class="icon" aria-label="Delete the scene" title="Delete the scene" @click="set('Delete scene', { scenes: data.scenes.filter((y) => y.id !== x.id) })"><Trash2 :size="14" /></button>
              </div>
            </div>
          </li>
        </ul>
      </section>
      <section>
        <label class="named">Size <select class="field" :value="data.video.size" @change="setSize(textOf($event))"><option v-for="x in VIDEO_SIZES.filter((y) => shapeOf(y) === shape)" :key="x.id" :value="x.id">{{ x.name }}, {{ x.width }} × {{ x.height }}</option></select></label>
        <div class="named"><span>Frame rate</span><div class="segments" role="group" aria-label="Frames a second"><button v-for="x in [30, 60]" :key="x" type="button" :aria-pressed="data.video.fps === x" @click="set('Change frames a second', { video: { ...data.video, fps: x } })">{{ x }}</button></div></div>
        <div class="named"><span>Between scenes</span><div class="segments" role="group" aria-label="Between scenes"><button v-for="[id, label] in ([['cut', 'Cut'], ['fade', 'Fade']] as const)" :key="id" type="button" :aria-pressed="data.video.join === id" @click="set('Change what is between scenes', { video: { ...data.video, join: id } })">{{ label }}</button></div></div>
        <div class="named"><span>Quality</span><div class="segments" role="group" aria-label="Quality"><button v-for="x in QUALITIES" :key="x.id" type="button" :title="x.about" :aria-pressed="showcase.quality === x.id" @click="setQuality(x.id)">{{ x.name }}</button></div></div>
        <div class="row">
          <button type="button" class="button primary" :disabled="!used.length || !studio" @click="showcase.job = { kind: 'video' }"><Clapperboard /> Make the video</button>
          <button type="button" class="button" :disabled="!used.length" @click="playAll"><component :is="showcase.isPlaying ? Square : Play" /> {{ showcase.isPlaying ? 'Stop' : 'Play all' }}</button>
        </div>
        <p class="note">{{ about }}</p>
      </section>
    </template>

    <template v-else-if="showcase.tab === 'look'">
      <ShowcaseTarget part="look" />
      <section>
        <RangeField :model-value="look.vignette" label="Vignette" :min="0" :max="1" :step="0.05" :scale="100" unit="%" @update:model-value="(value) => setLook({ vignette: value }, 'vignette')" />
        <p class="note">Darker corners, on pictures and the video.</p>
      </section>
      <section v-if="showcase.isVideo || !owner">
        <RangeField :model-value="look.motion" label="Motion blur" :min="0" :max="1" :step="0.05" :scale="100" unit="%" @update:model-value="(value) => setLook({ motion: value }, 'motion')" />
        <p class="note">Smears what goes by fast, only in the video. 50% is what film cameras do. Play a scene to see it.</p>
      </section>
      <section>
        <h3>Depth of field</h3>
        <RangeField :model-value="look.near" label="Near blur" :min="0" :max="1" :step="0.05" :scale="100" unit="%" @update:model-value="(value) => setLook({ near: value }, 'near')" />
        <RangeField :model-value="look.far" label="Far blur" :min="0" :max="1" :step="0.05" :scale="100" unit="%" @update:model-value="(value) => setLook({ far: value }, 'far')" />
        <template v-if="look.near || look.far">
          <div class="named"><span>Sharp</span><div class="segments" role="group" aria-label="What is sharp"><button type="button" title="What is in the middle of the frame. In a video it follows softly" :aria-pressed="look.focus === 'middle'" @click="setLook({ focus: 'middle' }, 'focus')">The middle</button><button type="button" title="Always the same distance from the camera" :aria-pressed="look.focus === 'distance'" @click="setLook({ focus: 'distance' }, 'focus')">A distance</button></div></div>
          <RangeField v-if="look.focus === 'distance'" :model-value="look.distance" label="Distance" :min="DISTANCE.least" :max="DISTANCE.most" unit="m" @update:model-value="(value) => setLook({ distance: value }, 'distance')" />
        </template>
        <label class="check"><input v-model="showcase.showsFocus" type="checkbox" /> Show what is sharp</label>
        <p v-if="showcase.showsFocus" class="note legend"><i class="sharp" />Sharpest <i class="near" />Too close <i class="far" />Too far</p>
        <p v-if="showcase.showsFocus" class="note">Only in the view, never in pictures and videos. The stronger the color, the more it can be blurred.</p>
        <p class="note">Near is what is closer than the sharp part, far is what is behind it. It shows most around things close to the camera. Wide views stay sharp, or the map would look like a miniature.</p>
      </section>
    </template>

    <template v-else>
      <section>
        <div class="named"><span>Logo</span>
          <div class="logo">
            <img v-if="logo" :src="urlOf(logo)" alt="Your logo" />
            <button type="button" class="button" @click="file?.click()"><ImageUp /> {{ logo ? 'Change' : 'Pick a picture' }}</button>
            <button v-if="logo" type="button" class="icon" aria-label="Remove the logo" title="Remove the logo" @click="setLogo(null)"><Trash2 :size="14" /></button>
            <input ref="file" type="file" accept="image/*" hidden @change="takeLogo" />
          </div>
        </div>
        <p v-if="problem" class="note problem" role="alert">{{ problem }}</p>
      </section>
      <section>
        <div class="segments" role="group" aria-label="What to change">
          <button type="button" :aria-pressed="showcase.brand === 'mark'" @click="showcase.brand = 'mark'">Watermark</button>
          <button type="button" :aria-pressed="showcase.brand === 'outro'" @click="showcase.brand = 'outro'">Outro</button>
        </div>
      </section>
      <ShowcaseTarget v-if="showcase.brand === 'mark'" part="mark" />
      <div v-if="showcase.brand === 'mark'" class="fields">
        <div class="named"><span>Shows</span><div class="segments" role="group" aria-label="Watermark"><button v-for="[id, label] in ([['none', 'None'], ['text', 'Name'], ['logo', 'Logo']] as const)" :key="id" type="button" :aria-pressed="mark.kind === id" @click="pickMark(id)">{{ label }}</button></div></div>
        <template v-if="mark.kind !== 'none'">
          <p v-if="mark.kind === 'logo' && !logo" class="note">Pick a picture for the logo above.</p>
          <label v-if="mark.kind === 'text'" class="named">Name <input class="field" type="text" maxlength="200" :placeholder="name" :value="mark.text" @input="setMark({ text: textOf($event) }, 'mark-text')" /></label>
          <label class="named">Where <select class="field" :value="mark.corner" @change="setMark({ corner: textOf($event) as (typeof CORNERS)[number] })"><option v-for="x in CORNERS" :key="x" :value="x">{{ x[0].toUpperCase() + x.slice(1) }}</option></select></label>
          <RangeField :model-value="mark.size" label="Size" :min="0.01" :max="0.5" :step="0.005" :scale="100" unit="%" @update:model-value="(value) => setMark({ size: value }, 'mark-size')" />
          <RangeField :model-value="mark.opacity" label="Strength" :min="0.05" :max="1" :step="0.05" :scale="100" unit="%" @update:model-value="(value) => setMark({ opacity: value }, 'mark-opacity')" />
          <template v-if="!owner">
            <label class="check"><input type="checkbox" :checked="mark.onPictures" @change="setMark({ onPictures: isOn($event) })" /> On pictures</label>
            <label class="check"><input type="checkbox" :checked="mark.onVideo" @change="setMark({ onVideo: isOn($event) })" /> On the video</label>
          </template>
        </template>
      </div>
      <div v-else class="fields">
        <label class="check"><input type="checkbox" :checked="data.outro.isOn" @change="setOutro({ isOn: isOn($event) })" /> At the end of the video</label>
        <template v-if="data.outro.isOn">
          <label class="named">Title <input class="field" type="text" maxlength="200" :placeholder="name" :value="data.outro.title" @input="setOutro({ title: textOf($event) }, 'outro-title')" /></label>
          <label class="named">Below it <input class="field" type="text" maxlength="200" placeholder="Where to get it" :value="data.outro.line" @input="setOutro({ line: textOf($event) }, 'outro-line')" /></label>
          <label v-if="logo" class="check"><input type="checkbox" :checked="data.outro.hasLogo" @change="setOutro({ hasLogo: isOn($event) })" /> With the logo</label>
          <RangeField :model-value="data.outro.seconds" label="Length" :min="1" :max="15" :step="0.5" unit="s" @update:model-value="(value) => setOutro({ seconds: value }, 'outro-seconds')" />
          <div class="named"><span>Behind it</span><div class="segments" role="group" aria-label="Behind it"><button type="button" :aria-pressed="data.outro.isOverScene" title="The end of the last scene, darker" @click="setOutro({ isOverScene: true })">The map</button><button type="button" :aria-pressed="!data.outro.isOverScene" @click="setOutro({ isOverScene: false })">Color</button></div></div>
          <label class="named">Text color <input class="field color" type="color" :value="data.outro.color" @input="setOutro({ color: textOf($event) }, 'outro-color')" /></label>
          <label class="named">Background <input class="field color" type="color" :value="data.outro.background" @input="setOutro({ background: textOf($event) }, 'outro-background')" /></label>
        </template>
      </div>
      <p class="note">Kept in this map, and what your next one starts with.</p>
    </template>
  </div>
</template>

<style scoped>
.legend {
  display: flex;
  align-items: center;
  gap: 5px;
}

.legend i {
  width: 9px;
  height: 9px;
  background: #8cff33;
}

.legend i:not(:first-child) {
  margin-left: 8px;
}

.legend .near {
  background: #1a73ff;
}

.legend .far {
  background: #ff6b14;
}

.shots {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(112px, 1fr));
  gap: 4px;
  max-height: 340px;
  margin: 0;
  padding: 0;
  overflow-y: auto;
  list-style: none;
  scrollbar-width: thin;
}

.shots button {
  display: block;
  width: 100%;
  background: var(--well);
  text-align: left;
}

.shots :is(img, i) {
  display: grid;
  place-items: center;
  width: 100%;
  aspect-ratio: 16 / 9;
  color: var(--faint);
  object-fit: cover;
}

.shots span {
  display: block;
  padding: 2px 6px 3px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.shots button:hover {
  background: var(--raised);
}

.shots button[aria-pressed='true'] {
  background: var(--picked);
  color: #fff;
}

.scenes {
  display: grid;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.scenes li {
  background: var(--well);
}

.head {
  display: flex;
  align-items: center;
  padding-right: 6px;
}

.head .check {
  flex: none;
}

.off .line {
  opacity: 0.5;
}

.line {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 25px;
  padding: 0 8px;
  text-align: left;
}

.line:hover {
  background: var(--raised);
}

.open .head {
  background: var(--picked);
  color: #fff;
}

.line b {
  color: var(--faint);
  font-weight: 640;
}

.line span {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.line small {
  color: var(--faint);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.open .line :is(b, small) {
  color: #c9d6b2;
}

.scenes .fields {
  padding: 6px;
  background: var(--raised);
}

.keys {
  display: flex;
  gap: 3px;
  overflow-x: auto;
  scrollbar-width: thin;
}

.keys button {
  display: grid;
  flex: none;
  place-items: center;
  width: 56px;
  height: 36px;
  background: var(--well);
  color: var(--muted);
}

.keys :is(img, i) {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.keys i {
  display: grid;
  place-items: center;
  font-style: normal;
}

.keys button[aria-pressed='true'] {
  outline: 2px solid var(--ember);
  outline-offset: -2px;
}

/* The outline would be below the picture. */
.keys button[aria-pressed='true'] img {
  position: relative;
  z-index: -1;
}

.keys button {
  isolation: isolate;
}

.keys .add {
  width: 30px;
}

.keys .add:hover {
  color: var(--text);
}

.logo {
  display: flex;
  align-items: center;
  gap: 5px;
}

.logo img {
  max-width: 60px;
  max-height: 34px;
  object-fit: contain;
}

.color {
  padding: 2px;
  cursor: pointer;
}
</style>
