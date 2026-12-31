import { prefabId } from '../../server/protocol'
import type { PlacedPrefab } from '../../rust-files/world-rules'
import { shaping } from '../check/footing'
import type { Vec3 } from '../format/world-file'
import { AI_STEPS, removeStep } from '../model/ai-steps'
import { categoryOf, kindOf } from '../model/kinds'
import { B, S, T } from '../model/layers'
import type { MapObject } from '../model/objects'
import { readableName, searchNamed } from '../model/prefabs'
import { LEAST_ROOM } from '../model/ranges'
import { leaning } from '../model/transform'
import { sample } from '../terrain/brush'
import { WATERS } from '../terrain/coast'
import { fitsLand, guessUnder, laidUnder, LandTrial, layLand, type Standing } from '../terrain/monument-land'
import { MONUMENT, type MonumentSeat, seatHeight, seatOf } from '../terrain/monument-seat'
import type { KIND_IDS } from './definitions'
import { type Answer, counted, type Desk, filesOf, limitsOf, onMap, type Only, Refusal, round, slopeAt } from './desk'

/** How long the shapes of prefabs may take to be read (ms). Without them only their sizes are missing. */
const READING_MOST = 15_000
/** Of what was placed or moved, so many are named one by one. */
const NAMED = 60
/** How much of their width scattered things keep free. The crowns of trees grow into each other. */
const SNUG = 0.8
const SNUG_TREES = 0.35
/** Where nothing gets scattered: water, roads, and what belongs to something. */
const KEPT_FREE = T.Road | T.Rail | T.Monument | T.Building
/** So often it looks for a place for each before the area is full. */
const TRIES = 40

function pathsIn(desk: Desk) {
  filesOf(desk)
  return desk.editor.placeable.value
}

/** Has the sizes ready. */
export async function readSizes({ editor }: Desk, paths: Iterable<string>) {
  const unknown = [...new Set(paths)].filter((x) => !editor.boxOf(x))
  if (unknown.length) await Promise.race([Promise.allSettled(unknown.map((x) => editor.readShapes([x]))), new Promise((resolve) => setTimeout(resolve, READING_MOST))])
}

function sizeOf({ editor }: Desk, path: string) {
  const box = editor.boxOf(path)
  if (!box || box.isEmpty()) return 'size unknown'
  const size = [box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z].map((x) => Math.round(x * 10) / 10)
  return `${size[0]} x ${size[2]} m, ${size[1]} m high${box.min.y < -0.2 ? `, ${round(-box.min.y)} m of it below the point it stands on` : box.min.y > 0.3 ? `, beginning ${round(box.min.y)} m above the point it stands on` : ''}`
}

/** What players call monuments that have another name in the game's files. */
const CALLED: Record<string, string> = { outpost: 'compound', dome: 'sphere_tank', 'bandit camp': 'bandit_town', 'mining outpost': 'warehouse', 'sewer branch': 'radtown_small_3', ranch: 'stables_a', 'large barn': 'stables_b', 'power plant': 'powerplant', 'train yard': 'trainyard', 'oil rig': 'oilrig', 'missile silo': 'nuclear_missile_silo' }
const LINKED: Record<number, string> = { 0: 'road', 2: 'trail', 6: 'rail' }
const SIDES = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest']
/** Closer to the middle than this it's on no side (m). */
const ON_A_SIDE = 15

/** The side these places are on. Empty where they are all around. */
function sideOf(places: { at: readonly [number, number, number] }[]) {
  const [px, pz] = [0, 2].map((i) => places.reduce((sum, { at }) => sum + at[i], 0) / places.length)
  return Math.hypot(px, pz) < ON_A_SIDE ? '' : SIDES[Math.round(((Math.atan2(px, pz) * 180) / Math.PI + 360) / 45) % 8]
}

/** Which way a monument looks before it is turned: where the game wants the sea, and where roads come in. */
function facing({ filters, links }: PlacedPrefab) {
  const isWet = (bits: number) => bits !== -1 && !!(bits & (T.Ocean | T.Offshore)) && !(bits & ~(T.Ocean | T.Oceanside | T.Offshore))
  const wet = filters.filter(({ filter }) => isWet(filter.any) || isWet(filter.all))
  const sea = wet.length ? sideOf(wet) : ''
  const roads = links.flatMap(({ at, type }) => (LINKED[type] ? [`${LINKED[type]} ${sideOf([{ at }]) || 'in the middle'}`] : []))
  return [...(sea ? [`the sea to the ${sea}`] : []), ...(roads.length ? [`entrances: ${[...new Set(roads)].join(', ')}`] : [])].join('; ')
}

export async function findPrefabs(desk: Desk, { query, kind, limit = 20 }: { query: string; kind?: (typeof KIND_IDS)[number]; limit?: number }): Promise<Answer> {
  const all = pathsIn(desk)
  const ofKind = kind ? all.filter((x) => kindOf(x).id === kind) : all
  const said = query.trim().toLowerCase()
  const called = Object.hasOwn(CALLED, said) ? ofKind.filter((x) => MONUMENT.test(x) && x.includes(CALLED[said])) : []
  const found = [...new Set([...called, ...searchNamed(ofKind, query)])]
  if (!found.length) return { text: `No prefab has all of these words${kind ? ` among ${kind}` : ''}. Try fewer or other words.` }
  const some = found.slice(0, limit)
  await readSizes(desk, some)
  const { value: client } = desk.editor.client
  const faces = new Map(await Promise.all(some.filter((x) => MONUMENT.test(x)).map(async (x) => {
    const placed = await client?.placed(x).catch(() => null)
    return [x, placed ? facing(placed) : ''] as const
  })))
  const words = said.split(/\s+/)
  const named = found.filter((x) => words.every((word) => `${x.slice(x.lastIndexOf('/') + 1)} ${readableName(x)}`.toLowerCase().includes(word))).length
  const count = found.length > some.length ? `, the first ${some.length}${named && named < found.length ? `. ${named} have it in their name, the others only in their folder` : ''}` : ''
  return { text: `${counted(found.length, 'prefab')}${count}:\n${some.map((x) => `${x} | ${readableName(x)} | ${kindOf(x).id} | ${sizeOf(desk, x)}${faces.get(x) ? ` | with turn 0: ${faces.get(x)}` : ''}`).join('\n')}` }
}

/** The path as the game writes it. Anything else is a mistake that nobody would see on the map. */
function known(desk: Desk, all: ReadonlySet<string>, path: string) {
  if (all.has(path)) return path
  const like = searchNamed([...all], path.slice(path.lastIndexOf('/') + 1).replace(/\.prefab$/, '').replace(/[._-]+/g, ' ')).slice(0, 5)
  throw new Refusal(`There is no prefab “${path}”.${like.length ? ` Did you mean one of these?\n${like.join('\n')}` : ' Search with find_prefabs.'}`)
}

export const nameOf = ({ editor }: Desk, { prefab, category }: MapObject) => {
  const path = editor.prefabs.pathOf(prefab)
  return path ? readableName(path) : `${category} (prefab ${prefab})`
}

/** What should be looked at where it stands. */
function doubts(desk: Desk, object: MapObject) {
  const { document, editor, view } = desk
  const [x, , z] = object.position
  const isMonument = MONUMENT.test(editor.prefabs.pathOf(object.prefab) ?? '')
  const slope = slopeAt(document, x, z)
  return [...(document.heightAt(x, z) < -0.5 && view.isSea(x, z) ? ['in the sea'] : []), ...(!isMonument && slope > 30 ? [`on a slope of ${Math.round(slope)}°`] : [])]
}

function listed(desk: Desk, objects: MapObject[]) {
  const lines = objects.slice(0, NAMED).map((object) => {
    const notes = doubts(desk, object)
    return `key ${object.key} | ${nameOf(desk, object)} | ${object.position.map(round).join(', ')}${notes.length ? ` | ${notes.join(', ')}` : ''}`
  })
  if (objects.length > NAMED) lines.push(`and ${objects.length - NAMED} more, with the keys ${objects[NAMED].key} to ${objects.at(-1)!.key}`)
  return lines.join('\n')
}

/** x, y, z, as everywhere in the game. */
const ORDER = 'Places are x, y, z.'

export function listObjects(desk: Desk, { x, z, radius, query = '', limit = 50 }: { x?: number; z?: number; radius?: number; query?: string; limit?: number }): Answer {
  const { document, editor } = desk
  const [px, pz] = [x ?? 0, z ?? 0]
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const far = ({ position }: MapObject) => Math.hypot(position[0] - px, position[2] - pz)
  const texts = new Map<number, string>()
  const textOf = ({ prefab, category }: MapObject) => {
    let text = texts.get(prefab)
    if (text === undefined) {
      const path = editor.prefabs.pathOf(prefab)
      texts.set(prefab, (text = `${path ? `${path} ${readableName(path)}` : ''}`.toLowerCase()))
    }
    return `${text} ${category.toLowerCase()}`
  }
  const found = [...document.objects.values()].filter((object) => (radius === undefined || far(object) <= radius) && (!words.length || words.every((word) => textOf(object).includes(word))))
  if (!found.length) return { text: `Nothing like that is placed ${radius === undefined ? 'on the map' : 'there'}.` }
  found.sort((a, b) => far(a) - far(b))
  const lines = found.slice(0, limit).map((object) => {
    const { key, position, rotation, scale, group } = object
    const path = editor.prefabs.pathOf(object.prefab)
    const isScaled = scale.some((v) => Math.abs(v - 1) > 1e-3)
    return [`key ${key}`, path ?? nameOf(desk, object), position.map(round).join(', '), `turn ${Math.round(rotation[1])}`, ...(isScaled ? [`scale ${scale.map(round).join(', ')}`] : []), ...(group === undefined ? [] : [`group ${group}`]), ...(editor.locked.value.has(key) ? ['locked'] : [])].join(' | ')
  })
  return { text: `${counted(found.length, 'object')}${found.length > lines.length ? `, the closest ${lines.length} to ${round(px)}, ${round(pz)}` : ''}. ${ORDER}\n${lines.join('\n')}` }
}

interface PlaceInput {
  prefab: string
  x: number
  z: number
  y?: number
  up?: number
  turn?: number
  pitch?: number
  roll?: number
  scale?: number
  follows_slope?: boolean
}

/** What the game knows about the land of each monument. */
async function seatsOf({ editor }: Desk, paths: Iterable<string>) {
  const seats = new Map<string, MonumentSeat>()
  const { value: client } = editor.client
  if (client) for (const path of new Set(paths)) if (MONUMENT.test(path)) seats.set(path, await seatOf(client, path))
  return seats
}

const whole = (value: number) => ((value % 360) + 360) % 360

export async function placeObjects(desk: Desk, { objects }: { objects: PlaceInput[] }): Promise<Answer> {
  const { document, step } = desk
  const all = new Set(pathsIn(desk))
  const wanted = objects.map((x) => ({ ...x, prefab: known(desk, all, x.prefab) }))
  for (const { x, z } of wanted) onMap(document, [x, z])
  const seats = await seatsOf(desk, wanted.map((x) => x.prefab))
  const put: MapObject[] = []
  await step(AI_STEPS.place, function* () {
    const lands: Standing[] = []
    for (const { prefab, x, z, y, up = 0, turn = 0, pitch = 0, roll = 0, scale = 1, follows_slope: followsSlope } of wanted) {
      const seat = seats.get(prefab)
      const height = y ?? (seat ? seatHeight(document, seat, x, z, turn) : document.heightAt(x, z))
      const straight: Vec3 = [whole(pitch), whole(turn), whole(roll)]
      const object: MapObject = { key: document.nextKey(), prefab: prefabId(prefab), category: categoryOf(prefab), position: [x, height + up, z], rotation: followsSlope && !seat ? leaning(straight, document.normalAt(x, z)) : straight, scale: [scale, scale, scale], isScaled: scale !== 1 || undefined }
      put.push(object)
      if (seat?.stamp && fitsLand(object)) lands.push({ object, stamp: seat.stamp })
    }
    document.change('objects', put)
    yield
    if (lands.length) yield* shaping(document, lands)
  })
  // Shaping the land for one can have moved another.
  const now = put.map((x) => document.objects.get(x.key) ?? x)
  return { text: `Placed ${counted(now.length, 'object')}. ${ORDER}\n${listed(desk, now)}` }
}

interface ScatterInput {
  prefabs: { prefab: string; weight?: number }[]
  x: number
  z: number
  radius: number
  count: number
  spacing?: number
  min_scale?: number
  max_scale?: number
  up?: number
  follows_slope?: boolean
  grounds?: (keyof typeof S)[]
  biomes?: (keyof typeof B)[]
  only?: Only
}

export async function scatterObjects(desk: Desk, input: ScatterInput): Promise<Answer> {
  const { document, editor, view, step } = desk
  const all = new Set(pathsIn(desk))
  const [x, z] = onMap(document, [input.x, input.z])
  const { radius, count, spacing, min_scale: least = 1, max_scale: most = least, up = 0, follows_slope: followsSlope = false, grounds, biomes, only } = input
  const mix = input.prefabs.map(({ prefab, weight = 1 }) => ({ path: known(desk, all, prefab), weight }))
  await readSizes(desk, mix.map((x) => x.path))
  const roomOf = (path: string, scale: number) => Math.max(LEAST_ROOM, spacing ?? editor.reachOf({ path, custom: null, category: '' }) * scale * (kindOf(path).id === 'trees' ? SNUG_TREES : SNUG)) / 2
  const pathOf = new Map(mix.map((x) => [prefabId(x.path), x.path]))
  const widest = Math.max(...mix.map((x) => roomOf(x.path, Math.max(least, most))))
  const total = mix.reduce((sum, x) => sum + x.weight, 0)
  const limits = limitsOf(only)
  const isUnderWater = (only?.max_height ?? 1) <= 0
  const missed = { water: 0, limits: 0, ground: 0, room: 0, kept: 0 }

  function why(px: number, pz: number): keyof typeof missed | '' {
    const height = document.heightAt(px, pz)
    const topology = sample(document, 'topology', px, pz)
    if (topology & KEPT_FREE) return 'kept'
    if (!isUnderWater && ((height < 0.2 && view.isSea(px, pz)) || (topology & WATERS && sample(document, 'water', px, pz) > height))) return 'water'
    if (limits.isOn) {
      const slope = slopeAt(document, px, pz)
      if (height < limits.minHeight || height > limits.maxHeight || slope < limits.minSlope || slope > limits.maxSlope) return 'limits'
    }
    if (grounds?.length && !grounds.some((name) => S[name] === sample(document, 'splat', px, pz))) return 'ground'
    if (biomes?.length && !biomes.some((name) => B[name] === sample(document, 'biome', px, pz))) return 'ground'
    return ''
  }

  const put: MapObject[] = []
  await step(AI_STEPS.scatter, function* () {
    // By where they are, as each only has to look at what is close.
    const cell = Math.max(4, widest * 2)
    const cells = new Map<string, [number, number, number][]>()
    const at = (v: number) => Math.floor(v / cell)
    const take = (px: number, pz: number, room: number) => {
      const id = `${at(px)},${at(pz)}`
      cells.get(id)?.push([px, pz, room]) ?? cells.set(id, [[px, pz, room]])
    }
    for (const object of view.near?.around(x, z, radius + widest * 2) ?? []) {
      const path = pathOf.get(object.prefab)
      if (path) take(object.position[0], object.position[2], Math.min(widest, roomOf(path, Math.abs(object.scale[0]))))
    }
    const isTaken = (px: number, pz: number, room: number) => {
      for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) for (const [ox, oz, own] of cells.get(`${at(px) + i},${at(pz) + k}`) ?? []) if (Math.hypot(ox - px, oz - pz) < room + own) return true
      return false
    }
    for (let i = 0; i < count * TRIES && put.length < count; i++) {
      if (i % 200 === 199) yield
      const angle = Math.random() * Math.PI * 2
      const far = Math.sqrt(Math.random()) * radius
      const [px, pz] = [x + Math.cos(angle) * far, z + Math.sin(angle) * far]
      if (Math.abs(px) > document.size / 2 || Math.abs(pz) > document.size / 2) continue
      const reason = why(px, pz)
      if (reason) {
        missed[reason]++
        continue
      }
      let part = Math.random() * total
      const { path } = mix.find((x) => (part -= x.weight) < 0) ?? mix[0]
      const scale = Math.round((least + Math.random() * Math.max(0, most - least)) * 1000) / 1000
      const room = Math.min(widest, roomOf(path, scale))
      if (isTaken(px, pz, room)) {
        missed.room++
        continue
      }
      take(px, pz, room)
      const straight: Vec3 = [0, Math.random() * 360, 0]
      put.push({ key: document.nextKey(), prefab: prefabId(path), category: categoryOf(path), position: [px, document.heightAt(px, pz) + up, pz], rotation: followsSlope ? leaning(straight, document.normalAt(px, pz)) : straight, scale: [scale, scale, scale], isScaled: scale !== 1 || undefined })
    }
    if (put.length) document.change('objects', put)
  })
  const reasons = ([['room', 'there was no room left'], ['water', 'there is water'], ['limits', '"only" left it out'], ['ground', 'the ground or biome is another'], ['kept', 'there is a road or monument']] as const).filter(([id]) => missed[id]).sort((a, b) => missed[b[0]] - missed[a[0]]).map(([, text]) => text)
  if (!put.length) return { text: `Placed nothing: ${reasons.join(', ') || 'it is outside of the map'}.` }
  return { text: `Placed ${counted(put.length, 'object')}, with the keys ${put[0].key} to ${put.at(-1)!.key}.${put.length < count ? ` The others didn’t fit: ${reasons.join(', ')}.` : ''}` }
}

/** The objects by their keys, without those the person locked or hid. */
export function byKeys({ document, editor }: Desk, keys: number[]) {
  const found: MapObject[] = []
  const notes: string[] = []
  const gone = keys.filter((x) => !document.objects.has(x))
  const kept = keys.filter((x) => document.objects.has(x) && editor.untouchable.value.has(x))
  if (gone.length) notes.push(`There is nothing with ${gone.length === 1 ? 'the key' : 'the keys'} ${gone.slice(0, 20).join(', ')}.`)
  if (kept.length) notes.push(`The person locked or hid ${kept.slice(0, 20).join(', ')}, so ${kept.length === 1 ? 'that one stays' : 'those stay'} as they are.`)
  for (const key of new Set(keys)) if (document.objects.has(key) && !editor.untouchable.value.has(key)) found.push(document.objects.get(key)!)
  if (!found.length) throw new Refusal(`${notes.join(' ')} list_objects gives the keys.`)
  return { found, note: notes.length ? `\n${notes.join(' ')}` : '' }
}

interface MoveInput {
  key: number
  x?: number
  y?: number
  z?: number
  turn?: number
  pitch?: number
  roll?: number
  scale?: number
}

export async function moveObjects(desk: Desk, { objects }: { objects: MoveInput[] }): Promise<Answer> {
  const { document, editor, step } = desk
  const { found, note } = byKeys(desk, objects.map((x) => x.key))
  const wishes = new Map(objects.map((x) => [x.key, x]))
  for (const { key, position } of found) onMap(document, [wishes.get(key)!.x ?? position[0], wishes.get(key)!.z ?? position[2]])
  const seats = await seatsOf(desk, found.flatMap((x) => editor.prefabs.pathOf(x.prefab) ?? []))
  await step(AI_STEPS.move, function* () {
    const put: MapObject[] = []
    const lands: Standing[] = []
    const seatOn = (x: MapObject) => seats.get(editor.prefabs.pathOf(x.prefab) ?? '')
    const old = found.flatMap(({ key }) => {
      const was = document.objects.get(key)
      const stamp = was && fitsLand(was) && seatOn(was)?.stamp
      return stamp ? [laidUnder(document, was) ?? guessUnder(document, { object: was, stamp })] : []
    })
    const trial = new LandTrial(document, old.filter((x) => x !== null))
    for (const { key } of found) {
      // It may have moved or gone since.
      const was = document.objects.get(key)
      if (!was) continue
      const wish = wishes.get(key)!
      const [x, z] = [wish.x ?? was.position[0], wish.z ?? was.position[2]]
      const rotation = [wish.pitch, wish.turn, wish.roll].map((value, i) => (value === undefined ? was.rotation[i] : whole(value))) as Vec3
      const seat = seatOn(was)
      const isMoved = x !== was.position[0] || z !== was.position[2]
      const y = wish.y ?? (!isMoved ? was.position[1] : seat ? trial.without(() => seatHeight(document, seat, x, z, rotation[1])) : was.position[1] - document.heightAt(was.position[0], was.position[2]) + document.heightAt(x, z))
      const now: MapObject = { ...was, position: [x, y, z], rotation, ...(wish.scale === undefined ? {} : { scale: [wish.scale, wish.scale, wish.scale], isScaled: true }) }
      put.push(now)
      if (seat?.stamp && fitsLand(now)) lands.push({ object: now, stamp: seat.stamp })
    }
    document.change('objects', put)
    yield
    if (lands.length || old.length) yield* layLand(document, lands, old, put.map((x) => x.key))
  })
  const now = found.flatMap((x) => document.objects.get(x.key) ?? [])
  return { text: `Moved ${counted(now.length, 'object')}. ${ORDER}\n${listed(desk, now)}${note}` }
}

export async function removeObjects(desk: Desk, { keys }: { keys: number[] }): Promise<Answer> {
  const { document, step } = desk
  const { found, note } = byKeys(desk, keys)
  await step(removeStep(found.length), function* () {
    document.change('objects', [], found.map((x) => x.key))
  })
  return { text: `Removed ${counted(found.length, 'object')}.${note}` }
}
