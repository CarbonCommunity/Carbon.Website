import type { AssetFile, AssetObject, AssetSource } from '../asset-source'
import type { DamageLook, EntityLooks } from '../entity-state'
import { type Motion, toggleOf } from './motion'
import type { PPtr } from './serialized-file'

type Triple = [number, number, number]

/** What the state of an entity changes about its prefab. All by the ids of the objects in its file. */
export interface EntityState {
  /** GameObjects that are there or gone. */
  active: Map<bigint, boolean>
  /** Components that are on or off, whatever is stored. */
  enabled: Map<bigint, boolean>
  /** Renderer → its other materials, by their place. */
  materials: Map<bigint, Map<number, PPtr>>
  /** Renderer → those of its materials that don't glow, or -1 for all. */
  dark: Map<bigint, Set<number>>
  /** Particle systems, and what holds several of them. */
  plays: Map<bigint, boolean>
  /** Those that only a script of the entity starts, as for damage. */
  scripted: Set<bigint>
  /** Transform → where it is on its parent instead. */
  places: Map<bigint, { by?: Triple; position?: Triple; turn?: Triple; isGone?: boolean }>
  /** Animator → what it was told. */
  told: Map<bigint, Map<string, number>>
  /** Transform → how it moves while the entity is on. It can depend on which way it points. */
  motions: Map<bigint, (matrix: ArrayLike<number>) => Motion>
}

/** What a switch does to one object. */
interface Action {
  kind: Kind
  target: bigint
  isOn: boolean
  object: PPtr | null
}

type Kind = 'active' | 'enabled' | 'material' | 'offset' | 'glow' | 'swap' | 'play'

interface Switch {
  /** All of these flags have to be there, or any of them. */
  flags: number
  isAny: boolean
  not: number
  on: Action[]
  off: Action[]
  told: { animator: bigint; name: string; on: number; off: number } | null
}

/** Smoke and fire of a damaged vehicle. */
interface Damage extends DamageLook {
  /** GameObjects that come with it. */
  wakes: bigint[]
  plays: bigint[]
}

interface Rotor {
  blades: bigint | null
  bladeMeshes: bigint[]
  blur: bigint | null
  blurMesh: bigint | null
  /** Which way its axle points on the helicopter. */
  axle: Triple
  /** It has no engine to switch off, as the patrol helicopter only ever flies. */
  isAlwaysOn?: boolean
}

/** What turns while the entity is on, like the one the giant excavator digs with. */
interface Wheel {
  transform: bigint
  axle: Triple
  /** Degrees a second. */
  speed: number
}

/** Everything in a prefab that goes by the state of its entity. */
export interface Switches {
  list: Switch[]
  /** Levers and valves, which turn to one of two places. */
  levers: { transform: bigint; flags: number; on: any; off: any; hasPosition: boolean }[]
  rotors: Rotor[]
  wheels: Wheel[]
  damage: Damage[]
  scripted: Set<bigint>
  /** What the prefab looks like it is when nobody says anything, as flags. */
  plain: number
}

const CLASS_GAMEOBJECT = 1
const CLASS_TRANSFORM = 4
const CLASS_MONOBEHAVIOUR = 114
const CLASS_PARTICLESYSTEM = 198
const FLAG_ON = 2
/** Degrees a second. Much faster, and a few pictures a second make it look like it stands still or turns back. */
const ROTOR_SPEED = 900

/**
 * How much health is left when the smoke or fire in a field of a vehicle's script starts, and when what is worse takes its place. The client knows
 * that and its files don't say it. Those of the scrap helicopter are from https://www.corrosionhour.com/rust-scrap-transport-helicopter/, the rest is a guess.
 */
const DAMAGE: Record<string, [most: number, above: number]> = {
  tailDamageLight: [0.7, 0.65],
  tailDamageHeavy: [0.65, -1],
  mainEngineDamageLight: [0.5, 0.35],
  mainEngineDamageHeavy: [0.35, -1],
  fxLightDamage: [0.75, 0.5],
  fxMediumDamage: [0.5, 0.25],
  fxMediumDamageInstLight: [0.5, 0.25],
  fxHeavyDamage: [0.25, -1],
  fxHeavyDamageInstLight: [0.25, -1],
  heavyDamageLights: [0.25, -1],
}
/** The same for each weak spot of the patrol helicopter. What comes once it's destroyed adds to the rest, as there is nothing in it for the engine. */
const SPOT_DAMAGE: Record<string, [most: number, above: number]> = { damagedEffect: [0.5, -1], destroyedEffect: [0, -1] }

/** Modules of cars have theirs without a script that says so, but with these at the end of their names. */
const NAMED_DAMAGE: [RegExp, most: number, above: number][] = [
  [/_damage_light$/i, 0.75, 0.5],
  [/_damage_medium$/i, 0.5, 0.25],
  [/_damage_severe$/i, 0.25, 0],
  [/_destroyed$/i, 0, -1],
]

/** The game writes them down twice: as Unity does, and by these numbers in the client's files. */
const BAKED: Record<number, [Kind, isOn?: boolean]> = {
  0: ['active'],
  1: ['enabled'],
  3: ['enabled'],
  4: ['material'],
  5: ['offset'],
  6: ['play', true],
  7: ['play', false],
  13: ['play'],
  14: ['glow'],
  15: ['swap'],
  16: ['play', true],
  17: ['play', false],
  20: ['glow'],
}
const METHODS: Record<string, [Kind, isOn?: boolean]> = {
  SetActive: ['active'],
  set_enabled: ['enabled'],
  set_sharedMaterial: ['material'],
  SetAtOffset: ['offset'],
  Play: ['play', true],
  Stop: ['play', false],
  SetVisible: ['play'],
  SetEmissionEnabled: ['glow'],
  SetEmission: ['glow'],
  SetOverrideEnabled: ['swap'],
}

const ownId = (pointer: PPtr | null | undefined) => (pointer && pointer.m_FileID === 0 && pointer.m_PathID !== 0n ? pointer.m_PathID : null)
const isEnabled = (data: any) => data.m_Enabled === undefined || !!Number(data.m_Enabled)
const triple = (v: any): Triple => [Number(v?.x) || 0, Number(v?.y) || 0, Number(v?.z) || 0]
const bits = (x: any) => Number(x ?? 0) >>> 0

function actionsOf(event: any, baked: any[] | undefined): Action[] {
  const make = ([kind, always]: [Kind, boolean?], target: bigint | null, argument: any, object: PPtr | null | undefined): Action[] =>
    target === null ? [] : [{ kind, target, isOn: always ?? !!Number(argument), object: object ?? null }]
  if (baked?.length) return baked.flatMap((x) => (BAKED[x.kind] ? make(BAKED[x.kind], ownId(x.target), x.boolArgument, x.objectArgument) : []))
  const calls: any[] = event?.m_PersistentCalls?.m_Calls ?? []
  return calls.flatMap((x) => (Number(x.m_CallState ?? 2) && METHODS[x.m_MethodName] ? make(METHODS[x.m_MethodName], ownId(x.m_Target), x.m_Arguments?.m_BoolArgument, x.m_Arguments?.m_ObjectArgument) : []))
}

/** Everything a script points at, however deep. */
function pointersIn(value: any, out: Set<bigint>, depth = 0) {
  if (value === null || typeof value !== 'object' || ArrayBuffer.isView(value) || depth > 4) return
  if ('m_PathID' in value) {
    const id = ownId(value)
    if (id !== null) out.add(id)
    return
  }
  for (const x of Array.isArray(value) ? value : Object.values(value)) pointersIn(x, out, depth + 1)
}

/** Null for a prefab that always looks the same. */
export async function readSwitches(db: AssetSource, file: AssetFile, root: AssetObject): Promise<Switches | null> {
  const out: Switches = { list: [], levers: [], rotors: [], wheels: [], damage: [], scripted: new Set(), plain: 0 }
  const pointed = new Set<bigint>()
  /** GameObject → what holds the particle systems below it. */
  const holders = new Map<bigint, bigint>()
  const particles = new Set<bigint>()

  const burnAt = (id: bigint, spot: number | null, most: number, above: number) => {
    const known = out.damage.find((x) => x.spot === spot && x.most === most && x.above === above)
    const one = known ?? { spot, most, above, wakes: [], plays: [] }
    if (!known) out.damage.push(one)
    ;(file.getObject(id)?.classID === CLASS_GAMEOBJECT ? one.wakes : one.plays).push(id)
  }
  const burn = (data: any, fields: typeof DAMAGE, spot: number | null) => {
    for (const [name, [most, above]] of Object.entries(fields)) {
      const id = ownId(data[name])
      if (id !== null) burnAt(id, spot, most, above)
    }
  }
  const transformOf = async (pointer: PPtr | null | undefined) => {
    const found = file.getObject(ownId(pointer) ?? 0n)
    return found ? ownId((await file.read(found)).m_Component?.[0]?.component) : null
  }

  const read = async (transform: bigint, owner: bigint, name: string, info: AssetObject, isRoot: boolean) => {
    if (info.classID === CLASS_PARTICLESYSTEM) return void particles.add(info.pathID)
    if (info.classID !== CLASS_MONOBEHAVIOUR) return
    const script = await db.scriptName(file, info)
    if (script === 'ParticleSystemContainer') {
      holders.set(owner, info.pathID)
      const named = NAMED_DAMAGE.find(([ending]) => ending.test(name))
      if (named) {
        burnAt(info.pathID, null, named[1], named[2])
        pointed.add(info.pathID)
      }
      return void particles.add(info.pathID)
    }
    if (script.startsWith('EntityFlag_') && script !== 'EntityFlag_TOD') {
      const data = await file.read(info)
      if (!isEnabled(data) || !Number(data.runClientside ?? 1)) return
      const animator = script === 'EntityFlag_Animator' ? ownId(data.TargetAnimator) : null
      const [on, off] = [data.AnimationMode === 1 ? data.FloatOnState : data.AnimationMode === 3 ? data.IntegerOnState : 1, data.AnimationMode === 1 ? data.FloatOffState : data.AnimationMode === 3 ? data.IntegerOffState : 0]
      const one: Switch = {
        flags: bits(data.flag),
        isAny: !!Number(data.flagCheck),
        not: bits(data.notFlag),
        on: actionsOf(data.onFlagEnabled, data.onFlagEnabledListeners),
        off: actionsOf(data.onFlagDisabled, data.onFlagDisabledListeners),
        told: animator === null ? null : { animator, name: String(data.ParamName), on: Number(on), off: Number(off) },
      }
      if (!one.on.length && !one.off.length && !one.told) return
      out.list.push(one)
      const toggle = toggleOf(data)
      if (toggle?.isMain) {
        const isThere = await Promise.all(toggle.wakes.map(async (id) => {
          const found = file.getObject(id)
          return !!found && found.classID === CLASS_GAMEOBJECT && !!(await file.read(found)).m_IsActive
        }))
        if (isThere.some(Boolean)) out.plain |= FLAG_ON
      }
      return
    }
    if (script === 'EntityItem_RotateWhenOn') {
      const data = await file.read(info)
      if (isEnabled(data)) out.levers.push({ transform, flags: bits(data.targetFlag) || FLAG_ON, on: data.on, off: data.off, hasPosition: !!Number(data.usePosition) })
      return
    }
    // Sparks of a code lock that someone breaks.
    if (script === 'ModularCarCodeLockVisuals') return pointersIn(await file.read(info), pointed)
    if (!isRoot) return
    const data = await file.read(info)
    pointersIn(data, pointed)
    burn(data, DAMAGE, null)
    for (const [i, spot] of (data.weakspots ?? []).entries()) burn(spot, SPOT_DAMAGE, i)
    if ('wheelSpeed' in data && 'conveyorMaterial' in data) {
      // The arm points along X, and its buckets go up at the far end. That the speed is in turns a second is a guess: only the client knows.
      const wheel = ownId(data.wheel)
      if (wheel !== null) out.wheels.push({ transform: wheel, axle: [0, 0, 1], speed: Number(data.wheelSpeed) * 360 })
      return
    }
    if ('mainRotor_blur' in data) {
      for (const [rotor, blur, axle] of [[data.mainRotor, data.mainRotor_blur, [0, 1, 0]], [data.tailRotor, data.tailRotor_blur, [1, 0, 0]]] as [PPtr, PPtr, Triple][])
        out.rotors.push({ blades: await transformOf(rotor), bladeMeshes: [], blur: await transformOf(blur), blurMesh: null, axle, isAlwaysOn: true })
      return
    }
    if (!('mainRotorBladesBone' in data)) return
    const list = (x: any) => (x ?? []).map(ownId).filter((id: bigint | null) => id !== null)
    out.rotors.push(
      { blades: ownId(data.mainRotorBladesBone), bladeMeshes: list(data.mainRotorBladeMeshes), blur: ownId(data.mainRotorBlurBone), blurMesh: ownId(data.mainRotorBlurMesh), axle: [0, 1, 0] },
      { blades: ownId(data.rearRotorBladesBone), bladeMeshes: list(data.rearRotorBladeMeshes), blur: ownId(data.rearRotorBlurBone), blurMesh: ownId(data.rearRotorBlurMesh), axle: [1, 0, 0] }
    )
  }

  // Also what is gone right now: the state may bring it back, with switches of its own.
  const visit = async (info: AssetObject, isRoot: boolean) => {
    const transform = await file.read(info)
    const owner = ownId(transform.m_GameObject)
    const own = owner === null ? undefined : file.getObject(owner)
    if (!own) return
    const { m_Name: name, m_Component: components } = await file.read(own)
    for (const { component } of components ?? []) {
      const found = component.m_FileID === 0 ? file.getObject(component.m_PathID) : undefined
      if (found) await read(info.pathID, own.pathID, String(name), found, isRoot)
    }
    for (const child of transform.m_Children ?? []) {
      const found = child.m_FileID === 0 ? file.getObject(child.m_PathID) : undefined
      if (found?.classID === CLASS_TRANSFORM) await visit(found, false)
    }
  }
  await visit(root, true)

  for (const { wakes, plays } of out.damage) for (const id of wakes) if (holders.has(id)) plays.push(holders.get(id)!)
  for (const id of particles) if (pointed.has(id)) out.scripted.add(id)
  return out.list.length || out.levers.length || out.rotors.length || out.wheels.length || out.damage.length || out.scripted.size ? out : null
}

export function looksOf({ list, levers, rotors, wheels, damage, scripted, plain }: Switches): EntityLooks {
  let used = wheels.length || rotors.some((x) => !x.isAlwaysOn) ? FLAG_ON : 0
  for (const { flags, not } of list) used |= flags | not
  for (const { flags } of levers) used |= flags
  // The map can't have those right, as it doesn't know what the scripts of an entity do.
  return { used: used >>> 0, plain: rotors.length || wheels.length || damage.length || scripted.size ? null : plain, damage: damage.map(({ spot, above, most }) => ({ spot, above, most })) }
}

/** How everything is while an entity has these flags, and these of its damage. */
export async function stateOf(file: AssetFile, { list, levers, rotors, wheels, damage, scripted }: Switches, flags: number, damaged: number): Promise<EntityState> {
  const state: EntityState = { active: new Map(), enabled: new Map(), materials: new Map(), dark: new Map(), plays: new Map(), scripted, places: new Map(), told: new Map(), motions: new Map() }
  const dataOf = async (id: bigint) => {
    const found = file.getObject(id)
    return found ? file.read(found) : null
  }
  const setMaterial = (renderer: bigint, index: number, material: PPtr) => {
    const own = state.materials.get(renderer)
    if (own) own.set(index, material)
    else state.materials.set(renderer, new Map([[index, material]]))
  }

  const run = async ({ kind, target, isOn, object }: Action) => {
    switch (kind) {
      case 'active':
        return void state.active.set(target, isOn)
      case 'enabled':
        return void state.enabled.set(target, isOn)
      case 'play':
        return void state.plays.set(target, isOn)
      case 'material':
        return void (object && setMaterial(target, 0, object))
      case 'offset': {
        const data = await dataOf(target)
        const place = data && ownId((await dataOf(ownId(data.m_GameObject) ?? 0n))?.m_Component?.[0]?.component)
        if (!place) return
        const by = triple(data.offsetPosLocal)
        if (isOn) state.places.set(place, Number(data.UseAsOffset) ? { by } : { position: by })
        else state.places.delete(place)
        return
      }
      case 'swap': {
        const data = await dataOf(target)
        const renderer = data && ownId(data.myRenderer)
        if (!renderer) return
        const index = Number(data.materialIndex) || 0
        if (isOn) setMaterial(renderer, index, data.OverrideMaterial)
        else state.materials.get(renderer)?.delete(index)
        return
      }
      case 'glow': {
        const data = await dataOf(target)
        const index = Number(data?.materialIndex ?? -1)
        for (const pointer of data?.targetRenderers ?? []) {
          const renderer = ownId(pointer)
          if (renderer === null) continue
          const dark = state.dark.get(renderer) ?? new Set<number>()
          if (isOn) dark.delete(index)
          else dark.add(index)
          state.dark.set(renderer, dark)
        }
      }
    }
  }

  for (const one of list) {
    const has = one.isAny ? (flags & one.flags) !== 0 : (flags & one.flags) >>> 0 === one.flags
    const isOn = has && !(flags & one.not)
    for (const action of isOn ? one.on : one.off) await run(action)
    if (one.told) {
      const told = state.told.get(one.told.animator) ?? new Map<string, number>()
      told.set(one.told.name, isOn ? one.told.on : one.told.off)
      state.told.set(one.told.animator, told)
    }
  }
  for (const { transform, flags: wanted, on, off, hasPosition } of levers) {
    const at = (flags & wanted) >>> 0 === wanted ? on : off
    state.places.set(transform, { turn: triple(at?.rotation), ...(hasPosition ? { position: triple(at?.position) } : {}) })
  }
  for (const [i, { wakes, plays }] of damage.entries()) {
    const isOn = (damaged & (1 << i)) !== 0
    for (const id of wakes) state.active.set(id, isOn)
    for (const id of plays) state.plays.set(id, isOn)
  }
  const isOn = (flags & FLAG_ON) !== 0
  if (isOn) for (const { transform, axle, speed } of wheels) state.motions.set(transform, (matrix) => spinAround(matrix, axle, speed))
  for (const { blades, bladeMeshes, blur, blurMesh, axle, isAlwaysOn } of rotors) {
    // In flight the game has a blurred disc instead of the blades, of a material that can't be drawn here. So the blades themselves turn.
    for (const id of bladeMeshes) state.enabled.set(id, true)
    if (blurMesh !== null) state.enabled.set(blurMesh, false)
    if (blur !== null) state.places.set(blur, { isGone: true })
    if (blades !== null && (isOn || isAlwaysOn)) state.motions.set(blades, (matrix) => spinAround(matrix, axle, ROTOR_SPEED))
  }
  return state
}

/** Turns what is at `matrix` around an axis of the whole prefab. */
function spinAround(matrix: ArrayLike<number>, [x, y, z]: Triple, speed: number): Motion {
  const own = [0, 4, 8].map((i) => (matrix[i] * x + matrix[i + 1] * y + matrix[i + 2] * z) / (Math.hypot(matrix[i], matrix[i + 1], matrix[i + 2]) || 1))
  const length = Math.hypot(...own) || 1
  return { kind: 'spin', axis: own.map((v) => v / length) as Triple, speed }
}
