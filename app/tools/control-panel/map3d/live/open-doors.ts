import * as THREE from 'three'
import type { AssetClient } from '../../../rust-files/client'
import type { DoorData, DoorMove } from '../../../rust-files/door'
import type { EffectSound } from '../../../rust-files/effect'
import type { MapScene } from '../render/map-scene'
import type { Shapes } from '../render/shapes'
import { matrixOf } from './boxes'
import type { LiveEntity } from './live-feed'
import { reachOf } from './kinds'
import type { Poses } from './poses'

/** Each is a few draws of its own, so there is an end to how many stand open. The rest look shut. */
const MOST = 60
/** Farther away than this they aren't drawn (m). */
const RANGE = 260
/** A door swings farther than its box says. */
const SWING = 2

type Model = NonNullable<Awaited<ReturnType<Shapes['holdRig']>>>

interface OpenDoor {
  entity: LiveEntity
  /** The prefab with the skin it has. */
  look: string
  model: Model | null
  data: DoorData | null
  /** What it's doing, or null once that is over. */
  move: DoorMove | null
  isShutting: boolean
  time: number
  heard: number
  drawn: number | null
  at: THREE.Vector3
}

/** Doors that stand open, or are on their way. The shut ones are like everything else that stands still. */
export class OpenDoors {
  private readonly all = new Map<number, OpenDoor>()
  private isGone = false
  isMoving = false

  constructor(
    private readonly scene: MapScene,
    private readonly poses: Poses,
    private readonly client: AssetClient,
    private readonly shapes: Shapes,
    private readonly lookOf: (entity: LiveEntity) => string,
    private readonly play: (sounds: EffectSound[], at: THREE.Vector3) => void,
    private readonly onShown: (id: number) => void,
    /** It's shut again, or can't be shown any other way. */
    private readonly onShut: (id: number, isForGood: boolean) => void
  ) {}

  /** `isNews`: it was opened just now, and people see it swing. */
  open(entity: LiveEntity, isNews: boolean) {
    const known = this.all.get(entity.id)
    const look = this.lookOf(entity)
    if (known) {
      known.entity = entity
      known.drawn = null
      if (known.look !== look) {
        known.look = look
        void this.load(known, false)
      }
      if (known.isShutting) {
        known.isShutting = false
        this.start(known, known.data!.open)
      }
      if (known.model) this.onShown(entity.id)
      return
    }
    if (this.all.size >= MOST) return this.onShut(entity.id, true)
    const door: OpenDoor = { entity, look, model: null, data: null, move: null, isShutting: false, time: 0, heard: 0, drawn: null, at: new THREE.Vector3() }
    this.all.set(entity.id, door)
    void this.load(door, isNews)
  }

  /** Swings it shut. False when there is nothing to swing, or once it's done. */
  shut(entity: LiveEntity) {
    const door = this.all.get(entity.id)
    if (!door) return false
    door.entity = entity
    door.drawn = null
    if (door.isShutting) return door.move !== null
    if (!door.model) {
      this.drop(entity.id)
      return false
    }
    door.isShutting = true
    this.start(door, door.data!.close)
    return true
  }

  /** Also when it gets another skin. Until that is there it shows the way it was. */
  private async load(door: OpenDoor, isNews: boolean) {
    const { look, entity: { shown: { path } } } = door
    const [data, model] = await Promise.all([this.client.door(path).catch(() => null), this.shapes.holdRig(look).catch(() => null)])
    if (this.isGone || this.all.get(door.entity.id) !== door || door.look !== look) return model?.release()
    if (!data || !model) {
      model?.release()
      if (door.model) return
      this.all.delete(door.entity.id)
      return this.onShut(door.entity.id, true)
    }
    if (door.model) this.takeAway(door.model)
    Object.assign(door, { data, model, drawn: null })
    this.scene.root.add(model.group)
    if (isNews) this.start(door, data.open)
    else if (door.move) {
      model.rig.use(door.move.clip, data.below)
      model.rig.pose(door.time)
    }
    else {
      model.rig.use(data.open.clip, data.below)
      model.rig.pose(data.open.clip.duration)
      this.scene.props.version++
    }
    this.onShown(door.entity.id)
  }

  private start(door: OpenDoor, move: DoorMove) {
    door.move = move
    door.time = door.heard = 0
    door.model!.rig.use(move.clip, door.data!.below)
    door.model!.rig.pose(0)
  }

  update(seconds: number, time: number) {
    const { camera, environment: { movingShadows } } = this.scene
    this.isMoving = false
    for (const [id, door] of this.all) {
      const { model, entity, move } = door
      if (!model) continue
      const isElsewhere = door.drawn === null || door.drawn < this.poses.movedAt(id)
      if (isElsewhere) {
        const place = this.poses.at(id, time)
        if (!place) continue
        matrixOf(place, entity.scale, model.group.matrix)
        model.group.matrixWorldNeedsUpdate = true
        door.at.copy(place.position)
        door.drawn = time
      }
      const { x, y, z } = door.at
      model.group.visible = Math.hypot(x - camera.position.x, y - camera.position.y, -z - camera.position.z) < RANGE
      if (!isElsewhere && !move) continue
      movingShadows.move(model.group, center.set(x, y, -z), (reachOf(entity.shown) + SWING) * entity.scale)
      if (!move) continue
      this.isMoving = true
      door.time += seconds
      model.rig.pose(door.time)
      while (door.heard < move.sounds.length && move.sounds[door.heard].time <= door.time) this.play(move.sounds[door.heard++].sounds, door.at)
      if (door.time < move.clip.duration) continue
      door.move = null
      // From here on it's part of the shadows of all that stands still.
      movingShadows.remove(model.group)
      this.scene.props.version++
      if (door.isShutting) this.onShut(id, false)
    }
  }

  has(id: number) {
    return this.all.has(id)
  }

  /** How many are still to come. */
  get left() {
    let left = 0
    for (const { model } of this.all.values()) if (!model) left++
    return left
  }

  drop(id: number) {
    const door = this.all.get(id)
    if (!door) return
    this.all.delete(id)
    if (door.model) this.takeAway(door.model)
  }

  private takeAway(model: Model) {
    this.scene.environment.movingShadows.remove(model.group)
    model.release()
    this.scene.props.version++
  }

  clear() {
    for (const id of [...this.all.keys()]) this.drop(id)
  }

  dispose() {
    this.isGone = true
    this.clear()
  }
}

const center = new THREE.Vector3()
