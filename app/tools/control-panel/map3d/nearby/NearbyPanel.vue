<script setup lang="ts">
import { ChevronRight, Crosshair, Search } from '@lucide/vue'
import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef, useTemplateRef, watch } from 'vue'
import type { LiveVector } from '../../../server/live'
import { letGo } from '../demos/let-go'
import { pageColorOf } from '../live/kinds'
import type { LiveFeed } from '../live/live-feed'
import { entityId, type Finder, isEntity, numberOf, type Piece, type ThingId } from './finder'
import PickedCard from './PickedCard.vue'
import { nameOf, nameOfPath, type Row, rowsOf } from './rows'

/**
 * What is around the camera, by kind and from near to far: what the server has, with what is attached to something below that, and apart
 * from it what the map itself has. One that is picked gets a frame on the map.
 */
const props = defineProps<{
  feed: LiveFeed
  /** Null while there is no map. */
  finder: () => Finder | null
  /** Where the camera looks at, in the game's space. */
  middle: () => LiveVector | null
  /** Whether entities show at all, and why not. */
  isShown: boolean
  note: string
  canTurnOn: boolean
  isLive: boolean
}>()
const emit = defineEmits<{ go: [id: ThingId]; turnOn: [] }>()
const picked = defineModel<{ id: ThingId; name: string; color: string } | null>('picked', { required: true })

/** The list is made anew this often (ms). */
const EVERY = 600
/** So far around the camera models of the map are listed (m). */
const MAP_RADIUS = 120
const HEIGHT = 21
const SPARE = 8

const query = ref('')
/** What somebody opened or closed. */
const opened = reactive(new Map<string, boolean>())
const turn = ref(0)
const shown = shallowRef<{ rows: Row[]; count: number }>({ rows: [], count: 0 })
const pieces = shallowRef<Piece[]>([])
/** Under the pointer nothing changes its place. */
const isHeld = ref(false)
const distances = new Map<ThingId, number>()

function farOf(id: ThingId, { x, y, z }: LiveVector) {
  let far = distances.get(id)
  const eye = far === undefined && props.finder()?.eye
  if (eye) distances.set(id, (far = Math.hypot(x - eye.x, y - eye.y, z - eye.z)))
  return far ?? 0
}

function list() {
  const words = query.value.toLowerCase().split(/\s+/).filter(Boolean)
  shown.value = rowsOf({ entities: props.isShown ? props.feed.entities : new Map(), pieces: pieces.value, farOf, isOpen: (id, byDefault) => opened.get(id) ?? byDefault, words })
}

function refresh() {
  if (document.hidden) return
  if (!isHeld.value) distances.clear()
  const middle = props.middle()
  pieces.value = (middle && props.finder()?.pieces(middle, MAP_RADIUS)) || []
  list()
  turn.value++
  // It's gone, and so is its frame.
  if (!picked.value) return
  const number = numberOf(picked.value.id)
  if (isEntity(picked.value.id) ? !props.feed.entities.has(number) : !props.finder()?.piece(number)) picked.value = null
}
const timer = setInterval(refresh, EVERY)
onMounted(refresh)
onBeforeUnmount(() => clearInterval(timer))
watch(query, () => {
  list()
  if (box.value) box.value.scrollTop = 0
})
watch(() => props.isShown, refresh)

function flip({ id, isOpen }: Row) {
  opened.set(id, !isOpen)
  list()
}

function pick(id: ThingId, path = '') {
  const entity = isEntity(id) ? props.feed.entities.get(numberOf(id)) : null
  if (entity === undefined) return
  picked.value = { id, name: entity ? nameOf(entity) : nameOfPath(path), color: entity ? pageColorOf(entity.look.kind) : '#c9b98f' }
}

function go(row: Row) {
  pick(row.thing!, row.title)
  emit('go', row.thing!)
}

const about = computed(() => {
  void turn.value
  const { value } = picked
  if (!value) return null
  const entity = isEntity(value.id) ? props.feed.entities.get(numberOf(value.id)) : null
  const piece = entity === null ? props.finder()?.piece(numberOf(value.id)) : null
  const position = entity?.place.position ?? piece?.position
  const eye = props.finder()?.eye
  if (!position || !eye) return null
  return { entity: entity ?? null, path: entity?.look.path ?? piece!.path, position, far: Math.hypot(position.x - eye.x, position.y - eye.y, position.z - eye.z) }
})

// Only the lines in sight are there.
const box = useTemplateRef('box')
const scroll = ref(0)
const tall = ref(600)
const observer = new ResizeObserver(([{ contentRect }]) => (tall.value = contentRect.height))
onMounted(() => observer.observe(box.value!))
onBeforeUnmount(() => observer.disconnect())
const first = computed(() => Math.max(0, Math.min(shown.value.rows.length, Math.floor(scroll.value / HEIGHT)) - SPARE))
const visible = computed(() => shown.value.rows.slice(first.value, first.value + Math.ceil(tall.value / HEIGHT) + SPARE * 2))
const nothing = computed(() => {
  if (shown.value.rows.length) return ''
  if (query.value.trim()) return 'Nothing around the camera is called that.'
  return props.isShown ? 'Nothing here yet. Fly closer to the ground.' : ''
})
</script>

<template>
  <div class="nearby" @click="letGo">
    <div class="search"><Search :size="13" /><input v-model="query" class="field" type="search" placeholder="Search around the camera" aria-label="Search around the camera" /></div>
    <div v-if="!isShown" class="off">
      <p>{{ note || 'Players, vehicles and everything else on the server show with Live turned on.' }}</p>
      <button v-if="canTurnOn" type="button" class="button" @click="emit('turnOn')">Turn on Live</button>
    </div>
    <div ref="box" class="rows" @scroll.passive="scroll = box!.scrollTop" @pointerenter="isHeld = true" @pointerleave="isHeld = false">
      <div :style="{ height: `${shown.rows.length * HEIGHT}px` }"><div :style="{ transform: `translateY(${first * HEIGHT}px)` }">
        <div v-for="x in visible" :key="x.id" class="line" :class="{ head: x.section, picked: x.thing && x.thing === picked?.id }" :style="{ paddingLeft: `${x.depth * 13}px`, '--kind': x.kind === 'map' ? undefined : pageColorOf(x.kind) }">
          <button v-if="x.isOpen !== null" type="button" class="arrow" :aria-expanded="x.isOpen" :aria-label="`${x.isOpen ? 'Close' : 'Open'} ${x.name}`" @click="flip(x)"><ChevronRight :size="12" /></button>
          <span v-else class="arrow" />
          <button type="button" class="name" :title="x.title" :tabindex="x.thing ? 0 : -1" @click="x.thing ? pick(x.thing, x.title) : flip(x)" @dblclick="x.thing && go(x)"><component :is="x.section.icon" v-if="x.section" :size="13" /><i v-else-if="x.depth === 1" /><span>{{ x.name }}</span><small v-if="x.count !== null">{{ x.count.toLocaleString('en') }}</small><em>{{ x.note }}</em></button>
          <button v-if="x.thing" type="button" class="go" :aria-label="`Go to ${x.name}`" title="Go there" @click="go(x)"><Crosshair :size="12" /></button>
        </div>
      </div></div>
      <p v-if="nothing" class="nothing">{{ nothing }}</p>
    </div>
    <PickedCard v-if="about" v-bind="about" :entities="feed.entities" :turn="turn" :is-live="isLive" @go="emit('go', picked!.id)" @close="picked = null" @pick="(id) => pick(id)"><slot v-if="about.entity" /></PickedCard>
    <footer v-else><span>{{ shown.count.toLocaleString('en') }} entities around here</span></footer>
  </div>
</template>

<style scoped>
.nearby {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.search {
  position: relative;
  flex: none;
  padding: 0 6px 6px;
}

.search svg {
  position: absolute;
  top: 6px;
  left: 14px;
  color: var(--faint);
}

.search input.field.field.field.field {
  height: 26px;
  min-height: 26px;
  padding-left: 28px;
}

.off {
  display: grid;
  flex: none;
  gap: 7px;
  justify-items: start;
  padding: 2px 11px 9px;
  color: var(--muted);
  font-size: 12.5px;
  line-height: 1.4;
}

.rows {
  flex: 1 0 105px;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: var(--line-strong) transparent;
}

.line {
  position: relative;
  display: flex;
  align-items: center;
  height: 21px;
}

.line:hover {
  background: var(--raised);
}

.line.picked {
  background: var(--picked);
}

.arrow {
  display: grid;
  flex: none;
  place-items: center;
  width: 23px;
  height: 21px;
  color: var(--faint);
}

.arrow svg {
  transition: transform 0.1s;
}

.arrow[aria-expanded='true'] svg {
  transform: rotate(90deg);
}

.name {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 6px;
  min-width: 0;
  height: 21px;
  padding-right: 11px;
  text-align: left;
  white-space: nowrap;
}

.name > svg {
  flex: none;
  color: var(--kind, var(--folder));
}

/* The color it has as a frame. */
i {
  flex: none;
  width: 3px;
  height: 9px;
  background: var(--kind, var(--folder));
}

.name span {
  flex: 0 1 auto;
  overflow: hidden;
  color: var(--listed);
  text-overflow: ellipsis;
}

.head span {
  color: var(--text);
  font-weight: 640;
}

.picked span {
  color: #fff;
}

small,
em {
  color: var(--faint);
  font-size: 12px;
  font-style: normal;
  font-variant-numeric: tabular-nums;
}

em {
  flex: none;
  overflow: hidden;
  max-width: 65%;
  margin-left: auto;
  text-align: right;
  text-overflow: ellipsis;
}

.picked :is(small, em) {
  color: #c9d6b2;
}

/* Over the end of the line. */
.go {
  position: absolute;
  right: 0;
  display: grid;
  place-items: center;
  width: 32px;
  height: 21px;
  background: var(--raised);
  color: var(--muted);
  opacity: 0;
}

.picked .go {
  background: var(--picked);
}

.go:hover {
  color: var(--text);
}

.line:hover .go,
.go:focus-visible {
  opacity: 1;
}

.line:hover em {
  padding-right: 22px;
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
  height: 26px;
  padding: 0 11px;
  border-top: 1px solid var(--line);
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
</style>
