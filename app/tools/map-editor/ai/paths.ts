import { type Box3, Vector3 } from 'three'
import type { Vec3 } from '../format/world-file'
import { hang, MOUTH_DEPTH, outToSea, withoutSpikes } from '../generate/course'
import { Ground } from '../generate/ground'
import { evenFlat, rounded, Travel } from '../generate/travel'
import { AI_STEPS, drawStep } from '../model/ai-steps'
import type { MapPathItem } from '../model/document'
import { T } from '../model/layers'
import type { MapObject } from '../model/objects'
import { PATH_NAMES } from '../model/path-names'
import { readableName } from '../model/prefabs'
import { evenly, flatDistance, isLoop, lengthOf, nextName, NODE_GAP, routeKind, ROUTES, settle, smoothLine } from '../model/routes'
import { matrixOf } from '../model/transform'
import { MONUMENT } from '../terrain/monument-seat'
import type { LINE_KINDS } from './definitions'
import { type Answer, counted, type Desk, onMap, type Place, Refusal, round } from './desk'
import { readSizes } from './things'

type LineKind = (typeof LINE_KINDS)[number]

/** Which entrances of monuments each kind leads to, by the number the game has for them. */
const LINKS: Record<LineKind, number[]> = { ring: [0], road: [0], trail: [2, 0], rail: [6], river: [] }
const LINK_NAMES: Record<number, string> = { 0: 'road', 2: 'trail', 6: 'rail' }
/** Which lines each kind can join. */
const JOINED: Record<LineKind, string[]> = { ring: ['ring', 'road'], road: ['ring', 'road', 'trail'], trail: ['ring', 'road', 'trail'], rail: ['rail'], river: ['river'] }
/** An end this close to something it can join does so (m). */
const JOIN = 40
/** How often the way that was found, and its heights, are made smooth. As the game's generator does it. */
const SMOOTH = { ring: 14, road: 7, trail: 3, rail: 24, river: 10 }
const EVEN = { ring: 24, road: 22, trail: 7, rail: 60 }
const EVEN_RAIL_LOOP = 90
/** Where a loop goes somewhere and comes back this close beside its own way, that part is left out (m). */
const DEAD_END = 45
/** Further than this from a point it was given it doesn't pass that any more (m). */
const PASSES_BY = 80
/** Everything about the land: its shape, its ground, and what the game takes it for. */
const EVERY = { shape: true, ground: true, topology: true }
/** What cuts this deep into the land looks like a canal, or runs on a wall when it is that high (m). */
const DEEP_CUT = 12
/** The land gets cut and filled so nothing is steeper than this, but for where two heights are given. */
const STEEP = { ring: 0.16, road: 0.2, trail: 0.35, rail: 0.07 }
/** Objects this far above or below a road aren't in its way (m). */
const CLEAR = 4
const NAMED = 30

/** Where a road, trail or track can lead into a monument. */
interface Entrance {
  object: MapObject
  name: string
  type: number
  at: Vec3
  /** Whether a place is in the monument. */
  has: (x: number, z: number) => boolean
}

function footprintOf(object: MapObject, box: Box3 | undefined, reach: number) {
  if (!box || box.isEmpty()) return (x: number, z: number) => Math.hypot(object.position[0] - x, object.position[2] - z) < Math.max(JOIN, reach / 2)
  const back = matrixOf(object).invert()
  return (x: number, z: number) => {
    const at = new Vector3(x, object.position[1], z).applyMatrix4(back)
    return at.x > box.min.x && at.x < box.max.x && at.z > box.min.z && at.z < box.max.z
  }
}

async function entrancesOf(desk: Desk) {
  const { document, editor } = desk
  const { value: client } = editor.client
  const entrances: Entrance[] = []
  if (!client) return entrances
  const monuments = [...document.objects.values()].flatMap((object) => {
    const path = editor.prefabs.pathOf(object.prefab)
    return path && MONUMENT.test(path) ? [{ object, path }] : []
  })
  await readSizes(desk, monuments.map((x) => x.path))
  for (const { object, path } of monuments) {
    const placed = await client.placed(path).catch(() => null)
    const matrix = matrixOf(object)
    const has = footprintOf(object, editor.boxOf(path) ?? undefined, placed?.reach ?? 0)
    for (const { at, type } of placed?.links ?? []) if (LINK_NAMES[type]) entrances.push({ object, name: readableName(path), type, at: new Vector3(...at).applyMatrix4(matrix).toArray(), has })
  }
  return entrances
}

/** What the end of a line leads to. */
interface Joint {
  at: Vec3
  text: string
  path?: MapPathItem
  /** Which point of the path. */
  node?: number
}

/** The entrance or line an end belongs to, if one is close. `next` is where it goes from there. */
function jointAt({ document }: Desk, entrances: Entrance[], kind: LineKind, [x, z]: Place, next: Place, own?: number): Joint | null {
  const far = (at: Vec3, [px, pz]: Place) => Math.hypot(at[0] - px, at[2] - pz)
  const near = entrances.filter((e) => LINKS[kind].includes(e.type) && (far(e.at, [x, z]) < JOIN || e.has(x, z)))
  // Said exactly it is that one. Somewhere in the monument it is the one on the side the line goes to.
  const score = (e: Entrance) => far(e.at, [x, z]) * 3 + far(e.at, next)
  if (near.length) {
    const best = near.reduce((a, b) => (score(b) < score(a) ? b : a))
    return { at: best.at, text: `the ${LINK_NAMES[best.type]} entrance of ${best.name}` }
  }
  let joint: Joint | null = null
  let least = JOIN
  for (const path of document.paths.values()) {
    if (path.key === own || !JOINED[kind].includes(routeKind(path))) continue
    path.nodes.forEach((at, node) => {
      if (far(at, [x, z]) >= least) return
      least = far(at, [x, z])
      joint = { at, text: path.name, path, node }
    })
  }
  return joint
}

/** Trains only get onto a track that runs beside theirs for a while. This is the end of a line that goes on along it. */
function mergedOnto(line: Vec3[], { path, node = 0 }: Joint): Vec3[] {
  const { nodes } = path!
  const count = isLoop(nodes) ? nodes.length - 1 : nodes.length
  const isRound = count < nodes.length
  // At the end of a track it just goes on.
  if (!isRound && (node < 4 || node > count - 5)) return line
  const before = line.at(-2) ?? line[0]
  const [ax, az] = [nodes[node][0] - before[0], nodes[node][2] - before[2]]
  const after = nodes[isRound ? (node + 4) % count : Math.min(count - 1, node + 4)]
  let ahead = (after[0] - nodes[node][0]) * ax + (after[2] - nodes[node][2]) * az >= 0 ? 1 : -1
  // Close to where the track ends there is only the other way.
  if (!isRound && (node + 11 * ahead < 0 || node + 11 * ahead >= count)) ahead = -ahead
  const joins = [7, 11].map((k) => (isRound ? nodes[(node + k * ahead + count * 2) % count] : nodes[Math.min(count - 1, Math.max(0, node + k * ahead))]))
  return [...line.slice(0, Math.max(2, line.length - 4)), ...joins]
}

interface LineInput {
  kind?: LineKind
  key?: number
  points?: Place[]
  is_loop?: boolean
  finds_way?: boolean
  joins?: boolean
  width?: number
  fits_land?: boolean
}

/** The way through all points that goes easiest over the land, as cells of the grid. */
function wayThrough(travel: Travel, kind: Exclude<LineKind, 'river'>, stops: Place[], isRound: boolean) {
  const cells: number[] = []
  const used = new Set<number>()
  // A loop that comes back right beside its own way isn't one.
  const beside = new Set<number>()
  const legs = isRound ? [...stops, stops[0]] : stops
  for (let i = 1; i < legs.length; i++) {
    const goal = travel.indexAt(...legs[i])
    if (goal === travel.indexAt(...legs[i - 1])) continue
    // Not along where it was already, unless there is no other way.
    const leg = travel.find(kind === 'ring' ? 'road' : kind, legs[i - 1], (x) => x === goal, Infinity, (x) => (used.has(x) ? 6 : beside.has(x) ? 4 : 1))
    if (!leg) throw new Refusal(`There is no way over land from ${legs[i - 1].map(round).join(', ')} to ${legs[i].map(round).join(', ')}: water is in between. Raise land there first, choose other points, or set finds_way to false to go straight.`)
    for (const x of leg) {
      used.add(x)
      if (isRound) for (const near of travel.around(x, DEAD_END * 1.5)) beside.add(near)
    }
    cells.push(...leg.slice(cells.length ? 1 : 0))
  }
  return cells
}

/** A loop without the parts where it goes somewhere and comes back the same way. Where it only comes close to itself, it stays. */
function withoutSpurs(travel: Travel, cells: number[]) {
  const once = (ring: number[]) => {
    const at = ring.map((i) => travel.middleOf(i))
    // The way up to each place, and the land it went around by then.
    const way = [0]
    const land = [0]
    for (let i = 1; i < at.length; i++) {
      way.push(way[i - 1] + Math.hypot(at[i][0] - at[i - 1][0], at[i][1] - at[i - 1][1]))
      land.push(land[i - 1] + (at[i - 1][0] * at[i][1] - at[i][0] * at[i - 1][1]) / 2)
    }
    const isSpur = (i: number, k: number) => {
      const length = way[k] - way[i]
      if (length < DEAD_END * 2 || length > way.at(-1)! * 0.45 || Math.hypot(at[k][0] - at[i][0], at[k][1] - at[i][1]) > DEAD_END) return false
      const around = Math.abs(land[k] - land[i] + (at[k][0] * at[i][1] - at[i][0] * at[k][1]) / 2)
      return around / (length / 2) < DEAD_END
    }
    const out: number[] = []
    for (let i = 0; i < ring.length; i++) {
      out.push(ring[i])
      for (let k = ring.length - 1; k > i + 1; k--) {
        if (!isSpur(i, k)) continue
        i = k - 1
        break
      }
    }
    return out
  }
  const some = once(cells).slice(0, -1)
  // Once more from the other side, for one around the place it began at.
  const half = Math.floor(some.length / 2)
  return once([...some.slice(half), ...some.slice(0, half), some[half]])
}

const flat = ([x, z]: Place): Vec3 => [x, 0, z]

/** The same line without corners. A ring comes and goes without its first point at the end. */
function softened(line: Vec3[], passes: number, isRound: boolean) {
  const even = evenFlat([...line, ...(isRound ? [line[0]] : [])].map(([x, , z]) => [x, z]), 10)
  const out = rounded(even, passes, isRound).map(flat)
  return isRound ? out.slice(0, -1) : out
}

/** The way of a river from its last point on, down the valleys to the sea. */
function downToSea(ground: Ground, points: Place[]) {
  const travel = new Travel(ground, 1)
  const line = points.map(flat)
  const [x, z] = points.at(-1)!
  if (ground.heightAt(x, z) > -MOUTH_DEPTH) {
    const next = travel.drains()
    const cells = [travel.indexAt(x, z)]
    if (next[cells[0]] < 0 && ground.heightAt(x, z) > 0) throw new Refusal(`Water can’t run to the sea from ${round(x)}, ${round(z)}: a lake or a monument is there, or the map has no sea. Begin somewhere else, or set finds_way to false and give points down to where it should end.`)
    while (next[cells.at(-1)!] >= 0) cells.push(next[cells.at(-1)!])
    if (cells.length > 2) line.push(...travel.line(cells, points.at(-1), undefined, SMOOTH.river).slice(1))
  }
  if (line.length < 2) throw new Refusal(`${round(x)}, ${round(z)} is in the sea or right at it. Begin the river up on the land.`)
  if (ground.heightAt(line.at(-1)![0], line.at(-1)![2]) <= -MOUTH_DEPTH) return { line, isShallow: false }
  const out = line.length > 1 ? outToSea(ground, line) : null
  return { line: out ?? line, isShallow: !out }
}

/** Where a line climbs the most, as a part of the way. */
function steepest(nodes: Vec3[]) {
  let most = { grade: 0, at: nodes[0] }
  // Over a few points, as a single one says little.
  for (let i = 3; i < nodes.length; i++) {
    // Along the way, as the two ends of a bend can be close to each other.
    const far = [i, i - 1, i - 2].reduce((sum, k) => sum + flatDistance(nodes[k], nodes[k - 1]), 0)
    const grade = Math.abs(nodes[i][1] - nodes[i - 3][1]) / Math.max(1, far)
    if (grade > most.grade) most = { grade, at: nodes[i - 1] }
  }
  return most
}

/** Where a line goes over others of its kind, but for where it was joined to them. */
function crossings(nodes: Vec3[], paths: MapPathItem[], joints: Vec3[]) {
  const found: { name: string; at: Vec3 }[] = []
  for (const { name, nodes: other } of paths) {
    for (let i = 1; i < nodes.length; i++) for (let k = 1; k < other.length; k++) {
      const [a, b, c, d] = [nodes[i - 1], nodes[i], other[k - 1], other[k]]
      const [ux, uz, vx, vz] = [b[0] - a[0], b[2] - a[2], d[0] - c[0], d[2] - c[2]]
      const across = ux * vz - uz * vx
      if (Math.abs(across) < 1e-6) continue
      const s = ((c[0] - a[0]) * vz - (c[2] - a[2]) * vx) / across
      const t = ((c[0] - a[0]) * uz - (c[2] - a[2]) * ux) / across
      if (s < 0 || s > 1 || t < 0 || t > 1) continue
      const at: Vec3 = [a[0] + ux * s, 0, a[2] + uz * s]
      if (![...joints, ...found.map((x) => x.at)].some((x) => flatDistance(x, at) < JOIN)) found.push({ name, at })
    }
  }
  return found
}

const spot = ([x, , z]: Vec3) => `${round(x)}, ${round(z)}`

export async function drawPath(desk: Desk, input: LineInput): Promise<Answer> {
  const { document, view, step } = desk
  const { key, is_loop: isRound = false, finds_way: findsWay = true, joins = true, fits_land: fitsLand = true } = input
  const old = key === undefined ? null : lineBy(desk, key)
  const kind = old ? (routeKind(old) as LineKind) : input.kind
  if (!kind) throw new Refusal('Say which kind of line it is, or with "key" which one to change.')
  if (old && input.kind && input.kind !== kind) throw new Refusal(`${old.name} is a ${kind}, and stays one. Remove it and draw a ${input.kind} instead.`)
  if (!input.points) {
    if (!old || input.width === undefined) throw new Refusal('Say where it runs, with "points".')
    return await widen(desk, old, input.width, fitsLand)
  }
  const stops = input.points.map((x) => onMap(document, x))
  const isRiver = kind === 'river'
  if (isRound && (isRiver || stops.length < 3)) throw new Refusal(isRiver ? 'A river can’t be a loop.' : 'A loop needs three points or more.')
  if (stops.length < 2 && !(isRiver && findsWay)) throw new Refusal('It needs two points or more. Only a river that finds its own way can do with one.')

  const entrances = joins && !isRound && !isRiver ? await entrancesOf(desk) : []
  const ground = new Ground(document.grids, document.size)
  const notes: string[] = []
  const first = joins && !isRound && !isRiver ? jointAt(desk, entrances, kind, stops[0], stops[1], key) : null
  let last = joins && !isRound && !isRiver ? jointAt(desk, entrances, kind, stops.at(-1)!, stops.at(-2)!, key) : null
  if (first && last && flatDistance(first.at, last.at) < 1) last = null
  if (first) stops[0] = [first.at[0], first.at[2]]
  if (last) stops[stops.length - 1] = [last.at[0], last.at[2]]

  let line = stops.map(flat)
  if (isRiver && findsWay) {
    const found = downToSea(ground, stops)
    line = found.line
    if (found.isShallow) notes.push('The sea is shallow where it ends, so the land may show across its mouth. Lower the sea floor there.')
  } else if (!isRiver && findsWay) {
    const travel = new Travel(ground, 1)
    let cells = wayThrough(travel, kind, stops, isRound)
    if (isRound) cells = withoutSpurs(travel, cells)
    if (cells.length < 3) throw new Refusal('Its points are too close together.')
    line = travel.line(cells, isRound ? undefined : stops[0], isRound ? undefined : stops.at(-1), SMOOTH[kind])
    // Cars can turn back on a slope, trains can't. What is left out leaves a corner.
    if (isRound || kind === 'rail') line = softened(withoutSpikes(isRound ? line.slice(0, -1) : line, !isRound), SMOOTH[kind], isRound)
    const missed = stops.filter(([x, z]) => !line.some((p) => Math.hypot(p[0] - x, p[2] - z) < PASSES_BY))
    if (missed.length) notes.push(`It doesn’t go to ${missed.map((x) => x.map(round).join(', ')).join('; ')}, as it would have to come back the same way.`)
  }
  if (kind === 'rail') {
    if (last?.path) line = mergedOnto(line, last)
    if (first?.path) line = mergedOnto(line.reverse(), first).reverse()
  }
  let nodes = smoothLine(line.map(([x, , z]) => [x, 0, z] as Vec3), isRound)
  if (isRound) nodes[nodes.length - 1] = [...nodes[0]]

  const { settings } = ROUTES[kind]
  if (isRiver) nodes = settle(nodes, (x, z) => ground.heightAt(x, z), kind)
  else if (!fitsLand) nodes = nodes.map(([x, , z]) => [x, Math.max(1.2, ground.heightAt(x, z)) - settings.terrainOffset, z])
  else if (kind === 'rail' && isRound) nodes = hang(ground, nodes, EVEN_RAIL_LOOP, { kept: 0, steepest: STEEP.rail })
  // Its own old bed is no reason to keep the height there.
  else nodes = hang(ground, nodes, EVEN[kind], { first: endHeight(kind, first, nodes[0]), last: endHeight(kind, last, nodes.at(-1)!), kept: T.Monument | T.Rail | (old || kind === 'rail' ? 0 : T.Road), steepest: STEEP[kind] })

  const isBranch = kind === 'rail' && !!(first?.path || last?.path)
  const path: MapPathItem = {
    ...(old ?? { ...settings, key: document.nextKey(), name: nextName(document.paths.values(), PATH_NAMES[kind]) }),
    ...(old && old.nodes.length > 1 && isLoop(old.nodes) === isRound ? {} : { start: isRound ? false : isBranch || settings.start, end: isRound ? false : settings.end }),
    ...(isBranch && !old ? { hierarchy: 1 } : {}),
    ...(input.width === undefined ? {} : { width: input.width }),
    nodes,
  }
  const cutAt = ([x, y, z]: Vec3) => ground.heightAt(x, z) - y
  const deepest = nodes.reduce((most, x) => (cutAt(x) > cutAt(most) ? x : most))
  const highest = nodes.reduce((most, x) => (cutAt(x) < cutAt(most) ? x : most))
  if (cutAt(deepest) > DEEP_CUT) notes.push(`It cuts ${Math.round(cutAt(deepest))} m deep into the land at ${spot(deepest)}. ${isRiver ? 'Lower the land in its way first for a natural valley.' : 'Lead it around that place, or shape the land there.'}`)
  if (!isRiver && cutAt(highest) < -DEEP_CUT) notes.push(`It runs on a wall ${Math.round(-cutAt(highest))} m above the land at ${spot(highest)}.`)
  if (!isRiver) {
    const { grade, at } = steepest(nodes)
    notes.push(`Steepest part: ${Math.round(grade * 100)}% at ${spot(at)}${grade > STEEP[kind] * 1.2 ? `, which is ${kind === 'rail' ? 'more than trains climb' : 'hard to drive'}` : ''}.`)
    const rivers = new Set([...document.paths.values()].filter((x) => routeKind(x) === 'river' && x.nodes.some((a) => nodes.some((b) => flatDistance(a, b) < NODE_GAP))).map((x) => x.name))
    if (rivers.size) notes.push(`It crosses ${[...rivers].join(', ')} on a dam. There are no bridges unless you place one.`)
    const joints = [first, last].flatMap((x) => (x ? [x.at] : []))
    const crossed = crossings(nodes, [...document.paths.values()].filter((x) => x.key !== key && JOINED[kind].includes(routeKind(x))), joints)
    const places = new Map<string, Vec3[]>()
    for (const { name, at } of crossed) places.get(name)?.push(at) ?? places.set(name, [at])
    if (places.size) notes.push(`It crosses ${[...places].map(([name, at]) => `${name} at ${spot(at[0])}${at.length > 1 ? ` and ${at.length - 1} more times` : ''}`).join('; ')}.${isRound || (first && last) ? '' : ' To end there instead, give that place as its end.'}`)
  }

  await step(old ? AI_STEPS.path : drawStep(kind), function* () {
    if (fitsLand && old) {
      view.moveLand(old, path, EVERY)
      yield
    }
    if (fitsLand && (!old || old.width !== path.width)) view.fitLand(path, EVERY)
    document.change('paths', [path])
  })

  if (first) notes.unshift(`It starts at ${first.text}.`)
  if (last) notes.unshift(`It ends at ${last.text}.`)
  if (joins && !isRound && !isRiver) {
    const loose = [...(first ? [] : ['start']), ...(last || (first && flatDistance(first.at, nodes.at(-1)!) < JOIN) ? [] : ['end'])]
    if (loose.length) notes.push(`Its ${loose.join(' and its ')} ${loose.length > 1 ? 'join' : 'joins'} nothing: no entrance or line is within ${JOIN} m.`)
  }
  if (!isRiver) {
    const inWay = objectsOn(desk, path)
    if (inWay.length) notes.push(`${counted(inWay.length, 'object stands', 'objects stand')} on it: ${inWay.slice(0, NAMED).map((x) => `key ${x.key}`).join(', ')}${inWay.length > NAMED ? ' and more' : ''}. Move or remove what is in the way.`)
  }
  return { text: `${old ? 'Changed' : 'Drew'} ${path.name} (${kind}, key ${path.key}), ${Math.round(lengthOf(nodes))} m long and ${round(path.width)} m wide, ${isRound ? `as a loop through ${spot(nodes[0])}` : `from ${spot(nodes[0])} to ${spot(nodes.at(-1)!)}`}. ${notes.join(' ')}`.trim() }
}

/** The height an end is held at. A track goes on beside the one it joins, so it ends further along. */
function endHeight(kind: LineKind, joint: Joint | null, end: Vec3) {
  if (kind !== 'rail' || !joint?.path) return joint?.at[1]
  return joint.path.nodes.reduce((a, b) => (flatDistance(b, end) < flatDistance(a, end) ? b : a))[1]
}

async function widen({ view, document, step }: Desk, old: MapPathItem, width: number, fitsLand: boolean): Promise<Answer> {
  const path = { ...old, width }
  await step(AI_STEPS.path, function* () {
    if (fitsLand) view.fitLand(path, EVERY)
    document.change('paths', [path])
  })
  return { text: `${old.name} is ${round(width)} m wide now.` }
}

/** What stands where a road or track runs now, but for monuments. */
function objectsOn({ editor, view }: Desk, path: MapPathItem) {
  const found = new Map<number, MapObject>()
  for (const [x, y, z] of evenly(path.nodes, Math.max(2, path.width / 2))) {
    for (const object of view.near?.around(x, z, path.width / 2) ?? []) {
      if (Math.abs(object.position[1] - y) < CLEAR && !MONUMENT.test(editor.prefabs.pathOf(object.prefab) ?? '')) found.set(object.key, object)
    }
  }
  return [...found.values()]
}

function lineBy({ document }: Desk, key: number) {
  const path = document.paths.get(key)
  if (!path) throw new Refusal(`There is no line with the key ${key}. list_paths gives the keys.`)
  if (!(routeKind(path) in ROUTES)) throw new Refusal(`${path.name} is a power line or another path that can’t be drawn here. It can only be removed.`)
  return path
}

/** Up to so many places tell where a line runs. */
const PLACES = 8

export async function listPaths(desk: Desk): Promise<Answer> {
  const { document } = desk
  const lines = [...document.paths.values()].map((path) => {
    const { key, name, nodes, width } = path
    const every = Math.max(1, (nodes.length - 1) / (PLACES - 1))
    const places = nodes.length > PLACES ? Array.from({ length: PLACES }, (_, i) => nodes[Math.round(i * every)]) : nodes
    return `key ${key} | ${name} | ${routeKind(path)} | ${Math.round(lengthOf(nodes))} m long | ${round(width)} m wide${isLoop(nodes) ? ' | loop' : ''} | runs by ${places.map(spot).join('; ')}`
  })
  const paths = [...document.paths.values()]
  const isUsed = ({ at, type }: Entrance) => paths.some((path) => LINKS[routeKind(path) as LineKind]?.includes(type) && path.nodes.some((x) => flatDistance(x, at) < 15))
  const free = (await entrancesOf(desk)).filter((x) => !isUsed(x))
  const text = lines.length ? `${counted(lines.length, 'line')}:\n${lines.join('\n')}` : 'There are no roads, rivers, tracks or power lines.'
  return { text: free.length ? `${text}\nEntrances of monuments that nothing leads to yet:\n${free.map(({ object, name, type, at }) => `${name} (key ${object.key}) | ${LINK_NAMES[type]} | ${at.map(round).join(', ')}`).join('\n')}` : text }
}

export async function removePaths({ document, step }: Desk, { keys }: { keys: number[] }): Promise<Answer> {
  const found = [...new Set(keys)].filter((x) => document.paths.has(x))
  if (!found.length) throw new Refusal('There are no lines with these keys. list_paths gives them.')
  const names = found.map((x) => document.paths.get(x)!.name)
  await step(AI_STEPS.pathGone, function* () {
    document.change('paths', [], found)
  })
  return { text: `Removed ${names.join(', ')}. The land stays as it was shaped and painted for ${found.length === 1 ? 'it' : 'them'}.${found.length < new Set(keys).size ? ' The other keys aren’t lines.' : ''}` }
}
