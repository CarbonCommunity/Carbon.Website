import * as THREE from 'three'
import { effectScope, watch } from 'vue'
import { mirrored } from '../../../map-editor/model/transform'
import { type Boxed, lineUp, snapBox, snapTo } from '../../../map-editor/render/box-snap'
import { Crowd } from '../../../map-editor/render/crowd'
import { DepthProbe, type Seen } from '../../../map-editor/render/depth-probe'
import { MoveHandle } from '../../../map-editor/render/move-handle'
import { type Mark, Outlines } from '../../../map-editor/render/outline'
import { dragEntities, type EntityMove, MOVED, type WorldPlace } from '../../../server/entity-tools'
import type { ServerConnection } from '../../../server/types'
import type { MapScene } from '../render/map-scene'
import type { Navigation } from '../render/navigation'
import type { EntityEditor, Moved, PickMode } from './entity-editor'
import { EntityGhost } from './entity-ghost'
import { EntityShapes, type MapParts, yawTurn } from './entity-shapes'

/** Pixels the pointer may move and still count as a click. */
const CLICK = 4
/** A click this soon after another one is a double click (ms). */
const DOUBLE = 420
/** How often what is under the pointer is looked up (ms). */
const HOVER_EVERY = 45
const PICKED = '#ffd54a'
/** More than these are marked with boxes instead of their edges. */
const MOST_OUTLINED = 100
/** Things move by themselves here, and what is around them goes along. With more of them only this often (ms). */
const FEW = 60
const MANY_EVERY = 250
/** The server hears this often where something is that is dragged, and a bit less often for each more of them (ms). */
const TELL_EVERY = 100
const TELL_EACH = 1
/** It lets go of what nobody says anything about, so this often it hears it again (ms). */
const TELL_AGAIN = 1500
/** What is dragged goes from the picture of the map first, or it would be put onto itself. No longer than this (ms). */
const LIFT_TIME = 1200
/** Things this far around are looked at for sides to snap to (m). */
const NEAREST = 12
/** A surface this steep is a wall: what is put there faces away from it (the upward part of its normal). */
const WALL = 0.5
/** These stay on the water, and don't go to its ground. */
const FLOATS = /boat|rhib|kayak|submarine|\/sub\/|buoy|tugboat|swim/
const REACH = 1500
/** Room between a vehicle and its copy (m). */
const BESIDE = 0.6
const UP = new THREE.Vector3(0, 1, 0)

/** A place to put something, in the game's space. */
interface Spot {
  point: THREE.Vector3
  /** The way it looks there. Null for the land. */
  normal: THREE.Vector3 | null
}

interface Moving {
  ids: number[]
  /** In the game's space. */
  from: WorldPlace[]
  now: WorldPlace[]
  /** Which of them are people, who only turn sideways and stay as large as they are. */
  isPerson: boolean[]
  /** Above the ground, in metres. */
  heights: number[]
  /** Of the handle, in three.js space. */
  start: THREE.Matrix4
  /** From where the last one stands to the handle. */
  lift: THREE.Vector3
  /** The box around all of them, for sides to snap to. */
  room: Boxed | null
  /** What each turns and grows around. Null when that is the handle, for all. */
  around: THREE.Vector3[] | null
  floats: boolean
  isCopy: boolean
  crowd: Crowd | null
  since: number
  toldAt: number
  /** What the server heard last. Null while it still has them where they were. */
  told: WorldPlace[] | null
  isStale: boolean
  isMoved: boolean
  isFlush: boolean
  isTilted: boolean
  isEnding: boolean
  isCancelled: boolean
  sticksAt: THREE.Vector2 | null
  surface: THREE.Vector3 | null
}

export interface ToolParts {
  scene: MapScene
  navigation: Navigation
  editor: EntityEditor
  connection: () => ServerConnection
  parts: () => MapParts
  /** To a place in three.js space, from far enough to see `reach` metres around it. */
  flyTo: (target: THREE.Vector3, reach: number) => void
}

const yawOf = (turn: THREE.Quaternion) => {
  const ahead = new THREE.Vector3(0, 0, 1).applyQuaternion(turn)
  return Math.atan2(ahead.x, ahead.z) * THREE.MathUtils.RAD2DEG
}
const vectorOf = ({ position }: WorldPlace) => new THREE.Vector3().fromArray(position)
const turnOf = ({ rotation }: WorldPlace) => new THREE.Quaternion().fromArray(rotation)
const placeAt = (position: THREE.Vector3, rotation: THREE.Quaternion, scale: number): WorldPlace => ({ position: position.toArray(), rotation: rotation.toArray() as WorldPlace['rotation'], scale })

/** Selects, moves and spawns the entities of a server on its map, the way the Map Editor does with its objects. There while somebody edits. */
export class EntityTool {
  readonly shapes: EntityShapes
  private readonly scene: MapScene
  private readonly navigation: Navigation
  private readonly editor: EntityEditor
  private readonly probe: DepthProbe
  private readonly mover: MoveHandle
  private readonly outlines: Outlines
  private readonly hoverMark: Mark
  private readonly copyMark: Mark
  private readonly picks: Mark
  private readonly ghost: EntityGhost
  private readonly frame = document.createElement('div')
  private readonly scope = effectScope()
  private readonly raycaster = new THREE.Raycaster()
  private readonly pointer = new THREE.Vector2()
  private isOver = false
  private isCtrl = false
  private isShift = false
  private wasShift = false
  private press: { x: number; y: number; isDrag: boolean; mode: PickMode } | null = null
  /** Where the arrows, rings or cubes were pressed. */
  private gizmoPress: { x: number; y: number } | null = null
  private moving: Moving | null = null
  /** Where the button went down with something in the hand. Dragging from there turns it. */
  private anchor: { spot: Spot; facing: number | null } | null = null
  private markedAt = 0
  private isMarkOld = true
  private isDisposed = false

  constructor(private readonly parts: ToolParts) {
    const { scene, navigation, editor } = parts
    this.scene = scene
    this.navigation = navigation
    this.editor = editor
    this.shapes = new EntityShapes(parts.parts)
    this.probe = new DepthProbe(scene)
    this.outlines = new Outlines(scene)
    this.hoverMark = this.outlines.add('#ffffff', 1.5)
    this.copyMark = this.outlines.add('#7fd0ee', 1.5)
    this.picks = this.outlines.add(PICKED)
    scene.root.add(this.hoverMark.boxes.mesh, this.copyMark.boxes.mesh, this.picks.boxes.mesh)
    scene.onDrawn = () => this.outlines.draw()
    const canvas = scene.renderer.domElement
    const container = canvas.parentElement!
    this.mover = new MoveHandle(scene, container, editor.snap, { onStart: this.start, onMove: () => this.moving && (this.moving.isStale = true), onEnd: this.end, isSticking: () => this.isSticking })
    this.ghost = new EntityGhost(scene.root, () => parts.parts().shapes, () => {
      const { x, z } = scene.controls.target
      return scene.field?.dominantBiome(x, -z)
    })
    this.frame.className = 'map-editor-frame'
    this.frame.hidden = true
    container.append(this.frame)
    navigation.hasTools = true
    canvas.addEventListener('pointerdown', this.onDown, true)
    canvas.addEventListener('pointermove', this.onMove)
    window.addEventListener('pointerup', this.onUp)
    canvas.addEventListener('pointercancel', this.onUp)
    canvas.addEventListener('pointerleave', this.onLeave)
    canvas.addEventListener('dblclick', this.onDouble)
    canvas.addEventListener('wheel', this.onWheel, { capture: true, passive: false })
    window.addEventListener('keydown', this.onHeld)
    window.addEventListener('keyup', this.onHeld)
    editor.holder = { placeOf: (id) => this.shapes.placeOf(id), hold: (moves) => this.hold(moves), accept: (moves) => this.accept(moves), release: (ids) => this.live?.release(ids) }
    editor.focus = () => this.focus()
    editor.ground = () => this.ground()
    editor.copyHere = () => this.copyHere()
    editor.dragOver = (event) => {
      this.isOver = !!event && document.elementFromPoint(event.clientX, event.clientY) === canvas
      if (event && this.isOver) this.aim(event)
      return this.isOver && this.ghost.isThere
    }
    editor.drop = (event) => {
      editor.dragOver(event)
      const spot = this.isOver ? this.spotAt(this.pointer, true) : null
      if (spot) this.spawn(spot)
    }
    this.scope.run(() => {
      watch([editor.selection, editor.gizmo, editor.inHand, () => editor.snap.pivot, () => editor.snap.space], () => (this.isMarkOld = true))
      watch(editor.selection, () => this.forget())
      watch(editor.inHand, () => {
        this.anchor = null
        this.mover.readout.hide()
        this.forget()
      })
    })
  }

  private get live() {
    return this.parts.parts().live
  }

  /** Those of what is selected that are around here. */
  private get selected() {
    const { live } = this
    return live ? [...this.editor.selection.value].filter((id) => live.feed.entities.has(id)) : []
  }

  // Every frame.

  /** Before anything else is drawn or moved. */
  begin() {
    this.probe.poll()
  }

  update() {
    this.stick()
    this.follow()
    const { peephole } = this.scene.occlusion
    if (this.isOver || this.press) peephole.copy(this.pointer)
    else peephole.set(Infinity, Infinity)
    this.showGhost()
    this.hover()
    const now = performance.now()
    if (!this.moving && (this.isMarkOld || now - this.markedAt > MANY_EVERY || this.isAnyMoving)) this.showSelection(now)
    if (this.moving) this.tell(now)
    for (const { boxes } of [this.picks, this.copyMark]) boxes.update()
  }

  /** Something that is selected goes its own way, and the lines around it have to go along. */
  private get isAnyMoving() {
    const { live, editor: { selection: { value: ids } } } = this
    return !!live && ids.size <= FEW && [...ids].some((id) => !live.isStill(id))
  }

  /** What the camera goes around, in three.js space. */
  middle() {
    const { selected } = this
    return selected.length ? this.toScene(this.centerOf(selected)) : null
  }

  /** Flies to what is selected. */
  private focus() {
    const { selected } = this
    if (!selected.length) return
    const all = this.boxAround(selected)
    this.parts.flyTo(this.toScene(all.getCenter(new THREE.Vector3())), all.getSize(new THREE.Vector3()).length() / 2)
  }

  /** The models are about to be gone, as Rust's folder was closed or another one opened. */
  dropModels() {
    this.cancel()
    for (const mark of [this.picks, this.hoverMark, this.copyMark]) mark.clear()
    this.ghost.take('')
    this.isMarkOld = true
  }

  private toScene({ x, y, z }: THREE.Vector3) {
    return new THREE.Vector3(x, y, -z)
  }

  // What is under the pointer.

  private mapRay(ndc: THREE.Vector2) {
    this.raycaster.setFromCamera(ndc, this.scene.camera)
    const { origin, direction } = this.raycaster.ray
    return new THREE.Ray(this.toScene(origin), this.toScene(direction))
  }

  private groundAt(x: number, z: number, floats = false) {
    const field = this.scene.field!
    return floats ? field.surfaceAt(x, z) : field.heightAt(x, z)
  }

  /** The way the land looks somewhere. */
  private slopeAt(x: number, z: number) {
    const field = this.scene.field!
    const step = field.size[0] / field.heightRes
    return new THREE.Vector3(field.heightAt(x - step, z) - field.heightAt(x + step, z), 2 * step, field.heightAt(x, z - step) - field.heightAt(x, z + step)).normalize()
  }

  /** Where something would be put: on whatever is there. In every frame it goes by what the graphics card said last, as waiting for it would hold everything up. */
  private spotAt(ndc: THREE.Vector2, isExact: boolean, without: ReadonlySet<number> = NONE, floats = FLOATS.test(this.editor.inHand.value)): Spot | null {
    const { field, camera } = this.scene
    if (!field) return null
    const seen = isExact ? this.probe.surfaceAt(ndc) : this.probe.surfaceSoon(ndc)
    const ray = this.mapRay(ndc)
    const far = seen ? seen.point.distanceTo(camera.position) : REACH
    const water = floats || !seen ? this.scene.pickTerrain(ndc) : null
    const moving = this.shapes.touchMoving(ray, Math.min(far, water?.distanceTo(camera.position) ?? Infinity) + 0.01, without)
    if (moving) return moving
    if (water && (!seen || water.distanceTo(camera.position) < far + 1)) return { point: this.toScene(water), normal: null }
    if (!seen) return null
    const point = this.toScene(seen.point)
    // The land is drawn less exactly further away, so there its own height is better.
    const height = field.heightAt(point.x, point.z)
    if (Math.abs(point.y - height) > 0.03 + far * 0.003) return { point, normal: this.toScene(seen.normal) }
    return { point: point.setY(height), normal: null }
  }

  /** Lines and handles don't write any depth, so they aren't in the way. */
  private async pickSeen(seen: Seen[]) {
    const rays = seen.map((x) => this.mapRay(x.ndc))
    for (const [i, { point }] of seen.entries()) {
      const at = point && this.toScene(point)
      const id = await this.shapes.pick(rays[i], at, at ? this.groundAt(at.x, at.z) : 0)
      if (id !== null) return id
    }
    return null
  }

  private hovered: number | null = null
  private readonly hoverAt = new THREE.Vector2(9, 9)
  private readonly hoverFrom = new THREE.Matrix4()
  private hoverTime = 0

  private forget() {
    this.hoverAt.set(9, 9)
  }

  private get canHover() {
    return this.isOver && !this.press && !this.moving && !this.navigation.isFlying && !this.mover.gizmo.axis && !this.editor.inHand.value
  }

  /** Shows what a click would select. It never waits: the answer comes a few frames later. */
  private hover() {
    if (!this.canHover) {
      if (this.hovered !== null) this.setHovered(null)
      return this.forget()
    }
    // What moves goes along with it.
    if (this.hovered !== null) this.mark(this.hoverMark, this.editor.selection.value.has(this.hovered) ? [] : [this.hovered])
    const now = performance.now()
    const { matrixWorld } = this.scene.camera
    if (now - this.hoverTime < (this.hoverAt.equals(this.pointer) && this.hoverFrom.equals(matrixWorld) ? HOVER_EVERY * 5 : HOVER_EVERY)) return
    this.hoverTime = now
    const at = this.pointer.clone()
    const from = matrixWorld.clone()
    void this.probe.aroundLater(at).then(async (seen) => {
      if (!seen || this.isDisposed) return
      const id = await this.pickSeen(seen)
      if (this.isDisposed || !this.canHover) return
      this.hoverAt.copy(at)
      this.hoverFrom.copy(from)
      this.setHovered(id)
    })
  }

  private setHovered(id: number | null) {
    this.hovered = id
    this.mark(this.hoverMark, id === null || this.editor.selection.value.has(id) ? [] : [id])
    this.scene.renderer.domElement.classList.toggle('over', id !== null)
  }

  // The mouse.

  private readonly onHeld = (event: KeyboardEvent) => {
    this.isCtrl = event.ctrlKey || event.metaKey
    this.isShift = event.shiftKey
  }

  private aim(event: PointerEvent) {
    this.isCtrl = event.ctrlKey || event.metaKey
    this.isShift = event.shiftKey
    const { left, top, width, height } = this.scene.renderer.domElement.getBoundingClientRect()
    this.pointer.set(((event.clientX - left) / width) * 2 - 1, 1 - ((event.clientY - top) / height) * 2)
  }

  private get pointerOnScreen() {
    const { clientWidth, clientHeight } = this.scene.renderer.domElement
    return { x: (this.pointer.x * 0.5 + 0.5) * clientWidth, y: (0.5 - this.pointer.y * 0.5) * clientHeight }
  }

  private readonly onDown = (event: PointerEvent) => {
    if (event.button !== 0 || event.pointerType === 'touch') return
    this.aim(event)
    this.wasShift = event.shiftKey
    const { gizmo } = this.mover
    // It only knows what is under the pointer once that has moved.
    if (gizmo.object) gizmo.pointerHover(this.pointer as unknown as PointerEvent)
    if (gizmo.object && gizmo.axis) return void (this.gizmoPress = { x: event.clientX, y: event.clientY })
    this.scene.renderer.domElement.setPointerCapture(event.pointerId)
    this.press = { x: event.clientX, y: event.clientY, isDrag: false, mode: event.shiftKey ? 'add' : this.isCtrl ? 'toggle' : 'set' }
    if (!this.editor.inHand.value) return
    const spot = this.spotAt(this.pointer, true)
    this.anchor = spot && { spot, facing: null }
  }

  private readonly onMove = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return
    this.aim(event)
    this.isOver = true
    const { press } = this
    if (!press) return
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > CLICK) press.isDrag = true
    if (!press.isDrag) return
    if (this.anchor) return this.face()
    if (this.editor.inHand.value) return
    const { left, top } = this.scene.renderer.domElement.getBoundingClientRect()
    this.frame.hidden = false
    Object.assign(this.frame.style, { left: `${Math.min(press.x, event.clientX) - left}px`, top: `${Math.min(press.y, event.clientY) - top}px`, width: `${Math.abs(press.x - event.clientX)}px`, height: `${Math.abs(press.y - event.clientY)}px` })
  }

  private readonly onLeave = () => (this.isOver = false)

  private readonly onUp = (event: PointerEvent) => {
    if (event.button !== 0) return
    const { press, gizmoPress, anchor } = this
    this.gizmoPress = null
    if (gizmoPress && !event.shiftKey && !event.ctrlKey && !event.metaKey && Math.hypot(event.clientX - gizmoPress.x, event.clientY - gizmoPress.y) <= CLICK) {
      this.aim(event)
      // The arrows lie over what was just picked, and a click there again still gets at what is behind.
      return void setTimeout(() => !this.moving && !this.isDisposed && this.click('set', true))
    }
    if (!press) return
    this.aim(event)
    this.press = null
    this.anchor = null
    this.frame.hidden = true
    if (event.type === 'pointercancel') return
    if (this.editor.inHand.value) return void (anchor && this.spawn(anchor.spot, anchor.facing))
    if (press.isDrag) this.selectBox(press, event)
    else void this.click(press.mode)
  }

  private readonly onDouble = () => {
    if (!this.editor.inHand.value && this.editor.selection.value.size) this.editor.focus?.()
  }

  /** What was under the last click, to get at what is behind it with the next one. */
  private clicked: { x: number; y: number; time: number; id: number | null; behind: number[] | null; from: THREE.Matrix4 } | null = null

  private async click(mode: PickMode, isAgainOnly = false) {
    const { editor, clicked } = this
    const { x, y } = this.pointerOnScreen
    const time = performance.now()
    const from = this.scene.camera.matrixWorld
    const isAgain = mode === 'set' && !!clicked && clicked.id !== null && Math.hypot(clicked.x - x, clicked.y - y) < CLICK && editor.selection.value.has(clicked.id) && clicked.from.equals(from)
    if (isAgainOnly && !isAgain) return
    if (isAgain && time - clicked.time < DOUBLE) return void (clicked.time = time)
    let id: number | null
    let behind: number[] | null = null
    if (isAgain) {
      const ground = this.scene.pickTerrain(this.pointer)
      behind = clicked.behind ?? (await this.shapes.through(this.mapRay(this.pointer), ground ? ground.distanceTo(this.scene.camera.position) + 0.5 : REACH))
      if (!behind.includes(clicked.id!)) behind.unshift(clicked.id!)
      id = behind[(behind.indexOf(clicked.id!) + 1) % behind.length]
    } else id = await this.pickSeen(this.probe.around(this.pointer))
    if (this.isDisposed) return
    this.clicked = { x, y, time, id, behind, from: from.clone() }
    if (id !== null) editor.select([id], mode)
    else if (mode === 'set') editor.select([])
  }

  /** All whose middle is in a box between two points of the page. What is on something else goes along with that. */
  private selectBox(from: { x: number; y: number; mode: PickMode }, to: PointerEvent) {
    const { live, scene: { camera, renderer, controls } } = this
    if (!live) return
    const { left, top, width, height } = renderer.domElement.getBoundingClientRect()
    const [x0, x1] = [Math.min(from.x, to.clientX) - left, Math.max(from.x, to.clientX) - left]
    const [y0, y1] = [Math.min(from.y, to.clientY) - top, Math.max(from.y, to.clientY) - top]
    const far = Math.max(150, camera.position.distanceTo(controls.target) * 2.5)
    const seen = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    const at = new THREE.Vector3()
    const found: number[] = []
    for (const [id, entity] of live.feed.entities) {
      if (entity.parent || this.shapes.isInvisible(entity)) continue
      const { x, y, z } = entity.place.position
      at.set(x, y, -z)
      if (at.distanceTo(camera.position) > far || at.clone().sub(camera.position).dot(camera.getWorldDirection(new THREE.Vector3())) < 0.1) continue
      at.applyMatrix4(seen)
      const [px, py] = [(at.x * 0.5 + 0.5) * width, (0.5 - at.y * 0.5) * height]
      if (px >= x0 && px <= x1 && py >= y0 && py <= y1) found.push(id)
    }
    this.editor.select(found, from.mode)
  }

  // What is selected.

  private mark(mark: Mark, ids: number[], places?: WorldPlace[]) {
    const { live } = this
    const found = ids.flatMap((id, i) => {
      const entity = live?.feed.entities.get(id)
      const matrix = entity && this.shapes.matrixOf(id, places?.[i])
      return matrix ? [{ entity, matrix }] : []
    })
    if (!found.length) return mark.clear()
    const { shapes } = this.parts.parts()
    const looks = shapes && this.scene.loader && found.length <= MOST_OUTLINED ? found.map((x) => this.shapes.lookOf(x.entity)) : null
    mark.set(found.length, (i, matrix) => {
      matrix.copy(found[i].matrix)
      return this.shapes.boxOf(found[i].entity)
    }, looks, (look, count) => shapes!.hold(look, count, this.scene.field?.dominantBiome(found[0].matrix.elements[12], found[0].matrix.elements[14])))
  }

  private showSelection(now = performance.now()) {
    this.markedAt = now
    this.isMarkOld = false
    const { selected, mover, editor } = this
    this.mark(this.picks, selected)
    // While something moves the handles by hovering over them, they stay the same.
    const mode = editor.gizmo.value
    const people = selected.filter((id) => this.shapes.entity(id)!.person).length
    if (!selected.length || editor.inHand.value || (mode === 'scale' && people === selected.length)) return mover.hide()
    const { gizmo, object } = mover
    // People only turn sideways.
    gizmo.showX = gizmo.showZ = mode !== 'turn' || people < selected.length
    const { pivot, space } = editor.snap
    const last = this.shapes.placeOf(selected.at(-1)!)
    if (!last) return mover.hide()
    object.position.copy(this.toScene(pivot === 'center' ? this.centerOf(selected) : vectorOf(last)))
    object.quaternion.identity()
    object.scale.set(1, 1, 1)
    // Of several, the last one says which way it is turned.
    if (selected.length === 1 || space === 'local') object.quaternion.setFromRotationMatrix(mirrored(new THREE.Matrix4().makeRotationFromQuaternion(turnOf(last))))
    mover.show(mode, space === 'local' || mode === 'scale')
  }

  /** The middle of all of them, in the game's space. */
  private centerOf(ids: number[]) {
    return this.boxAround(ids).getCenter(new THREE.Vector3())
  }

  private boxAround(ids: number[]) {
    const all = new THREE.Box3()
    for (const id of ids) {
      const matrix = this.shapes.matrixOf(id)
      if (matrix) all.union(this.shapes.boxOf(this.shapes.entity(id)!).applyMatrix4(matrix))
    }
    return all
  }

  // Moving.

  private get isSticking() {
    return this.isCtrl && this.mover.isFree
  }

  private readonly start = () => {
    const { live, editor } = this
    const start = this.mover.begin(this.pointer)
    if (!live) return
    const ids = editor.roots(this.selected)
    const from = ids.map((id) => this.shapes.placeOf(id)!)
    const isPerson = ids.map((id) => !!this.shapes.entity(id)!.person)
    const floats = ids.every((id) => FLOATS.test(this.shapes.entity(id)!.look.path))
    const foot = vectorOf(this.shapes.placeOf(this.selected.at(-1)!)!)
    // With Ctrl as well, Shift tilts it.
    const isCopy = this.wasShift && !this.isSticking
    const moving: Moving = {
      ids, from, now: from, isPerson, floats, start, isCopy,
      heights: from.map(({ position: [x, y, z] }) => y - this.groundAt(x, z, floats)),
      lift: this.mover.object.position.clone().sub(this.toScene(foot)),
      room: this.roomOf(ids),
      around: editor.snap.pivot === 'center' || ids.length === 1 ? null : from.map(vectorOf),
      crowd: null, since: performance.now(), toldAt: 0, told: null,
      isStale: false, isMoved: false, isFlush: false, isTilted: false, isEnding: false, isCancelled: false, sticksAt: null, surface: null,
    }
    this.moving = moving
    this.setHovered(null)
    const { shapes } = this.parts.parts()
    if (!isCopy || !shapes) return
    void Crowd.of(ids.map((id) => this.shapes.lookOf(this.shapes.entity(id)!)), (path, count) => shapes.hold(path, count, this.scene.field?.dominantBiome(foot.x, foot.z))).then((crowd) => {
      if (this.moving !== moving) return crowd.release()
      moving.crowd = crowd
      crowd.place(this.matricesOf(moving))
      return crowd.add(this.scene.root)
    })
  }

  private matricesOf({ ids, now }: Moving) {
    return ids.map((id, i) => this.shapes.matrixOf(id, now[i]) ?? new THREE.Matrix4())
  }

  private roomOf(ids: number[]): Boxed | null {
    const boxes = ids.flatMap((id) => {
      const entity = this.shapes.entity(id)!
      const matrix = this.shapes.matrixOf(id)
      return matrix ? [{ matrix, box: snapBox(entity.look.path, this.shapes.boxOf(entity)) }] : []
    })
    if (boxes.length < 2) return boxes[0] ?? null
    const all = new THREE.Box3()
    for (const { box, matrix } of boxes) all.union(box.clone().applyMatrix4(matrix))
    const middle = all.getCenter(new THREE.Vector3()).setY(all.min.y)
    return { matrix: new THREE.Matrix4().setPosition(middle), box: all.translate(middle.clone().negate()) }
  }

  /** With Ctrl, what is held by its middle goes to the surface under the pointer. With Shift too, it turns to stand on that, be it a slope, a wall or a roof. */
  private stick() {
    const { moving, live } = this
    if (!moving || !live) return
    if (!moving.isEnding) {
      moving.sticksAt = this.isSticking ? this.pointer : null
      moving.isTilted = this.isSticking && this.isShift
    }
    const { sticksAt } = moving
    if (!sticksAt) return
    if (!moving.isCopy) {
      // From here on something else draws it, and it isn't in the way of itself.
      this.hold(this.movesOf(moving))
      if (performance.now() - moving.since < LIFT_TIME && !moving.ids.every((id) => live.isLifted(id))) return
    }
    const spot = Math.abs(sticksAt.x) <= 1 && Math.abs(sticksAt.y) <= 1 ? this.spotAt(sticksAt, moving.isEnding, moving.isCopy ? NONE : this.familyOf(moving.ids), moving.floats) : null
    if (spot) {
      moving.surface = spot.normal
      this.mover.object.position.copy(this.toScene(spot.point)).add(moving.lift)
      moving.isStale = true
    }
    if (moving.isEnding) this.end()
  }

  /** With all that is on them. */
  private familyOf(ids: number[]) {
    const all = new Set(ids)
    for (const [id, { parent }] of this.live!.feed.entities) if (parent && all.has(parent.id)) all.add(id)
    return all
  }

  /** What is held goes where the handle is. Once a frame at most. */
  private follow() {
    const { moving, mover } = this
    if (!moving?.isStale) return
    moving.isStale = false
    moving.isMoved = true
    const { snap, gizmo: { value: mode } } = this.editor
    mover.applyTyped()
    const isSideways = mode === 'move' && !moving.sticksAt && !mover.gizmo.axis?.includes('Y')
    const isAlongGround = isSideways && snap.followsGround
    moving.isFlush = false
    if (mode === 'move' && snap.toObjects && !moving.sticksAt && !mover.isFine && mover.readout.number === null) this.pullToOthers(moving, isAlongGround)
    mover.object.updateMatrix()
    mover.showReadout(this.pointerOnScreen)
    // What the handle did, in the game's space.
    const step = mirrored(new THREE.Matrix4().multiplyMatrices(mover.object.matrix, moving.start.clone().invert()))
    const turned = new THREE.Quaternion().setFromRotationMatrix(step)
    const by = new THREE.Vector3().setFromMatrixPosition(mirrored(mover.object.matrix)).sub(new THREE.Vector3().setFromMatrixPosition(mirrored(moving.start)))
    const middle = new THREE.Vector3().setFromMatrixPosition(mirrored(moving.start))
    // Each keeps its form: the server knows one size of it.
    const grown = mover.object.scale.toArray().find((x) => Math.abs(x - 1) > 1e-6) ?? 1
    // Along the object, each goes around its own sides by as much as the handle did around its.
    const facing = snap.space === 'local' ? new THREE.Quaternion().setFromRotationMatrix(mirrored(moving.start)) : null
    const upright = moving.isTilted && moving.sticksAt && moving.surface ? new THREE.Quaternion().setFromUnitVectors(UP.clone().applyQuaternion(turnOf(moving.from.at(-1)!)), moving.surface) : null
    const foot = this.toScene(mover.object.position.clone().sub(moving.lift))
    moving.now = moving.from.map((from, i) => {
      const position = vectorOf(from)
      const rotation = turnOf(from)
      const around = moving.around?.[i] ?? middle
      if (mode === 'scale') return moving.isPerson[i] ? from : placeAt(position.sub(around).multiplyScalar(grown).add(around), rotation, Math.min(100, Math.max(0.01, from.scale * grown)))
      if (mode === 'turn') {
        const turn = turned.clone()
        if (facing && moving.around) {
          const own = rotation.clone().multiply(facing.clone().invert())
          turn.premultiply(own).multiply(own.invert())
        }
        return placeAt(position.sub(around).applyQuaternion(turn).add(around), this.standing(turn.multiply(rotation), moving.isPerson[i]), from.scale)
      }
      position.add(by)
      if (isAlongGround && !moving.isFlush) position.y = this.groundAt(position.x, position.z, moving.floats) + moving.heights[i]
      if (upright && !moving.isPerson[i]) return placeAt(position.sub(foot).applyQuaternion(upright).add(foot), upright.clone().multiply(rotation), from.scale)
      const leans = moving.isTilted || (snap.leans && !moving.isFlush && (isSideways || moving.sticksAt))
      return placeAt(position, leans && !moving.isPerson[i] ? this.leaned(from, position, moving) : rotation, from.scale)
    })
    if (!moving.isCopy) {
      this.hold(this.movesOf(moving))
      return this.mark(this.picks, moving.ids, moving.now)
    }
    moving.crowd?.place(this.matricesOf(moving))
    this.mark(this.copyMark, moving.ids, moving.now)
  }

  private standing(turn: THREE.Quaternion, isPerson: boolean) {
    return isPerson ? yawTurn(yawOf(turn)) : turn
  }

  /** Turns something the way the ground goes where it is now. What stood straight up or already leaned keeps the way it looks. */
  private leaned(from: WorldPlace, { x, y, z }: THREE.Vector3, moving: Moving) {
    const own = turnOf(from)
    const stood = UP.clone().applyQuaternion(own)
    const was = this.slopeAt(from.position[0], from.position[2])
    const before = moving.isTilted ? stood : stood.distanceTo(was) < stood.distanceTo(UP) ? was : UP
    const isOnLand = !moving.sticksAt || Math.abs(y - this.groundAt(x, z)) < 0.05
    return new THREE.Quaternion().setFromUnitVectors(before, isOnLand ? this.slopeAt(x, z) : UP).multiply(own)
  }

  /** How close is close enough to snap to: about the same on screen from near and far. */
  private reachAt(at: THREE.Vector3) {
    return Math.min(2.5, Math.max(0.3, this.scene.camera.position.distanceTo(this.toScene(at)) * 0.025))
  }

  /** Sides of what is dragged snap to those of what is around it. */
  private pullToOthers(moving: Moving, isAlongGround: boolean) {
    const { room } = moving
    if (!room) return
    const { object, gizmo } = this.mover
    const axis = gizmo.axis ?? ''
    object.updateMatrix()
    const matrix = mirrored(new THREE.Matrix4().multiplyMatrices(object.matrix, moving.start.clone().invert())).multiply(room.matrix)
    const at = new THREE.Vector3().setFromMatrixPosition(matrix)
    const start = new THREE.Vector3().setFromMatrixPosition(room.matrix)
    const rise = isAlongGround ? this.groundAt(at.x, at.z, moving.floats) - this.groundAt(start.x, start.z, moving.floats) : 0
    matrix.elements[13] += rise
    const size = room.box.getSize(new THREE.Vector3()).length() * matrix.getMaxScaleOnAxis()
    const by = snapTo({ matrix, box: room.box }, this.shapes.boxesNear(at, NEAREST + size / 2, moving.isCopy ? NONE : this.familyOf(moving.ids)), this.reachAt(at))
    if (!by) return
    by.y += rise
    by.z *= -1
    if (axis.length === 1) {
      // Held by one arrow, it only goes that way.
      const way = this.mover.wayOf(axis)
      if (!isAlongGround) by.copy(way.multiplyScalar(by.dot(way)))
      else by.set(way.x * by.dot(way), by.y, way.z * by.dot(way))
    } else if (!axis.includes('Y') && !isAlongGround) by.y = 0
    object.position.add(by)
    moving.isFlush = true
  }

  /** What is new about where they are. */
  private movesOf({ ids, now, from, isPerson, around }: Moving): Moved[] {
    const mode = this.editor.gizmo.value
    return ids.map((id, i) => {
      const { position, rotation } = from[i]
      const isElsewhere = now[i].position.some((x, k) => Math.abs(x - position[k]) > 1e-5)
      const isTurned = Math.abs(turnOf(now[i]).dot(new THREE.Quaternion().fromArray(rotation))) < 1 - 1e-9
      let parts = mode === 'move' || (isElsewhere && !around) ? MOVED.position : 0
      if (mode === 'turn' || isTurned) parts |= MOVED.rotation
      if (mode === 'scale' && !isPerson[i]) parts |= MOVED.scale
      return { id, parts, place: now[i], from: from[i] }
    }).filter((x) => x.parts)
  }

  /** They are here already, before the server says so. */
  private hold(moves: EntityMove[]) {
    const { live } = this
    for (const { id, place } of moves) {
      const isPerson = !!live?.feed.entities.get(id)?.person
      const rotation = turnOf(place)
      live?.hold(id, { position: vectorOf(place), rotation }, place.scale, isPerson ? yawOf(rotation) : null)
    }
  }

  /** Where they are now comes with everything else that moves, but not every Carbon tells of a new size where no player has been. */
  private accept(moves: EntityMove[]) {
    for (const { id, parts, place } of moves) if (parts & MOVED.scale) this.live?.setScale(id, place.scale)
  }

  /** The server hears where they are while they are on their way, and so do the players around. */
  private tell(now: number) {
    const { moving } = this
    if (!moving || moving.isCopy || !moving.isMoved) return
    const { ids, toldAt } = moving
    const isNews = moving.told !== moving.now
    if (now - toldAt < (isNews ? TELL_EVERY + ids.length * TELL_EACH : TELL_AGAIN)) return
    moving.toldAt = now
    moving.told = moving.now
    try {
      dragEntities(this.parts.connection(), this.movesOf(moving))
    } catch {
      // Not connected: that shows by itself, and where they are let go of comes with an answer.
    }
  }

  private readonly end = () => {
    const { moving, editor, mover } = this
    if (!moving) return mover.end()
    const { isCancelled, isCopy, ids } = moving
    if (this.isSticking && !moving.isEnding && !isCancelled) {
      // The last bit of the way, or a click too short to have shown anything yet.
      Object.assign(moving, { isEnding: true, sticksAt: this.pointer.clone(), isTilted: this.isShift })
      return
    }
    if (moving.isStale && !isCancelled) this.follow()
    mover.end()
    this.moving = null
    this.isMarkOld = true
    this.copyMark.clear()
    moving.crowd?.release()
    const names = { move: 'Move', turn: 'Turn', scale: 'Scale' }
    if (isCopy) {
      if (moving.isMoved && !isCancelled) void editor.copy(ids.map((id, i) => ({ id, place: moving.now[i] })))
      return
    }
    // The server had them somewhere else already.
    if (isCancelled && moving.told) void editor.put(this.movesOf({ ...moving, now: moving.from }).map((x) => ({ ...x, parts: x.parts | MOVED.position })))
    else if (isCancelled || !moving.isMoved) this.live?.release(ids)
    else void editor.move(names[editor.gizmo.value], this.movesOf(moving))
  }

  private cancel() {
    if (!this.moving) return
    this.moving.isCancelled = true
    this.mover.release()
  }

  /** By a step of the snapping, sideways the way the camera looks. */
  private nudge(code: string) {
    const { snap } = this.editor
    const step = snap.isOn || snap.space === 'grid' ? snap.move : 0.1
    const by = new THREE.Vector3()
    if (code === 'PageUp' || code === 'PageDown') by.y = code === 'PageUp' ? step : -step
    else {
      const [side, ahead] = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[code] ?? [0, 0]
      if (!side && !ahead) return false
      // Straight along the map, whichever way is closest.
      const look = this.scene.camera.getWorldDirection(new THREE.Vector3())
      const isNorth = Math.abs(look.z) >= Math.abs(look.x)
      const [x, z] = isNorth ? [0, -Math.sign(look.z) || 1] : [Math.sign(look.x), 0]
      by.set((x * ahead + z * side) * step, 0, (z * ahead - x * side) * step)
    }
    const ids = this.editor.roots(this.selected)
    if (!ids.length || this.moving) return false
    const moves = ids.map((id) => {
      const from = this.shapes.placeOf(id)!
      return { id, parts: MOVED.position, from, place: placeAt(vectorOf(from).add(by), turnOf(from), from.scale) }
    })
    void this.editor.move('Move', moves, 'nudge')
    return true
  }

  /** Down or up to the land, or the water for boats. What has its origin in its middle stands on its lowest side. */
  private ground() {
    const ids = this.editor.roots(this.selected)
    if (!ids.length || this.moving) return
    const moves = ids.map((id) => {
      const from = this.shapes.placeOf(id)!
      const entity = this.shapes.entity(id)!
      const at = vectorOf(from)
      const box = this.shapes.boxOf(entity).applyMatrix4(this.shapes.matrixOf(id)!)
      // A little of it is in the ground on purpose, like the legs of a barricade.
      const below = Math.max(0, at.y - box.min.y)
      at.y = this.groundAt(at.x, at.z, FLOATS.test(entity.look.path)) + (below > (box.max.y - box.min.y) * 0.3 ? below : 0)
      return { id, parts: MOVED.position, from, place: placeAt(at, turnOf(from), from.scale) }
    })
    void this.editor.move('Move to the ground', moves)
  }

  /** Another one of each in the same place, to be dragged from there. Vehicles would push each other away, so those are next to them. */
  copyHere() {
    void this.editor.copy(this.editor.roots(this.selected).map((id) => {
      const place = this.shapes.placeOf(id)!
      const entity = this.shapes.entity(id)!
      if (entity.look.kind !== 'vehicle') return { id, place }
      const turn = turnOf(place)
      const wide = this.shapes.boxOf(entity).getSize(new THREE.Vector3()).x * place.scale + BESIDE
      return { id, place: placeAt(vectorOf(place).add(new THREE.Vector3(wide, 0.3, 0).applyQuaternion(turn)), turn, place.scale) }
    }))
  }

  // Spawning.

  /** Where what is in the hand would stand, with everything that pulls it into place. */
  private aimed({ point, normal }: Spot, facing: number | null): WorldPlace {
    const { snap, turn } = this.editor
    const at = point.clone()
    if (snap.isOn) {
      at.set(Math.round(at.x / snap.move) * snap.move, at.y, Math.round(at.z / snap.move) * snap.move)
      if (!normal) at.y = this.groundAt(at.x, at.z, FLOATS.test(this.editor.inHand.value))
    }
    // On a wall it looks away from that.
    if (normal && normal.y < WALL) {
      const away = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(normal, new THREE.Vector3(), UP))
      return placeAt(at, away.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), turn.value * THREE.MathUtils.DEG2RAD)), 1)
    }
    const yaw = facing ?? turn.value
    const { bounds } = this.ghost
    if (snap.toObjects && bounds) {
      const box = snapBox(this.editor.inHand.value, bounds)
      const next = lineUp({ at, turn: yaw, scale: 1, box }, this.shapes.boxesNear(at, NEAREST + box.getSize(new THREE.Vector3()).length() / 2, NONE), this.reachAt(at))
      if (next) return placeAt(at.add(next.by), yawTurn(next.turn), 1)
    }
    const rotation = yawTurn(yaw)
    if (snap.leans) rotation.premultiply(new THREE.Quaternion().setFromUnitVectors(UP, normal ?? this.slopeAt(at.x, at.z)))
    return placeAt(at, rotation, 1)
  }

  private showGhost() {
    const { inHand } = this.editor
    this.ghost.take(inHand.value)
    const spot = !inHand.value || this.navigation.isFlying ? null : (this.anchor?.spot ?? (this.isOver ? this.spotAt(this.pointer, false) : null))
    if (!spot) return this.ghost.put(null)
    const { position, rotation } = this.aimed(spot, this.anchor?.facing ?? null)
    this.ghost.put(new THREE.Matrix4().compose(new THREE.Vector3().fromArray(position), new THREE.Quaternion().fromArray(rotation), new THREE.Vector3(1, 1, 1)))
  }

  /** Dragging away from where the button went down turns it that way. */
  private face() {
    const { anchor } = this
    const to = this.scene.pickTerrain(this.pointer)
    if (!anchor || !to || (anchor.spot.normal && anchor.spot.normal.y < WALL)) return
    const { point } = anchor.spot
    const [x, z] = [to.x - point.x, -to.z - point.z]
    if (Math.hypot(x, z) < 0.05) return
    const { isOn, turn } = this.editor.snap
    const facing = Math.atan2(x, z) * THREE.MathUtils.RAD2DEG
    anchor.facing = isOn ? Math.round(facing / turn) * turn : facing
    const here = this.pointerOnScreen
    this.mover.readout.show(`${Math.round((anchor.facing + 360) % 360)}°`, here.x, here.y, 1)
  }

  private spawn(spot: Spot, facing: number | null = null) {
    this.mover.readout.hide()
    void this.editor.spawn(this.editor.inHand.value, this.aimed(spot, facing))
  }

  /** With Shift the wheel turns what is in the hand. */
  private readonly onWheel = (event: WheelEvent) => {
    const { inHand, turn, snap } = this.editor
    if (!inHand.value || !event.shiftKey || this.navigation.isFlying) return
    event.preventDefault()
    event.stopImmediatePropagation()
    turn.value = (((turn.value + Math.sign(event.deltaY || event.deltaX) * (snap.isOn ? snap.turn : 5)) % 360) + 360) % 360
  }

  /** The right button without having looked around. */
  letGo() {
    this.editor.inHand.value = ''
  }

  // The keys.

  /** Gives whether a key was for the tools. */
  pressKey(event: KeyboardEvent): boolean {
    const { editor, moving } = this
    const isCtrl = event.ctrlKey || event.metaKey
    if (moving && !isCtrl) {
      if (event.key === 'Escape') this.cancel()
      else if (event.key === 'Enter') this.mover.release()
      else if (this.mover.type(event.key)) moving.isStale = true
      else return !event.altKey && !/^Shift|^F\d/.test(event.key)
      return true
    }
    if (moving) return event.key !== 'Control' && event.key !== 'Shift'
    if (this.navigation.isFlying) return false
    if (isCtrl) {
      if (event.code === 'KeyZ' && !event.shiftKey) void editor.undo()
      else if (event.code === 'KeyY' || event.code === 'KeyZ') void editor.redo()
      else if (event.code === 'KeyD' && !event.repeat) this.copyHere()
      else return this.nudge(event.code)
      return true
    }
    if (event.shiftKey || event.altKey || event.repeat) return false
    const { snap, gizmo } = editor
    switch (event.code) {
      case 'KeyW': gizmo.value = 'move'; break
      case 'KeyE': gizmo.value = 'turn'; break
      case 'KeyR': gizmo.value = 'scale'; break
      case 'KeyN': snap.isOn = !snap.isOn; break
      case 'KeyJ': snap.toObjects = !snap.toObjects; break
      case 'KeyZ': snap.pivot = snap.pivot === 'pivot' ? 'center' : 'pivot'; break
      case 'KeyX': snap.space = ({ global: 'local', local: 'grid', grid: 'global' } as const)[snap.space]; break
      case 'Delete': void editor.remove(); break
      case 'End': this.ground(); break
      case 'KeyF':
        if (!editor.selection.value.size) return false
        editor.focus?.()
        break
      case 'Escape':
        if (editor.inHand.value) this.letGo()
        else if (editor.selection.value.size) editor.select([])
        else return false
        break
      default: return false
    }
    return true
  }

  dispose() {
    this.isDisposed = true
    this.cancel()
    this.scope.stop()
    const { editor, navigation, scene } = this
    editor.holder = null
    editor.focus = editor.ground = editor.copyHere = null
    editor.dragOver = () => false
    editor.drop = () => {}
    navigation.hasTools = false
    scene.onDrawn = null
    scene.occlusion.peephole.set(Infinity, Infinity)
    const canvas = scene.renderer.domElement
    canvas.classList.remove('over')
    canvas.removeEventListener('pointerdown', this.onDown, true)
    canvas.removeEventListener('pointermove', this.onMove)
    window.removeEventListener('pointerup', this.onUp)
    canvas.removeEventListener('pointercancel', this.onUp)
    canvas.removeEventListener('pointerleave', this.onLeave)
    canvas.removeEventListener('dblclick', this.onDouble)
    canvas.removeEventListener('wheel', this.onWheel, true)
    window.removeEventListener('keydown', this.onHeld)
    window.removeEventListener('keyup', this.onHeld)
    this.frame.remove()
    this.mover.dispose()
    this.ghost.dispose()
    for (const { boxes } of [this.picks, this.hoverMark, this.copyMark]) boxes.mesh.removeFromParent()
    this.outlines.dispose()
    this.probe.dispose()
  }
}

const NONE: ReadonlySet<number> = new Set()
