import * as THREE from 'three'
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js'
import { effectScope, shallowRef, watchEffect } from 'vue'
import type { MapScene } from '../../control-panel/map3d/render/map-scene'
import type { Axis } from '../model/arrange'
import type { HandleMode, Snap } from '../model/snap'
import { Readout } from './readout'

/** How much slower everything that is dragged goes with Ctrl. */
const FINE = 0.1
const NAMES = ['x', 'y', 'z'] as const
const MODES = { move: 'translate', turn: 'rotate', scale: 'scale' } as const

/** With what three.js keeps to itself. */
type Controls = TransformControls & { _getPointer: (event: PointerEvent) => { x: number; y: number; button: number }; pointStart: THREE.Vector3; pointEnd: THREE.Vector3 }

interface HandleEvents {
  onStart: () => void
  onMove: () => void
  onEnd: () => void
  /** With Ctrl, what is held by its middle goes onto what is under the pointer, and not by steps. */
  isSticking: () => boolean
}

/**
 * The arrows, rings and cubes that move, turn and scale things, with everything a drag of them goes by: even steps, slower with Ctrl,
 * a typed number, and what it says next to the pointer. Whoever has it decides what goes along.
 */
export class MoveHandle {
  /** What is dragged, in three.js space. */
  readonly object = new THREE.Object3D()
  readonly gizmo: TransformControls
  readonly readout: Readout
  /** Ctrl was held during this drag. It stays that way until the end, or things would jump back to the larger steps. */
  private readonly fine = shallowRef(false)
  /** Where it takes the pointer to be, and where that took hold of it. */
  private readonly held = new THREE.Vector2()
  private readonly from = new THREE.Vector2()
  /** Where it was before the drag. Null when nothing is dragged. */
  private start: THREE.Matrix4 | null = null
  /** Points of a road have no size of their own, and can't be put onto things. */
  private isPoints = false
  private gridHeight = 0
  private readonly scope = effectScope()

  constructor(
    private readonly scene: MapScene,
    container: HTMLElement,
    private readonly snap: Snap,
    private readonly events: HandleEvents
  ) {
    const { controls, renderer, camera } = scene
    this.gizmo = new TransformControls(camera, renderer.domElement)
    this.gizmo.setSize(0.9)
    scene.scene.add(this.object, this.gizmo.getHelper())
    this.gizmo.addEventListener('dragging-changed', ({ value }) => {
      controls.enabled = !value
      if (value) return events.onStart()
      events.onEnd()
      this.fine.value = false
    })
    this.gizmo.addEventListener('objectChange', () => {
      this.inSteps()
      if (this.gizmo.mode === 'scale') this.grow()
      events.onMove()
    })
    this.slowDown()
    this.readout = new Readout(container)
    this.scope.run(() => watchEffect(() => {
      // Moving goes by steps in inSteps().
      const { isOn, turn, scale } = this.steps
      this.gizmo.setRotationSnap(isOn ? turn * THREE.MathUtils.DEG2RAD : null)
      this.gizmo.setScaleSnap(isOn ? scale : null)
    }))
  }

  get isFine() {
    return this.fine.value
  }

  /** Held by its middle, it follows the pointer in all directions. */
  get isFree() {
    return this.gizmo.axis === 'XYZ' && this.gizmo.mode === 'translate'
  }

  /** `isAlong` turns it the way the object is turned. */
  show(mode: HandleMode, isAlong: boolean) {
    this.gizmo.attach(this.object)
    this.gizmo.setMode(MODES[mode])
    this.gizmo.setSpace(isAlong ? 'local' : 'world')
  }

  hide() {
    this.gizmo.detach()
  }

  /** Call when a drag starts. Gives where the handle is. */
  begin(pointer: THREE.Vector2) {
    this.object.updateMatrix()
    this.from.copy(pointer)
    this.start = this.object.matrix.clone()
    return this.start
  }

  /** The same for points of a road, whose handle is this far above them. */
  beginPoints(pointer: THREE.Vector2, height: number) {
    this.isPoints = true
    this.gridHeight = height
    return this.begin(pointer)
  }

  end() {
    this.start = null
    this.isPoints = false
    this.gridHeight = 0
    this.readout.hide()
  }

  /** What Snap goes by, with a tenth of it for fine moves. */
  private get steps() {
    const { isOn, move, turn, scale } = this.snap
    const by = this.fine.value ? FINE : 1
    return { isOn, move: move * by, turn: turn * by, scale: scale * by }
  }

  /** With Ctrl the handle follows the pointer only a tenth of the way. It goes on from there without it. */
  private slowDown() {
    const gizmo = this.gizmo as Controls
    const last = new THREE.Vector2()
    const getPointer = gizmo._getPointer
    gizmo._getPointer = (event) => {
      const real = getPointer(event)
      const { held } = this
      // Held by its middle, Ctrl puts things onto what is under the pointer.
      if (!gizmo.dragging || (this.start && !this.isPoints && this.isFree)) held.set(real.x, real.y)
      else {
        const isFine = event.ctrlKey || event.metaKey
        if (isFine && !this.fine.value && (real.x !== last.x || real.y !== last.y)) this.fine.value = true
        const by = isFine ? FINE : 1
        held.x += (real.x - last.x) * by
        held.y += (real.y - last.y) * by
      }
      last.set(real.x, real.y)
      return { x: held.x, y: held.y, button: real.button }
    }
  }

  /** Moves by even steps from where it was, or with Grid from line to line of the map. */
  private inSteps() {
    const { object, gizmo, start } = this
    const { isOn, move } = this.steps
    const { space } = this.snap
    if (!start || gizmo.mode !== 'translate' || this.events.isSticking() || !(isOn || space === 'grid')) return
    const axis = gizmo.axis ?? ''
    const from = new THREE.Vector3(0, this.gridHeight, 0)
    if (space !== 'grid') from.setFromMatrixPosition(start)
    const turned = new THREE.Quaternion()
    if (gizmo.space === 'local') turned.setFromRotationMatrix(start)
    const by = object.position.clone().sub(from).applyQuaternion(turned.clone().invert())
    for (const [i, name] of NAMES.entries()) if (axis.includes('XYZ'[i])) by[name] = Math.round(by[name] / move) * move
    object.position.copy(by.applyQuaternion(turned).add(from))
  }

  /** The controls go by how far from the middle the pointer took hold, so close to it sizes explode. This goes by how far it moved. */
  private grow() {
    const { object, start, held, from: took } = this
    const gizmo = this.gizmo as Controls
    const { isOn, scale: step } = this.steps
    const { camera, renderer } = this.scene
    const axis = gizmo.axis ?? ''
    if (!start || this.isPoints) return
    const sized = (by: number) => Math.max(isOn ? step : 0.01, isOn ? Math.round(by / step) * step : by)
    if (axis === 'XYZ') {
      const { clientWidth, clientHeight } = renderer.domElement
      const pixels = ((held.x - took.x) * clientWidth + (held.y - took.y) * clientHeight) / 2
      object.scale.setScalar(sized(2 ** (pixels / 150)))
      return
    }
    // As far as an arm of the handle is long makes it twice as large.
    const arm = (camera.position.distanceTo(object.position) * Math.min(1.9 * Math.tan((camera.fov * Math.PI) / 360) / camera.zoom, 7) * gizmo.size) / 8
    const turned = object.quaternion.clone().invert()
    const from = gizmo.pointStart.clone().applyQuaternion(turned)
    const to = gizmo.pointEnd.clone().applyQuaternion(turned)
    for (const [i, name] of NAMES.entries()) object.scale[name] = axis.includes('XYZ'[i]) ? sized(1 + ((to[name] - from[name]) * (from[name] < 0 ? -1 : 1)) / arm) : 1
  }

  /** The direction of an arrow of the handle, in three.js space. */
  wayOf(axis: string) {
    const way = new THREE.Vector3(axis === 'X' ? 1 : 0, axis === 'Y' ? 1 : 0, axis === 'Z' ? 1 : 0)
    return this.gizmo.space === 'local' && this.start ? way.applyQuaternion(new THREE.Quaternion().setFromRotationMatrix(this.start)) : way
  }

  /** Goes by the number typed while dragging, instead of what the mouse says. */
  applyTyped() {
    const { object, start, gizmo } = this
    const { number: value } = this.readout
    const axis = gizmo.axis ?? ''
    if (value === null || !start) return
    if (gizmo.mode === 'translate' && axis.length === 1) {
      // The map has z the other way around.
      object.position.setFromMatrixPosition(start).addScaledVector(this.wayOf(axis), axis === 'Z' ? -value : value)
    } else if (gizmo.mode === 'rotate' && axis.length === 1) {
      const turn = new THREE.Quaternion().setFromAxisAngle(this.wayOf(axis), (axis === 'Z' ? value : -value) * THREE.MathUtils.DEG2RAD)
      object.quaternion.setFromRotationMatrix(start).premultiply(turn)
    } else if (gizmo.mode === 'scale' && value > 0) {
      for (const [i, name] of NAMES.entries()) object.scale[name] = axis.includes('XYZ'[i]) ? value : 1
    }
  }

  /** Says how far it is from where it was, next to the pointer (px from the corner of the picture). */
  showReadout({ x, y }: { x: number; y: number }) {
    const { object, start, gizmo } = this
    if (!start) return
    const name = gizmo.axis ?? ''
    const axis = name.length === 1 && 'XYZ'.includes(name) ? ('XYZ'.indexOf(name) as Axis) : null
    let text: string
    if (gizmo.mode === 'translate') {
      const by = object.position.clone().sub(new THREE.Vector3().setFromMatrixPosition(start))
      const far = axis === null ? by.length() : by.dot(this.wayOf(name)) * (name === 'Z' ? -1 : 1)
      text = `${far.toFixed(this.isFine ? 3 : 2)} m`
    } else if (gizmo.mode === 'rotate') {
      const from = new THREE.Quaternion().setFromRotationMatrix(start)
      const turn = object.quaternion.clone().multiply(from.invert())
      if (turn.w < 0) turn.set(-turn.x, -turn.y, -turn.z, -turn.w)
      const angle = 2 * Math.acos(Math.min(1, turn.w)) * THREE.MathUtils.RAD2DEG
      const sign = axis === null ? 1 : Math.sign(this.wayOf(name).dot(new THREE.Vector3(turn.x, turn.y, turn.z))) * (name === 'Z' ? 1 : -1)
      text = `${(angle * sign).toFixed(this.isFine ? 2 : 1)}°`
    } else {
      const { x: a, y: b, z: c } = object.scale
      text = `× ${(Math.max(a, b, c) === 1 ? Math.min(a, b, c) : Math.max(a, b, c)).toFixed(2)}`
    }
    this.readout.show(text, x, y, axis)
  }

  /** Takes a key as a part of a number, if there is only one thing that can stand for. */
  type(key: string) {
    return (this.gizmo.axis?.length === 1 || this.gizmo.mode === 'scale') && this.readout.type(key)
  }

  /** Lets go of it, as if the button had been. */
  release() {
    this.gizmo.pointerUp(null)
  }

  dispose() {
    this.scope.stop()
    this.readout.dispose()
    this.gizmo.detach()
    this.gizmo.getHelper().removeFromParent()
    this.object.removeFromParent()
    this.gizmo.dispose()
  }
}
