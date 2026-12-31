<script setup lang="ts">
import { Clapperboard, Copy, Play, Plus, RefreshCw, RotateCcw, Trash2 } from '@lucide/vue'
import { computed, inject } from 'vue'
import { FOV, type Look, markOf, OUTRO_SECONDS, PICTURE_SIZES, ROLL, SECONDS, shapeOf, SHAPES, type ShowcaseData, sizeIn, sizeOf, STILL, type Still, stillNow, VIDEO_SIZES, type Watermark } from '../model/showcase'
import { showcaseKey } from '../model/showcase-host'
import RangeField from './RangeField.vue'
import ShowcaseLook from './ShowcaseLook.vue'
import ShowcaseMark from './ShowcaseMark.vue'
import { askQuality, QUALITIES } from './use-showcase'
import { type Item, useShots } from './use-shots'
import WeatherField from './WeatherField.vue'

/** What is saved with the shot or scene that is picked, then what goes for all of them, then the files. The strip below the map has the shots themselves. */
const emit = defineEmits<{ strip: [] }>()
const { showcase, view, studio, shelf } = inject(showcaseKey)!
const { data, logo, name, set, setQuality, scene, folders, current, picks, word, change, go, setLens, addKey, removeKey, setToView, rename, duplicate, remove, toFolder, play } = useShots()
void askQuality(showcase)
const quality = computed(() => QUALITIES.find((x) => x.id === showcase.quality)!)

const itemTab = () => (showcase.isVideo ? (current.value ? 'This scene' : 'New scene') : current.value ? 'This shot' : 'New shot')
const tabs = computed(() => [['item', itemTab()], ['all', 'For all'], ['file', 'File']] as const)
const textOf = (event: Event) => (event.target as HTMLInputElement).value
const isOn = (event: Event) => (event.target as HTMLInputElement).checked

// ---------- This one ----------

const only = computed<ReadonlySet<number>>(() => new Set(current.value ? [current.value.id] : []))

function goToKey(i: number) {
  showcase.key = i
  if (scene.value) go(scene.value)
}

/** Belongs to the shot or scene that is picked, like its time of day. */
function setStill(still: Still | null) {
  showcase.still = still
  change({ still: still ?? undefined }, 'still')
}
const pause = (isPaused: boolean) => setStill(isPaused ? stillNow(studio.value?.now ?? 0) : null)

/** Its own, that starts as the one for all, or that one again. */
function setOwn(part: 'look' | 'mark', isOwn: boolean) {
  const { value: own } = current
  if (!own || !!own[part] === isOwn) return
  if (part === 'look') change({ look: isOwn ? { ...data.value.look } : undefined })
  else change({ mark: isOwn ? { ...markOf(data.value, own, showcase.isVideo), onPictures: true, onVideo: true } : undefined })
}
const changeLook = (what: Partial<Look>, series: string) => change({ look: { ...current.value!.look!, ...what } }, `look-${series}`)
const changeMark = (what: Partial<Watermark>, series = '') => change({ mark: { ...current.value!.mark!, ...what } }, series)

/** All others lose theirs. */
function useForAll(part: 'look' | 'mark') {
  const without = <T extends Item>(x: T): T => ({ ...x, [part]: undefined })
  const { shots, scenes } = data.value
  set(part === 'look' ? 'Use this look for all' : 'Use this watermark for all', { [part]: current.value![part], shots: shots.map(without), scenes: scenes.map(without) })
}

// ---------- All of them ----------

const setLook = (what: Partial<Look>, series: string) => set('Change look', { look: { ...data.value.look, ...what } }, `look-${series}`)
const setMark = (what: Partial<Watermark>, series = '') => set('Change watermark', { mark: { ...data.value.mark, ...what } }, series)
const setOutro = (what: Partial<ShowcaseData['outro']>, series = '') => set('Change outro', { outro: { ...data.value.outro, ...what } }, series)
/** Says why some don't change along. */
const others = computed(() => {
  const part = showcase.shared === 'look' ? 'look' : 'mark'
  const own = [...data.value.shots, ...data.value.scenes].filter((x) => x[part])
  if (!own.length) return ''
  const names = own.slice(0, 3).map((x) => x.name).join(', ')
  return `Not for ${names}${own.length > 3 ? ` and ${own.length - 3} more` : ''}: ${own.length > 1 ? 'they have their' : 'it has its'} own.`
})

// ---------- Files ----------

const shape = computed(() => shapeOf(sizeOf(VIDEO_SIZES, data.value.video.size)))
const setSize = (size: string) => set('Change size', { video: { ...data.value.video, size } })
</script>

<template>
  <div class="panel-body showcase">
    <button v-if="!showcase.hasStrip" type="button" class="button main" @click="emit('strip')"><Clapperboard /> Show shots and scenes</button>
    <div class="segments" role="group" aria-label="What the settings are for">
      <button v-for="[id, label] in tabs" :key="id" type="button" :aria-pressed="showcase.tab === id" @click="showcase.tab = id">{{ label }}</button>
    </div>

    <template v-if="showcase.tab === 'item'">
      <div v-if="current && showcase.isAway" class="away" role="status">
        <p>The camera has moved away from {{ showcase.isVideo ? `keyframe ${showcase.key + 1}` : 'this shot' }}.</p>
        <div class="two">
          <button type="button" class="button primary" title="It becomes what the frame shows now" @click="setToView"><RefreshCw /> Set to this view</button>
          <button type="button" class="button" @click="go(current)"><RotateCcw /> Go back</button>
        </div>
      </div>

      <section v-if="current">
        <label class="named">Name <input class="field" type="text" maxlength="60" :value="current.name" @change="rename(current.id, textOf($event))" /></label>
        <label v-if="folders.length" class="named">Folder <select class="field" :value="current.folder ?? ''" @change="toFolder(only, textOf($event) ? Number(textOf($event)) : null)"><option value="">None</option><option v-for="x in folders" :key="x.id" :value="x.id">{{ x.name }}</option></select></label>
        <div class="two">
          <button type="button" class="button" @click="duplicate(only)"><Copy /> Duplicate</button>
          <button type="button" class="button danger" @click="remove(only)"><Trash2 /> Delete</button>
        </div>
        <p v-if="picks.size > 1" class="note">{{ picks.size }} are picked. What you change here is only for {{ current.name }}.</p>
      </section>
      <p v-else class="note first">{{ showcase.isVideo ? 'Pick a scene below to change it. What you set here goes into the next one you make.' : 'Pick a shot below to change it. What you set here goes into the next view you keep.' }}</p>

      <section v-if="scene && showcase.isVideo">
        <h3>Move</h3>
        <div class="keys" role="group" aria-label="Keyframes">
          <button v-for="(one, k) in scene.keys" :key="k" type="button" :aria-pressed="showcase.key === k" :title="`Go to keyframe ${k + 1}`" @click="goToKey(k)"><img v-if="one.thumb" :src="one.thumb" alt="" /><b>{{ k + 1 }}</b></button>
          <button type="button" class="add" title="Add this view as a keyframe, after the one that is picked" aria-label="Add this view as a keyframe" @click="addKey"><Plus :size="16" /></button>
        </div>
        <p v-if="scene.keys.length < 2" class="note">Move the camera to where it should go next, and add that view with +.</p>
        <div class="two">
          <button type="button" class="button" :disabled="!scene.keys.length" @click="play([scene])"><Play /> Play</button>
          <button type="button" class="button" :disabled="scene.keys.length < 2" title="Delete the keyframe that is picked" @click="removeKey"><Trash2 /> Delete keyframe</button>
        </div>
        <RangeField :model-value="scene.seconds" label="Length" :min="SECONDS.least" :max="SECONDS.most" v-bind="SECONDS.typed" :step="0.5" unit="s" @update:model-value="(value) => change({ seconds: value }, 'seconds')" />
        <label class="check"><input type="checkbox" :checked="scene.isEased" @change="change({ isEased: isOn($event) })" /> Start and stop softly</label>
      </section>

      <section>
        <h3>{{ scene && showcase.isVideo ? `Camera at keyframe ${showcase.key + 1}` : 'Camera' }}</h3>
        <RangeField :model-value="showcase.fov" label="Field of view" :min="FOV.least" :max="FOV.most" v-bind="FOV.typed" unit="°" @update:model-value="(value) => setLens({ fov: value })" />
        <RangeField :model-value="showcase.roll" label="Tilt" :min="ROLL.least" :max="ROLL.most" v-bind="ROLL.typed" unit="°" @update:model-value="(value) => setLens({ roll: value })" />
      </section>

      <section>
        <h3>Sky and motion</h3>
        <RangeField v-model="view.hour" label="Time of day" :min="0" :max="24" :step="0.25" is-clock />
        <WeatherField v-model="view.weather" />
        <label class="check" title="Trees, plants, water, rain, clouds, fire, smoke and windmills stand still"><input type="checkbox" :checked="!!showcase.still" :disabled="!studio" @change="pause(isOn($event))" /> Pause wind and motion</label>
        <RangeField v-if="showcase.still" :model-value="showcase.still.at" label="Moment" :min="0" :max="STILL.seconds" :step="STILL.step" unit="s" @update:model-value="(at) => setStill({ from: showcase.still!.from, at })" />
      </section>

      <template v-if="current">
        <section>
          <div class="named"><h3>Look</h3><div class="segments" role="group" aria-label="Which look"><button type="button" :aria-pressed="!current.look" title="The one under For all" @click="setOwn('look', false)">Same as all</button><button type="button" :aria-pressed="!!current.look" @click="setOwn('look', true)">Its own</button></div></div>
          <template v-if="current.look">
            <ShowcaseLook :look="current.look" :has-motion="showcase.isVideo" @change="changeLook" />
            <button type="button" class="button" title="All shots and scenes get this look, also those with their own" @click="useForAll('look')"><Copy /> Use for all</button>
          </template>
        </section>
        <section>
          <div class="named"><h3>Watermark</h3><div class="segments" role="group" aria-label="Which watermark"><button type="button" :aria-pressed="!current.mark" title="The one under For all" @click="setOwn('mark', false)">Same as all</button><button type="button" :aria-pressed="!!current.mark" @click="setOwn('mark', true)">Its own</button></div></div>
          <template v-if="current.mark">
            <ShowcaseMark :mark="current.mark" :is-for-all="false" @change="changeMark" />
            <button type="button" class="button" title="All shots and scenes get this watermark, also those with their own" @click="useForAll('mark')"><Copy /> Use for all</button>
          </template>
        </section>
      </template>
    </template>

    <template v-else-if="showcase.tab === 'all'">
      <section>
        <div class="segments" role="group" aria-label="What to change for all">
          <button v-for="[id, label] in ([['look', 'Look'], ['mark', 'Watermark'], ['outro', 'Outro']] as const)" :key="id" type="button" :aria-pressed="showcase.shared === id" @click="showcase.shared = id">{{ label }}</button>
        </div>
        <p class="note">{{ showcase.shared === 'outro' ? 'Comes at the end of the video.' : `For all shots and scenes. ${others}` }}</p>
      </section>
      <ShowcaseLook v-if="showcase.shared === 'look'" :look="data.look" has-motion @change="setLook" />
      <template v-else-if="showcase.shared === 'mark'">
        <ShowcaseMark :mark="data.mark" is-for-all @change="setMark" />
        <p v-if="!shelf.files" class="note">Your next map starts with the same one.</p>
      </template>
      <div v-else class="fields">
        <label class="check"><input type="checkbox" :checked="data.outro.isOn" @change="setOutro({ isOn: isOn($event) })" /> At the end of the video</label>
        <template v-if="data.outro.isOn">
          <label class="named">Title <input class="field" type="text" maxlength="200" :placeholder="name" :value="data.outro.title" @input="setOutro({ title: textOf($event) }, 'outro-title')" /></label>
          <label class="named">Below it <input class="field" type="text" maxlength="200" placeholder="Where to get it" :value="data.outro.line" @input="setOutro({ line: textOf($event) }, 'outro-line')" /></label>
          <label v-if="logo" class="check"><input type="checkbox" :checked="data.outro.hasLogo" @change="setOutro({ hasLogo: isOn($event) })" /> With the logo</label>
          <RangeField :model-value="data.outro.seconds" label="Length" :min="OUTRO_SECONDS.least" :max="OUTRO_SECONDS.most" v-bind="OUTRO_SECONDS.typed" :step="0.5" unit="s" @update:model-value="(value) => setOutro({ seconds: value }, 'outro-seconds')" />
          <div class="named"><span>Behind it</span><div class="segments" role="group" aria-label="Behind it"><button type="button" :aria-pressed="data.outro.isOverScene" title="The end of the last scene, darker" @click="setOutro({ isOverScene: true })">The map</button><button type="button" :aria-pressed="!data.outro.isOverScene" @click="setOutro({ isOverScene: false })">Color</button></div></div>
          <label class="named">Text color <input class="field color" type="color" :value="data.outro.color" @input="setOutro({ color: textOf($event) }, 'outro-color')" /></label>
          <label class="named">Background <input class="field color" type="color" :value="data.outro.background" @input="setOutro({ background: textOf($event) }, 'outro-background')" /></label>
        </template>
        <p v-if="!logo || !shelf.files" class="note">{{ logo ? '' : 'Pick a logo under Watermark to show it here.' }} {{ shelf.files ? '' : 'Your next map starts with the same one, but for the title.' }}</p>
      </div>
    </template>

    <template v-else>
      <section v-if="!showcase.isVideo">
        <p class="note">For every picture you make.</p>
        <label class="named">Size <select class="field" :value="data.pictures.size" @change="set('Change size', { pictures: { ...data.pictures, size: textOf($event) } })"><option v-for="x in PICTURE_SIZES" :key="x.id" :value="x.id">{{ x.name }}, {{ x.width }} × {{ x.height }}</option></select></label>
        <div class="named"><span>File</span><div class="segments" role="group" aria-label="File"><button v-for="x in (['png', 'jpg'] as const)" :key="x" type="button" :aria-pressed="data.pictures.type === x" @click="set('Change file type', { pictures: { ...data.pictures, type: x } })">{{ x.toUpperCase() }}</button></div></div>
      </section>
      <section v-else>
        <div class="named"><span>Shape</span><div class="segments" role="group" aria-label="Shape"><button v-for="x in SHAPES" :key="x.id" type="button" :title="x.about" :aria-pressed="shape === x.id" @click="shape !== x.id && setSize(sizeIn(x.id, data.video.size).id)">{{ x.name }}</button></div></div>
        <template v-if="shape === 'vertical'">
          <label class="check"><input v-model="showcase.hasGuide" type="checkbox" /> Show what apps cover</label>
          <p class="note">For TikTok, Shorts and Reels. They put names and buttons over the edges, so keep what matters inside the dashed line. The line isn’t in the video.</p>
        </template>
        <label class="named">Size <select class="field" :value="data.video.size" @change="setSize(textOf($event))"><option v-for="x in VIDEO_SIZES.filter((y) => shapeOf(y) === shape)" :key="x.id" :value="x.id">{{ x.name }}, {{ x.width }} × {{ x.height }}</option></select></label>
        <div class="named"><span>Frame rate</span><div class="segments" role="group" aria-label="Frames a second"><button v-for="x in [30, 60]" :key="x" type="button" :aria-pressed="data.video.fps === x" @click="set('Change frames a second', { video: { ...data.video, fps: x } })">{{ x }}</button></div></div>
        <div class="named"><span>Between scenes</span><div class="segments" role="group" aria-label="Between scenes"><button v-for="[id, label] in ([['cut', 'Cut'], ['fade', 'Fade']] as const)" :key="id" type="button" :aria-pressed="data.video.join === id" @click="set('Change what is between scenes', { video: { ...data.video, join: id } })">{{ label }}</button></div></div>
        <p class="note">The video has no sound.</p>
      </section>
      <section>
        <div class="named"><span>Quality</span><div class="segments" role="group" aria-label="Quality"><button v-for="x in QUALITIES" :key="x.id" type="button" :title="x.about" :aria-pressed="showcase.quality === x.id" @click="setQuality(x.id)">{{ x.name }}</button></div></div>
        <p class="note">{{ quality.about }}</p>
      </section>
      <slot name="file" />
    </template>
  </div>
</template>

<style scoped>
.map-editor .panel-body.panel-body .two + :is(.range, .named, .check) {
  margin-top: 5px;
}

/* A part of a shot that can be its own: its name is a heading, with the choice beside it. */
.map-editor .panel-body.panel-body .named > h3 {
  margin-bottom: 0;
}

.map-editor .panel-body.panel-body .note.first {
  margin-top: 6px;
}

.away {
  display: grid;
  gap: 5px;
  margin: 7px -11px 0;
  padding: 7px 11px 9px;
  background: var(--ember-tint);
}

.keys {
  display: flex;
  flex-wrap: wrap;
  gap: 3px;
}

.keys button {
  position: relative;
  display: grid;
  flex: none;
  isolation: isolate;
  place-items: center;
  width: 56px;
  height: 36px;
  background: var(--well);
  color: var(--muted);
}

.keys img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.keys b {
  position: absolute;
  bottom: 2px;
  left: 2px;
  padding: 0 4px;
  background: rgb(0 0 0 / 65%);
  color: #fff;
  font-size: 11px;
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

.keys .add {
  width: 30px;
}

.keys .add:hover {
  color: var(--text);
}

.color {
  padding: 2px;
  cursor: pointer;
}
</style>
