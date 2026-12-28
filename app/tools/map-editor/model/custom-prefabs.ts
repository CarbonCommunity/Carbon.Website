import { markRaw, shallowRef } from 'vue'
import type { PrefabStamp, StampPicture } from '../../rust-files/world-rules'
import type { Vec3 } from '../format/world-file'
import { type CarriedLogic, namedIn, readLogic, takeLogic } from './carried-logic'
import type { LogicItem } from './logic'
import type { MapObject } from './objects'
import { keep, kept } from './storage'

/** Objects that were put together once, to be placed again as one. */
export interface CustomPrefab {
  id: string
  name: string
  /** Around the middle of its base, which is at 0. */
  objects: { prefab: number; category: string; position: Vec3; rotation: Vec3; scale: Vec3; isScaled?: boolean }[]
  /** Wires between them, and their settings. */
  logic?: CarriedLogic
  /** The land it was saved from, for the generator. */
  land?: PrefabStamp
  /** Goes up each time it is saved again after somebody edited it. */
  version?: number
}

const KEY = 'custom-prefabs'
export const customPrefabs = shallowRef<CustomPrefab[]>([])
let isRead = false

export async function readCustomPrefabs() {
  if (isRead) return
  isRead = true
  // Some have thousands of objects, and none of them ever change in place.
  customPrefabs.value = ((await kept<CustomPrefab[]>(KEY).catch(() => null)) ?? []).map((x) => markRaw(x))
}

function set(list: CustomPrefab[]) {
  customPrefabs.value = list.sort((a, b) => a.name.localeCompare(b.name))
  void keep(KEY, list).catch(() => {})
}

export const addCustomPrefab = (prefab: Omit<CustomPrefab, 'id'>) => addCustomPrefabs([prefab])
/** Whoever opens the same file twice still has it once. Gives them as they are kept. */
export function addCustomPrefabs(prefabs: Omit<CustomPrefab, 'id'>[]) {
  const kept = customPrefabs.value.filter((x) => !prefabs.some((y) => y.name === x.name && y.objects.length === x.objects.length && JSON.stringify(y.objects) === JSON.stringify(x.objects)))
  const added = prefabs.map((x): CustomPrefab => markRaw({ ...x, id: crypto.randomUUID() }))
  set([...kept, ...added])
  return added
}
/** In the place of the one with its id. Fails when the browser can't keep it. */
export async function saveCustomPrefab(prefab: CustomPrefab) {
  const list = [...customPrefabs.value.filter((x) => x.id !== prefab.id), markRaw(prefab)].sort((a, b) => a.name.localeCompare(b.name))
  await keep(KEY, list)
  customPrefabs.value = list
}

/** A name none of them has yet: this one, or with a number after it. */
export function freeName(name: string) {
  const taken = new Set(customPrefabs.value.map((x) => x.name.toLowerCase()))
  if (!taken.has(name.toLowerCase())) return name
  // Not only a number: Junkyard 2 is another one of the game's.
  const bare = name.replace(/ \(\d+\)$/, '')
  for (let i = 2; ; i++) if (!taken.has(`${bare} (${i})`.toLowerCase())) return `${bare} (${i})`
}

/** What is set for its objects, by their place in it. */
export const optionsIn = ({ logic }: Pick<CustomPrefab, 'logic'>) => new Map(logic?.flatMap((x) => (x.kind === 'options' ? [[x.object, x] as const] : [])))

/** What tells pictures of it apart. */
export const pictureId = ({ id, version }: CustomPrefab) => (version ? `${id}.${version}` : id)

/** Objects of a map with their wires and settings, the way a prefab has them. `base` becomes its middle. */
export function packed(objects: MapObject[], logic: Iterable<LogicItem>, base: Vec3, shown: (x: MapObject) => Pick<MapObject, 'scale'>): Pick<CustomPrefab, 'objects' | 'logic'> {
  const all = [...logic]
  const own = takeLogic(all, objects.map((x) => x.key))
  const less = (p: Vec3): Vec3 => [p[0] - base[0], p[1] - base[1], p[2] - base[2]]
  return {
    objects: objects.map((x) => ({ prefab: x.prefab, category: x.category, position: less(x.position), rotation: x.rotation, scale: shown(x).scale, isScaled: x.isScaled })),
    logic: [...own, ...namedIn(own, all)].map((item) => (item.kind === 'wire' ? { ...item, points: item.points.map(less) } : item.kind === 'route' ? { ...item, nodes: item.nodes.map(less) } : item)),
  }
}

export const removeCustomPrefab = (id: string) => set(customPrefabs.value.filter((x) => x.id !== id))
export const renameCustomPrefab = (id: string, name: string) => set(customPrefabs.value.map((x) => (x.id === id ? markRaw({ ...x, name }) : x)))

export const exportCustomPrefab = ({ name, objects, logic, land }: CustomPrefab) => JSON.stringify({ type: 'carbon-map-prefab', version: 1, name, objects, logic: logic?.length ? logic : undefined, land: land && landToFile(land) }, null, 1)

const isVec = (x: unknown): x is Vec3 => Array.isArray(x) && x.length === 3 && x.every((v) => Number.isFinite(v))

const PICTURES = ['height', 'blend', 'splat0', 'splat1', 'biome', 'topology', 'alpha'] as const

const toBase64 = (bytes: Uint8Array) => {
  let text = ''
  // All at once is too much for a call.
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(text)
}

const landToFile = (land: PrefabStamp) => ({ ...land, ...Object.fromEntries(PICTURES.flatMap((x) => (land[x] ? [[x, { ...land[x], pixels: toBase64(land[x].pixels) }]] : []))) })

/** Undefined when it isn't land the way it is saved here. */
function landFromFile(value: unknown): PrefabStamp | undefined {
  const x = value as Record<string, any> | undefined
  const isNumber = (v: unknown) => typeof v === 'number' && Number.isFinite(v)
  if (!x || typeof x !== 'object' || ![x.size, x.extents, x.offset].every(isVec) || ![x.radius, x.fade, x.splatMask, x.biomeMask, x.topologyMask].every(isNumber) || !(x.size[0] > 0 && x.size[2] > 0)) return undefined
  const land: PrefabStamp = { size: x.size, extents: x.extents, offset: x.offset, radius: x.radius, fade: x.fade, splatMask: x.splatMask, biomeMask: x.biomeMask, topologyMask: x.topologyMask, removesTopology: x.removesTopology === true, cliffSplat: x.cliffSplat === true, cliffTopology: x.cliffTopology === true }
  for (const name of PICTURES) {
    const picture = x[name]
    if (!picture || typeof picture.pixels !== 'string') continue
    let pixels: Uint8Array
    try {
      pixels = Uint8Array.from(atob(picture.pixels), (c) => c.charCodeAt(0))
    } catch {
      return undefined
    }
    const { width, height } = picture as StampPicture
    if (!(width >= 4 && height >= 4 && width * height * 4 === pixels.length)) return undefined
    land[name] = { width, height, pixels }
  }
  return PICTURES.some((x) => land[x]) ? land : undefined
}

export function importCustomPrefab(text: string) {
  let file: Partial<Omit<CustomPrefab, 'land'>> & { type?: string; land?: unknown }
  try {
    file = JSON.parse(text)
  } catch {
    throw new Error('This file isn’t a custom prefab.')
  }
  const isFine = file.type === 'carbon-map-prefab' && Array.isArray(file.objects) && file.objects.every((x) => Number.isInteger(x.prefab) && isVec(x.position) && isVec(x.rotation) && isVec(x.scale))
  if (!isFine) throw new Error('This file isn’t a custom prefab.')
  addCustomPrefab({ name: String(file.name || 'Prefab').slice(0, 60), objects: file.objects!.map(({ prefab, category, position, rotation, scale, isScaled }) => ({ prefab, category: String(category ?? 'Decor'), position, rotation, scale, isScaled: isScaled === true || undefined })), logic: readLogic(file.logic, file.objects!.length), land: landFromFile(file.land) })
}
