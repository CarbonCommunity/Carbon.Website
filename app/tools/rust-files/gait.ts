import { animatorsOf } from './animations'
import type { AssetFile, AssetObject, AssetSource, ResolvedAsset } from './asset-source'
import { type AssetKey, assetKey } from './unity/asset-database'
import { crc32 } from './unity/clip'
import type { PPtr } from './unity/serialized-file'

/*
 * How an animal moves, out of its animator. It stands, walks and runs by a blend tree that goes by its speed, and does everything else when the
 * server says so, by the name of a state: bites, howls, lies down.
 */

/** What the game tells an animator that is known here as well: m/s, how far it leans into a turn (-1 to 1), and whether it swims (0 or 1). */
export const GAIT_VALUES = ['walkSpeed', 'turn', 'swimWeight'] as const
export type GaitValue = (typeof GAIT_VALUES)[number]

/** A clip, or a mix of those next to each other in `at`. */
export type GaitNode = { clip: AssetKey; /** Times as fast as it was made. */ pace: number } | { by: GaitValue; at: number[]; nodes: GaitNode[] }

export interface Gait {
  /** The path of the object that is animated, from the root of the prefab. */
  below: string
  moves: GaitNode
  /** What it does when it's told to, by the hash of its name. */
  acts: Record<number, { clip: AssetKey; pace: number }>
}

interface State {
  /** The hash of its name. */
  id: number
  isLoop: boolean
  node: GaitNode | null
}

const CLASS_OVERRIDE = 221
const CLASS_BLENDTREE = 206
const CLASS_ANIMATOR = 95
const NO_CLIP = 0xffffffff
/** The kind of blend tree that goes by a single number. The others go by a direction. */
const SIMPLE = 0
const IDS = new Map(GAIT_VALUES.map((x) => [crc32(x), x]))
/** States of horses that go by the speed as well, and aren't about going forward on land. */
const ELSEWHERE = new Set(['Reversing', 'Swimming'].map(crc32))

/** Null for what has no animator, or several like a flock. */
export async function readGait(db: AssetSource, file: AssetFile, root: AssetObject): Promise<Gait | null> {
  const animators = (await animatorsOf(file, root)).filter((x) => x.part.classID === CLASS_ANIMATOR && x.data.m_Controller?.m_PathID)
  if (animators.length !== 1) return null
  const [{ data, below }] = animators
  let found = await db.resolve(file, data.m_Controller)
  let controller = found && (await found.file.read(found.info))
  const swapped = new Map<AssetKey, AssetKey>()
  if (found?.info.classID === CLASS_OVERRIDE) {
    for (const { m_OriginalClip, m_OverrideClip } of controller.m_Clips ?? []) {
      const [from, to] = [await keyOf(db, found.file, m_OriginalClip), await keyOf(db, found.file, m_OverrideClip)]
      if (from && to) swapped.set(from, to)
    }
    found = await db.resolve(found.file, controller.m_Controller)
    controller = found && (await found.file.read(found.info))
  }
  if (!found) return null
  const read = controller.m_AnimationClips ? await builtStates(db, found, controller) : await savedStates(db, found.file, controller)
  const moves = read && movesOf(read.states, read.first)
  if (!moves) return null
  const swap = (node: GaitNode): GaitNode => ('clip' in node ? { ...node, clip: swapped.get(node.clip) ?? node.clip } : { ...node, nodes: node.nodes.map(swap) })
  const acts: Gait['acts'] = {}
  for (const { id, node } of read.states) if (node && 'clip' in node) acts[id] = swap(node) as Gait['acts'][number]
  return { below, moves: swap(moves), acts }
}

/** Most animals have all of it in the state they begin with. Horses only stand in that one, and have others for each gait. */
function movesOf(states: State[], first: State | undefined): GaitNode | null {
  if (!first?.node || !('clip' in first.node)) return first?.node ?? null
  const steps = states.flatMap(({ id, isLoop, node }) => (node && isLoop && !('clip' in node) && node.by === 'walkSpeed' && !ELSEWHERE.has(id) ? node.nodes.map((x, i) => ({ at: node.at[i], node: x })) : []))
  const going = steps.filter((x) => x.at > 0).sort((a, b) => a.at - b.at)
  return going.length ? { by: 'walkSpeed', at: [0, ...going.map((x) => x.at)], nodes: [first.node, ...going.map((x) => x.node)] } : first.node
}

/** A mix by something that isn't known here is what it is while that is 0. */
function mix(by: GaitValue | undefined, at: number[], nodes: (GaitNode | null)[]): GaitNode | null {
  const known = nodes.flatMap((node, i) => (node ? [{ node, at: at[i] ?? 0 }] : []))
  if (!known.length) return null
  if (by && known.length > 1) return { by, at: known.map((x) => x.at), nodes: known.map((x) => x.node) }
  return known.reduce((best, x) => (Math.abs(x.at) < Math.abs(best.at) ? x : best)).node
}

async function keyOf(db: AssetSource, file: AssetFile, pointer: PPtr | null | undefined): Promise<AssetKey | null> {
  const found = await db.resolve(file, pointer)
  return found && found.info.classID !== CLASS_BLENDTREE ? assetKey(found.file, found.info.pathID) : null
}

/** The first layer, the way a game's build has it. */
async function builtStates(db: AssetSource, { file }: ResolvedAsset, controller: any): Promise<{ states: State[]; first: State | undefined } | null> {
  const layer = controller.m_Controller?.m_LayerArray?.[0]?.data
  const machine = controller.m_Controller?.m_StateMachineArray?.[layer?.m_StateMachineIndex]?.data
  if (!machine) return null
  const clips: (AssetKey | null)[] = []
  for (const x of controller.m_AnimationClips) clips.push(await keyOf(db, file, x))
  const states = machine.m_StateConstantArray.map(({ data }: any): State => {
    const nodes: any[] = data.m_BlendTreeConstantArray?.[0]?.data?.m_NodeArray?.map((x: any) => x.data) ?? []
    const speed = Number(data.m_Speed)
    const read = (node: any): GaitNode | null => {
      if (!node) return null
      const clip = Number(node.m_ClipID) === NO_CLIP ? null : clips[Number(node.m_ClipID)]
      // A leaf has how much longer it takes than the clip does.
      if (clip) return { clip, pace: speed / (Number(node.m_Duration) || 1) }
      if (Number(node.m_BlendType) !== SIMPLE) return null
      return mix(IDS.get(Number(node.m_BlendEventID)), Array.from(node.m_Blend1dData?.data?.m_ChildThresholdArray ?? [], Number), Array.from(node.m_ChildIndices ?? [], (x) => read(nodes[Number(x)])))
    }
    return { id: Number(data.m_NameID), isLoop: !!Number(data.m_Loop), node: read(nodes[0]) }
  })
  return { states, first: states[Number(machine.m_DefaultState)] }
}

/** The same the way the editor saves it, which is what Ferrite has. */
async function savedStates(db: AssetSource, file: AssetFile, controller: any): Promise<{ states: State[]; first: State | undefined } | null> {
  const read = async (pointer: PPtr | null | undefined) => {
    const info = pointer && file.getObject(pointer.m_PathID)
    return info ? file.read(info) : null
  }
  const nodeOf = async (motion: PPtr | null | undefined, pace: number): Promise<GaitNode | null> => {
    const info = motion?.m_FileID === 0 ? file.getObject(motion.m_PathID) : undefined
    if (info?.classID !== CLASS_BLENDTREE) {
      const clip = await keyOf(db, file, motion)
      return clip ? { clip, pace } : null
    }
    const tree = await file.read(info)
    if (Number(tree.m_BlendType) !== SIMPLE) return null
    const nodes: (GaitNode | null)[] = []
    for (const x of tree.m_Childs) nodes.push(await nodeOf(x.m_Motion, pace * Number(x.m_TimeScale)))
    return mix(GAIT_VALUES.find((x) => x === tree.m_BlendParameter), tree.m_Childs.map((x: any) => Number(x.m_Threshold)), nodes)
  }
  const states: State[] = []
  let first: State | undefined
  const visit = async (machine: any, isTop: boolean): Promise<void> => {
    for (const { m_State } of machine?.m_ChildStates ?? []) {
      const state = await read(m_State)
      if (!state) continue
      // It isn't said here which ones go on by themselves, but what goes by the speed always does.
      states.push({ id: crc32(state.m_Name), isLoop: true, node: await nodeOf(state.m_Motion, Number(state.m_Speed)) })
      if (isTop && m_State.m_PathID === machine.m_DefaultState?.m_PathID) first = states[states.length - 1]
    }
    for (const x of machine?.m_ChildStateMachines ?? []) await visit(await read(x.m_StateMachine), false)
  }
  await visit(await read(controller.m_AnimatorLayers?.[0]?.m_StateMachine), true)
  return states.length ? { states, first } : null
}
