import type { AssetFile, AssetSource } from '../asset-source'
import { type AssetKey, assetKey } from './asset-database'
import { type ClipData, type ClipTrack, crc32 } from './clip'
import type { PPtr } from './serialized-file'

type Triple = [number, number, number]

/** How an object of a prefab moves by itself in the game. */
export type Motion =
  /** Turns around an axis of its own, in degrees a second. */
  | { kind: 'spin'; axis: Triple; speed: number }
  /** Hangs, and swings a little in the wind. */
  | { kind: 'sway'; speed: number; distance: number }
  /** Goes around near a place, like the light of a fire. The curves are DRIFT_SAMPLES long. */
  | { kind: 'drift'; center: Triple; curves: [Float32Array, Float32Array, Float32Array]; scale: Triple; pace: Triple }
  /** Plays an animation over and over. */
  | { kind: 'clip'; duration: number; samples: number; speed: number; tracks: Pick<ClipTrack, 'kind' | 'values'>[] }

export interface Mover {
  /** The next one above that moves too, or -1. Parents come first. */
  parent: number
  /** Where its parent object is, relative to the root of the prefab. Column-major 4x4. */
  above: number[]
  position: Triple
  rotation: [number, number, number, number]
  scale: Triple
  motion: Motion
}

export const DRIFT_SAMPLES = 33
const CLASS_OVERRIDE = 221
/** Shorter ones are poses, or the shaking of a needle that only the engine should cause. */
const SHORTEST = 0.5
/** What changes less than this doesn't move. */
const STILL = 1e-3
/** Degrees a second of the wooden windmills and what is geared to them. The game goes by the wind, which isn't in the files. */
const SAILS = 40
const AXLE = 90

const isEnabled = (data: any) => data.m_Enabled === undefined || !!Number(data.m_Enabled)
const triple = (v: any): Triple => [Number(v?.x) || 0, Number(v?.y) || 0, Number(v?.z) || 0]

function sampled(curve: any): Float32Array {
  const keys: { time: number; value: number }[] = (curve?.m_Curve ?? []).map((x: any) => ({ time: Number(x.time), value: Number(x.value) }))
  const out = new Float32Array(DRIFT_SAMPLES)
  for (let i = 0; i < DRIFT_SAMPLES && keys.length; i++) {
    const time = i / (DRIFT_SAMPLES - 1)
    const next = keys.findIndex((x) => x.time >= time)
    const b = keys[next < 0 ? keys.length - 1 : next]
    const a = next > 0 ? keys[next - 1] : b
    out[i] = b.time > a.time ? a.value + ((b.value - a.value) * (time - a.time)) / (b.time - a.time) : b.value
  }
  return out
}

export const MOTION_SCRIPTS = new Set(['RotateObject', 'PropSway', 'LocalPositionAnimation', 'StaticWindmill', 'ElectricWindmill'])

/** Has it turn as fast as the length of `turn` says. */
function spinning(turn: Triple): Motion[] {
  const speed = Math.hypot(...turn)
  return speed ? [{ kind: 'spin', axis: turn.map((x) => x / speed) as Triple, speed }] : []
}

/** What a script moves: transforms by their id, `own` being the one it is on, at `matrix`. */
export function motionsOf(script: string, data: any, own: bigint, matrix: ArrayLike<number>): [bigint, Motion][] {
  if (!isEnabled(data)) return []
  const target = (pointer: PPtr | undefined) => (pointer && pointer.m_FileID === 0 && pointer.m_PathID !== 0n ? pointer.m_PathID : null)
  const turning = (pointer: PPtr | undefined, speed: number): [bigint, Motion][] => {
    const id = target(pointer)
    return id === null ? [] : [[id, { kind: 'spin', axis: [0, 1, 0], speed }]]
  }
  switch (script) {
    case 'RotateObject': {
      const [x, y, z]: Triple = [Number(data.rotateSpeed_X) || 0, Number(data.rotateSpeed_Y) || 0, Number(data.rotateSpeed_Z) || 0]
      if (Number(data.localSpace)) return spinning([x, y, z]).map((motion) => [own, motion])
      // The game takes X for its up, and takes where forward and right point in the world for axes of its own.
      const along = (from: number, by: number) => [0, 1, 2].map((i) => (matrix[from + i] / (Math.hypot(matrix[from], matrix[from + 1], matrix[from + 2]) || 1)) * by)
      const [forward, right] = [along(8, y), along(0, z)]
      return spinning([forward[0] + right[0], x + forward[1] + right[1], forward[2] + right[2]]).map((motion) => [own, motion])
    }
    case 'PropSway':
      return [[target(data.pivotRotator) ?? own, { kind: 'sway', speed: Number(data.swaySpeed) || 0, distance: Number(data.swayDistance) || 0 }]]
    case 'LocalPositionAnimation':
      // In the world's own space it would need to know where that is.
      return Number(data.worldSpace)
        ? []
        : [[own, { kind: 'drift', center: triple(data.centerPosition), curves: [sampled(data.movementX), sampled(data.movementY), sampled(data.movementZ)], scale: [Number(data.scaleX) || 0, Number(data.scaleY) || 0, Number(data.scaleZ) || 0], pace: [Number(data.timeScaleX) || 0, Number(data.timeScaleY) || 0, Number(data.timeScaleZ) || 0] }]]
    default:
      return [...turning(data.sailsRot, SAILS), ...turning(data.transmissionRot, AXLE)]
  }
}

/** Whether anything about a track changes over time. */
function isMoving({ values }: Pick<ClipTrack, 'values'>, samples: number) {
  const size = values.length / samples
  return values.some((x, i) => Math.abs(x - values[i % size]) > STILL)
}

/** What an animator does by itself, by the hash of the path below it. */
export type Playing = Map<number, Motion & { kind: 'clip' }>

/** Where an animator ends up by what it was told. It would go through what is in between, which is over in a moment. */
function stateAfter(machine: any, told: Map<string, number>): number {
  const values = new Map([...told].map(([name, value]) => [crc32(name), value]))
  const holds = ({ data }: any) => {
    const [value, than] = [values.get(Number(data.m_EventID)), Number(data.m_EventThreshold)]
    if (value === undefined) return false
    return [!!value, !value, value > than, value < than, false, value === than, value !== than][Number(data.m_ConditionMode) - 1] ?? false
  }
  let at = Number(machine.m_DefaultState)
  for (let step = 0; step < 4; step++) {
    const next = (machine.m_StateConstantArray?.[at]?.data?.m_TransitionConstantArray ?? []).find((x: any) => x.data.m_ConditionConstantArray?.length && x.data.m_ConditionConstantArray.every(holds))
    if (!next) break
    at = Number(next.data.m_DestinationState)
  }
  return at
}

/** The animations an animator goes through as long as nobody tells it anything. Null when it stands still then. */
export async function readPlaying(db: AssetSource, file: AssetFile, animator: any, clipOf: (key: AssetKey) => Promise<ClipData | null>, told?: Map<string, number>): Promise<Playing | null> {
  if (!isEnabled(animator)) return null
  let found = await db.resolve(file, animator.m_Controller)
  let data = found && (await found.file.read(found.info))
  const swapped = new Map<AssetKey, AssetKey>()
  if (found?.info.classID === CLASS_OVERRIDE) {
    for (const { m_OriginalClip, m_OverrideClip } of data.m_Clips ?? []) {
      const [from, to] = [await db.resolve(found.file, m_OriginalClip), await db.resolve(found.file, m_OverrideClip)]
      if (from && to) swapped.set(assetKey(from.file, from.info.pathID), assetKey(to.file, to.info.pathID))
    }
    found = await db.resolve(found.file, data.m_Controller)
    data = found && (await found.file.read(found.info))
  }
  const controller = data?.m_Controller
  if (!found || !controller?.m_LayerArray || !data.m_AnimationClips) return null
  const values: any[] = controller.m_Values?.data?.m_ValueArray ?? []
  const floats: ArrayLike<number> = controller.m_DefaultValues?.data?.m_FloatValues ?? []
  const out: Playing = new Map()
  for (const [i, { data: layer }] of controller.m_LayerArray.entries()) {
    // Those above the first only count as much as they weigh. Added ones are the shaking of something that runs.
    if (i > 0 && (!layer.m_DefaultWeight || Number(layer['(int&)m_LayerBlendingMode']))) continue
    const machine = controller.m_StateMachineArray?.[layer.m_StateMachineIndex]?.data
    const state = machine?.m_StateConstantArray?.[told ? stateAfter(machine, told) : machine.m_DefaultState]?.data
    if (!state) continue
    const parameter = values.find((x) => x.m_ID === state.m_SpeedParamID)
    const speed = Number(state.m_Speed) * (state.m_SpeedParamID && parameter ? Number(floats[parameter.m_Index] ?? 1) : 1)
    const node = state.m_BlendTreeConstantArray?.[0]?.data?.m_NodeArray?.map((x: any) => x.data).find((x: any) => x.m_ClipID !== 0xffffffff && data.m_AnimationClips[x.m_ClipID])
    const asset = speed && node ? await db.resolve(found.file, data.m_AnimationClips[node.m_ClipID]) : null
    if (!asset) continue
    const plain = assetKey(asset.file, asset.info.pathID)
    const key = swapped.get(plain) ?? plain
    const own = await db.resolveKey(key)
    const isLoop = own && (await own.file.read(own.info)).m_MuscleClip?.m_LoopTime
    const clip = isLoop ? await clipOf(key) : null
    if (!clip || clip.duration < SHORTEST) continue
    for (const { path, kind, values: track } of clip.tracks) {
      if (!isMoving({ values: track }, clip.samples)) continue
      let motion = out.get(path)
      if (!motion) out.set(path, (motion = { kind: 'clip', duration: clip.duration, samples: clip.samples, speed, tracks: [] }))
      // Two layers can't both move the same thing.
      if (motion.samples === clip.samples && !motion.tracks.some((x) => x.kind === kind)) motion.tracks.push({ kind, values: track })
    }
  }
  return out.size ? out : null
}

/** A particle system of a prefab. */
export interface Emitter {
  system: bigint
  renderer: bigint | null
  name: string
  matrix: number[]
  /** Its own scale. */
  own: { x: number; y: number; z: number }
  /** The game shows it up to here (m). */
  far?: number
  /** It starts when it comes into view, even when it wouldn't by itself. */
  isShown: boolean
}

/** What a script turns on together with an entity, such as the fire of an oven. */
export interface Toggle {
  /** GameObjects that are there while it is on. */
  wakes: bigint[]
  /** Those that are gone then. */
  hides: bigint[]
  /** It goes by whether the entity is on, not by power or anything else. */
  isMain: boolean
  /** Components that start then. */
  plays: bigint[]
}

/** The game's flag for an entity that is on. */
const FLAG_ON = 2

export function toggleOf(data: any): Toggle | null {
  if (!isEnabled(data) || Number(data.notFlag)) return null
  const calls: any[] = data.onFlagEnabled?.m_PersistentCalls?.m_Calls ?? []
  const of = (method: string) => calls.filter((x) => x.m_MethodName === method && x.m_Target?.m_FileID === 0)
  const setTo = (isOn: boolean) => of('SetActive').flatMap((x) => (!!Number(x.m_Arguments?.m_BoolArgument) === isOn ? [x.m_Target.m_PathID] : []))
  const wakes = setTo(true)
  return { isMain: Number(data.flag) === FLAG_ON, wakes, hides: setTo(false).filter((x) => !wakes.includes(x)), plays: of('Play').map((x) => x.m_Target.m_PathID) }
}
