import * as THREE from 'three'
import type { Vec3 } from '../world/map-data'
import { gridOf } from '../world/places'
import { Doors, isDoorPath, type PlacedDoor } from './doors'
import { GroundLines } from './ground-lines'
import type { FlySettings } from './fly-motion'
import { splitSkin } from '../../../rust-files/skin'
import { EffectLayer, type PlacedEffect } from './effect-layer'
import type { ServerConnection } from '../../../server/types'
import type { EntityEditor } from '../edit/entity-editor'
import { EntityTool } from '../edit/entity-tool'
import type { LiveFeed } from '../live/live-feed'
import { LiveLayer } from '../live/live-layer'
import type { LiveSkins } from '../live/live-skins'
import type { LiveServer } from '../live/missing'
import { viewpointOf } from '../live/viewpoint'
import type { CameraView } from '../../../map-editor/model/showcase'
import { Finder, type Frame, type ThingId } from '../nearby/finder'
import type { MapScene } from './map-scene'
import { Navigation } from './navigation'
import { PlacedPrefabs } from './placed-prefabs'
import type { PropLoader } from './prop-loader'
import { Shapes } from './shapes'
import { ZoneLayer } from './zone-layer'

/** What a prefab turned out to have is looked at this often (ms). */
const ZONE_TIME = 2000
/** They are worked out this long a frame (ms). */
const ZONE_WORK = 1.5
/** The place under the pointer is told this often (ms). */
const SPOT_TIME = 80

const EYE = new THREE.Vector3()

export interface Spot {
  position: Vec3
  /** Degrees. */
  slope: number
}

export interface ToolSettings {
  grid: boolean
  contours: boolean
  zones: boolean
  /** How far away volumes are drawn (m). */
  zoneRange: number
}

/** What there is to do in the 3D map of a server, besides looking at it. The map editor has the same tools, on a map that changes. */
export class MapTools {
  readonly navigation: Navigation
  private readonly lines = new GroundLines()
  /** Pictures are made of the map, so what isn't on it doesn't show. */
  private isTidy = false
  private settings: ToolSettings = { grid: false, contours: false, zones: false, zoneRange: 600 }
  private size = 0
  /** Everything below belongs to this one. */
  loader: PropLoader | null = null
  placed: PlacedPrefabs | null = null
  shapes: Shapes | null = null
  private doors: Doors | null = null
  private zones: ZoneLayer | null = null
  /** What is on the server right now, while it's shown. */
  live: LiveLayer | null = null
  private liveSpeed = 1
  /** Fire, smoke and sparks. */
  private effects: EffectLayer | null = null
  private showsEffects = true
  /** What the map had of them when it was last looked at. */
  private emitting = -1
  private isZonesDirty = false
  /** They are worked out a little every frame. */
  private zoning: Generator<void, void> | null = null
  private zonesChecked = 0
  /** What is around the camera. */
  readonly finder: Finder
  /** While somebody edits what is on the server. */
  edit: EntityTool | null = null
  /** Has a frame around it. */
  private picked: ThingId | null = null
  private readonly pointer = new THREE.Vector2()
  private isOver = false
  private spotTime = 0
  private readonly looking = new THREE.Vector3()

  constructor(
    private readonly scene: MapScene,
    private readonly events: {
      onTurn: (heading: number, pitch: number) => void
      /** What E would do. */
      onAim: (text: string) => void
      /** The place under the pointer, or where someone walks. */
      onSpot: (spot: Spot | null) => void
      /** Where what is picked is on screen, every frame. Null while it can't be seen from here. */
      onFrame: (frame: Frame | null) => void
    }
  ) {
    scene.terrainOverlay = this.lines
    scene.onFrame = this.update
    scene.isExtraSettled = () => (this.effects?.isSettled ?? true) && (this.live?.isSettled ?? true)
    this.navigation = new Navigation(scene, { isViewer: true, middle: () => this.edit?.middle() ?? null, rightClick: () => this.edit?.letGo() })
    this.finder = new Finder(scene, () => this)
    const canvas = scene.renderer.domElement
    canvas.addEventListener('pointermove', this.onMove)
    canvas.addEventListener('pointerleave', this.onLeave)
  }

  /** Call for each new world. */
  setSize(size: number) {
    this.size = size
    this.drawLines()
  }

  setSettings(settings: ToolSettings) {
    this.settings = settings
    this.drawLines()
    this.zones?.setRange(settings.zoneRange)
  }

  setTidy(isTidy: boolean) {
    this.isTidy = isTidy
    this.drawLines()
    this.live?.setTidy(isTidy)
  }

  /** Whether fires burn, windmills turn and so on. */
  setMotion(isOn: boolean) {
    this.showsEffects = this.scene.showsMotion = isOn
    this.effects?.setOn(isOn)
  }

  setFlySettings(settings: FlySettings) {
    this.navigation.setFlySettings(settings)
  }

  /** Where the camera or who walks is (Unity space), and which way they look: clockwise from north. */
  get whereabouts() {
    const { camera } = this.scene
    camera.getWorldDirection(this.looking)
    return { x: camera.position.x, y: camera.position.y, z: -camera.position.z, heading: Math.atan2(this.looking.x, -this.looking.z) }
  }

  /** Draws what a feed has, or nothing of that kind anymore. */
  showLive(feed: LiveFeed | null, server: LiveServer, skins: LiveSkins) {
    if (this.live?.feed === feed) return
    this.live?.dispose()
    this.live = feed && new LiveLayer(this.scene, feed, server, skins)
    this.bringLive()
    this.live?.setTidy(this.isTidy)
    this.live?.setSpeed(this.liveSpeed)
  }

  /** How fast a demo plays. What comes from the server always goes by as it does there, which is 1. */
  setLiveSpeed(speed: number) {
    this.liveSpeed = speed
    this.live?.setSpeed(speed)
  }

  /** The tools to spawn and move entities, for as long as somebody has them open. */
  setEditor(editor: EntityEditor | null, connection: () => ServerConnection) {
    this.edit?.dispose()
    const { scene, navigation, finder } = this
    this.edit = editor && new EntityTool({ scene, navigation, editor, connection, parts: () => this, flyTo: (target, reach) => finder.goAround(target, reach, navigation) })
  }

  /** The place what is live should be around, for a server that sends so far around it (m). Of another view, or of what is on the screen. Null while there is no map. */
  liveView(radius: number, view?: CameraView) {
    const { field, camera } = this.scene
    if (!field) return null
    const { x, y, z } = camera.position
    const ahead = view ? this.looking.set(...view.target).sub(EYE.set(...view.position)).normalize() : camera.getWorldDirection(this.looking).setZ(-this.looking.z)
    return { ...viewpointOf(view ? EYE : { x, y, z: -z }, ahead, radius, (x, z) => field.surfaceAt(x, z)), radius }
  }

  private bringLive() {
    const { loader, placed, shapes, effects, scene: { client } } = this
    this.live?.setFiles(loader && placed && shapes && effects && client ? { client, loader, placed, shapes, effects } : null)
  }

  private drawLines() {
    this.lines.draw(this.size, this.settings.grid && this.size && !this.isTidy ? gridOf(this.size).square : 0, this.settings.contours && !this.isTidy)
  }

  /** Puts a frame around something, or takes it away. */
  pick(id: ThingId | null) {
    this.picked = id
    if (!id) this.events.onFrame(null)
  }

  walk(isOn: boolean) {
    this.navigation.walk(isOn)
  }

  /** Opens or closes the door in front. */
  useDoor() {
    this.doors?.use()
  }

  private readonly onMove = (event: PointerEvent) => {
    const { left, top, width, height } = this.scene.renderer.domElement.getBoundingClientRect()
    this.pointer.set(((event.clientX - left) / width) * 2 - 1, 1 - ((event.clientY - top) / height) * 2)
    this.isOver = event.pointerType !== 'touch'
  }

  private readonly onLeave = () => (this.isOver = false)

  private readonly update = (seconds: number) => {
    const { scene } = this
    this.edit?.begin()
    if (scene.loader !== this.loader) this.changeLoader()
    const added = this.placed?.update() ?? []
    if (added.length) {
      this.isZonesDirty = true
      this.live?.onPlaced(added)
    }
    this.live?.update(seconds)
    this.edit?.update()
    this.updateEffects(seconds)
    this.updateDoors(seconds, added)
    this.updateZones()
    scene.camera.getWorldDirection(this.looking)
    this.events.onTurn(Math.atan2(this.looking.x, -this.looking.z), Math.asin(THREE.MathUtils.clamp(-this.looking.y, -1, 1)))
    if (this.picked) {
      const { clientWidth, clientHeight } = scene.renderer.domElement
      this.events.onFrame(this.finder.frame(this.picked, clientWidth, clientHeight))
    }
    const now = performance.now()
    if (now - this.spotTime < SPOT_TIME) return
    this.spotTime = now
    this.events.onSpot(this.spot())
  }

  /** The game's files were opened or closed, or there is another map. */
  private changeLoader() {
    this.clear()
    const { loader, client } = this.scene
    this.loader = loader
    if (!loader || !client) return
    this.placed = new PlacedPrefabs(this.scene, loader)
    this.shapes = new Shapes(client, () => this.scene.loader)
    this.effects = new EffectLayer(client, this.scene, () => {})
    this.effects.moving = () => this.live?.emitting() ?? []
    this.effects.setOn(this.showsEffects)
    this.emitting = -1
    this.scene.root.add(this.effects.group)
    this.bringLive()
  }

  private clear() {
    this.live?.setFiles(null)
    this.edit?.dropModels()
    this.doors?.dispose()
    this.zones?.dispose()
    this.zoning = null
    this.shapes?.dispose()
    this.effects?.dispose()
    this.doors = this.zones = this.shapes = this.placed = this.effects = null
  }

  private updateEffects(seconds: number) {
    const { effects, loader } = this
    if (!effects || !loader) return
    if (this.emitting !== loader.emittingVersion) {
      this.emitting = loader.emittingVersion
      for (const { path, isBare } of loader.emitting) if (isBare) void effects.read(splitSkin(path).name)
      effects.change()
    }
    effects.update(seconds, () => this.bareEffects(loader))
  }

  /** Where those are that are all there is of a prefab. */
  private *bareEffects(loader: PropLoader): Iterable<PlacedEffect> {
    let key = 0
    for (const { path, placements, isBare } of loader.emitting) {
      if (!isBare) continue
      const { name } = splitSkin(path)
      for (const { matrix: m } of placements) yield { key: key++, path: name, position: [m[12], m[13], m[14]], matrix: () => new THREE.Matrix4().fromArray(m as number[]) }
    }
  }

  private doorsOf(placed: PlacedPrefabs, keys: Iterable<number>) {
    const doors: PlacedDoor[] = []
    for (const key of keys) {
      const path = placed.pathOf(key)
      if (isDoorPath(path)) doors.push({ key, path, position: placed.positionOf(key), matrix: () => placed.matrixOf(key), isTaken: () => this.live?.isTaken(key) ?? false })
    }
    return doors
  }

  private updateDoors(seconds: number, added: number[]) {
    const { scene, placed, shapes } = this
    if (!scene.walking || !placed || !shapes || !scene.client) {
      this.doors?.dispose()
      this.doors = null
      return
    }
    if (!this.doors) {
      const keys = [...placed.paths].filter(isDoorPath).flatMap((path) => placed.keysOf(path))
      this.doors = new Doors(this.doorsOf(placed, keys), scene, scene.client, (lifted) => placed.lift(lifted), shapes, this.events.onAim)
    } else if (added.length) this.doors.add(this.doorsOf(placed, added))
    this.doors.update(seconds)
  }

  private updateZones() {
    const { scene, placed, loader } = this
    // On foot the map looks the way it does in the game.
    const isShown = this.settings.zones && !scene.walking && !this.isTidy
    if (this.zones) this.zones.group.visible = isShown
    if (!isShown || !placed || !loader || !scene.client) return
    if (!this.zones) {
      this.zones = new ZoneLayer(scene.client, () => (this.isZonesDirty = true))
      this.zones.setRange(this.settings.zoneRange)
      scene.root.add(this.zones.group)
      this.zonesChecked = 0
    }
    const { zones } = this
    const now = performance.now()
    while (this.zoning && performance.now() - now < ZONE_WORK) {
      if (this.zoning.next().done) this.zoning = null
    }
    if (this.zoning || now - this.zonesChecked < ZONE_TIME) return
    this.zonesChecked = now
    for (const path of placed.paths) {
      if (loader.isUnseen(path)) void zones.read(path)
      else if (loader.isSeen(path)) void zones.read(path, true)
    }
    if (!this.isZonesDirty) return
    this.isZonesDirty = false
    this.zoning = zones.set([...placed.paths].flatMap((path) => (zones.has(path) ? placed.keysOf(path).map((key) => ({ key, path, matrix: placed.matrixOf(key) })) : [])))
  }

  private spot(): Spot | null {
    const { field, walking, camera } = this.scene
    if (!field) return null
    const at = walking ? camera.position : this.isOver && !this.navigation.isFlying ? this.scene.pickTerrain(this.pointer) : null
    if (!at) return null
    const [x, z] = [at.x, -at.z]
    // There is no land there, so it's the water, or its floor from below.
    if (field.isOutlying(x, z)) return { position: [x, at.y, z], slope: 0 }
    const [left, , bottom] = field.position
    if (x < left || z < bottom || x > left + field.size[0] || z > bottom + field.size[2]) return null
    const step = field.size[0] / field.heightRes
    const rise = Math.hypot(field.heightAt(x + step, z) - field.heightAt(x - step, z), field.heightAt(x, z + step) - field.heightAt(x, z - step)) / (2 * step)
    return { position: [x, walking ? at.y : field.heightAt(x, z), z], slope: Math.atan(rise) * THREE.MathUtils.RAD2DEG }
  }

  dispose() {
    this.edit?.dispose()
    this.edit = null
    this.live?.dispose()
    this.live = null
    this.clear()
    this.navigation.dispose()
    this.scene.onFrame = null
    this.scene.isExtraSettled = () => true
    const canvas = this.scene.renderer.domElement
    canvas.removeEventListener('pointermove', this.onMove)
    canvas.removeEventListener('pointerleave', this.onLeave)
  }
}
