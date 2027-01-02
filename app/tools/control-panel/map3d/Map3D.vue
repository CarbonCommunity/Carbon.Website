<script setup lang="ts">
import { Box, Camera, Clapperboard, Eye, FolderOpen, Footprints, Keyboard, ListTree, Map as MapIcon, MapPin, Maximize, Minimize, PackagePlus, PanelsTopLeft, Pencil, RotateCw, Ship, Shirt, SlidersHorizontal, Video, X } from '@lucide/vue'
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { useKeptViews } from '../../map-editor/model/kept-views'
import CameraPanel from '../../map-editor/ui/CameraPanel.vue'
import DockWindow from '../../map-editor/ui/DockWindow.vue'
import GraphicsPanel from '../../map-editor/ui/GraphicsPanel.vue'
import KeysPanel from '../../map-editor/ui/KeysPanel.vue'
import { settingGroups } from '../../map-editor/ui/settings-list'
import ShowcaseFrame from '../../map-editor/ui/ShowcaseFrame.vue'
import ShowcasePanel from '../../map-editor/ui/ShowcasePanel.vue'
import ShowcaseStrip from '../../map-editor/ui/ShowcaseStrip.vue'
import ShowcaseWindow from '../../map-editor/ui/ShowcaseWindow.vue'
import StatusLine from '../../map-editor/ui/StatusLine.vue'
import ToolTips from '../../map-editor/ui/ToolTips.vue'
import ViewPanel from '../../map-editor/ui/ViewPanel.vue'
import { FAR_ZONES, type View } from '../../map-editor/ui/views'
import { STRIP, VIEWER, type WindowId, Workspace } from '../../map-editor/ui/workspace'
import WorldMap from '../../map-editor/ui/WorldMap.vue'
import type { CameraView } from '../../map-editor/model/showcase'
import type { ServerConnection } from '../../server/types'
import { giveKeysBack, takeKeys } from './browser-keys'
import { loadCamera, saveCamera, worldKey } from './camera-memory'
import ClothingPanel from './ClothingPanel.vue'
import Compass from './Compass.vue'
import CopyTimings from './CopyTimings.vue'
import GameFiles from './GameFiles.vue'
import HeadingStrip from './HeadingStrip.vue'
import LoadSteps, { type LoadStep } from './LoadSteps.vue'
import { EDIT_KEYS, editHints, hintsFor, MOUSE_KEYS, SHOWCASE_KEYS, showcaseHints, TOUCH_KEYS } from './keys'
import { clock } from './demos/demo'
import DemoBar from './demos/DemoBar.vue'
import DemosPanel from './demos/DemosPanel.vue'
import { useDemos } from './demos/use-demos'
import EditPanel from './edit/EditPanel.vue'
import SpawnPanel from './edit/SpawnPanel.vue'
import { type Picked, useEditing } from './edit/use-editing'
import MonumentList from './MonumentList.vue'
import type { ThingId } from './nearby/finder'
import NearbyPanel from './nearby/NearbyPanel.vue'
import PickedFrame from './nearby/PickedFrame.vue'
import MapNote from './MapNote.vue'
import { useLiveShowcase } from './showcase/use-live-showcase'
import WaitScreen from './WaitScreen.vue'
import WalkSight from './WalkSight.vue'
import { LiveSkins } from './live/live-skins'
import { useLive } from './live/use-live'
import { canPlayVoices } from './live/voices'
import { useBundles } from './use-bundles'
import type { FrameStats, MapScene } from './render/map-scene'
import type { MapTools, Spot } from './render/map-tools'
import type { Pose } from './render/navigation'
import type { PlayerState } from './render/player'
import type { WaitProgress } from './render/wait-progress'
import { closeMemory, openMemory } from './render/memory-budget'
import { outfit } from './outfit'
import { flySettings, loadSettings, saveSettings, viewerSettings, walkSettings } from './settings'
import { useDeepSea } from './world/deep-sea'
import { placesNow } from './world/entities'
import { DEEP_SEA, type DeepSeaKind, type DeepSeaPlace, isInDeepSea } from './world/deep-sea-bounds'
import { useMapFromAbove } from './world/from-above'
import type { Monument } from './world/map-data'
import { formatHour } from './world/places'
import { poseInside } from './world/underground'
import { useWorld, type MapPermissions } from './world/use-world'

/** The 3D map of a server. Looks and works like the Map Editor, whose panels it has. The letters fly, until somebody edits the entities of the server: then its tools are there too. */
const props = defineProps<{ connection: ServerConnection; permissions?: MapPermissions; /** Demos say where they are from. */ serverName?: string; /** Tells servers apart. */ serverKey?: string }>()

/** How far from a monument the camera stops, in metres. */
const MONUMENT_DISTANCE = 220
const DEEP_SEA_DISTANCES: Record<DeepSeaKind, number> = { island: 420, city: 330, ship: 130, entrance: 700, exit: 700 }
const HISTORY = 40
/** How far around the camera people see what happens on the server (m), and on phones, which have less to draw it with. */
const LIVE_RADIUS = 400
const LIVE_RADIUS_TOUCH = 200

/** Fingers can't walk, and phones have no Rust to open. */
const isTouch = matchMedia('(pointer: coarse)').matches

const root = useTemplateRef('root')
const canvas = useTemplateRef('canvas')
const scene = shallowRef<MapScene | null>(null)
const settings = loadSettings()

/** Pictures and videos of the map are set up, each with its own sky. */
const isShowcase = ref(false)
const session = useWorld(() => props.connection, () => props.permissions, scene, settings, () => isShowcase.value)
const { world, step, error, hasWholeMap, isOutdated, isOnline, isAllowed, serverHour, hour, load } = session
const bundles = useBundles(() => props.connection, session, scene, settings)
const { step: bundleStep, progress } = bundles
const hasModels = computed(() => !!bundles.files.library.value)
const deepSea = useDeepSea(() => props.connection, session, scene, { isListed: bundles.isListed, growing: bundles.deepGrowing, lacksEntities: bundles.lacksEntities })

// ---------- Drawing ----------

const graphics = ref<'starting' | 'ready' | 'missing' | 'lost'>('starting')
const stats = shallowRef<FrameStats | null>(null)
const history: FrameStats[] = []
const isWalking = ref(false)
const isNoclip = ref(false)
/** How far all of the map is, while people wait for it. */
const waitProgress = shallowRef<WaitProgress | null>(null)
const player = ref<PlayerState>('none')
/** What E does while walking. */
const prompt = ref('')
const spot = shallowRef<Spot | null>(null)
const compass = useTemplateRef('compass')
const mapNote = useTemplateRef('mapNote')
const strip = useTemplateRef('strip')
/** What is picked in the list of what is around the camera. */
const picked = shallowRef<Picked | null>(null)
const pickedFrame = useTemplateRef('pickedFrame')
/** Not deep: it holds a whole 3D scene. */
let tools: MapTools | null = null
let isGone = false

function hasWebGl() {
  const context = document.createElement('canvas').getContext('webgl2')
  context?.getExtension('WEBGL_lose_context')?.loseContext()
  return context !== null
}

async function draw() {
  graphics.value = 'starting'
  if (!hasWebGl()) {
    graphics.value = 'missing'
    return
  }
  const [{ MapScene }, { MapTools }] = await Promise.all([import('./render/map-scene'), import('./render/map-tools')])
  if (isGone || !canvas.value) return
  try {
    const drawn = new MapScene(canvas.value, viewerSettings(settings), openMemory())
    drawn.hasMotion = true
    drawn.setMarkersEnabled(settings.labels)
    drawn.onWalkChange = (walking) => (isWalking.value = walking)
    drawn.onNoclipChange = (isOn) => (isNoclip.value = isOn)
    drawn.onWait = (progress) => (waitProgress.value = progress)
    drawn.player.onState = (state) => (player.value = state)
    // Before there is a world, as it draws on its ground.
    tools = new MapTools(drawn, {
      onTurn: (heading, pitch) => {
        compass.value?.turn(heading, pitch)
        strip.value?.turn(heading)
      },
      onAim: (text) => (prompt.value = text),
      onSpot: (at) => (spot.value = at),
      onFrame: (frame) => pickedFrame.value?.put(frame),
    })
    tools.navigation.onPace = (speed) => {
      settings.flySpeed = speed
      mapNote.value?.show(`Flying speed ${speed} m/s`)
    }
    tools.setSettings(shownSettings())
    tools.setFlySettings(flySettings(settings))
    tools.setMotion(settings.motion)
    drawn.onContextLost = () => {
      stop(true)
      graphics.value = 'lost'
    }
    scene.value = drawn
    aim()
    graphics.value = 'ready'
  } catch {
    closeMemory()
    graphics.value = 'missing'
  }
}

function stop(ranOut = false) {
  const drawn = scene.value
  if (drawn) closeMemory(ranOut)
  keepCamera()
  tools?.dispose()
  tools = null
  scene.value = null
  shown = ''
  spot.value = picked.value = null
  isWalking.value = isNoclip.value = false
  waitProgress.value = null
  drawn?.dispose()
}

const statsTimer = setInterval(() => {
  const latest = scene.value?.stats
  if (!latest || latest === stats.value) return
  stats.value = latest
  history.push(latest)
  isAtDeepSea.value = seesDeepSea()
  if (history.length > HISTORY) history.shift()
  keepCamera()
}, 250)

watch(
  () => viewerSettings(settings),
  (view) => scene.value?.setSettings(view)
)
watch([scene, () => walkSettings(settings)], ([drawn, walking]) => drawn?.setWalkSettings(walking))
watch(
  () => settings.labels && !isShowcase.value,
  (labels) => scene.value?.setMarkersEnabled(labels)
)
const shownSettings = () => ({ grid: settings.grid, contours: settings.contours, zones: settings.zones, zoneRange: settings.zoneRange >= FAR_ZONES ? Infinity : settings.zoneRange })
watch(shownSettings, (shows) => tools?.setSettings(shows))
watch(() => settings.motion || isShowcase.value, (isOn) => tools?.setMotion(isOn))
watch(() => flySettings(settings), (flying) => tools?.setFlySettings(flying))
watch(settings, saveSettings)
watch(
  [scene, outfit],
  () => {
    scene.value?.player.wear(outfit.worn)
    scene.value?.player.keep(outfit.isKept)
  },
  { flush: 'sync' }
)

/** The world the camera is on. */
let shown = ''
let keptPose = ''

/** So a reload, or a look at the 2D map, doesn't start over from far away. */
function keepCamera() {
  // For a file the camera is somewhere else.
  if (!tools || !shown || scene.value?.isFilming) return
  const { pose } = tools.navigation
  const now = JSON.stringify(pose)
  if (now === keptPose) return
  keptPose = now
  saveCamera(shown, pose)
}

watch(world, (info) => {
  // The scene stays as it is until the next world is there.
  if (!info || !tools) return void (shown = '')
  tools.setSize(info.size)
  const key = worldKey(info)
  if (key === shown) return
  shown = key
  picked.value = null
  const pose = isWalking.value ? null : loadCamera(key)
  if (pose) tools.navigation.pose = pose
}, { flush: 'sync' })

const liveView = (view?: CameraView) => (world.value && step.value === 'ready' ? (tools?.liveView(isTouch ? LIVE_RADIUS_TOUCH : LIVE_RADIUS, view) ?? null) : null)
/** Anything not listed counts as allowed, but not this. */
const mayHear = computed(() => props.permissions?.map_voices === true && isAllowed('map_entities') && isAllowed('players_view'))
const live = useLive({
  connection: () => props.connection,
  isOnline: () => isOnline.value,
  isAllowed: () => isAllowed('map_entities'),
  isWanted: () => settings.live,
  wantsVoices: () => settings.voices && mayHear.value,
  view: () => liveView(),
})
const skins = new LiveSkins(live.feed)
// Whether it comes from the server or from a recording.
watch([scene, live.isShown], ([drawn, isShown]) => drawn && tools?.showLive(isShown ? live.feed : null, {
  // What is played back is from another time.
  view: () => (live.status.value === 'on' && !live.isHeld.value ? liveView() : null),
  places: (prefabIds, area) => placesNow(props.connection, prefabIds, area),
}, skins))

watch(() => picked.value?.id ?? null, (id) => tools?.pick(id), { flush: 'sync' })
const middle = () => (world.value ? (tools?.liveView(0) ?? null) : null)

function goToThing(id: ThingId) {
  void tools?.finder.goTo(id, tools.navigation)
  if (isNarrow.value) workspace.close('nearby')
}

// ---------- Panels ----------

const workspace = new Workspace(VIEWER)
const { free: room, splits, target, picture, isFitted, isHidden, isNarrow } = workspace

const demos = useDemos({
  feed: live.feed,
  hold: live.hold,
  world,
  serverName: () => props.serverName ?? '',
  // Also while it waits, so a recording goes on when the page connects again.
  isLive: () => live.status.value === 'on' || live.status.value === 'waiting',
  camera: {
    get: () => tools?.navigation.pose ?? null,
    set: (pose) => {
      if (isWalking.value) tools?.walk(false)
      if (tools) tools.navigation.pose = pose
    },
    isTaken: () => isWalking.value || isShowcase.value || !!scene.value?.isOnItsWay,
  },
})
watch([scene, () => demos.pace], ([, pace]) => tools?.setLiveSpeed(pace))
/** Anything not listed counts as allowed, but this is too much for that. */
const mayEdit = computed(() => !isTouch && props.permissions?.entities_edit === true && isAllowed('map_entities'))
const editing = useEditing({
  connection: () => props.connection,
  scene,
  tools: () => tools,
  client: () => (hasModels.value ? bundles.files.client.value : null),
  live,
  workspace,
  world: () => (world.value ? worldKey(world.value) : ''),
  picked,
  mayEdit: () => mayEdit.value,
  isOnline: () => isOnline.value,
  isWalking: () => isWalking.value,
  turnOnLive: () => (settings.live = true),
  say: (text, ms) => mapNote.value?.show(text, ms),
})
const { editor } = editing
const isEditing = editor.isOn
const title = computed(() => world.value?.worldName || world.value?.level || 'Map')
const studio = useLiveShowcase({
  isOpen: isShowcase,
  scene,
  tools: () => tools,
  settings,
  client: computed(() => (hasModels.value ? bundles.files.client.value : null)),
  live,
  demos,
  workspace,
  world: computed(() => (world.value ? worldKey(world.value) : '')),
  server: () => props.serverKey ?? '',
  name: title,
  hour,
  placeOf: liveView,
  isWalking,
  editor,
})
const { showcase, sky } = studio
// The list would cover it.
watch(() => demos.isPlaying, (isOn) => isOn && isNarrow.value && workspace.close('demos'))

const layer = useTemplateRef('layer')
const observer = new ResizeObserver(([{ contentRect }]) => Object.assign(workspace.area, { width: contentRect.width, height: contentRect.height }))
const isNoticeClosed = ref(false)
const roomPlace = computed(() => ({ left: `${room.value.x}px`, top: `${room.value.y}px`, width: `${room.value.width}px`, height: `${room.value.height}px` }))

function split(event: PointerEvent, { side, above, below }: (typeof splits.value)[number]) {
  const line = event.currentTarget as HTMLElement
  const area = layer.value!.getBoundingClientRect()
  line.setPointerCapture(event.pointerId)
  line.onpointermove = (e) => (above && below ? workspace.split(above, below, e.clientX - area.left, e.clientY - area.top) : workspace.resizeSide(side, e.clientX - area.left, e.clientY - area.top))
  line.onpointerup = line.onpointercancel = () => (line.onpointermove = null)
}

// What is looked at goes to the middle of what the panels leave free.
const aim = () => scene.value?.aimAt({ ...room.value, x: room.value.x - picture.value.x, y: room.value.y - picture.value.y }, picture.value)
watch([room, picture], aim)

/** Below their buttons, one at a time. */
const popup = ref<'view' | 'camera' | null>(null)
const togglePopup = (id: 'view' | 'camera') => (popup.value = popup.value === id ? null : id)
const popupPlace = computed(() => ({ top: `${room.value.y}px`, right: `${workspace.area.width - workspace.edge.value}px`, maxHeight: `${room.value.height}px` }))
watch(isHidden, (isOn) => isOn && (popup.value = null))

/** Pressed buttons would take the arrow keys and space from the map. Those who got here with Tab stay. */
function letGo(event: MouseEvent) {
  if (event.detail) (event.target as HTMLElement).closest('button')?.blur()
}

const distanceTo = (place: Monument) => ('kind' in place ? DEEP_SEA_DISTANCES[(place as DeepSeaPlace).kind] : MONUMENT_DISTANCE)

function goTo(monument: Monument) {
  leaveForDeepSea(monument.position)
  scene.value?.focus(monument.position, distanceTo(monument))
  if (isNarrow.value) workspace.close('places')
}

/** The same as in the Map Editor, but for what only a map that is being made has. Shift S and Shift D fly here. */
const views = computed<View<'live' | 'voices' | 'motion' | 'grid' | 'contours' | 'labels' | 'zones'>[]>(() => [
  { id: 'live', name: 'Live', key: 'Shift L', about: isAllowed('map_entities') ? 'Players, animals, vehicles, bases and loot around the camera, and what happens to them right now' : 'Your account doesn’t have the map_entities permission', isOff: !isAllowed('map_entities') },
  { id: 'voices', name: 'Voices', key: 'Shift K', about: demos.isPlaying ? 'You hear the voices the demo has. Their volume is under Settings' : mayHear.value ? 'What players around the camera say, from where they are. Demos you record then have it too' : 'Your account doesn’t have the map_voices permission, or the server’s Carbon is too old for it', isOff: demos.isPlaying || !mayHear.value, isStuckOn: demos.isPlaying },
  { id: 'motion', name: 'Effects and movement', key: 'Shift F', about: hasModels.value ? 'Fire, smoke and sparks, and what moves by itself: windmills, fans, pump jacks, lanterns and warning lights' : 'These are in Rust’s files. Open its folder under Models to see them', isOff: !hasModels.value },
  { id: 'grid', name: 'Map squares', about: 'The squares of the map in the game, A0 and so on' },
  { id: 'contours', name: 'Height lines', key: 'Shift H', about: 'Lines along places of the same height' },
  { id: 'labels', name: 'Monument names', key: 'Shift N', about: 'The names of monuments, over the map' },
  { id: 'zones', name: 'Volumes and triggers', key: 'Shift V', about: hasModels.value ? 'What nobody sees in the game, such as safe zones, radiation and no building' : 'Safe zones, radiation and other volumes are in Rust’s files. Open its folder under Models to see them', isOff: !hasModels.value },
])
const groups = settingGroups({ graphics: settings, view: settings, hasVoices: true }, workspace, 'The Map Editor')
const hints = computed(() => (isShowcase.value ? showcaseHints(showcase.isPlaying) : isEditing.value ? editHints(!!editor.inHand.value, editor.selection.value.size > 0) : hintsFor(isWalking.value, isNoclip.value, demos.isPlaying)))

// ---------- The whole map from above, and kept views ----------

const { map: seenFromAbove, loadMap } = useMapFromAbove(session, scene, title, deepSea)
const isMapOpen = ref(false)
const worldMap = useTemplateRef('worldMap')
const whereabouts = () => tools?.whereabouts ?? null
watch(seenFromAbove, (map) => !map && (isMapOpen.value = false))

function toggleMap(isOpen = !isMapOpen.value) {
  if (isOpen && !seenFromAbove.value) return
  if (isOpen) {
    if (document.pointerLockElement) document.exitPointerLock()
    popup.value = null
    loadMap()
  }
  isMapOpen.value = isOpen
}

function goFromMap(at: Monument['position'], ahead?: Monument['position']) {
  toggleMap(false)
  if (ahead) {
    if (isWalking.value) tools?.walk(false)
    if (tools) tools.navigation.pose = poseInside(at, ahead)
    return
  }
  leaveForDeepSea(at)
  // Islands are seen from further away than ships.
  const place = isInDeepSea(at[0], at[2]) && deepSea.places.value.find((x) => Math.hypot(x.position[0] - at[0], x.position[2] - at[2]) < DEEP_SEA_DISTANCES[x.kind] / 2)
  scene.value?.focus(at, place ? distanceTo(place) : MONUMENT_DISTANCE)
}

// ---------- The deep sea ----------

const isAtDeepSea = ref(false)
/** Where the camera was before it went there. */
let ashore: Pose | null = null

/** In it, or outside and looking at it, as from high above. */
function seesDeepSea() {
  const at = whereabouts()
  if (!tools || !at) return false
  const { target } = tools.navigation.pose
  return isInDeepSea(at.x, at.z) || (!isWalking.value && isInDeepSea(target[0], -target[2]))
}

function leaveForDeepSea([x, , z]: Monument['position']) {
  if (tools && !isAtDeepSea.value && isInDeepSea(x, z)) ashore = tools.navigation.pose
}

const canVisitDeepSea = computed(() => isAtDeepSea.value || deepSea.state.value === 'open')
const deepSeaHint = computed(() => (isAtDeepSea.value ? 'Go back to the island' : canVisitDeepSea.value ? 'Go to the deep sea, with its islands, floating cities and ghost ships' : deepSea.why.value))

function toggleDeepSea() {
  const { value: info } = world
  if (!tools || !info || !canVisitDeepSea.value) return
  if (isWalking.value) tools.walk(false)
  if (isAtDeepSea.value) {
    if (ashore) tools.navigation.goTo(ashore)
    else tools.navigation.seeAll(info.size)
    ashore = null
    return
  }
  const { x, z, size } = DEEP_SEA
  leaveForDeepSea([x, 0, z])
  tools.navigation.goTo({ position: [x, size * 0.13, size * 0.38 - z], target: [x, 0, -z] })
}

const { kept, free, keep } = useKeptViews(computed(() => world.value && { size: world.value.size, name: ref(worldKey(world.value)) }))

function keepView(number: number) {
  if (!tools) return
  keep(number, tools.navigation.pose)
  mapNote.value?.show(`View ${number} is kept. Shift ${number} goes back to it`, 2600)
}

function goToView(number: number) {
  const pose = kept.value[number]
  if (!pose) return mapNote.value?.show(`No view ${number} yet. Ctrl Shift ${number} keeps this one`, 2600)
  if (isWalking.value) tools?.walk(false)
  tools?.navigation.goTo(pose)
}

// ---------- Fullscreen, walking and keys ----------

const isFull = ref(false)
/** Fills the page instead, where the browser has no fullscreen for this (Safari on iPhone). */
const isCovering = ref(false)
const isLooking = ref(false)

async function toggleFull() {
  if (isCovering.value) {
    isCovering.value = false
    return
  }
  if (document.fullscreenElement) {
    await document.exitFullscreen()
    return
  }
  // Inside some other apps the browser neither allows nor refuses it.
  const request = document.fullscreenEnabled ? root.value!.requestFullscreen({ navigationUI: 'hide' }).catch(() => {}) : undefined
  await Promise.race([request, new Promise((resolve) => setTimeout(resolve, request ? 1000 : 0))])
  isCovering.value = !document.fullscreenElement
}

function toggleEditing() {
  if (editing.why.value) return mapNote.value?.show(editing.why.value, 2600)
  editing.toggle()
}

function spawnSomething() {
  if (editing.why.value) return mapNote.value?.show(editing.why.value, 2600)
  editing.toggleSpawn()
}

const toggleShowcase = () => (isShowcase.value ? studio.close() : void studio.open())
const toggleWalk = () => world.value && tools?.walk(!isWalking.value)
const seeAll = () => world.value && (isAtDeepSea.value ? tools?.navigation.seeAll(DEEP_SEA.size, DEEP_SEA) : tools?.navigation.seeAll(world.value.size))

/** What the keys open, as in the Map Editor. */
const WINDOW_KEYS: Record<string, WindowId | undefined> = { h: 'places', n: 'nearby', r: 'demos', c: 'clothes', ',': 'graphics', '?': 'keys' }

function onKey(event: KeyboardEvent) {
  const target = event.target as HTMLElement
  const isOnMap = !!canvas.value?.contains(target)
  const isMine = target === document.body || !!root.value?.contains(target)
  if (!isMine || event.metaKey || event.altKey || waitProgress.value !== null || showcase.job) return
  // Its window is over the map, and nothing below it should move.
  if (skins.isBrowsing.value) return event.stopImmediatePropagation()
  if (isMapOpen.value) {
    if (event.key === 'Escape' || (event.code === 'KeyM' && !event.ctrlKey)) {
      if (!event.repeat) toggleMap(false)
    } else if (/^(Tab|Enter| |Shift)$/.test(event.key) || isWalking.value || event.ctrlKey) return
    else worldMap.value?.press(event)
    event.preventDefault()
    // Else the camera flies below it.
    return event.stopImmediatePropagation()
  }
  const isTyping = target.matches('input:not([type="checkbox"], [type="range"]), select, textarea')
  if (!isTyping && (editing.press(event) || studio.press(event))) {
    event.preventDefault()
    return event.stopImmediatePropagation()
  }
  // With Ctrl held someone crouches, and doors open then too.
  const isDoor = event.code === 'KeyE' && isWalking.value
  if (event.repeat || isTyping) return
  const digit = /^Digit([1-9])$/.exec(event.code)?.[1]
  if (event.ctrlKey && !isDoor) {
    if (!event.shiftKey || !digit || isWalking.value) return
    keepView(Number(digit))
    return event.preventDefault()
  }
  if (tools?.navigation.isFlying) return
  if (isDoor) tools?.useDoor()
  // In a panel it goes from one thing to the next, as everywhere. Shift is held to run.
  else if (event.code === 'Tab' && isWalking.value && (!event.shiftKey || isLooking.value) && (target === document.body || isOnMap)) {
    workspace.toggle('clothes')
    if (workspace.isSeen('clothes')) document.exitPointerLock()
  }
  else if (event.code === 'Tab' && !event.shiftKey && isOnMap) isHidden.value = !isHidden.value
  else if (event.code === 'KeyG' && scene.value) toggleWalk()
  else if (event.code === 'KeyM') toggleMap()
  // On foot Shift is held to run.
  else if ((event.code === 'KeyF' && (!event.shiftKey || isWalking.value)) || (event.key === 'F11' && root.value?.contains(target))) toggleFull()
  else if (event.code === 'Escape' && popup.value) popup.value = null
  else if (event.code === 'Escape' && isCovering.value) isCovering.value = false
  else if (event.code === 'Escape' && picked.value) picked.value = null
  else if (event.code === 'Escape' && isShowcase.value) studio.leave()
  // Everything else moves who walks.
  else if (isWalking.value) return
  else if (event.code === 'Home' && !target.matches('input')) seeAll()
  else if (event.shiftKey && digit) goToView(Number(digit))
  else if (event.shiftKey && views.value.some((x) => x.key === `Shift ${event.code.replace('Key', '')}`)) {
    const { id, isOff } = views.value.find((x) => x.key === `Shift ${event.code.replace('Key', '')}`)!
    if (!isOff) settings[id] = !settings[id]
  }
  else if (event.shiftKey && event.code === 'KeyR') void demos.toggleRecording()
  else if (!isTouch && event.code === 'KeyY' && !event.shiftKey) toggleShowcase()
  else if (mayEdit.value && event.code === 'KeyT' && !event.shiftKey) toggleEditing()
  else if (mayEdit.value && event.code === 'KeyO' && !event.shiftKey) spawnSomething()
  else if (WINDOW_KEYS[event.key]) workspace.toggle(WINDOW_KEYS[event.key]!)
  else return
  event.preventDefault()
}

function onFullscreen() {
  isFull.value = document.fullscreenElement === root.value
  if (isFull.value) {
    takeKeys(['KeyW'])
  } else {
    giveKeysBack()
  }
}
const onPointerLock = () => (isLooking.value = !!document.pointerLockElement && !!canvas.value?.contains(document.pointerLockElement))

onMounted(() => {
  observer.observe(layer.value!)
  document.addEventListener('fullscreenchange', onFullscreen)
  document.addEventListener('pointerlockchange', onPointerLock)
  // Before the camera hears of them.
  window.addEventListener('keydown', onKey, true)
  draw()
})

onBeforeUnmount(() => {
  isGone = true
  clearInterval(statsTimer)
  document.removeEventListener('fullscreenchange', onFullscreen)
  document.removeEventListener('pointerlockchange', onPointerLock)
  window.removeEventListener('keydown', onKey, true)
  observer.disconnect()
  if (document.fullscreenElement === root.value) document.exitFullscreen()
  stop()
})

// ---------- What the page says ----------

const summary = computed(() => {
  const info = world.value
  if (!info) return ''
  return [`${info.size.toLocaleString('en')} m`, info.custom && 'custom map', info.seed > 0 && `seed ${info.seed}`].filter(Boolean).join(', ')
})

const steps = computed<LoadStep[]>(() => {
  const ofWorld = ['world', 'heights', 'ground', 'ready'].indexOf(step.value)
  const list: LoadStep[] = ['Ask for the world', 'Load the land', hasWholeMap.value ? 'Load ground, water and biomes' : 'Load monuments'].map((text, i) => ({
    text,
    state: i < ofWorld ? 'done' : i === ofWorld ? 'running' : 'waiting',
  }))
  const current = bundleStep.value
  if (!current || current === 'ready') return list
  const ofBundles = ['scan', 'index', 'scene'].indexOf(current)
  const { found, indexed } = bundles.files
  const work: Partial<LoadStep>[] = [
    { text: 'Look through the folder', detail: `${found.value} files` },
    { text: 'Open Rust’s files', detail: `${indexed.value} of ${found.value}`, part: found.value ? indexed.value / found.value : undefined },
    progress.value?.total
      ? { text: 'Place objects', detail: `${progress.value.done} of ${progress.value.total}`, part: progress.value.done / progress.value.total }
      : { text: 'Place objects' },
  ]
  return [...list, ...work.map((item, i): LoadStep => ({ text: '', ...item, state: i < ofBundles ? 'done' : i > ofBundles || step.value !== 'ready' ? 'waiting' : 'running' }))]
})
const isLoading = computed(() => step.value !== 'ready' && !error.value && isOnline.value && isAllowed('map_terrain'))
const showSteps = computed(() => graphics.value === 'ready' && waitProgress.value === null && (isLoading.value || (bundleStep.value !== null && bundleStep.value !== 'ready')))

/** Why there is nothing on the map, when that isn't about to change by itself. */
const blocked = computed(() => {
  if (graphics.value !== 'ready' || world.value) return null
  if (!isAllowed('map_terrain')) return { title: 'Your account can’t open the map', text: 'It needs the map_terrain permission. The server owner sets it for your account in config.webpanel.json.' }
  if (!isOnline.value) return { title: 'Not connected', text: 'The map loads as soon as the server is connected.' }
  if (error.value) return { title: 'The map didn’t load', text: error.value, canRetry: true }
  return null
})

const status = computed(() => {
  if (!world.value) return ''
  if (!isOnline.value) return 'Not connected. The map stays as it was.'
  if (error.value) return error.value
  return ''
})
const loading = computed(() => (progress.value && bundleStep.value === 'ready' ? { text: 'Loading what’s nearby', done: progress.value.done, total: progress.value.total } : { text: '', done: 0, total: 0 }))

const canFollowTime = computed(() => serverHour.value !== null)

/** Of the shot that is set up, or of the map. */
const shownHour = computed(() => (isShowcase.value ? sky.hour : hour.value))
const weather = computed({ get: () => (isShowcase.value ? sky.weather : settings.weather), set: (value) => (isShowcase.value ? (sky.weather = value) : (settings.weather = value)) })
function setHour(value: number) {
  if (isShowcase.value) return void (sky.hour = value)
  settings.followServerTime = false
  settings.hour = value
}
</script>

<template>
  <section ref="root" class="map-editor viewer" :style="{ '--strip': `${STRIP}px` }" :class="{ covering: isCovering }" aria-label="3D map">
    <div v-if="world && (isOutdated || !isAllowed('map_view')) && !isNoticeClosed" class="notice">
      <p v-if="isOutdated"><strong>The server’s map doesn’t match this page.</strong> Some things may be missing or wrong until Carbon is updated.</p>
      <p v-else><strong>Your account doesn’t have the map_view permission.</strong> You see the shape of the land. Monuments, ground colors, rivers, roads and the server’s time need it.</p>
      <button v-if="isAllowed('map_view') && isOnline" type="button" class="button small quiet" @click="load"><RotateCw :size="15" /> Check again</button>
      <button type="button" class="button small quiet close" aria-label="Close this note" @click="isNoticeClosed = true"><X :size="16" /></button>
    </div>

    <div ref="layer" class="workspace" :class="{ fitted: isFitted }">
      <div ref="canvas" class="canvas" :style="isFitted ? { left: `${picture.x}px`, top: `${picture.y}px`, width: `${picture.width}px`, height: `${picture.height}px` } : undefined" />
      <ShowcaseFrame v-if="isShowcase" :picture="picture" :room="room" />
      <PickedFrame v-if="picked && !isShowcase && editing.isFramed.value" ref="pickedFrame" :name="picked.name" :color="picked.color" :style="isFitted ? { left: `${picture.x}px`, top: `${picture.y}px`, width: `${picture.width}px`, height: `${picture.height}px` } : undefined" />
      <template v-if="!isHidden">
        <header class="top" @click="letGo">
          <div class="group">
            <h2 class="name"><b>{{ title }}</b><em v-if="summary" class="saved">{{ summary }}</em></h2>
          </div>
          <div class="group right">
            <button type="button" aria-label="Map" title="The whole map, with its tunnels and the deep sea (M)" :disabled="!seenFromAbove" @click="toggleMap(true)"><MapIcon :size="16" /><span>Map</span></button>
            <button type="button" class="more" aria-label="Deep sea" :title="deepSeaHint" :aria-pressed="isAtDeepSea" :disabled="!world || graphics !== 'ready' || !canVisitDeepSea" @click="toggleDeepSea"><Ship :size="16" /><span>Deep sea</span></button>
            <button v-if="!isTouch" type="button" class="more" aria-label="Walk" title="Walk around the map on foot (G)" :aria-pressed="isWalking" :disabled="!world || graphics !== 'ready'" @click="toggleWalk"><Footprints :size="16" /><span>Walk</span></button>
            <button type="button" class="more" aria-label="Camera" title="How fast the camera flies and walks, the mouse and the field of view" aria-controls="camera-panel" :aria-expanded="popup === 'camera'" @click="togglePopup('camera')"><Video :size="16" /><span>Camera</span></button>
            <button type="button" aria-label="View" title="What the map shows, the time of day and the weather" aria-controls="view-panel" :aria-expanded="popup === 'view'" @click="togglePopup('view')"><Eye :size="16" /><span>View</span></button>
            <button type="button" class="more" aria-label="Hide panels" title="Hide panels (Tab)" @click="isHidden = true"><PanelsTopLeft :size="16" /><span>Hide panels</span></button>
            <button type="button" :aria-label="isFull || isCovering ? 'Leave full screen' : 'Full screen'" :title="isFull || isCovering ? 'Leave full screen (F)' : 'Fill the screen (F)'" :aria-pressed="isFull || isCovering" @click="toggleFull"><component :is="isFull || isCovering ? Minimize : Maximize" :size="16" /><span>Fullscreen</span></button>
          </div>
        </header>
        <nav class="strip" aria-label="Panels" @click="letGo">
          <div class="open first">
            <button type="button" title="Monuments and other places (H)" :aria-pressed="workspace.isSeen('places')" @click="workspace.toggle('places')"><MapPin :size="18" />Places</button>
            <button type="button" title="What is around the camera: players, vehicles, bases and everything else (N)" :aria-pressed="workspace.isSeen('nearby')" @click="workspace.toggle('nearby')"><ListTree :size="18" />Nearby</button>
            <button type="button" title="Record what happens and play it back (R)" :aria-pressed="workspace.isSeen('demos')" @click="workspace.toggle('demos')"><Clapperboard :size="18" />Demos<b v-if="demos.isRecording" title="Recording">{{ clock(demos.recordedTime) }}</b></button>
            <button v-if="!isTouch" type="button" title="The game’s own models, from the folder Rust is installed in" :aria-pressed="workspace.isSeen('models')" @click="workspace.toggle('models')"><Box :size="18" />Models</button>
            <button v-if="!isTouch" type="button" title="Clothes of the player (C)" :aria-pressed="workspace.isSeen('clothes')" @click="workspace.toggle('clothes')"><Shirt :size="18" />Clothes</button>
          </div>
          <div v-if="!isTouch" class="open tools">
            <button type="button" title="Make pictures and videos of the map (Y)" :aria-pressed="isShowcase" :disabled="!world || graphics !== 'ready'" @click="toggleShowcase"><Camera :size="18" />Showcase</button>
            <template v-if="mayEdit">
            <button type="button" :title="editing.why.value || 'Move and change what is on the server (T)'" :aria-pressed="isEditing" :disabled="!world || !!editing.why.value" @click="toggleEditing"><Pencil :size="18" />Edit</button>
            <button type="button" :title="editing.why.value || 'Everything the server can spawn, to put it on the map (O)'" :aria-pressed="workspace.isSeen('prefabs')" :disabled="!world || !!editing.why.value" @click="spawnSomething"><PackagePlus :size="18" />Spawn</button>
            </template>
          </div>
          <div class="open last">
            <button type="button" title="What the mouse and the keys do (?)" :aria-pressed="workspace.isSeen('keys')" @click="workspace.toggle('keys')"><Keyboard :size="18" />Keys</button>
            <button type="button" title="Graphics and sound (,)" :aria-pressed="workspace.isSeen('graphics')" @click="workspace.toggle('graphics')"><SlidersHorizontal :size="18" />Settings</button>
          </div>
        </nav>
        <StatusLine :hints="isTouch ? [] : hints" :loading="loading" :is-across="isFitted" :spot="spot" :size="world?.size ?? 0">
          <template #place="{ position }"><span title="x, y, z, the way teleportpos takes them">{{ position.map((x) => (Math.round(x * 10) / 10 + 0).toFixed(1)).join(', ') }}</span></template>
          <span v-if="status" role="status">{{ status }}</span>
          <span v-if="world" :title="settings.followServerTime && canFollowTime && !isShowcase ? 'The server’s time' : 'The time of day here. View sets it'">{{ formatHour(shownHour) }}</span>
          <span v-if="stats">{{ stats.fps }} fps</span>
        </StatusLine>
        <ViewPanel v-if="popup === 'view'" v-model:is-fitted="isFitted" v-model:weather="weather" :hour="shownHour" :views="views" :view="settings" :graphics="settings" :style="popupPlace" :kept="kept" :free="free" @update:hour="setHour" @close="popup = null" @keep="keepView" @go="goToView" @all="seeAll">
          <template #note>
            <p v-if="live.note.value" class="note" role="status">Live: {{ live.note.value }}</p>
            <p v-if="settings.voices && mayHear && !canPlayVoices()" class="note">This browser can’t play voices, but demos still record them. A current Chrome, Edge, Firefox or Safari can.</p>
            <p v-if="settings.zones && hasModels" class="note">Green is a safe zone, yellow is radiation, and nobody can build in pink. They don’t show while you walk.</p>
          </template>
          <template #time><label v-if="canFollowTime && !isShowcase" class="check"><input v-model="settings.followServerTime" type="checkbox" /> Server time</label></template>
        </ViewPanel>
        <CameraPanel v-if="popup === 'camera'" :graphics="settings" :style="popupPlace" :is-walking="isWalking" @close="popup = null" />
      </template>
      <button v-else type="button" class="bring-back" title="Bring the panels back (Tab)" @click="isHidden = false"><PanelsTopLeft :size="16" /> Show panels</button>

      <template v-if="isWalking">
        <WalkSight :prompt="prompt" :style="{ left: `${room.x + room.width / 2}px`, top: `${room.y + room.height / 2}px` }" />
        <p v-if="!isLooking" class="hint" :style="{ left: `${room.x + room.width / 2}px` }">Click to look around</p>
        <HeadingStrip ref="strip" :style="{ left: `${room.x + room.width / 2}px`, top: `${room.y + 6}px`, maxWidth: `${room.width - 20}px` }" />
      </template>
      <Compass v-else-if="world && graphics === 'ready'" ref="compass" :style="{ left: `${workspace.edge.value - 88 - (popup ? 263 : 0)}px`, top: `${isHidden ? 46 : room.y + 9}px` }" @look="(side) => tools?.navigation.lookTo(side)" />
      <button v-if="!isTouch && world && !hasModels && !bundleStep && !isHidden && !workspace.isSeen('models')" type="button" class="rust" :style="{ left: `${room.x + 10}px`, top: `${room.y + 10}px` }" @click="workspace.open('models')"><FolderOpen :size="14" /> Show Rust’s models</button>
      <MapNote ref="mapNote" :style="{ left: `${room.x + room.width / 2}px`, top: `${room.y + 14}px` }" />
      <DemoBar v-if="demos.isPlaying && !showcase.job" :demos="demos" :map="canvas" :is-walking="isWalking" :style="{ left: `${room.x + room.width / 2}px`, width: `${room.width - 20}px`, bottom: `${workspace.area.height - room.y - room.height + 10}px` }" />
      <p v-if="isNarrow && status && !demos.isPlaying" class="toast" role="status" :style="{ left: `${room.x + room.width / 2}px`, bottom: `${workspace.area.height - room.y - room.height + 10}px` }">{{ status }}</p>
      <LoadSteps v-if="showSteps" class="steps" :style="world ? { left: `${room.x + 10}px`, bottom: `${workspace.area.height - room.y - room.height + 10}px` } : { left: `${room.x + room.width / 2}px`, bottom: `${workspace.area.height - room.y - room.height / 2}px`, transform: 'translate(-50%, 50%)' }" :steps="steps" />
      <div v-if="graphics === 'missing'" class="blocked" :style="roomPlace">
        <h3>This browser can’t draw the map</h3>
        <p>It needs WebGL 2. Turn on hardware acceleration in the browser’s settings and restart it, or try a current Chrome, Edge, Firefox or Safari.</p>
      </div>
      <div v-else-if="graphics === 'lost'" class="blocked" :style="roomPlace">
        <h3>The graphics card stopped drawing</h3>
        <p>That happens after a driver update, sleep, or when memory runs out. Drawn again, the map uses half the memory.</p>
        <button type="button" class="button" @click="draw">Draw it again</button>
      </div>
      <div v-else-if="blocked" class="blocked" :style="roomPlace">
        <h3>{{ blocked.title }}</h3>
        <p>{{ blocked.text }}</p>
        <button v-if="blocked.canRetry" type="button" class="button" @click="load">Try again</button>
      </div>

      <DockWindow id="places" title="Places" hotkey="H" :workspace="workspace"><MonumentList :world="world" :deep-sea="deepSea.places.value" :is-loading="isLoading || !world" @pick="goTo" /></DockWindow>
      <DockWindow id="nearby" title="Nearby" hotkey="N" :workspace="workspace"><NearbyPanel v-model:picked="picked" :feed="live.feed" :finder="() => tools?.finder ?? null" :middle="middle" :is-shown="live.isShown.value" :note="live.note.value" :can-turn-on="isAllowed('map_entities') && !settings.live" :is-live="live.status.value === 'on' && !live.isHeld.value" @go="goToThing" @turn-on="settings.live = true"><button v-if="mayEdit && !isEditing && !editing.why.value" type="button" class="button" title="Move it and change what it is (T)" @click="editing.start()"><Pencil :size="14" /> Edit</button></NearbyPanel></DockWindow>
      <template v-if="isEditing">
        <DockWindow id="tool" title="Edit" hotkey="T" :workspace="workspace"><EditPanel :editor="editor" :feed="live.feed" :connection="connection" :skins="skins" :client="hasModels ? bundles.files.client.value : null" @spawn="workspace.open('prefabs')" /></DockWindow>
        <DockWindow id="prefabs" title="Spawn" hotkey="O" :workspace="workspace"><SpawnPanel :editor="editor" :client="hasModels ? bundles.files.client.value : null" /></DockWindow>
      </template>
      <template v-if="isShowcase">
        <DockWindow id="tool" title="Showcase" hotkey="Y" :workspace="workspace">
          <ShowcasePanel @strip="studio.openStrip()">
            <template #file><p v-if="live.isShown.value" class="note">{{ demos.isPlaying ? 'The demo goes on while the video does, from where its bar is.' : 'Players, animals and everything else on the server stand still in pictures and videos. To have them move, record a demo and play it: then the video shows that.' }}</p></template>
          </ShowcasePanel>
        </DockWindow>
        <DockWindow id="shots" title="Shots and scenes" :workspace="workspace"><ShowcaseStrip :is-flat="workspace.get('shots').place === 'bottom' || isNarrow" :has-settings="workspace.isSeen('tool')" @settings="!workspace.isSeen('tool') && workspace.open('tool')" /></DockWindow>
      </template>
      <template v-if="!isTouch">
        <DockWindow id="models" title="Rust’s models" :workspace="workspace"><GameFiles :bundles="bundles" /></DockWindow>
        <DockWindow id="clothes" title="Clothes" hotkey="C" :workspace="workspace"><ClothingPanel :client="hasModels ? bundles.files.client.value : null" :state="player" /></DockWindow>
      </template>
      <DockWindow id="demos" title="Demos" hotkey="R" :workspace="workspace"><DemosPanel v-model:voices="settings.voices" :demos="demos" :may-hear="mayHear" /></DockWindow>
      <DockWindow id="graphics" title="Settings" hotkey="," :workspace="workspace"><GraphicsPanel :groups="groups" :stats="stats"><CopyTimings v-if="stats" :settings="settings" :stats="stats" :history="history" /></GraphicsPanel></DockWindow>
      <DockWindow id="keys" title="Keys" hotkey="?" :workspace="workspace"><KeysPanel :groups="isTouch ? TOUCH_KEYS : mayEdit ? [...MOUSE_KEYS, SHOWCASE_KEYS, EDIT_KEYS] : [...MOUSE_KEYS, SHOWCASE_KEYS]" /></DockWindow>
      <span v-for="x in splits" :key="x.key" class="split" :class="{ flat: x.isFlat }" :style="{ left: `${x.box.x}px`, top: `${x.box.y}px`, width: `${x.box.width}px`, height: `${x.box.height}px` }" @pointerdown="split($event, x)" />
      <span v-if="target" class="target" :style="{ left: `${target.x}px`, top: `${target.y}px`, width: `${target.width}px`, height: `${target.height}px` }" />
      <WaitScreen v-if="waitProgress" :progress="waitProgress" @skip="scene?.stopWaiting()" />
      <WorldMap v-if="isMapOpen && seenFromAbove" ref="worldMap" :map="seenFromAbove" :whereabouts="whereabouts" @close="toggleMap(false)" @go="goFromMap" />
    </div>
    <ToolTips v-if="root" :area="root" />
    <ShowcaseWindow v-if="showcase.job" :job="showcase.job" @close="showcase.job = null" />
  </section>
</template>

<style src="../../map-editor/map-editor.css"></style>
<style src="../../map-editor/ui/panels.css"></style>
<style src="../../map-editor/ui/bars.css"></style>
<style scoped>
/* In its place in the Control Panel, and not over the whole page. */
.map-editor.viewer {
  position: relative;
  z-index: auto;
  inset: auto;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 460px;
}

.map-editor.viewer.covering {
  position: fixed;
  z-index: 90;
  inset: 0;
}

.map-editor.viewer > .workspace {
  position: relative;
  inset: auto;
  flex: 1;
  min-height: 0;
}

.canvas :deep(canvas:focus-visible) {
  outline-offset: -2px;
}

.name {
  font-size: inherit;
  font-stretch: inherit;
}

.top button:disabled,
.strip button:disabled {
  opacity: 0.45;
}

/* The first ones have no tools above them. */
.map-editor .workspace > .strip .first {
  border: 0;
}

.notice {
  display: flex;
  flex: none;
  gap: 8px;
  align-items: center;
  padding: 8px 10px 8px 14px;
  border-bottom: 1px solid var(--edge);
  background: var(--surface);
  box-shadow: inset 3px 0 var(--warn);
  font-size: 13px;
  line-height: 1.45;
}

.notice p {
  flex: 1 1 420px;
  max-width: 86ch;
  margin-right: auto;
  color: var(--muted);
}

.notice strong {
  color: var(--text);
  font-weight: 600;
}

.notice .close {
  padding: 0 8px;
}

.steps {
  position: absolute;
  z-index: 1;
}

.hint {
  position: absolute;
  z-index: 1;
  bottom: 42px;
  padding: 5px 11px;
  background: var(--glass);
  white-space: nowrap;
  transform: translateX(-50%);
  pointer-events: none;
}

.blocked {
  position: absolute;
  z-index: 1;
  display: grid;
  gap: 8px;
  align-content: center;
  justify-items: center;
  padding: 24px;
  text-align: center;
}

.map-editor .blocked h3 {
  color: var(--text);
  font-size: 17px;
}

.blocked p {
  max-width: 44ch;
  color: var(--muted);
  font-size: 13.5px;
}

.blocked .button {
  margin-top: 8px;
}

@media (max-width: 800px) {
  .notice {
    position: relative;
    flex-wrap: wrap;
    padding-right: 48px;
  }

  .notice .close {
    position: absolute;
    top: 6px;
    right: 6px;
  }
}
</style>
