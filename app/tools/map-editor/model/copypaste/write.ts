import { MathUtils, Matrix4, Vector3 } from 'three'
import type { PrefabFacts, Socket } from '../../../rust-files/catalog'
import type { Vec3 } from '../../format/world-file'
import type { CustomPrefab } from '../custom-prefabs'
import { type Connection, type ObjectOptions, WIRE_COLORS } from '../logic'
import { matrixOf, placeOfMatrix } from '../transform'
import { CODE_LOCK, type PastedEntity, type PastedWire, type PasteExtras, type PasteFile, xyzOf } from './file'
import { isFoundation, type Known } from './read'

export interface WrittenBase {
  text: string
  count: number
  /** Objects that servers don't spawn, such as rocks. CopyPaste has no way to paste them. */
  left: number
}

type Options = Partial<Omit<ObjectOptions, 'key' | 'kind' | 'object'>>
type Wire = Omit<Connection, 'key'>
interface Thing {
  index: number
  path: string
  facts: PrefabFacts
  matrix: Matrix4
  place: CustomPrefab['objects'][number]
  options: Options
  /** What came with it from another base. */
  extras: PasteExtras | null
}

/** The version of CopyPaste this is written like. */
const VERSION = { Major: 4, Minor: 3, Patch: 3 }
/** The game gives wallpaper this much health. */
const PAPER_HEALTH = 100
/** What hung on something else still does when it's this close to where it was (m). */
const STILL_THERE = 0.05
const LOCK_SLOT = 0

const idOf = (index: number) => 1000 + index
const tidy = (at: Vec3) => at.map((x) => Math.round(x * 1e5) / 1e5 + 0) as Vec3
const radians = (at: Vec3) => at.map((x) => x * MathUtils.DEG2RAD) as Vec3
const orderOf = ({ path, options }: Thing) => (isFoundation(path) ? 0 : options.device?.grade !== undefined ? 1 : 2)

/** Writes a base the way CopyPaste does, for `/paste`. */
export async function writeBase({ objects, logic = [] }: Pick<CustomPrefab, 'objects' | 'logic'>, { pathOf, factsOf }: Pick<Known, 'pathOf' | 'factsOf'>): Promise<WrittenBase> {
  const options = new Map<number, Options>()
  const wires: Wire[] = []
  for (const x of logic) {
    if (x.kind === 'options') options.set(x.object, x)
    else if (x.kind === 'wire') wires.push(x)
  }
  const found = await Promise.all(objects.map(async (place, index): Promise<Thing | null> => {
    const path = pathOf(place.prefab)
    const facts = path ? await factsOf(path) : null
    if (!path || !facts?.entity) return null
    const own = options.get(index) ?? {}
    return { index, path, facts, matrix: matrixOf(place), place, options: own, extras: own.paste?.of === path.toLowerCase() ? own.paste : null }
  }))
  const things = found.filter((x) => x !== null).sort((a, b) => orderOf(a) - orderOf(b))
  if (!things.length) throw new Error('There is nothing in it that a server could paste.')

  const origin = originOf(things)
  const entities: PastedEntity[] = []
  const written = new Map(things.map((x) => [x, entityOf(x, things, wires)]))
  for (const thing of things) {
    const entity = written.get(thing)!
    const parent = parentOf(thing, things)
    if (parent) {
      const { position, rotation } = placeOfMatrix(new Matrix4().copy(parent.matrix).invert().multiply(thing.matrix))
      Object.assign(entity, { pos: xyzOf(tidy(position)), rot: xyzOf(tidy(rotation)), slot: thing.extras!.on!.slot })
      ;(written.get(parent)!.children ??= []).push(entity)
      continue
    }
    const { position, rotation } = thing.place
    Object.assign(entity, { pos: xyzOf(tidy([position[0] - origin[0], position[1] - origin[1], position[2] - origin[2]])), rot: xyzOf(tidy(radians(rotation))) })
    entities.push(entity)
  }
  const file: PasteFile = { default: { position: xyzOf([0, 0, 0]), rotationy: '0', rotationdiff: '0' }, entities, protocol: { items: 2, version: VERSION } }
  return { text: JSON.stringify(file, null, 2), count: things.length, left: objects.length - things.length }
}

/** CopyPaste puts this place a metre over the ground, so it is as high as the lowest foundation. */
function originOf(things: Thing[]): Vec3 {
  const grounded = things.filter((x) => isFoundation(x.path))
  const at = (grounded.length ? grounded : things).map((x) => x.place.position)
  const middle = (axis: number) => (Math.min(...at.map((x) => x[axis])) + Math.max(...at.map((x) => x[axis]))) / 2
  return [middle(0), Math.min(...at.map((x) => x[1])), middle(2)]
}

/** What it hung on, if that is still where it was. */
function parentOf({ extras, matrix }: Thing, things: Thing[]) {
  const on = extras?.on
  if (!on) return undefined
  const at = new Vector3().setFromMatrixPosition(matrix)
  const own = new Vector3()
  return things.find((x) => x.path.toLowerCase() === on.prefab && own.fromArray(on.position).applyMatrix4(x.matrix).distanceTo(at) < STILL_THERE)
}

/** All of it but where it stands. */
function entityOf(thing: Thing, things: Thing[], wires: Wire[]): PastedEntity {
  const { path, facts, options, extras, index, place } = thing
  const { IOEntity: ownWires, ...data } = structuredClone(extras?.data ?? {}) as Partial<PastedEntity>
  const entity = { prefabname: path, skinid: Number(options.skin ?? 0) || 0, ownerid: 0, ...data } as PastedEntity
  entity.flags = flagsOf(thing)
  if (place.isScaled) entity.scale = xyzOf(place.scale)
  setBlock(entity, options)
  setLock(entity, thing)
  if (options.pictures?.some(Boolean)) entity.sign = { locked: false, ...(entity.sign as object), ...Object.fromEntries(options.pictures.flatMap((x, i) => (x ? [[`texture${i}`, x]] : []))), amount: options.pictures.length }
  const { device } = options
  if (device?.identifier) entity.cctv = { yaw: 0, pitch: 0, ...(entity.cctv as object), rcIdentifier: device.identifier }
  if (facts.inputs?.length || facts.outputs?.length) entity.IOEntity = { ...ownWires, ...wiresOf(thing, things, wires), ...(device?.seconds !== undefined && { timerLength: device.seconds }), ...(device?.branch !== undefined && { branchAmount: device.branch }), ...(device?.target !== undefined && { targetNumber: device.target }), ...(device?.frequency !== undefined && { frequency: device.frequency }), oldID: idOf(index) }
  else entity.oldID = idOf(index)
  return entity
}

function flagsOf({ options, facts, extras }: Thing) {
  const flags = { ...(extras?.data.flags as Record<string, boolean>) }
  const name = facts.opens ? 'Open' : 'On'
  if (options.isOn !== undefined) flags[name] = options.isOn
  else if (facts.opens) delete flags.Open
  return flags
}

function setBlock(entity: PastedEntity, { device }: Options) {
  if (!/\/building core\//.test(entity.prefabname)) return
  // Without a grade nothing of the whole base is pasted.
  entity.grade = device?.grade ?? 0
  if (device?.color) entity.customColour = device.color
  device?.papers?.forEach((paper, i) => {
    const side = i ? '2' : ''
    if (paper) Object.assign(entity, { [`wallpaperID${side}`]: Number(paper.skin), [`wallpaperHealth${side}`]: PAPER_HEALTH, [`wallpaperRotation${side}`]: paper.rotation })
  })
}

/** Its code goes into the lock it had, or into a new one. */
function setLock(entity: PastedEntity, { options: { code }, facts }: Thing) {
  const parts = entity.children ?? []
  const lock = parts.find((x) => x.prefabname === CODE_LOCK && !('code' in x))
  if (code && lock) lock.code = code
  else if (code && facts.takesLock) parts.push({ prefabname: CODE_LOCK, skinid: 0, flags: { Locked: true }, pos: xyzOf([0, 0, 0]), rot: xyzOf([0, 0, 0]), ownerid: 0, parentbone: 'lock', slot: LOCK_SLOT, code })
  else if (lock) parts.splice(parts.indexOf(lock), 1)
  if (parts.length) entity.children = parts
  else delete entity.children
}

function wiresOf({ index, facts, matrix, extras }: Thing, things: Thing[], wires: Wire[]) {
  const slotOf = (x: Socket, wire: Wire | undefined, isOutput: boolean): PastedWire => {
    const [other, slot] = !wire ? [0, 0] : isOutput ? [idOf(wire.to), wire.input] : [idOf(wire.from), wire.output]
    return { connectedID: other, connectedToSlot: slot, niceName: x.name, wireColour: wire ? WIRE_COLORS.indexOf(wire.color) : 0, type: x.type }
  }
  const isThere = (at: number) => things.some((x) => x.index === at)
  const local = new Matrix4().copy(matrix).invert()
  return {
    inputs: (facts.inputs ?? []).map((x, i) => slotOf(x, wires.find((y) => y.to === index && y.input === i && isThere(y.from)), false)),
    outputs: (facts.outputs ?? []).map((x, i) => {
      const wire = wires.find((y) => y.from === index && y.output === i && isThere(y.to))
      const line = wire ? lineOf(wire, x, things.find((y) => y.index === wire.to)!, local) : []
      const slack = extras?.slack?.[i]
      return { ...slotOf(x, wire, true), linePoints: line.map(([a, b, c]) => ({ x: a, y: b, z: c })), lineAnchors: [], slackLevels: slack?.length === line.length ? slack : line.map(() => 0) }
    }),
  }
}

/** From the other end back to this one. */
function lineOf({ points, input }: Wire, socket: Socket, to: Thing, local: Matrix4) {
  const end = new Vector3(...(to.facts.inputs?.[input]?.position ?? [0, 0, 0])).applyMatrix4(to.matrix)
  const bends = [end, ...points.map((x) => new Vector3(...x)).reverse()].map((x) => x.applyMatrix4(local).toArray() as Vec3)
  return [...bends, socket.position].map(tidy)
}
