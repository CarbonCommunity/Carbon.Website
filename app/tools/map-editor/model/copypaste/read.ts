import { MathUtils, Matrix4, Vector3 } from 'three'
import { RAISED } from '../../../building/placing'
import type { PrefabFacts } from '../../../rust-files/catalog'
import { prefabId } from '../../../server/protocol'
import type { Vec3 } from '../../format/world-file'
import type { CarriedLogic } from '../carried-logic'
import type { CustomPrefab } from '../custom-prefabs'
import { hasSwitch } from '../entity-kinds'
import { type DeviceSettings, isPicture, type ObjectOptions, WIRE_COLORS } from '../logic'
import { matrixOf, placeOfMatrix } from '../transform'
import { CODE_LOCK, isCode, numberOf, type PastedEntity, type PasteExtras, vecOf, withoutPlayers } from './file'

export interface Known {
  /** The path of a prefab of the game. Undefined when there is none, or before the game's files are read. */
  pathOf: (prefab: number) => string | undefined
  /** Whether all of the game's prefabs are known. */
  isKnown: () => boolean
  factsOf: (path: string) => Promise<PrefabFacts | null>
}

export interface FoundBase {
  prefab: Omit<CustomPrefab, 'id'>
  blocks: number
  others: number
  wires: number
  /** What has something in it, which stays in the settings for the export. */
  filled: number
  /** The names of what isn't in the game any more. */
  gone: string[]
}

export const isFoundation = (path: string) => /\/building core\/foundation(\.triangle)?\//.test(path)
/** What hangs on others and is a part of them: locks, what turrets hold, and what the server puts there by itself. */
const PART = /\/locks\/|\/weapons\/|\.entity\.prefab$|elevator.?lift/i
/** What is read here. All else stays as it is for the export. */
const READ = new Set(['prefabname', 'skinid', 'flags', 'pos', 'rot', 'scale', 'ownerid', 'children', 'parentbone', 'slot', 'oldID', 'IOEntity', 'grade', 'customColour', 'sign', 'lock', ...['', '2'].flatMap((x) => [`wallpaperID${x}`, `wallpaperHealth${x}`, `wallpaperRotation${x}`])])
const READ_WIRES = new Set(['inputs', 'outputs', 'oldID', 'timerLength', 'branchAmount', 'targetNumber', 'frequency'])

/** A block has these while it can still be turned and taken down, which the game works out anew. */
const MOMENTARY = new Set(['Reserved1', 'Reserved2'])

interface Thing {
  entity: PastedEntity
  matrix: Matrix4
  on?: PasteExtras['on']
}

const except = (from: Record<string, unknown>, names: Set<string>) => Object.fromEntries(Object.entries(from).filter(([name, x]) => !names.has(name) && x !== undefined))
const isFilled = (x: object | undefined) => !!x && Object.keys(x).length > 0
const degrees = (at: Vec3) => at.map((x) => x * MathUtils.RAD2DEG) as Vec3
const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1).replace(/(\.deployed)?\.prefab$/, '')

/** A base copied with CopyPaste as a prefab, straightened out and with the ground at 0. */
export async function readBase(name: string, entities: PastedEntity[], { pathOf, isKnown, factsOf }: Known): Promise<FoundBase> {
  const facts = await factsFor(entities, factsOf)
  const things: Thing[] = []
  const gone = new Set<string>()

  function take(entity: PastedEntity, matrix: Matrix4, on?: PasteExtras['on']) {
    const path = entity.prefabname.toLowerCase()
    if (isKnown() && !pathOf(prefabId(path))) return void gone.add(nameOf(path))
    things.push({ entity, matrix, on })
    for (const child of entity.children ?? []) {
      if (!isOwnThing(child)) continue
      const place = { position: vecOf(child.pos), rotation: vecOf(child.rot), scale: vecOf(child.scale, 1) }
      take(child, matrixOf(place).premultiply(matrix), { prefab: path, position: place.position, rotation: place.rotation, slot: child.slot as number | undefined })
    }
  }
  const isOwnThing = ({ prefabname, parentbone, IOEntity }: PastedEntity) => !parentbone && !PART.test(prefabname) && !!(IOEntity || facts.get(prefabname)?.entity)

  for (const x of entities) take(x, matrixOf({ position: vecOf(x.pos), rotation: degrees(vecOf(x.rot)), scale: vecOf(x.scale, 1) }))
  if (!things.length) throw new Error(`There is nothing in “${name}” that Rust still has.`)

  const straight = straighten(things)
  const objects = things.map(({ entity, matrix }) => ({ prefab: prefabId(entity.prefabname.toLowerCase()), category: 'Decor', ...placeOfMatrix(matrix.premultiply(straight)), isScaled: entity.scale ? true : undefined }))
  const logic: CarriedLogic = []
  let filled = 0
  things.forEach((x, i) => {
    const options = optionsOf(x, facts.get(x.entity.prefabname) ?? null, isOwnThing)
    if (Object.values(options).some((y) => y !== undefined)) logic.push({ kind: 'options', object: i, ...options })
    if ((x.entity.items as unknown[] | undefined)?.length) filled++
  })
  const wires = wiresOf(things)
  const blocks = things.filter((x) => 'grade' in x.entity).length
  return { prefab: { name, objects, logic: [...logic, ...wires] }, blocks, others: things.length - blocks, wires: wires.length, filled, gone: [...gone] }
}

async function factsFor(entities: PastedEntity[], factsOf: Known['factsOf']) {
  const paths = new Set<string>()
  const look = (x: PastedEntity) => {
    paths.add(x.prefabname)
    x.children?.forEach(look)
  }
  entities.forEach(look)
  return new Map(await Promise.all([...paths].map(async (x) => [x, await factsOf(x.toLowerCase())] as const)))
}

/** Turns it so its walls go along the map, and puts its middle at 0. */
function straighten(things: Thing[]) {
  const placed = things.map((x) => ({ path: x.entity.prefabname.toLowerCase(), matrix: x.matrix }))
  const grounded = placed.filter((x) => isFoundation(x.path))
  const [first] = [...grounded.filter((x) => !x.path.includes('triangle')), ...grounded, ...placed]
  const yaw = placeOfMatrix(first.matrix).rotation[1] % 90
  const turn = new Matrix4().makeRotationY(-yaw * MathUtils.DEG2RAD)
  const at = (grounded.length ? grounded : placed).map((x) => new Vector3().setFromMatrixPosition(x.matrix).applyMatrix4(turn))
  const middle = (axis: 'x' | 'z') => (Math.min(...at.map((x) => x[axis])) + Math.max(...at.map((x) => x[axis]))) / 2
  const lowest = Math.min(...at.map((x) => x.y)) - (grounded.length ? RAISED : 0)
  return new Matrix4().makeTranslation(-middle('x'), -lowest, -middle('z')).multiply(turn)
}

function optionsOf({ entity, on }: Thing, facts: PrefabFacts | null, isOwnThing: (x: PastedEntity) => boolean): Partial<ObjectOptions> {
  const { flags = {}, IOEntity: wires } = entity
  const skin = String(entity.skinid ?? 0)
  const isFed = wires?.inputs?.some((x) => x.connectedID)
  const isOn = facts?.opens ? flags.Open : hasSwitch(facts) && (!isFed || facts!.scripts.includes('ElectricSwitch')) && flags.On
  const pictures = picturesOf(entity)
  const { code, children } = partsOf(entity, isOwnThing)
  return {
    skin: skin === '0' ? undefined : skin,
    isOn: isOn || undefined,
    code,
    pictures,
    device: deviceOf(entity),
    paste: extrasOf(entity, children, !!pictures, on),
  }
}

/** The code of its lock, and what else hangs on it and isn't a thing of its own. */
function partsOf({ children = [], lock }: PastedEntity, isOwnThing: (x: PastedEntity) => boolean) {
  // Older versions had locks beside the thing, and not on it.
  let code = isCode((lock as any)?.code) ? (lock as any).code as string : undefined
  const parts = children.filter((x) => !isOwnThing(x)).map((x) => {
    if (x.prefabname !== CODE_LOCK || !isCode(x.code)) return x
    code = x.code
    const { code: _, ...rest } = x
    return rest as PastedEntity
  })
  return { code, children: parts }
}

function picturesOf({ sign }: PastedEntity) {
  const from = sign as Record<string, unknown> | undefined
  if (!from) return undefined
  const count = Math.max(1, numberOf(from.amount, 1))
  const pictures = Array.from({ length: count }, (_, i) => from[`texture${i}`] ?? (i ? undefined : from.texture) ?? null)
  // Anything but PNG can't be shown, and stays as it is.
  return pictures.some(Boolean) && pictures.every((x) => x === null || isPicture(x)) ? (pictures as (string | null)[]) : undefined
}

function deviceOf(entity: PastedEntity): DeviceSettings | undefined {
  const { IOEntity: wires, cctv } = entity
  const device: DeviceSettings = {}
  if ('grade' in entity) {
    device.grade = numberOf(entity.grade)
    if (numberOf(entity.customColour)) device.color = numberOf(entity.customColour)
    const papers = ['', '2'].map((side) => (numberOf(entity[`wallpaperID${side}`]) ? { skin: String(entity[`wallpaperID${side}`]), rotation: numberOf(entity[`wallpaperRotation${side}`]) } : null))
    if (papers.some(Boolean)) device.papers = papers
  }
  if (wires) {
    const set = (name: 'seconds' | 'branch' | 'target' | 'frequency', value: unknown) => value !== undefined && (device[name] = numberOf(value))
    set('seconds', wires.timerLength)
    set('branch', wires.branchAmount)
    set('target', wires.targetNumber)
    if (numberOf(wires.frequency)) set('frequency', wires.frequency)
  }
  const { rcIdentifier } = (cctv ?? {}) as { rcIdentifier?: string }
  if (rcIdentifier) device.identifier = rcIdentifier
  return isFilled(device) ? device : undefined
}

function extrasOf(entity: PastedEntity, children: PastedEntity[], hasPictures: boolean, on: PasteExtras['on']): PasteExtras | undefined {
  const data = except(entity, READ)
  const flags = Object.fromEntries(Object.entries(entity.flags ?? {}).filter(([name, x]) => x && !('grade' in entity && MOMENTARY.has(name))))
  if (isFilled(flags)) data.flags = flags
  if (children.length) data.children = children
  if (entity.sign) data.sign = hasPictures ? { locked: (entity.sign as any).locked === true } : entity.sign
  const wires = entity.IOEntity && except(entity.IOEntity, READ_WIRES)
  if (isFilled(wires)) data.IOEntity = wires
  const slack: Record<number, number[]> = {}
  entity.IOEntity?.outputs?.forEach((x, i) => x.connectedID && x.slackLevels?.some(Boolean) && (slack[i] = x.slackLevels))
  if (!isFilled(data) && !on && !isFilled(slack)) return undefined
  return { of: entity.prefabname.toLowerCase(), data: withoutPlayers(data), on, slack: isFilled(slack) ? slack : undefined }
}

/** `matrix` has to be the one it ends up with. */
function wiresOf(things: Thing[]) {
  const byId = new Map<number, number>()
  things.forEach(({ entity }, i) => {
    const id = entity.IOEntity?.oldID ?? entity.oldID
    if (id && !byId.has(id)) byId.set(id, i)
  })
  return things.flatMap(({ entity, matrix }, from) =>
    (entity.IOEntity?.outputs ?? []).flatMap((x, output) => {
      const to = x.connectedID ? byId.get(x.connectedID) : undefined
      if (to === undefined) return []
      // The first and the last one are where it is plugged in.
      const points = (x.linePoints ?? []).slice(1, -1).reverse().map((p) => new Vector3(...vecOf(p)).applyMatrix4(matrix).toArray() as Vec3)
      return [{ kind: 'wire' as const, from, output, to, input: numberOf(x.connectedToSlot), color: WIRE_COLORS[numberOf(x.wireColour)] ?? 'Gray', points }]
    })
  )
}
