<script setup lang="ts">
import { Grid2x2, LocateFixed, Map as MapIcon, Maximize2, Route, Ship, SquareDashed, StickyNote, TrainFront, Trees, X } from '@lucide/vue'
import { computed, onBeforeUnmount, onMounted, reactive, ref, useTemplateRef, watch } from 'vue'
import { DEEP_SEA, type DeepSeaKind, isInDeepSea } from '../../control-panel/map3d/world/deep-sea-bounds'
import { DEEP_SEA_SHAPES } from '../../control-panel/map3d/world/deep-sea-shapes'
import { gridOf, gridSquare } from '../../control-panel/map3d/world/places'
import { nearestUnderground } from '../../control-panel/map3d/world/underground'
import { namedPlaces, placesOf } from '../../control-panel/map-labels'
import { useMapView } from '../../control-panel/use-map-view'
import type { Vec3 } from '../format/world-file'
import type { RouteKind } from '../model/routes'
import { OPEN_SEA } from '../terrain/map-picture'
import type { MapFromAbove } from './map-from-above'

interface Whereabouts {
  x: number
  y: number
  z: number
  heading: number
}

/** The whole map from above, like the one players open with M, with what is below it and the deep sea next to it. */
const props = defineProps<{ map: MapFromAbove; whereabouts: () => Whereabouts | null }>()
const emit = defineEmits<{ close: []; /** With a way to look, it is inside a tunnel or lab. */ go: [at: Vec3, ahead?: Vec3] }>()

const root = useTemplateRef('root')
const canvas = useTemplateRef('canvas')
const { size, view, zoom, focus, reset, handlers } = useMapView(root, { maxZoom: 24, onTap: go })

const KEY = 'map-editor-world-map'
const SHOWN = { squares: true, names: true, paths: true, selected: true, notes: true }
function load() {
  try {
    return { ...SHOWN, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } as typeof SHOWN
  } catch {
    return { ...SHOWN }
  }
}
const shown = reactive(load())
watch(shown, () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(shown))
  } catch {
    // Then it is only for now.
  }
})
const TOGGLES = [
  { id: 'squares', name: 'Map squares', icon: Grid2x2 },
  { id: 'names', name: 'Names of places', icon: MapIcon },
  { id: 'paths', name: 'Roads and rails', icon: Route },
  { id: 'selected', name: 'What is selected', icon: SquareDashed },
  { id: 'notes', name: 'Notes', icon: StickyNote },
] as const
const toggles = computed(() => TOGGLES.filter((x) => ((x.id !== 'selected' && x.id !== 'notes') || props.map[x.id]) && (x.id !== 'paths' || layer.value === 'surface') && (x.id === 'names' || layer.value !== 'deepSea')))

// ---------- Layers ----------

type LayerId = 'surface' | 'underground' | 'deepSea'
const layer = ref<LayerId>('surface')
const layers = computed(() => {
  const { underground, deepSea } = props.map
  return [
    { id: 'surface' as const, name: 'Surface', icon: Trees, about: 'The land and what is on it', isOff: false },
    { id: 'underground' as const, name: 'Underground', icon: TrainFront, about: underground.value.why ?? 'Train tunnels and underwater labs', isOff: !underground.value.shows },
    ...(deepSea ? [{ id: 'deepSea' as const, name: 'Deep sea', icon: Ship, about: deepSea.value.why ?? 'Islands, floating cities and ghost ships', isOff: !deepSea.value.shows }] : []),
  ]
})
const below = computed(() => (layer.value === 'underground' ? props.map.underground.value.shows : null))
const deep = computed(() => (layer.value === 'deepSea' ? props.map.deepSea?.value.shows ?? null : null))

/** Someone in the sea below this could be in a tunnel or lab (m). */
const LOW = -8
/** A tunnel or room is this wide at most, from its middle or its walls (m). */
const INSIDE = 14

function layerOf({ x, y, z }: Whereabouts): LayerId {
  if (props.map.deepSea?.value.shows && isInDeepSea(x, z)) return 'deepSea'
  const { shows } = props.map.underground.value
  return shows && y < LOW && (nearestUnderground(shows, x, z)?.distance ?? Infinity) < INSIDE ? 'underground' : 'surface'
}

function show(id: LayerId) {
  hasPicked = true
  if (id === layer.value) return
  layer.value = id
  pointed.value = ''
  reset()
}
/** Until someone picks a layer it is the one they are in, which can take a moment to load. */
let hasPicked = false
watch(
  () => layers.value.map((x) => x.isOff).join(),
  () => {
    const me = props.whereabouts()
    if (!hasPicked && me) layer.value = layerOf(me)
    // The deep sea closed meanwhile.
    if (layers.value.find((x) => x.id === layer.value)?.isOff !== false) layer.value = 'surface'
  },
  { immediate: true }
)

// ---------- Between the world and the screen ----------

/** What the square shows: its middle and how wide it is, in metres. */
const area = computed(() => (layer.value === 'deepSea' ? DEEP_SEA : { x: 0, z: 0, size: props.map.size }))
/** From 0 to 1, from the top left corner. */
const partX = (x: number) => (x - area.value.x) / area.value.size + 0.5
const partY = (z: number) => 0.5 - (z - area.value.z) / area.value.size
const toX = (x: number) => view.x + partX(x) * size.value * view.zoom
const toY = (z: number) => view.y + partY(z) * size.value * view.zoom

function worldAt(event: PointerEvent): Vec3 | null {
  const { left, top } = root.value!.getBoundingClientRect()
  const side = size.value * view.zoom
  const [x, z] = [(event.clientX - left - view.x) / side - 0.5, 0.5 - (event.clientY - top - view.y) / side]
  if (Math.abs(x) > 0.5 || Math.abs(z) > 0.5) return null
  const { size: wide } = area.value
  const [atX, atZ] = [area.value.x + x * wide, area.value.z + z * wide]
  return [atX, layer.value === 'deepSea' ? 0 : props.map.heightAt(atX, atZ), atZ]
}

/** Clicks this close to a tunnel still mean it: metres, or pixels from far away. */
const NEAR = 25
const NEAR_PIXELS = 12
function belowAt([x, , z]: Vec3) {
  const spot = below.value && nearestUnderground(below.value, x, z)
  return spot && spot.distance < Math.max(NEAR, (NEAR_PIXELS * area.value.size) / (size.value * view.zoom)) ? spot : null
}

/** What is at a place of the deep sea. The smallest ones reach a little further than they are wide. */
const REACH: Record<DeepSeaKind, number> = { island: 180, city: 110, ship: 60, entrance: 0, exit: 90 }
const isRadiated = ([x, , z]: Vec3) => Math.max(Math.abs(x - DEEP_SEA.x), Math.abs(z - DEEP_SEA.z)) > DEEP_SEA.size / 2 - DEEP_SEA.border
const deepAt = ([x, , z]: Vec3) => deep.value?.find((place) => Math.hypot(place.position[0] - x, place.position[2] - z) < REACH[place.kind])

function go(event: PointerEvent) {
  const at = worldAt(event)
  if (!at) return
  if (layer.value !== 'underground') return emit('go', at)
  const spot = belowAt(at)
  if (spot) emit('go', spot.position, spot.ahead)
}

const pointed = ref('')
function point(event: PointerEvent) {
  const at = event.pointerType === 'touch' ? null : worldAt(event)
  if (!at) pointed.value = ''
  else if (layer.value === 'deepSea') pointed.value = [deepAt(at)?.label ?? (isRadiated(at) ? 'Radiation' : ''), `${Math.round(at[0])}, ${Math.round(at[2])}`].filter(Boolean).join(' at ')
  else if (layer.value === 'underground') pointed.value = [belowAt(at)?.what, gridSquare(at, props.map.size)].filter(Boolean).join(', ')
  else pointed.value = `${gridSquare(at, props.map.size)}, ${Math.round(at[1])} m high`
}

function findMe() {
  const me = props.whereabouts()
  if (!me) return
  show(layerOf(me))
  focus(partX(me.x), partY(me.z), Math.max(4, view.zoom))
}

// ---------- Drawing ----------

const SHADE = 'rgb(10 12 10 / 0.2)'
/** Metres wide, but never thinner on the screen than the pixels. */
const LINES: Partial<Record<RouteKind, { color: string; least: number }>> = {
  trail: { color: '#7d6447', least: 0.9 },
  rail: { color: '#2b2925', least: 1 },
  road: { color: '#45433f', least: 1.6 },
  ring: { color: '#3d3c39', least: 2.4 },
}

const places = computed(() => {
  const shows = below.value?.places ?? deep.value ?? props.map.places.value
  return placesOf(shows.map(({ label, position }) => ({ label, x: partX(position[0]), y: 1 - partY(position[2]) })), font.value)
})
const font = ref('sans-serif')
const named = computed(() => namedPlaces(places.value, size.value * view.zoom))

/** The lines at a size of one, once for every kind. */
const paths = computed(() => {
  const { size: wide } = props.map
  const lines = new Map<RouteKind, { line: Path2D; width: number }>()
  for (const path of props.map.paths.value) {
    const { kind } = path
    if (!LINES[kind] || path.nodes.length < 2) continue
    let known = lines.get(kind)
    if (!known) lines.set(kind, (known = { line: new Path2D(), width: path.width / wide }))
    path.nodes.forEach((at, i) => known.line[i ? 'lineTo' : 'moveTo'](at[0] / wide + 0.5, 0.5 - at[2] / wide))
  }
  return (Object.keys(LINES) as RouteKind[]).flatMap((kind) => (lines.has(kind) ? [{ ...LINES[kind]!, ...lines.get(kind)! }] : []))
})

function drawSquares(context: CanvasRenderingContext2D, width: number, height: number) {
  const { size: wide } = props.map
  const { across, square } = gridOf(wide)
  const step = (square / wide) * size.value * view.zoom
  if (across < 1 || step < 8) return
  const side = step * across
  context.strokeStyle = 'rgb(0 0 0 / 0.16)'
  context.lineWidth = 1
  context.beginPath()
  for (let i = 0; i <= across; i++) {
    const [x, y] = [Math.round(view.x + i * step) + 0.5, Math.round(view.y + i * step) + 0.5]
    context.moveTo(x, view.y)
    context.lineTo(x, view.y + side)
    context.moveTo(view.x, y)
    context.lineTo(view.x + side, y)
  }
  context.stroke()
  if (step < 26) return
  context.font = `600 ${Math.min(14, 7 + step / 14)}px ${font.value}`
  context.textAlign = 'left'
  context.textBaseline = 'top'
  context.fillStyle = `rgb(0 0 0 / ${step < 44 ? 0.34 : 0.5})`
  for (let column = 0; column < across; column++) {
    const x = view.x + column * step
    if (x < -step || x > width) continue
    for (let row = 0; row < across; row++) {
      const y = view.y + row * step
      if (y > -step && y < height) context.fillText(gridSquare([(column + 0.5) * square - wide / 2, 0, wide / 2 - (row + 0.5) * square], wide), x + 3, y + 3)
    }
  }
}

/** Below the surface and at sea the names don't cover what they are of (pixels). */
function nameBelow(place: number, side: number) {
  if (layer.value === 'surface') return 0
  const kind = deep.value?.[place]?.kind
  return 13 + (kind === 'exit' || !kind ? 0 : (REACH[kind] * 0.6 * side) / area.value.size)
}

function drawNames(context: CanvasRenderingContext2D, side: number) {
  context.font = `italic 700 13px ${font.value}`
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.lineJoin = 'round'
  context.lineWidth = 3
  const isDark = layer.value !== 'surface'
  for (const place of places.value) {
    const [x, y] = [view.x + place.x * side, view.y + (1 - place.y) * side + nameBelow(place.id, side)]
    if (named.value.has(place.id)) {
      context.strokeStyle = isDark ? 'rgb(12 13 11 / 0.8)' : 'rgb(232 226 210 / 0.55)'
      context.strokeText(place.name.toUpperCase(), x, y)
      context.fillStyle = isDark ? '#ece7d8' : '#14130f'
      context.fillText(place.name.toUpperCase(), x, y)
    } else if (!isDark) {
      context.fillStyle = place.color ?? '#14130f'
      context.fillRect(x - 2, y - 2, 4, 4)
    }
  }
}

/** More than this only make a blot. */
const MOST_DOTS = 5000
function drawSelected(context: CanvasRenderingContext2D) {
  context.fillStyle = '#c4ff5e'
  context.strokeStyle = '#14130f'
  context.lineWidth = 1
  for (const position of props.map.selected?.value.slice(0, MOST_DOTS) ?? []) {
    const [x, y] = [Math.round(toX(position[0])), Math.round(toY(position[2]))]
    context.fillRect(x - 3, y - 3, 6, 6)
    context.strokeRect(x - 3.5, y - 3.5, 7, 7)
  }
}

/** Metres wide, but never thinner on the screen than the pixels. */
const PASSAGES = { tunnel: { color: '#d9c48f', width: 16, least: 2.5 }, corridor: { color: '#a8a290', width: 5, least: 1.2 } }

function drawUnderground(context: CanvasRenderingContext2D, { passages, rooms, stations, exits }: NonNullable<typeof below.value>, side: number) {
  context.fillStyle = 'rgb(10 11 9 / 0.68)'
  context.fillRect(0, 0, canvas.value!.width, canvas.value!.height)
  const scale = side / area.value.size
  context.lineCap = context.lineJoin = 'round'
  for (const kind of ['corridor', 'tunnel'] as const) {
    const { color, width, least } = PASSAGES[kind]
    context.beginPath()
    for (const { points } of passages.filter((x) => x.kind === kind)) points.forEach(([x, , z], i) => context[i ? 'lineTo' : 'moveTo'](toX(x), toY(z)))
    context.strokeStyle = color
    context.lineWidth = Math.max(least, width * scale)
    context.stroke()
  }
  context.fillStyle = '#e07b39'
  for (const { position, isAcross } of stations) {
    const [long, short] = [Math.max(9, 120 * scale), Math.max(6, 34 * scale)]
    const [wide, high] = isAcross ? [long, short] : [short, long]
    context.fillRect(toX(position[0]) - wide / 2, toY(position[2]) - high / 2, wide, high)
  }
  context.fillStyle = '#5fb0c4'
  for (const { position, yaw, width, length } of rooms) {
    context.save()
    context.translate(toX(position[0]), toY(position[2]))
    context.rotate((yaw * Math.PI) / 180)
    const [wide, high] = [Math.max(2, width * scale), Math.max(2, length * scale)]
    context.fillRect(-wide / 2, -high / 2, wide, high)
    context.restore()
  }
  context.strokeStyle = '#14130f'
  context.lineWidth = 1
  context.fillStyle = '#c4ff5e'
  for (const [x, , z] of exits) {
    const [left, top] = [Math.round(toX(x)) - 2.5, Math.round(toY(z)) - 2.5]
    context.fillRect(left, top, 5, 5)
    context.strokeRect(left, top, 5, 5)
  }
}

const outlines = new Map<string, Path2D>()
const DEEP_COLORS: Record<DeepSeaKind, string> = { island: '#b5a983', city: '#8a7f70', ship: '#5d4a3b', entrance: '', exit: '' }

function drawDeepSea(context: CanvasRenderingContext2D, list: NonNullable<typeof deep.value>, side: number) {
  const scale = side / area.value.size
  const border = DEEP_SEA.border * scale
  // Radiation all around, as wide as in the game.
  context.fillStyle = 'rgb(214 190 60 / 0.13)'
  context.beginPath()
  context.rect(view.x, view.y, side, side)
  context.rect(view.x + border, view.y + border, side - border * 2, side - border * 2)
  context.fill('evenodd')
  for (const { kind, prefab, position, yaw } of list) {
    const name = prefab.slice(prefab.lastIndexOf('/') + 1).replace(/\.prefab$/i, '').toLowerCase()
    if (kind === 'exit' || kind === 'entrance') continue
    let outline = outlines.get(name)
    if (!outline) {
      outline = new Path2D(DEEP_SEA_SHAPES[name])
      // One that is new in the game.
      if (!DEEP_SEA_SHAPES[name]) outline.arc(0, 0, REACH[kind] * 0.6, 0, Math.PI * 2)
      outlines.set(name, outline)
    }
    context.save()
    context.translate(toX(position[0]), toY(position[2]))
    context.scale(scale, scale)
    context.rotate((yaw * Math.PI) / 180)
    context.fillStyle = DEEP_COLORS[kind]
    context.fill(outline)
    context.strokeStyle = '#14130f'
    context.lineWidth = 1 / scale
    context.stroke(outline)
    context.restore()
  }
}

function drawNotes(context: CanvasRenderingContext2D) {
  context.font = `600 12px ${font.value}`
  context.textAlign = 'left'
  context.textBaseline = 'middle'
  for (const { name, color, position } of props.map.notes?.value ?? []) {
    const [x, y] = [Math.round(toX(position[0])), Math.round(toY(position[2]))]
    const width = Math.ceil(context.measureText(name).width) + 12
    context.fillStyle = 'rgb(20 21 17 / 0.88)'
    context.fillRect(x, y - 26, width, 17)
    context.fillStyle = color
    context.fillRect(x - 1, y - 26, 3, 26)
    context.fillStyle = '#fff'
    context.fillText(name, x + 7, y - 17)
  }
}

function drawMe(context: CanvasRenderingContext2D, { x, z, heading }: Whereabouts) {
  context.save()
  context.translate(toX(x), toY(z))
  context.rotate(heading)
  context.beginPath()
  context.moveTo(0, -11)
  context.lineTo(8, 8)
  context.lineTo(0, 4)
  context.lineTo(-8, 8)
  context.closePath()
  context.fillStyle = '#c4ff5e'
  context.fill()
  context.lineWidth = 1.5
  context.strokeStyle = '#14130f'
  context.stroke()
  context.restore()
}

function draw(me: Whereabouts | null) {
  const context = canvas.value?.getContext('2d')
  if (!context || !root.value) return
  const { clientWidth: width, clientHeight: height } = root.value
  const ratio = Math.min(devicePixelRatio, 2)
  const [wide, high] = [Math.round(width * ratio), Math.round(height * ratio)]
  if (canvas.value!.width !== wide || canvas.value!.height !== high) Object.assign(canvas.value!, { width: wide, height: high })
  context.setTransform(ratio, 0, 0, ratio, 0, 0)
  context.fillStyle = OPEN_SEA
  context.fillRect(0, 0, width, height)
  context.fillStyle = SHADE
  context.fillRect(0, 0, width, height)
  const side = size.value * view.zoom
  context.imageSmoothingQuality = 'high'
  if (deep.value) drawDeepSea(context, deep.value, side)
  else {
    context.drawImage(props.map.picture.canvas, view.x, view.y, side, side)
    // As dark as the game has it, so what lies on it stands out from snow too.
    context.fillStyle = SHADE
    context.fillRect(view.x, view.y, side, side)
    if (below.value) drawUnderground(context, below.value, side)
  }
  if (shown.paths && layer.value === 'surface') {
    context.save()
    context.translate(view.x, view.y)
    context.scale(side, side)
    context.lineJoin = context.lineCap = 'round'
    for (const { line, color, width: own, least } of paths.value) {
      context.strokeStyle = color
      context.lineWidth = Math.max(own, least / side)
      context.stroke(line)
    }
    context.restore()
  }
  if (shown.squares && !deep.value) drawSquares(context, width, height)
  if (shown.names) drawNames(context, side)
  if (shown.selected && !deep.value) drawSelected(context)
  if (shown.notes && !deep.value) drawNotes(context)
  if (me && (layerOf(me) === 'deepSea') === !!deep.value) drawMe(context, me)
}

let isDirty = true
let last = ''
let frame = 0
/** Only when something is another than in the frame before. */
function tick() {
  frame = requestAnimationFrame(tick)
  const me = props.whereabouts()
  const now = me ? `${me.x.toFixed(1)} ${me.z.toFixed(1)} ${me.heading.toFixed(2)}` : ''
  if (!isDirty && now === last) return
  isDirty = false
  last = now
  draw(me)
}

watch([view, size, shown, places, paths, below, deep, () => props.map.selected?.value, () => props.map.notes?.value, font], () => (isDirty = true))
onMounted(() => {
  font.value = getComputedStyle(root.value!).fontFamily
  root.value!.focus()
  void props.map.picture.update(props.map.isSea, () => (isDirty = true))
  tick()
})
onBeforeUnmount(() => cancelAnimationFrame(frame))

/** Keys go through the page, which has them first. */
defineExpose({ press: (event: KeyboardEvent) => handlers.keydown(event) })
</script>

<template>
  <section ref="root" class="world-map" tabindex="-1" aria-label="The whole map. Click a place to go there" v-on="handlers" @pointermove="point" @pointerleave="pointed = ''" @contextmenu.prevent>
    <canvas ref="canvas" />
    <div class="layers" role="group" aria-label="What the map shows">
      <button v-for="x in layers" :key="x.id" type="button" :title="x.about" :aria-pressed="layer === x.id" :disabled="x.isOff" @click="show(x.id)"><component :is="x.icon" :size="16" />{{ x.name }}</button>
    </div>
    <div class="rail">
      <button type="button" title="Close (M)" aria-label="Close" @click="emit('close')"><X :size="20" /></button>
      <button v-for="x in toggles" :key="x.id" type="button" :title="x.name" :aria-label="x.name" :aria-pressed="shown[x.id]" @click="shown[x.id] = !shown[x.id]"><component :is="x.icon" :size="20" /></button>
      <button type="button" class="me" title="Where you are" aria-label="Where you are" @click="findMe"><LocateFixed :size="20" /></button>
      <button type="button" title="The whole map" aria-label="The whole map" @click="reset"><Maximize2 :size="20" /></button>
    </div>
    <p>{{ pointed || map.name }} <span>{{ layer === 'underground' ? 'Click a tunnel or lab to go into it' : 'Click to go there' }}. Wheel to zoom, drag to move</span></p>
  </section>
</template>

<style scoped>
.world-map {
  position: absolute;
  z-index: 88;
  inset: 0;
  overflow: hidden;
  background: #0b3a49;
  outline: none;
  cursor: crosshair;
  touch-action: none;
  user-select: none;
}

.layers {
  position: absolute;
  top: 12px;
  left: 50%;
  display: flex;
  gap: 4px;
  padding: 5px;
  background: rgb(14 15 12 / 0.92);
  cursor: default;
  transform: translateX(-50%);
}

.layers button {
  display: flex;
  gap: 7px;
  align-items: center;
  height: 30px;
  padding: 0 12px;
  background: #4b4b45;
  color: #d3d2c8;
  white-space: nowrap;
}

.layers button:not(:disabled):hover {
  background: #5d5d56;
  color: #fff;
}

.layers button:disabled {
  opacity: 0.45;
}

.layers button:focus-visible {
  outline: 2px solid #fff;
  outline-offset: -2px;
}

.layers button[aria-pressed='true'] {
  background: #6d8c2f;
  color: #e4ff9c;
}

canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.rail {
  position: absolute;
  top: 50%;
  right: 14px;
  display: grid;
  gap: 4px;
  padding: 5px;
  background: rgb(14 15 12 / 0.92);
  cursor: default;
  transform: translateY(-50%);
}

.rail button {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  background: #4b4b45;
  color: #b9b8ae;
}

.rail button:hover {
  background: #5d5d56;
  color: #fff;
}

.rail button:focus-visible {
  outline: 2px solid #fff;
  outline-offset: -2px;
}

.rail button[aria-pressed='true'] {
  background: #6d8c2f;
  color: #d3f56f;
}

.rail .me {
  margin-top: 8px;
}

p {
  position: absolute;
  bottom: 0;
  left: 0;
  margin: 0;
  padding: 5px 11px;
  background: rgb(14 15 12 / 0.86);
  color: var(--text);
  font-variant-numeric: tabular-nums;
  pointer-events: none;
}

p span {
  margin-left: 10px;
  color: var(--faint);
}

@media (max-width: 719px) {
  p span {
    display: none;
  }
}
</style>
