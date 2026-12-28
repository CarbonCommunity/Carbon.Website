import * as THREE from 'three'
import type { MapScene } from '../../control-panel/map3d/render/map-scene'
import type { HeldShape } from '../../control-panel/map3d/render/shapes'
import { Placing, RAISED, REACH, type Spot } from '../../building/placing'
import { Solids } from '../../building/solids'
import type { Editor } from '../editor'
import type { Vec3 } from '../format/world-file'
import type { MapDocument } from '../model/document'
import { rotationOf } from '../model/transform'
import { sliceAt } from '../model/wheel'
import { BlockGhost } from './block-ghost'
import type { GuideLook } from './block-guide'

/** Looking at nothing, sockets this far away are still found (m). */
const SKY = 120
/** How far in front of the eyes a block is on foot, as long as nothing is closer (m). */
const ARM = 4
/** The mouse went this far on foot, and picks a part of the wheel (pixels). */
const PULL = 24
/** It never goes farther from the middle, so turning back is quick. */
const LONGEST = 160

/** What the tool needs of the view it is part of. */
interface Stage {
  scene: MapScene
  editor: Editor
  document: () => MapDocument | null
  hold: (look: string, over: GuideLook['over']) => Promise<HeldShape | null>
  /** From the eye through the pointer, in the map's space. */
  ray: () => THREE.Ray
  isOnGround: (spot: Vec3) => boolean
  /** The object under the pointer. */
  pick: () => Promise<number | null>
}

/** Puts down building blocks by the rules of the game, and changes them with the hammer. */
export class BuildTool {
  private readonly ghost: BlockGhost
  private readonly placing: Placing
  private solids: Solids | null = null
  private spot: Spot | null = null
  private last = ''
  /** The right button is down. */
  private isHeld = false

  constructor(private readonly stage: Stage) {
    this.ghost = new BlockGhost(stage.scene.root, stage.hold)
    this.placing = new Placing(stage.editor.blocks.built, {
      ground: (x, z) => {
        const document = stage.document()!
        return Math.max(Math.abs(x), Math.abs(z)) > document.size / 2 ? null : document.heightAt(x, z)
      },
      solidOf: ({ key, look }) => this.solids?.get(stage.editor.blocks.lookOf(key) ?? look.path) ?? null,
    })
  }

  get isActive() {
    return this.stage.editor.tool.value === 'build' && !!this.stage.document()
  }

  get isPlanning() {
    return this.isActive && this.stage.editor.build.state.mode === 'plan'
  }

  get isHammering() {
    return this.isActive && this.stage.editor.build.state.mode === 'hammer'
  }

  /** Shows where the block would go. `at` is what is under the pointer. */
  update(at: Vec3 | null, isFree: boolean) {
    const { editor, scene } = this.stage
    const { build, blocks } = editor
    // Behind the open wheel everything stays the way it is.
    if (this.isActive && build.wheel.value) return
    const { value: block } = build.block
    if (!this.isPlanning || !isFree || !block) {
      this.spot = null
      this.last = ''
      build.problem.value = ''
      return this.ghost.hide()
    }
    const client = editor.client.value
    if (client && this.solids?.client !== client) this.solids = new Solids(client)
    const { origin, direction } = this.stage.ray()
    const { state } = build
    const look = build.look.value!
    const isOnFoot = scene.walking
    const seen = at ? Math.hypot(at[0] - origin.x, at[1] - origin.y, at[2] - origin.z) : SKY
    // On foot it floats in front of the hands when nothing is closer, so looking up or down sets how high it stands.
    const isFloating = isOnFoot && seen > ARM
    const distance = isFloating ? ARM : seen
    const lift = isOnFoot ? state.lift - RAISED : state.lift
    const key = [origin.x, origin.y, origin.z, direction.x, direction.y, direction.z, distance, state.path, look.path, state.turns, state.lift, state.isFree, state.color, blocks.version, this.solids?.version].join()
    if (key === this.last) return
    this.last = key
    const aim = { from: origin.toArray(), way: direction.toArray(), distance, isGround: isFloating || (!!at && (state.isFree || this.stage.isOnGround(at))) }
    let spot = this.placing.find(block, aim, state.turns * (block.turn || 90), lift, isOnFoot ? REACH : Infinity)
    // What only goes onto others is shown all the same, so there is something in the hand.
    const held = isFloating ? origin.clone().addScaledVector(direction, ARM).toArray() : at
    if (!spot && held) {
      const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(direction.x, direction.z) + state.turns * (block.turn || 90) * THREE.MathUtils.DEG2RAD)
      spot = { block, position: [held[0], held[1] + lift, held[2]], rotation: [turn.x, turn.y, turn.z, turn.w], problem: 'Goes onto other blocks' }
    }
    this.spot = spot
    build.problem.value = (!state.isFree && spot?.problem) || ''
    if (!spot) return this.ghost.hide()
    const { value: settings } = build.settings
    const name = blocks.lookAt({ key: -1, block, look, position: spot.position, rotation: spot.rotation, color: settings.device?.color ?? 0, hasPaper: [false, false] }, settings)
    // Without its parts, or with another look, it has to be shown again once they are read.
    if (!this.ghost.show(name ?? look.path, spot.position, spot.rotation, !build.problem.value) || !name) this.last = ''
  }

  /** The left button: puts the block down, or hits one with the hammer. Gives the key of what is new. */
  async use(): Promise<number | null> {
    const { build, blocks } = this.stage.editor
    const document = this.stage.document()
    if (!document) return null
    if (this.isHammering) {
      const key = await this.stage.pick()
      if (key !== null && blocks.built.get(key)) build.change(document, [key])
      return null
    }
    const { spot } = this
    if (!spot || (spot.problem && !build.state.isFree)) return null
    this.last = ''
    return build.place(document, { block: spot.block, position: spot.position, rotation: rotationOf(new THREE.Quaternion(...spot.rotation)) })
  }

  /** The right button: opens the menu of what is in the hand. */
  async openWheel(isOther: boolean) {
    const { editor, scene } = this.stage
    this.isHeld = true
    if (!this.isHammering) return editor.build.openWheel(isOther ? 'grades' : 'blocks', null, scene.walking)
    const key = await this.stage.pick()
    if (scene.walking && !this.isHeld) return
    if (key !== null && editor.blocks.built.get(key)) editor.build.openWheel('grades', key, scene.walking)
  }

  /** On foot the mouse is hidden, so it pulls away from the middle of the wheel. */
  pull(x: number, y: number) {
    const { build } = this.stage.editor
    const { value: wheel } = build.wheel
    if (!wheel?.pull) return
    const next = { x: wheel.pull.x + x, y: wheel.pull.y + y }
    const far = Math.hypot(next.x, next.y)
    if (far > LONGEST) Object.assign(next, { x: (next.x / far) * LONGEST, y: (next.y / far) * LONGEST })
    build.wheel.value = { ...wheel, pull: next, picked: far > PULL ? sliceAt(wheel.slices, next.x, next.y) : wheel.picked }
  }

  /** On foot it's only open for as long as the right button is held. As in the game, letting go changes nothing. */
  letGo() {
    this.isHeld = false
    const { wheel } = this.stage.editor.build
    if (wheel.value?.pull) wheel.value = null
  }

  finish() {
    this.stage.editor.build.finishWheel(this.stage.document())
  }

  clear() {
    this.spot = null
    this.last = ''
    this.ghost.clear()
  }

  dispose() {
    this.ghost.dispose()
  }
}
