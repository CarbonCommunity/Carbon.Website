import * as THREE from 'three'
import type { MeshData } from '../../../rust-files/unity/mesh'
import { isMirrored, turnAround } from '../../../rust-files/unity/mesh'
import { DRIFT_SAMPLES, type Mover } from '../../../rust-files/unity/motion'
import type { LightData, RenderItem, TemplateData } from '../../../rust-files/unity/scene-extract'
import type { Lamp, LocalLights } from './local-lights'
import type { MovingShadows } from './moving-shadows'
import type { PropLoader } from './prop-loader'
import { lodBand } from './prop-lod'
import type { Placement, PropRenderer } from './prop-renderer'
import { toGeometry } from './shapes'

/** How often it is looked at what is close enough (ms). */
const LOOK_EVERY = 200
/** Things are read when they are this much farther away than they show (m). */
const AHEAD = 40
/** What wasn't needed for this long goes (ms). */
const KEEP = 20_000
/** Lamps farther away than this stay where they are (m). */
const LAMP_RANGE = 90
/** The shadows of so many move, the ones that look largest first, up to this far (m). */
const MOST_SHADOWS = 10
const SHADOW_RANGE = 140
/** What looks smaller than this has none (its size by how far away it is). */
const SHADOW_LEAST = 0.02
/** Room for so many copies to begin with. */
const COPIES = 4

const NOTHING = new THREE.MeshBasicMaterial({ visible: false })

/** A mover with what never changes about it. */
interface Joint {
  mover: Mover
  above: THREE.Matrix4
  position: THREE.Vector3
  rotation: THREE.Quaternion
  scale: THREE.Vector3
  axis: THREE.Vector3
  /** Takes the root of the prefab to where the mover is at rest. */
  back: THREE.Matrix4
  /** From how things are at rest to how they are now, in the space of the prefab. */
  now: THREE.Matrix4
  parent: Joint | null
}

interface Part {
  item: RenderItem
  matrix: THREE.Matrix4
  scale: number
  joint: Joint
  bones: { rest: THREE.Matrix4; joint: Joint | null }[] | null
}

/** All in a prefab that hangs together: a mover, and what is below it. */
interface Assembly {
  joints: Joint[]
  parts: Part[]
  lights: { light: LightData; joint: Joint }[]
  center: THREE.Vector3
}

/** An assembly where it was placed. */
interface Unit {
  assembly: Assembly
  owner: object
  matrix: THREE.Matrix4
  placement: Placement
  center: THREE.Vector3
  scale: number
  /** How far it reaches from its middle, as far as is known. */
  reach: number
  /** So not everything goes in step (s). */
  phase: number
  shown: { part: Part; batch: Batch; skinned: SkinnedCopy | null }[]
  skinned: Map<Part, SkinnedCopy>
  lamps: { lamp: Lamp; light: LightData; joint: Joint }[]
  distance: number
  shadow: Shadow | null
}

interface SkinnedCopy {
  mesh: THREE.SkinnedMesh
  bones: THREE.Bone[]
}

interface Shadow {
  group: THREE.Group
  copies: { part: Part; mesh: THREE.InstancedMesh }[]
}

/** Everything drawn with the same mesh and materials. */
interface Batch {
  key: string
  item: RenderItem
  geometry: THREE.BufferGeometry | null
  materials: THREE.Material[]
  /** How far the mesh reaches from its own origin. */
  radius: number
  skin: MeshData['skin'] | null
  mesh: THREE.InstancedMesh | null
  count: number
  isReady: boolean
  /** Nothing of it can be drawn. */
  isEmpty: boolean
  used: number
  drop: (() => void) | null
}

const matrix = new THREE.Matrix4()
const pose = new THREE.Matrix4()
const position = new THREE.Vector3()
const rotation = new THREE.Quaternion()
const other = new THREE.Quaternion()
const scale = new THREE.Vector3()
const angles = new THREE.Euler()
const sphere = new THREE.Sphere()

/** A track's value at a part of the way through. */
function sampleVector(values: Float32Array, samples: number, part: number, out: THREE.Vector3) {
  const at = part * (samples - 1)
  const i = Math.min(Math.floor(at), samples - 2)
  const t = at - i
  const [a, b] = [i * 3, i * 3 + 3]
  return out.set(values[a] + (values[b] - values[a]) * t, values[a + 1] + (values[b + 1] - values[a + 1]) * t, values[a + 2] + (values[b + 2] - values[a + 2]) * t)
}

const wrap = (x: number) => x - Math.floor(x)

function driftAt(curve: Float32Array, time: number) {
  const at = wrap(time) * (DRIFT_SAMPLES - 1)
  const i = Math.min(Math.floor(at), DRIFT_SAMPLES - 2)
  return curve[i] + (curve[i + 1] - curve[i]) * (at - i)
}

/** Puts a joint to where it is at `time`, or to its rest. */
function poseJoint(joint: Joint, time: number | null) {
  position.copy(joint.position)
  rotation.copy(joint.rotation)
  scale.copy(joint.scale)
  const { motion } = joint.mover
  if (time !== null) {
    if (motion.kind === 'spin') {
      rotation.multiply(other.setFromAxisAngle(joint.axis, ((time * motion.speed) % 360) * THREE.MathUtils.DEG2RAD))
    } else if (motion.kind === 'sway') {
      const { speed, distance } = motion
      rotation.premultiply(other.setFromEuler(angles.set(Math.sin(time * speed * 2.1) * distance * 0.5, 0, Math.sin(time * speed * 1.7 + 1.3) * distance * 0.5)))
    } else if (motion.kind === 'drift') {
      const { center, curves, scale: size, pace } = motion
      position.set(...center).add(scale.set(driftAt(curves[0], time * pace[0]) * size[0], driftAt(curves[1], time * pace[1]) * size[1], driftAt(curves[2], time * pace[2]) * size[2]))
      scale.copy(joint.scale)
    } else {
      const { samples, duration, speed, tracks } = motion
      const part = wrap((time * speed) / duration)
      for (const { kind, values } of tracks) {
        if (kind === 'rotation') {
          const at = part * (samples - 1)
          const i = Math.min(Math.floor(at), samples - 2)
          rotation.fromArray(values, i * 4).slerp(other.fromArray(values, i * 4 + 4), at - i).normalize()
        } else sampleVector(values, samples, part, kind === 'position' ? position : scale)
      }
    }
  }
  joint.now.multiplyMatrices(joint.above, pose.compose(position, rotation, scale)).multiply(joint.back)
  if (joint.parent) joint.now.premultiply(joint.parent.now)
}

function jointsOf(movers: Mover[]) {
  const joints = movers.map((mover): Joint => {
    const above = new THREE.Matrix4().fromArray(mover.above)
    const own = { position: new THREE.Vector3(...mover.position), rotation: new THREE.Quaternion(...mover.rotation), scale: new THREE.Vector3(...mover.scale) }
    const back = above.clone().multiply(pose.compose(own.position, own.rotation, own.scale)).invert()
    return { mover, above, ...own, axis: new THREE.Vector3(...(mover.motion.kind === 'spin' ? mover.motion.axis : [0, 1, 0])), back, now: new THREE.Matrix4(), parent: null }
  })
  for (const x of joints) if (x.mover.parent >= 0) x.parent = joints[x.mover.parent]
  return joints
}

/** What tells one place from another. Close enough counts as the same. */
const placeOf = ({ elements: e }: THREE.Matrix4) => `${e[12].toFixed(2)},${e[13].toFixed(2)},${e[14].toFixed(2)}`

/** Copies of a prefab that aren't part of the map, like the one that is being moved or the lines around it. Their parts move just like on the map. */
export class MovingCopies {
  private readonly joints: Joint[]
  private readonly places: { at: THREE.Matrix4; key: string; phase: number | null; isKnown: boolean }[]
  private isDirty = true

  /** With one copy it is where `object` is, with several each is where it was placed. */
  constructor(
    private readonly layer: MotionLayer,
    movers: Mover[],
    private readonly parts: { mesh: THREE.InstancedMesh; matrix: THREE.Matrix4; mover: number }[],
    private readonly object: THREE.Object3D,
    private readonly count: number
  ) {
    const all = jointsOf(movers)
    const used = new Set<Joint>()
    for (const { mover } of parts) for (let x: Joint | null = all[mover]; x; x = x.parent) used.add(x)
    // Parents come first.
    this.joints = all.filter((x) => used.has(x))
    this.all = all
    this.places = Array.from({ length: count }, () => ({ at: new THREE.Matrix4(), key: '', phase: null, isKnown: false }))
    layer.follow(this)
  }

  private readonly all: Joint[]

  place(index: number, at: THREE.Matrix4) {
    this.setPlace(this.places[index], at)
  }

  private setPlace(place: MovingCopies['places'][number], at: THREE.Matrix4) {
    this.isDirty = true
    place.at.copy(at)
    const key = placeOf(at)
    if (key === place.key) return
    place.key = key
    // On its way it goes on as it was.
    place.isKnown = false
  }

  /** How far along the one at this place is. */
  phaseAt(key: string) {
    return this.places.find((x) => x.key === key)?.phase ?? null
  }

  /** `time` is null when nothing moves. */
  update(time: number | null) {
    if (this.count === 1 && !this.places[0].at.equals(this.object.matrix)) this.setPlace(this.places[0], this.object.matrix)
    if (time === null && !this.isDirty) return
    this.isDirty = time !== null
    this.places.forEach((place, i) => {
      // Not put anywhere yet.
      if (!place.key) return
      if (!place.isKnown) {
        const known = this.layer.phaseAt(place.key)
        place.isKnown = known !== null
        place.phase = known ?? place.phase ?? this.layer.heldPhaseAt(place.key) ?? phaseOf(place.key)
      }
      for (const joint of this.joints) poseJoint(joint, time === null ? null : time + place.phase!)
      for (const { mesh, matrix: own, mover } of this.parts) {
        matrix.multiplyMatrices(this.all[mover].now, own)
        if (this.count > 1) matrix.premultiply(place.at)
        mesh.setMatrixAt(i, matrix)
      }
    })
    for (const { mesh } of this.parts) mesh.instanceMatrix.needsUpdate = true
  }

  release() {
    this.layer.unfollow(this)
  }
}

/** Not everything goes in step (s). */
function phaseOf(key: string) {
  let hash = 0
  for (let i = 0; i < key.length; i++) hash = (Math.imul(hash, 31) + key.charCodeAt(i)) | 0
  return wrap(Math.sin(hash % 100003) * 43758.5453) * 60
}

/** Sorts what moves in a prefab by what hangs together. */
function assembliesOf(template: TemplateData): Assembly[] {
  const joints = jointsOf(template.movers ?? [])
  const roots = joints.map(({ mover }, i) => (mover.parent >= 0 ? -1 : i))
  // Parents come first.
  roots.forEach((root, i) => root < 0 && (roots[i] = roots[joints[i].mover.parent]))
  const out = new Map<number, Assembly>()
  const of = (mover: number) => {
    const root = roots[mover]
    let found = out.get(root)
    if (!found) {
      const { above, position } = joints[root]
      out.set(root, (found = { joints: joints.filter((_, i) => roots[i] === root), parts: [], lights: [], center: position.clone().applyMatrix4(above) }))
    }
    return found
  }
  for (const item of template.items) {
    if (item.mover === undefined || !lodBand(item)) continue
    const at = new THREE.Matrix4().fromArray(item.matrix)
    const bones = item.skin ? item.skin.bones.map((x, i) => ({ rest: new THREE.Matrix4().fromArray(x), joint: joints[item.skin!.movers[i]] ?? null })) : null
    of(item.mover).parts.push({ item, matrix: at, scale: at.getMaxScaleOnAxis(), joint: joints[item.mover], bones })
  }
  for (const light of template.lights) if (light.mover !== undefined) of(light.mover).lights.push({ light, joint: joints[light.mover] })
  // Bones of one mesh can hang on several movers, which then have to go together.
  for (const [root, one] of out) {
    const used = new Set(one.joints)
    for (const { bones } of one.parts) for (const bone of bones ?? []) for (let x = bone.joint; x; x = x.parent) used.add(x)
    if (used.size > one.joints.length) out.set(root, { ...one, joints: joints.filter((x) => used.has(x)) })
  }
  return [...out.values()].filter((x) => x.parts.length + x.lights.length > 0)
}

/**
 * The parts of prefabs that move by themselves: sails of windmills, fans, lanterns, the light of a fire. The rest of
 * the map stands still and is drawn in big pieces, so these are left out of it, and drawn here in all their copies.
 */
export class MotionLayer {
  readonly group = new THREE.Group()
  /** Whether they move, or stay as they are stored. */
  isMoving = true
  private readonly assemblies = new WeakMap<TemplateData, Assembly[]>()
  private units: Unit[] = []
  private readonly batches = new Map<string, Batch>()
  private near: Unit[] = []
  private time = 0
  private looked = -Infinity
  private readonly lookedFrom = new THREE.Vector3(Infinity, 0, 0)
  private loading = 0
  private isGone = false
  private wasMoving = true
  private readonly followers = new Set<MovingCopies>()
  /** How far along what is where is, so its copies go in step with it. */
  private readonly phases = new Map<string, number>()

  constructor(
    private readonly loader: PropLoader,
    private readonly props: PropRenderer,
    private readonly lights: LocalLights,
    private readonly shadows: MovingShadows
  ) {
    this.group.name = 'Moving parts'
  }

  /** Nothing is on its way that would change the picture. */
  get isSettled() {
    return this.loading === 0 && this.looked > -Infinity
  }

  /** The owner is what to remove them by. The levels of the template have to be known (indexLods). */
  add(template: TemplateData, placements: Placement[], owner: object) {
    let list = this.assemblies.get(template)
    if (!list) this.assemblies.set(template, (list = assembliesOf(template)))
    for (const placement of list.length ? placements : []) {
      const at = new THREE.Matrix4().fromArray(placement.matrix as number[])
      if (Math.abs(at.determinant()) < 1e-9) continue
      const key = placeOf(at)
      // What was just put down goes on from where it was in the hand.
      const phase = this.phases.get(key) ?? this.heldPhaseAt(key) ?? phaseOf(key)
      this.phases.set(key, phase)
      for (const assembly of list) {
        this.units.push({
          assembly,
          owner,
          matrix: at,
          placement,
          center: assembly.center.clone().applyMatrix4(at),
          scale: at.getMaxScaleOnAxis(),
          reach: 0,
          phase,
          shown: [],
          skinned: new Map(),
          lamps: assembly.lights.map(({ light, joint }) => ({ lamp: this.lights.add(light, placement.matrix, owner), light, joint })),
          distance: Infinity,
          shadow: null,
        })
      }
    }
    this.looked = -Infinity
  }

  follow(copies: MovingCopies) {
    this.followers.add(copies)
  }

  unfollow(copies: MovingCopies) {
    this.followers.delete(copies)
  }

  phaseAt(key: string) {
    return this.phases.get(key) ?? null
  }

  /** The same of a copy that is there. What is dragged and the lines around it go in step like this. */
  heldPhaseAt(key: string) {
    for (const x of this.followers) {
      const phase = x.phaseAt(key)
      if (phase !== null) return phase
    }
    return null
  }

  removeOf(owners: Set<object>) {
    const gone = this.units.filter((x) => owners.has(x.owner))
    if (!gone.length) return
    this.units = this.units.filter((x) => !owners.has(x.owner))
    this.near = this.near.filter((x) => !owners.has(x.owner))
    for (const unit of gone) this.clear(unit)
    this.looked = -Infinity
  }

  private clear(unit: Unit) {
    this.setShadow(unit, false)
    for (const { mesh } of unit.skinned.values()) {
      mesh.removeFromParent()
      mesh.skeleton.dispose()
    }
    unit.skinned.clear()
    unit.shown = []
  }

  /** Call every frame, before the lamps are updated, with the time everything is at (s). All in Unity's space. */
  update(time: number, camera: THREE.Vector3, frustum: THREE.Frustum, isPatient: boolean) {
    this.time = time
    const now = performance.now()
    if (isPatient || now - this.looked > LOOK_EVERY || this.lookedFrom.distanceToSquared(camera) > 25) {
      this.looked = now
      this.lookedFrom.copy(camera)
      this.choose(camera, now)
    }
    const { isMoving } = this
    const isStopping = !isMoving && this.wasMoving
    this.wasMoving = isMoving
    for (const batch of this.batches.values()) batch.count = 0
    for (const unit of this.near) {
      const isSeen = unit.shown.length > 0 && frustum.intersectsSphere(sphere.set(unit.center, unit.reach))
      const hasLamps = unit.lamps.length > 0 && unit.distance < LAMP_RANGE && (isMoving || isStopping)
      if (!isSeen && !hasLamps && !unit.shadow) {
        for (const { skinned } of unit.shown) if (skinned) skinned.mesh.visible = false
        continue
      }
      for (const joint of unit.assembly.joints) poseJoint(joint, isMoving ? this.time + unit.phase : null)
      for (const { part, batch, skinned } of unit.shown) {
        if (skinned) {
          skinned.mesh.visible = isSeen
          this.bend(unit, part, skinned)
        } else if (isSeen) this.put(batch, matrix.multiplyMatrices(unit.matrix, part.joint.now).multiply(part.matrix))
      }
      if (hasLamps) for (const { lamp, light, joint } of unit.lamps) this.lights.move(lamp, matrix.multiplyMatrices(unit.matrix, joint.now).multiply(pose.fromArray(light.matrix)))
      if (unit.shadow) {
        for (const { part, mesh } of unit.shadow.copies) {
          mesh.setMatrixAt(0, matrix.multiplyMatrices(unit.matrix, part.joint.now).multiply(part.matrix))
          mesh.instanceMatrix.needsUpdate = true
        }
        if (isMoving || isStopping) this.castShadow(unit)
      }
    }
    for (const { mesh, count } of this.batches.values()) {
      if (!mesh) continue
      mesh.count = count
      mesh.visible = count > 0
      if (!count) continue
      mesh.instanceMatrix.clearUpdateRanges()
      mesh.instanceMatrix.addUpdateRange(0, count * 16)
      mesh.instanceMatrix.needsUpdate = true
    }
    for (const x of this.followers) x.update(isMoving ? this.time : null)
  }

  private bend(unit: Unit, part: Part, { bones }: SkinnedCopy) {
    part.bones!.forEach(({ rest, joint }, i) => {
      if (!bones[i]) return
      const { matrixWorld } = bones[i]
      if (joint) matrixWorld.multiplyMatrices(unit.matrix, joint.now).multiply(rest)
      else matrixWorld.multiplyMatrices(unit.matrix, rest)
    })
  }

  private put(batch: Batch, at: THREE.Matrix4) {
    let { mesh } = batch
    if (!mesh || batch.count >= mesh.instanceMatrix.count) {
      const larger = this.instanced(batch, mesh ? mesh.instanceMatrix.count * 2 : COPIES)
      if (mesh) {
        ;(larger.instanceMatrix.array as Float32Array).set(mesh.instanceMatrix.array)
        mesh.removeFromParent()
        mesh.dispose()
      }
      this.group.add(larger)
      batch.mesh = mesh = larger
    }
    mesh.setMatrixAt(batch.count++, at)
  }

  private instanced({ geometry, materials }: Batch, count: number) {
    const mesh = new THREE.InstancedMesh(geometry!, materials, count)
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    mesh.matrixAutoUpdate = false
    mesh.frustumCulled = false
    mesh.receiveShadow = true
    return mesh
  }

  /** For pictures and videos everything in them has a shadow. */
  isFilmed = false

  /** What is close enough to draw, to read or to have a shadow. */
  private choose(camera: THREE.Vector3, now: number) {
    this.near = []
    const { maxDistance } = this.props
    const casters: { unit: Unit; size: number }[] = []
    for (const unit of this.units) {
      const distance = (unit.distance = unit.center.distanceTo(camera))
      const isNear = distance < maxDistance + AHEAD
      if (!isNear && !unit.shown.length && !unit.shadow) continue
      const shown: Unit['shown'] = []
      for (const part of isNear ? unit.assembly.parts : []) {
        const { item } = part
        if (item.lodLevel >= 100 && !item.isGlow) continue
        const size = part.scale * unit.scale
        const known = this.batches.get(this.keyOf(part, unit))
        // Its size is only known once the mesh was read.
        const [from, to] = this.props.shownFrom(item, known?.isReady ? known.radius * size : Infinity)
        if (distance < from - AHEAD || distance >= to + AHEAD || !this.props.isInBiome(item, unit.placement)) continue
        const batch = known ?? this.read(part, unit)
        batch.used = now
        if (!batch.isReady || batch.isEmpty) continue
        // From where the mesh starts, not where the mover is.
        const reach = position.setFromMatrixPosition(part.matrix).distanceTo(unit.assembly.center) * unit.scale + batch.radius * size
        if (reach > unit.reach) unit.reach = reach
        if (distance < from || distance >= to || item.isShadowOnly) continue
        shown.push({ part, batch, skinned: part.bones && batch.skin ? this.skin(unit, part, batch) : null })
      }
      for (const { skinned } of unit.shown) if (skinned && !shown.some((x) => x.skinned === skinned)) skinned.mesh.visible = false
      unit.shown = shown
      if (shown.length || (unit.lamps.length && distance < LAMP_RANGE + AHEAD)) this.near.push(unit)
      const size = unit.reach / Math.max(1, distance)
      const casts = shown.some((x) => x.part.item.castShadows && !x.skinned) && (this.isFilmed || (distance < SHADOW_RANGE && size > SHADOW_LEAST))
      if (casts) casters.push({ unit, size })
      else this.setShadow(unit, false)
    }
    casters.sort((a, b) => b.size - a.size)
    casters.forEach(({ unit }, i) => this.setShadow(unit, i < MOST_SHADOWS || this.isFilmed))
    for (const [key, batch] of this.batches) {
      if (!batch.isReady || now - batch.used < KEEP) continue
      this.batches.delete(key)
      this.release(batch)
    }
  }

  private setShadow(unit: Unit, isOn: boolean) {
    const casting = isOn ? unit.shown.filter((x) => x.part.item.castShadows && !x.skinned) : []
    const { shadow } = unit
    if (shadow && casting.length === shadow.copies.length && casting.every((x, i) => x.part === shadow.copies[i].part)) return
    if (shadow) {
      this.shadows.remove(shadow.group)
      shadow.group.removeFromParent()
      for (const { mesh } of shadow.copies) mesh.dispose()
      unit.shadow = null
    }
    if (!casting.length) return
    const group = new THREE.Group()
    group.matrixAutoUpdate = false
    // Only the shadows are drawn of it.
    group.visible = false
    const copies = casting.map(({ part, batch }) => {
      const mesh = this.instanced(batch, 1)
      mesh.castShadow = true
      return { part, mesh }
    })
    group.add(...copies.map((x) => x.mesh))
    this.group.add(group)
    unit.shadow = { group, copies }
    for (const joint of unit.assembly.joints) poseJoint(joint, this.isMoving ? this.time + unit.phase : null)
    for (const { part, mesh } of copies) mesh.setMatrixAt(0, matrix.multiplyMatrices(unit.matrix, part.joint.now).multiply(part.matrix))
    this.castShadow(unit)
  }

  private castShadow({ shadow, center, reach }: Unit) {
    this.shadows.move(shadow!.group, position.set(center.x, center.y, -center.z), reach)
  }

  private skin(unit: Unit, part: Part, batch: Batch): SkinnedCopy {
    let copy = unit.skinned.get(part)
    if (copy && copy.mesh.geometry === batch.geometry) return copy
    if (copy) {
      copy.mesh.removeFromParent()
      copy.mesh.skeleton.dispose()
    }
    const { bindPoses } = batch.skin!
    const bones = part.bones!.slice(0, bindPoses.length / 16).map(() => new THREE.Bone())
    const mesh = new THREE.SkinnedMesh(batch.geometry!, batch.materials)
    // The bones say where it is, in the space the group is in.
    mesh.bindMode = THREE.DetachedBindMode
    mesh.bind(new THREE.Skeleton(bones, bones.map((_, i) => new THREE.Matrix4().fromArray(bindPoses, i * 16))), new THREE.Matrix4())
    mesh.matrixAutoUpdate = false
    mesh.frustumCulled = false
    mesh.receiveShadow = true
    this.group.add(mesh)
    unit.skinned.set(part, (copy = { mesh, bones }))
    return copy
  }

  private keyOf({ item, matrix: own, bones }: Part, unit: Unit) {
    const isTurned = isMirrored(own.elements) !== isMirrored(unit.matrix.elements)
    return `${bones ? item.skin!.mesh : item.mesh}|${item.materials.join()}|${isTurned ? 't' : ''}${bones ? 's' : ''}`
  }

  private read(part: Part, unit: Unit): Batch {
    const { item, bones } = part
    const key = this.keyOf(part, unit)
    const batch: Batch = { key, item, geometry: null, materials: [], radius: 0, skin: null, mesh: null, count: 0, isReady: false, isEmpty: false, used: 0, drop: null }
    this.batches.set(key, batch)
    this.loading++
    void this.load(batch, bones ? item.skin!.mesh : item.mesh, isMirrored(part.matrix.elements) !== isMirrored(unit.matrix.elements), !!bones)
      .catch(() => (batch.isEmpty = true))
      .finally(() => {
        batch.isReady = true
        this.loading--
        this.looked = -Infinity
        if (this.isGone) this.release(batch)
      })
    return batch
  }

  private async load(batch: Batch, key: string, isTurned: boolean, isSkinned: boolean) {
    const names = [...new Set(batch.item.materials.filter((x): x is string => !!x))]
    const [meshes, materials] = await Promise.all([this.loader.holdMeshes([key]), this.loader.holdMaterials(names)])
    batch.drop = () => {
      this.loader.dropMeshes([key])
      this.loader.dropMaterials(names)
    }
    const mesh = meshes.get(key)
    if (!mesh) return void (batch.isEmpty = true)
    batch.materials = mesh.submeshes.map((_, i) => materials.get(batch.item.materials[Math.min(i, batch.item.materials.length - 1)] ?? '')?.material ?? NOTHING)
    batch.radius = position.set(...mesh.boundsCenter).length() + scale.set(...mesh.boundsExtent).length()
    batch.skin = isSkinned ? (mesh.skin ?? null) : null
    batch.isEmpty = batch.materials.every((x) => x === NOTHING)
    if (batch.isEmpty) return
    batch.geometry = toGeometry(mesh)
    if (isTurned) batch.geometry.setIndex(new THREE.BufferAttribute(turnAround(mesh.indices.slice()), 1))
    if (!batch.skin) await this.loader.prepare([this.instanced(batch, 1)])
  }

  private release(batch: Batch) {
    batch.mesh?.removeFromParent()
    batch.mesh?.dispose()
    batch.mesh = null
    batch.geometry?.dispose()
    batch.drop?.()
    batch.drop = null
  }

  dispose() {
    this.isGone = true
    for (const unit of this.units) this.clear(unit)
    for (const batch of this.batches.values()) if (batch.isReady) this.release(batch)
    this.units = this.near = []
    this.batches.clear()
    this.followers.clear()
    this.group.removeFromParent()
  }
}
