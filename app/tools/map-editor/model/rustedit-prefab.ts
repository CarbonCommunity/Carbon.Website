import { Matrix4, Vector3 } from 'three'
import type { PrefabStamp, StampPicture } from '../../rust-files/world-rules'
import { prefabId } from '../../server/protocol'
import { hasLock, PASSWORD } from '../format/locked'
import { unpackSmall } from '../format/lz4'
import { ProtoReader } from '../format/protobuf'
import type { Vec3 } from '../format/world-file'
import { readPixels } from '../terrain/height-files'
import { type CarriedLogic, namedIn, takeLogic } from './carried-logic'
import type { CustomPrefab } from './custom-prefabs'
import { FLOOR, HEIGHT, shortOf, SPLATS } from './grids'
import type { LogicItem } from './logic'
import type { MapObject } from './objects'
import { changeFor, type MoveReport } from './rustedit-convert'
import { partsOf, type RustEditData, SECOND } from './rustedit-data'
import { lootIn, type NewRecord, noSecond, type OldLoot, type OldShop, outfitsIn, type SecondData, secondFrom, shopsIn } from './rustedit-second'
import { matrixOf, placeOfMatrix } from './transform'

/**
 * Prefabs and monuments made with RustEdit, with all that belongs to them. RustEdit 1 has a `.prefab` with pictures
 * of the land next to it, and RustEdit 2 has all of it in one `.asset`. Loot and what machines sell can be files of
 * their own for both.
 */
export interface GivenFile {
  /** With its folders, if it has any. */
  path: string
  bytes: () => Promise<Uint8Array>
}

export interface FoundPrefab extends MoveReport {
  prefab: Omit<CustomPrefab, 'id'>
}

interface Lists {
  loot: OldLoot[]
  shops: OldShop[]
}

export type ItemOf = (name: string) => number | undefined
export type PathOf = (prefab: number) => string | undefined

const LOOT = /\.lprof$/i
const SHOP = /\.vprof$/i
const FIRST = /\.prefab$/i
const NEW = /\.asset$/i
/** What can be opened here, but for the pictures that lie next to a `.prefab`. */
export const isRustEditFile = (path: string) => [LOOT, SHOP, FIRST, NEW].some((x) => x.test(path))
export const isListFile = (path: string) => LOOT.test(path) || SHOP.test(path)

const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1).replace(/\.\w+$/, '')
const damaged = (path: string) => new Error(`“${path.slice(path.lastIndexOf('/') + 1)}” is damaged, or written in a way this editor doesn’t know.`)

// ---------- Loot and shops ----------

/** One list as the only one of many, the way monuments and maps have them. */
function wrapped(bytes: Uint8Array) {
  const head = [10]
  let size = bytes.length
  for (; size > 127; size >>>= 7) head.push((size & 127) | 128)
  head.push(size)
  const out = new Uint8Array(head.length + bytes.length)
  out.set(head)
  out.set(bytes, head.length)
  return out
}

export async function readLists(files: GivenFile[]): Promise<Lists> {
  const lists: Lists = { loot: [], shops: [] }
  for (const { path, bytes } of files) {
    if (!isListFile(path)) continue
    try {
      const data = wrapped(unpackSmall(await bytes()))
      const list = LOOT.test(path) ? lootIn(data) : shopsIn(data)
      for (const x of list) x.name ||= nameOf(path)
      ;(lists[LOOT.test(path) ? 'loot' : 'shops'] as (OldLoot | OldShop)[]).push(...list)
    } catch {
      throw damaged(path)
    }
  }
  return lists
}

/** Runs what was found through the same steps as a whole map, without there being one. */
function converted(data: SecondData, itemOf: ItemOf, pathOf: PathOf) {
  let last = 0
  const nextKey = () => ++last
  const map: RustEditData = { ...secondFrom(data), key: nextKey() }
  return changeFor({ old: new Map([[map.key, map]]), objects: new Map(), logic: new Map(), unknown: [], nextKey }, itemOf, pathOf)
}

/** Loot and shops on their own, the way a map has them. */
export function listsAsLogic({ loot, shops }: Lists, itemOf: ItemOf): { logic: CarriedLogic; left: string[] } {
  const { logic, left } = converted({ ...noSecond(), loot, shops }, itemOf, () => undefined)
  return { logic: logic.flatMap((x) => {
    const { key: _, ...item } = x
    return x.kind === 'loot' || x.kind === 'shop' ? [item as CarriedLogic[number]] : []
  }), left: left.map((x) => x.text) }
}

// ---------- The land ----------

type Masks = Pick<PrefabStamp, 'splatMask' | 'biomeMask' | 'topologyMask'>

/** Heights are kept as parts of the whole height of a map, from the base of the prefab. */
const landFor = (size: number, radius: number, fade: number, masks: Masks): PrefabStamp => ({
  size: [size, HEIGHT, size], extents: [size / 2, HEIGHT / 2, size / 2], offset: [0, 0, 0], radius, fade, ...masks, removesTopology: false, cliffSplat: false, cliffTopology: true,
})

const PARTS = ['height', 'blend', 'splat0', 'splat1', 'biome', 'topology', 'alpha'] as const
const hasLand = (land: PrefabStamp) => PARTS.some((x) => land[x])

/** A picture from numbers, one for each cell. */
function picture(count: number, pixel: (cell: number, out: Uint8Array, at: number) => void): StampPicture | undefined {
  const width = Math.round(Math.sqrt(count))
  if (width < 4 || width * width !== count) return undefined
  const pixels = new Uint8Array(count * 4)
  for (let i = 0; i < count; i++) pixel(i, pixels, i * 4)
  return { width, height: width, pixels }
}

/** Where it stops, and over how far it blends into what is around it. Only its heights go by the picture itself. */
function edgeOf(blend: Uint8Array, size: number) {
  const width = Math.round(Math.sqrt(blend.length))
  let radius = 0
  let inner = Infinity
  blend.forEach((value, i) => {
    const far = Math.hypot((i % width) / (width - 1) - 0.5, Math.floor(i / width) / (width - 1) - 0.5) * size
    if (value > 0) radius = Math.max(radius, far)
    if (value < 250) inner = Math.min(inner, far)
  })
  radius = Math.min(radius, size / 2)
  return { radius, fade: Math.max(1, radius - inner) }
}

// ---------- RustEdit 1 ----------

/** What each picture next to a `.prefab` is. Without an ending of its own a `.png` only shows how it looks. */
const PICTURES = { heights: 'height', splat0: 'splat0', splat1: 'splat1', biome: 'biome', topology: 'topology', alpha: 'alpha' } as const

interface OldDevice {
  path: string
  position: Vec3
  outputs: { path: string; position: Vec3; socket: number }[]
  /** Its settings, by their numbers in the file. */
  values: Map<number, number | string>
}

function vectorIn(reader: ProtoReader, or = 0): Vec3 {
  const out: Vec3 = [or, or, or]
  reader.message((tag) => {
    const axis = [13, 21, 29].indexOf(tag)
    if (axis < 0) reader.skip(tag)
    else out[axis] = reader.float()
  })
  return out
}

function deviceIn(reader: ProtoReader): OldDevice {
  const device: OldDevice = { path: '', position: [0, 0, 0], outputs: [], values: new Map() }
  reader.message((tag) => {
    if (tag === 10) device.path = reader.string()
    else if (tag === 18) device.position = vectorIn(reader)
    else if (tag === 34) {
      const end = { path: '', position: [0, 0, 0] as Vec3, socket: 0 }
      reader.message((x) => {
        if (x === 10) end.path = reader.string()
        else if (x === 18) end.position = vectorIn(reader)
        else if (x === 32) end.socket = reader.int32()
        else reader.skip(x)
      })
      device.outputs.push(end)
    } else if (tag === 26) reader.skip(tag)
    else if ((tag & 7) === 0) device.values.set(tag >> 3, reader.int32())
    else if ((tag & 7) === 5) device.values.set(tag >> 3, reader.float())
    else if ((tag & 7) === 2) device.values.set(tag >> 3, reader.string())
    else reader.skip(tag)
  })
  return device
}

/** The settings of a device in the words of RustEdit 2. They have the same ones for all kinds, so only what belongs to this one counts. */
function dataOf({ path, values }: OldDevice): NonNullable<NewRecord['Data']> {
  const file = path.slice(path.lastIndexOf('/') + 1).toLowerCase()
  const number = (field: number) => Number(values.get(field)) || 0
  const text = (field: number) => String(values.get(field) ?? '')
  const seconds = number(7)
  if (path.endsWith('/elevator.prefab')) return { Elevator: { Floors: number(16) } }
  if (file.includes('cardreader')) return { CardReader: { Level: number(5), Duration: seconds } }
  if (file.includes('button')) return { PressButton: { PressDuration: seconds } }
  if (file.startsWith('timer')) return { TimerSwitch: { TimerLength: seconds } }
  if (/doormanipulator|doorcontroller/.test(file)) return { DoorManipulator: { Action: values.has(6) ? number(6) : 0 } }
  if (/^rf|pager/.test(file)) return { RFBroadcaster: { Frequency: number(8) } }
  if (file.includes('branch')) return { ElectricalBranch: { BranchAmount: number(12) } }
  if (file.includes('counter')) return { PowerCounter: { Target: number(13), Passthrough: !!number(15) } }
  if (/turret|sentry/.test(file)) return { AutoTurret: { WeaponShortname: text(11), UnlimitedAmmo: !!number(9), PeaceKeeper: !!number(10) } }
  if (text(14)) return { CCTV_RC: { Identifier: text(14) } }
  return text(17) ? { Telephone: { PhoneName: text(17) } } : {}
}

const VENDING = /vending/i
const spot = (prefab: number, position: Vec3) => `${prefab}|${position.map((x) => x.toFixed(3)).join('|')}`
const pointOf = ([x, y, z]: Vec3) => ({ x, y, z })

async function readFirst({ path, bytes }: GivenFile, near: GivenFile[], lists: Lists, itemOf: ItemOf, pathOf: PathOf): Promise<FoundPrefab> {
  const file = await bytes()
  const records: NewRecord[] = []
  const devices: OldDevice[] = []
  const more = new Set<string>()
  const land = { size: 0, fade: 0, splatMask: 0, biomeMask: 0, topologyMask: 0 }
  try {
    const reader = new ProtoReader(unpackSmall(file, 4))
    while (reader.hasMore) {
      const tag = reader.varint()
      if (tag === 10) {
        reader.message((x) => {
          const name = (['size', 'fade', 'splatMask', 'biomeMask', 'topologyMask'] as const)[(x >> 3) - 1]
          if (!name || ((x & 7) !== 0 && (x & 7) !== 5)) reader.skip(x)
          else land[name] = (x & 7) === 5 ? reader.float() : reader.int32()
        })
      } else if (tag === 26) {
        const record: NewRecord = { Type: 'Prefab', UniqueId: records.length + 1, PrefabID: 0, Position: { x: 0, y: 0, z: 0 } }
        reader.message((x) => {
          if (x === 10) record.Category = reader.string()
          else if (x === 16) record.PrefabID = reader.varint()
          else if (x === 26) record.Position = pointOf(vectorIn(reader))
          else if (x === 34) record.Rotation = pointOf(vectorIn(reader))
          else if (x === 42) record.Scale = pointOf(vectorIn(reader))
          else reader.skip(x)
        })
        records.push(record)
      } else if (tag === 42) {
        reader.message((x) => {
          if (x === 10) devices.push(deviceIn(reader))
          else reader.skip(x)
        })
      } else if ((tag & 7) === 2 && tag >> 3 > 5 && tag >> 3 < 11) {
        if (reader.data().length) more.add('lists RustEdit 1 keeps with a prefab')
      } else reader.skip(tag)
    }
  } catch {
    throw damaged(path)
  }
  if (!records.length || records.some((x) => !x.PrefabID)) throw damaged(path)

  // Crates and machines say in their category which list they have, after the third colon.
  for (const record of records) {
    const profile = String(record.Category ?? '').split(':').slice(3).join(':')
    if (profile) record.Data = VENDING.test(pathOf(record.PrefabID!) ?? '') || (!pathOf(record.PrefabID!) && lists.shops.some((x) => x.name === profile)) ? { NPCVendingMachine: { VendingProfile: profile } } : { LootContainer: { LootProfile: profile } }
  }
  const free = new Map<string, NewRecord[]>()
  for (const x of records) {
    const id = spot(x.PrefabID!, [x.Position.x, x.Position.y, x.Position.z])
    free.set(id, [...(free.get(id) ?? []), x])
  }
  const ids = new Map<string, number>()
  const idOf = (path: string) => ids.get(path) ?? ids.set(path, prefabId(path)).get(path)!
  const found = new Map<string, NewRecord>()
  const pairs = devices.flatMap((device) => {
    const id = spot(idOf(device.path), device.position)
    const record = free.get(id)?.shift()
    if (record && !found.has(id)) found.set(id, record)
    return record ? [{ device, record }] : []
  })
  for (const { device, record } of pairs) {
    const Outputs = device.outputs.map((x) => (x.path ? { ConnectedEntity: found.get(spot(idOf(x.path), x.position))?.UniqueId ?? -1, ConnectedSlot: x.socket, WireColor: 0 } : null))
    record.Data = { ...record.Data, ...dataOf(device), IOEntity: { Outputs } }
  }

  const stamp = landFor(land.size, land.size / 2, land.fade, land)
  for (const x of near) {
    const part = PICTURES[x.path.slice(path.length + 1).toLowerCase() as keyof typeof PICTURES]
    if (!part) continue
    const picture = await readPixels(await x.bytes())
    if (!picture || picture.width < 4 || picture.height < 4) throw damaged(x.path)
    stamp[part] = picture
  }
  return finished(nameOf(path), { ...noSecond(), records, ...lists, others: [...more] }, land.size > 0 && hasLand(stamp) ? stamp : undefined, itemOf, pathOf)
}

// ---------- RustEdit 2 ----------

interface Nested extends Omit<NewRecord, 'Data'> {
  Children?: Nested[]
  Splines?: { Knots?: { Position: { x: number; y: number; z: number } }[]; Closed?: boolean }[]
  NameOverride?: string | null
  Data?: NewRecord['Data'] & { CollectionSettings?: Record<string, unknown> }
}

const MOST_DEPTH = 32

/** All of them in one list, each where it stands in the end. What only holds others together isn't needed. */
function flatten(roots: Nested[], onSpline: (spline: Nested, matrix: Matrix4) => void) {
  const records: NewRecord[] = []
  const vector = (x: NewRecord['Scale'], or: number): Vec3 => (x ? [x.x, x.y, x.z] : [or, or, or])
  const walk = (list: Nested[], parent: Matrix4 | null, depth: number) => {
    for (const { Children, ...x } of list) {
      const own = matrixOf({ position: vector(x.Position, 0), rotation: vector(x.Rotation, 0), scale: vector(x.Scale, 1) })
      const matrix = parent ? new Matrix4().multiplyMatrices(parent, own) : own
      if (x.Type === 'Spline') onSpline(x, matrix)
      if (x.Type !== 'Entity') {
        const at = parent && placeOfMatrix(matrix)
        records.push(at ? { ...x, Position: pointOf(at.position), Rotation: pointOf(at.rotation), Scale: pointOf(at.scale) } : x)
      }
      if (Children?.length && depth < MOST_DEPTH) walk(Children, matrix.equals(NOWHERE) ? null : matrix, depth + 1)
    }
  }
  walk(roots, null, 0)
  return records
}
const NOWHERE = new Matrix4()

const wholes = (bytes: Uint8Array) => bytes.slice().buffer

function landIn(parts: Map<string, Uint8Array>, settings: Record<string, unknown>, size: number): PrefabStamp | undefined {
  const saves = (name: string) => settings[`Save${name}`] !== false
  const mask = (name: string) => Number(settings[`${name}Mask`]) || 0
  const part = (name: string, saved: string) => (saves(saved) ? parts.get(`collection${name}`) : undefined)
  const blend = parts.get('collectionBlend')
  const stamp = landFor(size, size / 2, size / 8, { splatMask: mask('Splat'), biomeMask: mask('Biome'), topologyMask: mask('Topology') })
  if (blend?.length) {
    Object.assign(stamp, edgeOf(blend, size))
    stamp.blend = picture(blend.length, (i, out, at) => (out[at + 3] = blend[i]))
  }
  const height = part('Height', 'Height')
  if (height?.length) {
    const base = shortOf(FLOOR + HEIGHT / 2)
    const values = new Int16Array(wholes(height))
    stamp.height = picture(values.length, (i, out, at) => {
      const value = values[i] - base
      out[at] = value & 255
      out[at + 2] = (value >> 8) & 255
    })
  }
  if (!stamp.height) stamp.blend = undefined
  const layers = (data: Uint8Array, channels: number, first: number) => {
    const count = data.length / channels
    return picture(count, (i, out, at) => {
      for (let c = 0; c < 4 && first + c < channels; c++) out[at + c] = data[(first + c) * count + i]
    })
  }
  const splat = part('Splat', 'Splat')
  if (splat?.length && stamp.splatMask) Object.assign(stamp, { splat0: layers(splat, SPLATS, 0), splat1: layers(splat, SPLATS, 4) })
  const biome = part('Biome', 'Biome')
  // Older ones don't have the jungle.
  if (biome?.length && stamp.biomeMask) stamp.biome = layers(biome, Number.isInteger(Math.sqrt(biome.length / 5)) ? 5 : 4, 0)
  const topology = part('Topology', 'Topology')
  if (topology?.length && stamp.topologyMask) stamp.topology = picture(topology.length / 4, (i, out, at) => out.set(topology.subarray(i * 4, i * 4 + 4), at))
  const alpha = part('Alpha', 'Alpha')
  if (alpha?.length && alpha.some((x) => x < 255)) stamp.alpha = picture(alpha.length, (i, out, at) => (out[at + 3] = alpha[i]))
  return hasLand(stamp) ? stamp : undefined
}

async function readNew({ path, bytes }: GivenFile, lists: Lists, itemOf: ItemOf, pathOf: PathOf): Promise<FoundPrefab> {
  let data: Uint8Array
  let size = 0
  const file = await bytes()
  try {
    data = unpackSmall(file)
    const reader = new ProtoReader(data)
    if (reader.varint() === 8) size = reader.varint()
  } catch {
    throw damaged(path)
  }
  const map = { name: SECOND, data }
  const parts = partsOf(map)
  if (hasLock([map]) || [...parts.keys()].some((x) => PASSWORD.test(x))) throw new Error(`“${nameOf(path)}” is protected with a password by whoever made it, so it can’t be opened here.`)
  const text = parts.get('entities')
  if (!text) throw damaged(path)
  const second: SecondData = { ...noSecond(), loot: [...lists.loot], shops: [...lists.shops] }
  let roots: Nested[]
  let land: PrefabStamp | undefined
  try {
    roots = JSON.parse(new TextDecoder().decode(text))
    if (!Array.isArray(roots)) throw damaged(path)
    const byId = new Set<number>()
    second.records = flatten(roots, ({ UniqueId, Splines, NameOverride }, matrix) => {
      byId.add(UniqueId)
      Splines?.forEach(({ Knots, Closed }, index) => {
        const nodes = (Knots ?? []).map(({ Position: { x, y, z } }) => new Vector3(x, y, z).applyMatrix4(matrix).toArray() as Vec3)
        if (nodes.length > 1) second.routes.push({ entity: UniqueId, index, name: NameOverride || '', nodes, isLoop: !!Closed, hasMore: false })
      })
    })
    // A path nobody walks can be for anything.
    const walked = new Set(second.records.flatMap((x) => (x.WalkPathEntity ? [`${x.WalkPathEntity}|${x.WalkPathSpline ?? 0}`] : [])))
    second.routes = second.routes.filter((x) => walked.has(`${x.entity}|${x.index}`))
    if (second.records.some((x) => typeof x.Type !== 'string' || !x.Position || (x.Type === 'Prefab' && !Number.isInteger(x.PrefabID)))) throw damaged(path)
    // Its own come first.
    if (parts.get('lootprofiles')?.length) second.loot.unshift(...lootIn(parts.get('lootprofiles')!))
    if (parts.get('vendingprofiles')?.length) second.shops.unshift(...shopsIn(parts.get('vendingprofiles')!))
    if (parts.get('loadoutprofiles')?.length) second.outfits = outfitsIn(parts.get('loadoutprofiles')!)
    if (parts.get('ServerPaths')?.length) second.others.push('routes of vehicles')
    const settings = roots.find((x) => x.Data?.CollectionSettings)?.Data?.CollectionSettings ?? {}
    land = size > 0 ? landIn(parts, settings, size) : undefined
    const pivot = settings.HasPivot ? (['PivotX', 'PivotY', 'PivotZ'].map((x) => Number(settings[x]) || 0) as Vec3) : null
    if (pivot?.some(Boolean)) movePivot(second, land, pivot)
  } catch {
    throw damaged(path)
  }
  return finished(nameOf(path), second, land, itemOf, pathOf)
}

/** It is held somewhere else than in its middle. */
function movePivot(data: SecondData, land: PrefabStamp | undefined, [x, y, z]: Vec3) {
  const less = (p: { x: number; y: number; z: number }) => ({ x: p.x - x, y: p.y - y, z: p.z - z })
  data.records = data.records.map((r) => ({ ...r, Position: less(r.Position) }))
  data.routes = data.routes.map((r) => ({ ...r, nodes: r.nodes.map((n): Vec3 => [n[0] - x, n[1] - y, n[2] - z]) }))
  if (land) land.offset = [-x, -y, -z]
}

// ---------- All of it ----------

function finished(name: string, data: SecondData, land: PrefabStamp | undefined, itemOf: ItemOf, pathOf: PathOf): FoundPrefab {
  for (const x of data.records) x.Category = 'Decor'
  const usedLoot = new Set(data.records.flatMap((x) => [x.Data?.LootContainer?.LootProfile, x.CorpseLoot].filter(Boolean)))
  const usedShops = new Set(data.records.map((x) => x.Data?.NPCVendingMachine?.VendingProfile).filter(Boolean))
  const { objects, logic, moved, left } = converted({ ...data, loot: data.loot.filter((x) => usedLoot.has(x.name)), shops: data.shops.filter((x) => usedShops.has(x.name)) }, itemOf, pathOf)
  if (!objects.length) throw new Error(`There is nothing in “${name}” that can be placed.`)
  return { prefab: { name: name.slice(0, 60), objects: objects.map(plainObject), logic: carried(logic, objects), land }, moved, left }
}

/** The size of what the server spawns only counts when somebody chose one. */
const plainObject = ({ prefab, category, position, rotation, scale }: MapObject): CustomPrefab['objects'][number] => ({ prefab, category, position, rotation, scale, isScaled: scale.some((x) => Math.abs(x - 1) > 0.001) || undefined })

function carried(logic: LogicItem[], objects: MapObject[]): CarriedLogic {
  const own = takeLogic(logic, objects.map((x) => x.key))
  return [...namedIn(own, logic), ...own]
}

/** Reads every prefab among some files, with what the others have for it. */
export async function readPrefabs(files: GivenFile[], itemOf: ItemOf, pathOf: PathOf): Promise<FoundPrefab[]> {
  const lists = await readLists(files)
  const found: FoundPrefab[] = []
  for (const file of files) {
    if (NEW.test(file.path)) found.push(await readNew(file, lists, itemOf, pathOf))
    else if (FIRST.test(file.path)) found.push(await readFirst(file, files.filter((x) => x.path.startsWith(`${file.path}.`)), lists, itemOf, pathOf))
  }
  return found
}
