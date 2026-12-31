import * as THREE from 'three'
import type { AssetClient } from '../../../rust-files/client'
import type { Gait } from '../../../rust-files/gait'
import type { FittedClip } from '../../../rust-files/render/rig'
import type { ClipData } from '../../../rust-files/unity/clip'
import type { MapScene } from '../render/map-scene'
import type { Shapes } from '../render/shapes'
import { AnimalMotion, clipsOf } from './animal-motion'
import { matrixOf } from './boxes'
import { reachOf } from './kinds'
import type { LiveEntity } from './live-feed'
import type { Poses } from './poses'

/** So many of those closest to the camera move, up to this far (m). The rest glide along, which nobody sees from there. */
const MOST = 24
const RANGE = 150
/** One that moves already stays until it's this much farther away than another, so that they don't take turns. */
const HOLD = 1.15
const CHOOSE_EVERY = 300
/** Closer than this it shows that one breathes. Farther away, only those that go somewhere need every frame (m). */
const CLOSE = 40
/** So many of them have shadows, up to this far (m). */
const MOST_SHADOWS = 10
const SHADOW_RANGE = 90
/** They reach out farther than their box says when they jump at someone. */
const LEAP = 1.5
/** How fast one goes is taken from where it was this long ago (ms). */
const PACE_OVER = 150
/** Faster than this nothing goes, it was put there (m/s). */
const FASTEST = 40
/** Turning this fast it leans into it as far as it can (degrees per second). */
const FULL_LEAN = 20
/** With this much water above its feet it swims (m). */
const AFLOAT = 0.5
/** The server has them walk on a coarse version of the land, up to this far off (m). Higher up they stand on something, or jump. */
const OFF_LAND = 0.7
/** They lean with the land under them, but no more than this (degrees). */
const STEEPEST = 30
/** How quickly they follow the land (per second). */
const SETTLE = 8

const HORSE = /\/horse\/[^/]*horse[^/]*\.prefab/

type Model = NonNullable<Awaited<ReturnType<Shapes['holdRig']>>> & { path: string; gait: Gait; motion: AnimalMotion; casters: THREE.Mesh[] }

interface Told {
  /** The hash of its name, or 0 for an end to the last one. */
  act: number
  /** The moment it began, by the clock of what is drawn. */
  at: number
}

interface Animal {
  entity: LiveEntity
  /** The prefab that `model` is made of, or will be. */
  path: string
  model: Model | null
  isWanted: boolean
  /** It's drawn here now, and not by anyone else. */
  isShown: boolean
  /** What it was told and didn't do yet. */
  told: Told[]
  /** Counts what it was told to do. What takes long to load may be over by then. */
  turn: number
  castsShadow: boolean
  away: number
  /** How far it's put below where the server has it, so that it stands on the land (m), and how far its nose points down there (degrees). */
  sink: number
  lean: number
}

const before = new THREE.Vector3()
const center = new THREE.Vector3()
const forward = new THREE.Vector3()
const sideways = new THREE.Vector3(1, 0, 0)
const leaning = new THREE.Quaternion()
const stand = { position: new THREE.Vector3(), rotation: new THREE.Quaternion() }
const sphere = new THREE.Sphere()

/** Animals close to the camera, walking and biting the way the game has them. */
export class LiveAnimals {
  private readonly all = new Map<number, Animal>()
  private readonly gaits = new Map<string, Promise<Gait | null>>()
  private readonly clips = new Map<string, Promise<ClipData | null>>()
  /** Prefabs that can't be shown this way. */
  private readonly stiff = new Set<string>()
  private readonly frustum = new THREE.Frustum()
  private readonly view = new THREE.Matrix4()
  private chosen = 0
  private isGone = false
  isMoving = false

  constructor(
    private readonly scene: MapScene,
    private readonly poses: Poses,
    private readonly client: AssetClient,
    private readonly shapes: Shapes,
    private readonly pathOf: (entity: LiveEntity) => string,
    /** Someone else has to draw it now, or doesn't anymore. */
    private readonly onChange: (id: number) => void,
    private readonly onShown: (id: number) => void
  ) {}

  /** Tells of one that is there. True when it's to be drawn here. */
  put(entity: LiveEntity) {
    if (entity.look.kind !== 'animal' && !HORSE.test(entity.shown.path)) return false
    const path = this.pathOf(entity)
    let animal = this.all.get(entity.id)
    if (!animal) this.all.set(entity.id, (animal = { entity, path, model: null, isWanted: false, isShown: false, told: [], turn: 0, castsShadow: false, away: Infinity, sink: 0, lean: 0 }))
    animal.entity = entity
    if (animal.path !== path) {
      animal.path = path
      // What it was before shows until then.
      if (animal.isWanted) void this.load(animal)
    }
    return animal.isWanted && animal.model !== null
  }

  /** It is drawn here from now on. */
  show(id: number) {
    const animal = this.all.get(id)
    if (!animal?.model) return
    if (!animal.isShown) {
      animal.isShown = true
      animal.sink = animal.lean = NaN
      animal.model.motion.settle()
    }
    this.onShown(id)
  }

  /** How many models are still to come. */
  get left() {
    let left = 0
    for (const { isWanted, model, path } of this.all.values()) if (isWanted && !model && !this.stiff.has(path)) left++
    return left
  }

  shows(id: number) {
    return this.all.get(id)?.isShown ?? false
  }

  /** Someone else draws it now. */
  hide(id: number) {
    const animal = this.all.get(id)
    if (!animal) return
    this.letGo(animal)
    // It may have come closer again meanwhile, and then it's chosen anew.
    animal.isWanted = false
  }

  tell(id: number, act: number, at: number) {
    const animal = this.all.get(id)
    // Whoever comes closer later doesn't have to see all it did.
    if (animal?.isShown) animal.told.push({ act, at })
  }

  /** A recording went elsewhere. */
  settle() {
    for (const animal of this.all.values()) {
      animal.told.length = 0
      animal.turn++
      animal.model?.motion.settle()
    }
  }

  update(seconds: number, time: number, interval: number) {
    const { camera } = this.scene
    const now = performance.now()
    if (now - this.chosen > CHOOSE_EVERY) this.choose(now, camera)
    this.isMoving = false
    this.frustum.setFromProjectionMatrix(this.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), THREE.WebGLCoordinateSystem, camera.reversedDepth)
    for (const [id, animal] of this.all) if (animal.model && animal.isShown) this.draw(id, animal, animal.model, seconds, time, interval)
  }

  private draw(id: number, animal: Animal, model: Model, seconds: number, time: number, interval: number) {
    const { poses, scene } = this
    const { entity, told } = animal
    const { group, motion } = model
    const over = Math.max(PACE_OVER, interval)
    const then = poses.at(id, time - over)
    if (!then) return
    before.copy(then.position)
    const yaw = yawOf(then.rotation)
    const place = poses.at(id, time)!
    const { x, y, z } = place.position
    const pace = Math.hypot(x - before.x, z - before.z) / (over / 1000)
    const turn = THREE.MathUtils.euclideanModulo(yawOf(place.rotation) - yaw + 180, 360) - 180
    const depth = (scene.field?.waterLevelAt(x, z) ?? -Infinity) - y
    this.settleOn(animal, place, depth > AFLOAT, seconds)
    matrixOf(stand, entity.scale, group.matrix)
    group.matrixWorldNeedsUpdate = true

    while (told.length && told[0].at <= time) void this.act(animal, model, told.shift()!, time)
    motion.update(seconds, {
      // What stands on a boat doesn't walk because that goes.
      walkSpeed: entity.parent || pace > FASTEST ? 0 : pace / entity.scale,
      turn: THREE.MathUtils.clamp(turn / (over / 1000) / FULL_LEAN, -1, 1),
      swimWeight: depth > AFLOAT ? 1 : 0,
    })
    const reach = (reachOf(entity.shown) + LEAP) * entity.scale
    group.visible = this.frustum.intersectsSphere(sphere.set(center.set(x, y, -z), reach))
    if (animal.castsShadow) scene.environment.movingShadows.move(group, center, reach)
    animal.away = center.distanceTo(scene.camera.position)
    this.isMoving ||= group.visible && (motion.isBusy || animal.away < CLOSE)
  }

  /** Where it stands on the land, in `stand`. */
  private settleOn(animal: Animal, { position, rotation }: Pick<typeof stand, 'position' | 'rotation'>, isAfloat: boolean, seconds: number) {
    const { field } = this.scene
    const { x, y, z } = position
    let sink = 0
    let lean = 0
    if (field && !isAfloat && !animal.entity.parent) {
      const above = y - field.heightAt(x, z)
      if (Math.abs(above) < OFF_LAND) {
        sink = above
        forward.set(0, 0, 0.5).applyQuaternion(rotation)
        const rise = field.heightAt(x + forward.x, z + forward.z) - field.heightAt(x - forward.x, z - forward.z)
        lean = THREE.MathUtils.clamp(-Math.atan(rise) * THREE.MathUtils.RAD2DEG, -STEEPEST, STEEPEST)
      }
    }
    const part = Number.isNaN(animal.sink) ? 1 : 1 - Math.exp(-seconds * SETTLE)
    animal.sink = part === 1 ? sink : animal.sink + (sink - animal.sink) * part
    animal.lean = part === 1 ? lean : animal.lean + (lean - animal.lean) * part
    stand.position.set(x, y - animal.sink, z)
    stand.rotation.copy(rotation).multiply(leaning.setFromAxisAngle(sideways, animal.lean * THREE.MathUtils.DEG2RAD))
  }

  private async act(animal: Animal, model: Model, { act, at }: Told, time: number) {
    const turn = ++animal.turn
    if (!act) return model.motion.stop()
    const { [act]: found } = model.gait.acts
    const asked = performance.now()
    const clip = found && (await this.clipOf(found.clip))
    if (clip && animal.model === model && animal.turn === turn) model.motion.act(this.fit(model, clip), found.pace, (time - at + performance.now() - asked) / 1000)
  }

  private readonly fitted = new WeakMap<Model, Map<ClipData, FittedClip>>()

  private fit(model: Model, clip: ClipData) {
    let own = this.fitted.get(model)
    if (!own) this.fitted.set(model, (own = new Map()))
    let fitted = own.get(clip)
    if (!fitted) own.set(clip, (fitted = model.rig.fit(clip, model.gait.below)))
    return fitted
  }

  /** Which ones move, and which of those have a shadow. */
  private choose(now: number, camera: THREE.PerspectiveCamera) {
    this.chosen = now
    const near: { id: number; animal: Animal; rank: number }[] = []
    for (const [id, animal] of this.all) {
      const place = this.poses.restOf(id)
      if (!place) continue
      const { x, y, z } = place.position
      animal.away = Math.hypot(x - camera.position.x, y - camera.position.y, -z - camera.position.z)
      const rank = animal.away / (animal.isWanted ? HOLD : 1)
      if (rank < RANGE && !this.stiff.has(animal.path)) near.push({ id, animal, rank })
    }
    const wanted = new Set(near.sort((a, b) => a.rank - b.rank).slice(0, MOST).map((x) => x.animal))
    let shadows = MOST_SHADOWS
    for (const { animal } of near) this.shade(animal, wanted.has(animal) && animal.isShown && animal.away < SHADOW_RANGE && shadows-- > 0)
    for (const [id, animal] of this.all) {
      if (wanted.has(animal) === animal.isWanted) continue
      animal.isWanted = !animal.isWanted
      if (animal.isWanted) {
        if (animal.model) this.onChange(id)
        else void this.load(animal)
      }
      // It stays until whoever is next shows it.
      else if (animal.isShown) this.onChange(id)
      else this.letGo(animal)
    }
  }

  /** What stands in the shadows of all that stands still would leave one behind. */
  private shade(animal: Animal, isOn: boolean) {
    if (animal.castsShadow === isOn || !animal.model) return
    animal.castsShadow = isOn
    for (const mesh of animal.model.casters) mesh.castShadow = isOn
    if (!isOn) this.scene.environment.movingShadows.remove(animal.model.group)
  }

  private async load(animal: Animal) {
    const { path, entity: { id } } = animal
    const model = await this.build(path).catch(() => null)
    if (this.isGone || this.all.get(id) !== animal || animal.path !== path || !animal.isWanted || animal.model?.path === path) return model?.release()
    if (!model) {
      this.stiff.add(path)
      return
    }
    const { isShown } = animal
    this.letGo(animal)
    animal.model = model
    animal.isShown = isShown
    model.group.visible = false
    this.scene.root.add(model.group)
    if (!isShown) this.onChange(id)
  }

  private async build(path: string): Promise<Model | null> {
    let pending = this.gaits.get(path)
    if (!pending) this.gaits.set(path, (pending = this.client.gait(path)))
    const gait = await pending
    if (!gait) return null
    const [held, clips] = await Promise.all([this.shapes.holdRig(path), Promise.all(clipsOf(gait.moves).map(async (key) => [key, await this.clipOf(key)] as const))])
    if (!held) return null
    const fitted = new Map(clips.flatMap(([key, clip]) => (clip ? [[key, held.rig.fit(clip, gait.below)] as const] : [])))
    if (fitted.size < clips.length) {
      held.release()
      return null
    }
    const casters: THREE.Mesh[] = []
    held.group.traverse((x) => {
      if (!(x as THREE.Mesh).isMesh || !x.castShadow) return
      casters.push(x as THREE.Mesh)
      x.castShadow = false
    })
    return { ...held, path, gait, casters, motion: new AnimalMotion(held.rig, gait.moves, fitted) }
  }

  private clipOf(key: string) {
    let pending = this.clips.get(key)
    if (!pending) this.clips.set(key, (pending = this.client.clip(key).catch(() => null)))
    return pending
  }

  private letGo(animal: Animal) {
    this.shade(animal, false)
    animal.model?.release()
    animal.model = null
    animal.isShown = false
    animal.told.length = 0
  }

  drop(id: number) {
    const animal = this.all.get(id)
    if (!animal) return
    this.all.delete(id)
    this.letGo(animal)
  }

  clear() {
    for (const id of [...this.all.keys()]) this.drop(id)
  }

  dispose() {
    this.isGone = true
    this.clear()
  }
}

/** Degrees, as the game counts them. */
function yawOf(rotation: THREE.Quaternion) {
  forward.set(0, 0, 1).applyQuaternion(rotation)
  return Math.atan2(forward.x, forward.z) * THREE.MathUtils.RAD2DEG
}
