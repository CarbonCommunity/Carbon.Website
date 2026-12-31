import { heightOf } from '../model/grids'
import { B, S, T } from '../model/layers'
import { AI_STEPS, stampStep } from '../model/ai-steps'
import { landformOf } from '../model/stamps'
import { type Brush, sample } from '../terrain/brush'
import { carryObjects } from '../terrain/carry'
import { moveCoast } from '../terrain/coast'
import { LANDFORMS, type LandformId } from '../terrain/landforms'
import { limitsOfLook, LOOKS, lookDab } from '../terrain/looks'
import { Noise } from '../terrain/noise'
import { type Paint, paintAll, paintDab } from '../terrain/paint'
import { applyPatch, dress, fillLake, type StampPlace, stampPatch } from '../terrain/patch'
import { type Fill, type SculptMode, SculptStroke } from '../terrain/sculpt'
import type { PAINT_LAYERS, SCULPT_MODES } from './definitions'
import { type Answer, type Desk, limitsOf, onMap, type Only, type Place, Refusal, round, slopeAt } from './desk'
import { shapeAlong } from './path-patch'

/** Seconds a brush stays at each place with modes that take their time, and how often it is laid down there. */
const DAB = 0.12
const DABS = 12
/** What a place painted once is brushed with: nothing of what was there is left (s). */
const FULL_DAB = 0.5
/** A lake reaches a little under its shore, so no gap shows between them (m). */
const SHORE = 1.2
/** What a place isn't anymore once there is water. */
const DRY = T.Field | T.Forest | T.Forestside | T.Cliff | T.Beach | T.Beachside | T.Lakeside

const brushOf = (radius: number, softness: number): Brush => ({ radius, strength: 1, hardness: 1 - softness, isSquare: false, falloff: 'smooth', roughness: 0 })
const boxOf = (points: Place[], radius: number) => ({ x0: Math.min(...points.map((x) => x[0])) - radius, z0: Math.min(...points.map((x) => x[1])) - radius, x1: Math.max(...points.map((x) => x[0])) + radius, z1: Math.max(...points.map((x) => x[1])) + radius })

/** The places a brush is laid down at to go along a line without gaps. */
function* along(points: Place[], every: number): Generator<Place> {
  yield points[0]
  for (let i = 1; i < points.length; i++) {
    const [[ax, az], [bx, bz]] = [points[i - 1], points[i]]
    const count = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / every))
    for (let k = 1; k <= count; k++) yield [ax + ((bx - ax) * k) / count, az + ((bz - az) * k) / count]
  }
}

/** By the names the commands take. Those people see are in their language. */
const GROUNDS = Object.keys(S)
const BIOMES = Object.keys(B)
const topologiesIn = (bits: number) => Object.entries(T).filter(([, bit]) => bits & bit).map(([name]) => name)

function waterAt({ document, view }: Desk, x: number, z: number) {
  const ground = document.heightAt(x, z)
  const surface = sample(document, 'water', x, z)
  if (surface > 0.1 && surface > ground) return `water up to ${round(surface)} m`
  return ground < 0 && view.isSea(x, z) ? 'in the sea' : ''
}

/** What is at a place, in one line. */
export function landAt(desk: Desk, [x, z]: Place) {
  const { document } = desk
  const facts = [`${round(document.heightAt(x, z))} m high`, `slope ${Math.round(slopeAt(document, x, z))}°`, `ground ${GROUNDS[sample(document, 'splat', x, z)]}`, `biome ${BIOMES[sample(document, 'biome', x, z)]}`, `topology ${topologiesIn(sample(document, 'topology', x, z)).join('+') || 'none'}`]
  if (!sample(document, 'alpha', x, z)) facts.push('a hole')
  const water = waterAt(desk, x, z)
  return `${round(x)}, ${round(z)}: ${[...facts, ...(water ? [water] : [])].join(', ')}`
}

export function readLand(desk: Desk, { points, area }: { points?: Place[]; area?: { x: number; z: number; size: number; steps?: number } }): Answer {
  const { document } = desk
  const parts: string[] = []
  if (points) parts.push(points.map((x) => landAt(desk, onMap(document, x))).join('\n'))
  if (area) {
    const { x, z, size, steps = 17 } = area
    const at = (i: number) => (i / (steps - 1) - 0.5) * size
    const half = document.size / 2
    const xs = Array.from({ length: steps }, (_, i) => x + at(i))
    const rows = Array.from({ length: steps }, (_, i) => z - at(i)).map((pz) => {
      const cells = xs.map((px) => (Math.abs(px) > half || Math.abs(pz) > half ? '-' : String(Math.round(document.heightAt(px, pz)))))
      return [Math.round(pz), ...cells].join('\t')
    })
    parts.push(`Heights in metres. Columns are x, rows are z, north first. Below 0 is under the sea level.\nz\\x\t${xs.map(Math.round).join('\t')}\n${rows.join('\n')}`)
  }
  if (!parts.length) throw new Refusal('Say where: points or an area.')
  return { text: parts.join('\n\n') }
}

/** How the land is now at some of the places, so nobody has to ask for it. */
function outcome({ document }: Desk, points: Place[]) {
  const every = Math.ceil(points.length / 12)
  return `Heights there now: ${points.filter((_, i) => i % every === 0).map(([x, z]) => `${round(x)}, ${round(z)} is ${round(document.heightAt(x, z))} m`).join('; ')}.`
}

interface SculptInput {
  mode: (typeof SCULPT_MODES)[number]
  points: Place[]
  radius: number
  by?: number
  height?: number
  heights?: number[]
  fill?: Fill
  strength?: number
  beach?: number
  softness?: number
  only?: Only
}
const DAB_MODES: Partial<Record<SculptInput['mode'], SculptMode>> = { smooth: 'smooth', terrace: 'terrace', rain: 'rain', erode: 'erode', shore: 'shore' }

export async function sculptLand(desk: Desk, input: SculptInput): Promise<Answer> {
  const { document, ground, step } = desk
  const { mode, radius, by, height, heights, fill = 'both', strength = 0.5, beach = 40, softness = 0.8 } = input
  const points = input.points.map((x) => onMap(document, x))
  if (['raise', 'lower', 'roughen', 'terrace'].includes(mode) && by === undefined) throw new Refusal(`${mode} needs "by": how many metres.`)
  if (heights && heights.length !== points.length) throw new Refusal(`"heights" has to have one height for each of the ${points.length} points, and has ${heights.length}.`)
  const brush = brushOf(radius, softness)
  const limits = limitsOf(input.only)
  const box = boxOf(points, radius)
  const slow = DAB_MODES[mode]
  const isDone = await step(AI_STEPS[mode], function* () {
    if (slow) {
      const stroke = new SculptStroke(document, ground.land, ground.changedLand, { brush, limits, target: 0, followsSlope: false, fill, step: by ?? 8, beach }, slow, ...points[0])
      const spots = points.length > 1 ? along(points, Math.max(0.5, radius * 0.17)) : Array.from({ length: DABS }, () => points[0])
      for (const [x, z] of spots) {
        stroke.dab(x, z, DAB, strength)
        yield
      }
    } else {
      const noise = new Noise(Math.floor(Math.random() * 1e6))
      const bump = Math.min(60, Math.max(6, radius * 0.35))
      const wanted = heights ?? points.map(([x, z]) => height ?? document.heightAt(x, z))
      const level = (now: number, to: number) => (fill === 'up' ? Math.max(now, to) : fill === 'down' ? Math.min(now, to) : to)
      yield* shapeAlong(document, ground, points, wanted, brush, limits, (now, x, z, to) => (mode === 'raise' ? now + by! : mode === 'lower' ? now - by! : mode === 'roughen' ? now + noise.layers(x / bump, z / bump, 4) * by! : level(now, to)))
    }
    carryObjects(document, box)
    yield
    moveCoast(document, box)
  })
  return { text: isDone ? outcome(desk, points) : 'Nothing changed there. Look at "only", and at how high the land is.' }
}

interface StampInput {
  landform: LandformId
  x: number
  z: number
  radius?: number
  height?: number
  turn?: number
  seed?: number
  is_sunken?: boolean
  paints?: boolean
  has_water?: boolean
}

export async function stampLandform(desk: Desk, input: StampInput): Promise<Answer> {
  const { document, ground, step } = desk
  const form = LANDFORMS.find((x) => x.id === input.landform)!
  const [x, z] = onMap(document, [input.x, input.z])
  const { radius = form.radius, height = form.height, turn = 0, seed = Math.floor(Math.random() * 1e6), is_sunken: isSunken = false, paints = true, has_water: hasWater = true } = input
  const stamp = await landformOf(form.id, seed)
  // A stamp turns the other way around.
  const place: StampPlace = { x, z, radius, height: isSunken ? -height : height, turn: -turn, mode: form.mode, fade: 0.2, base: form.base ?? null }
  const isDone = await step(stampStep(form.name), function* () {
    const patch = stampPatch(document, stamp, place)
    if (!patch) return
    // The water stands as high as the land around the bowl was.
    applyPatch(document, ground.land, patch, ground.changedLand)
    yield
    if (form.id === 'lake' && hasWater && !isSunken) fillLake(document, place)
    yield
    if (paints) dress(document, stamp, place)
    yield
    const box = boxOf([[x, z]], radius)
    carryObjects(document, box)
    yield
    moveCoast(document, box)
  })
  if (!isDone) return { text: 'Nothing changed there: the land already is that high.' }
  let top = -Infinity
  let low = Infinity
  for (let i = 0; i < 1600; i++) {
    const [dx, dz] = [((i % 40) / 19.5 - 1) * radius, (Math.floor(i / 40) / 19.5 - 1) * radius]
    if (Math.hypot(dx, dz) > radius) continue
    const at = document.heightAt(x + dx, z + dz)
    top = Math.max(top, at)
    low = Math.min(low, at)
  }
  return { text: `Stamped ${form.id} at ${round(x)}, ${round(z)}, ${round(radius)} m to each side, seed ${seed}. The land there goes from ${round(low)} to ${round(top)} m now. Its ground and biome are what was there before${paints ? ', but for rock where it is steep and sand at the sea' : ''}.` }
}

interface PaintInput {
  layer: (typeof PAINT_LAYERS)[number]
  what?: string
  points?: Place[]
  radius?: number
  is_everywhere?: boolean
  erases?: boolean
  height?: number
  strength?: number
  softness?: number
  fits_land?: boolean
  only?: Only
}

/** What of a list is meant, however it is written. */
function pick(names: string[], what: string | undefined, kind: string) {
  const found = names.find((x) => x.toLowerCase() === what?.toLowerCase().replaceAll(' ', ''))
  if (found) return found
  throw new Refusal(what ? `There is no ${kind} “${what}”. It is one of: ${names.join(', ')}.` : `Say which ${kind} with "what": ${names.join(', ')}.`)
}

export async function paintLand(desk: Desk, input: PaintInput): Promise<Answer> {
  const { document, ground, step } = desk
  const { layer, is_everywhere: isEverywhere = false, erases = false, strength = 1, softness = 0.5 } = input
  const look = layer === 'place' ? LOOKS.find((x) => x.id === pick(LOOKS.map((x) => x.id), input.what, 'place'))! : null
  if (look && erases) throw new Refusal('A place can’t be erased. Paint another one over it.')
  if (layer === 'water' && !erases && input.height === undefined) throw new Refusal('Water needs "height": how high its surface is above the sea (m).')
  if (!isEverywhere && (!input.points || !input.radius)) throw new Refusal('Say where: points and a radius, or is_everywhere.')
  if (isEverywhere && layer === 'hole' && !input.only) throw new Refusal('That would take away all of the ground.')
  const points = (isEverywhere ? [[0, 0]] : input.points!).map((x) => onMap(document, x as Place))
  const limits = input.fits_land && look && !input.only ? limitsOfLook(look) : limitsOf(input.only)
  const radius = input.radius ?? 0
  const brush = brushOf(radius, softness)
  const paint = (name: Paint['layer'], value: number, isErasing = erases): Paint => ({ layer: name, value, isErasing, level: input.height ?? 0 })
  // A line goes over each place several times, which comes to the same in the end.
  const spots = () => along(points, Math.max(0.5, radius * 0.2))
  const seconds = Math.min(FULL_DAB, -Math.log(Math.max(1e-6, 1 - strength)) / 22) / (points.length > 1 ? 5 : 1)

  const isDone = await step(AI_STEPS[look ? 'look' : (layer as Exclude<typeof layer, 'place'>)], function* () {
    if (look) {
      const all = { ground: true, biome: true, topology: true }
      if (!isEverywhere) for (const [x, z] of spots()) {
        lookDab(document, ground.land, look, all, brush, limits, x, z, seconds, 1)
        yield
      }
      else {
        const count = Math.ceil(document.size / 512)
        const half = document.size / count / 2
        const square = { ...brush, radius: half * 1.0001, hardness: 1, isSquare: true }
        for (let i = 0; i < count * count; i++) {
          lookDab(document, ground.land, look, all, square, limits, ((i % count) * 2 + 1) * half - document.size / 2, (Math.floor(i / count) * 2 + 1) * half - document.size / 2, seconds, 1)
          yield
        }
      }
      return
    }
    const work: [Paint, typeof limits][] = []
    if (layer === 'ground') work.push([paint('splat', S[pick(GROUNDS, input.what, 'ground') as keyof typeof S]), limits])
    else if (layer === 'biome') work.push([paint('biome', B[pick(BIOMES, input.what, 'biome') as keyof typeof B]), limits])
    else if (layer === 'topology') work.push([paint('topology', T[pick(Object.keys(T), input.what, 'topology') as keyof typeof T]), limits])
    else if (layer === 'hole') work.push([paint('alpha', 0), limits])
    else {
      // The game has to know as well that there is fresh water.
      const level = input.height ?? 0
      const below = (by: number) => ({ ...limits, isOn: true, maxHeight: Math.min(limits.maxHeight, level + by), fade: 0 })
      work.push([paint('water', 0), erases ? limits : below(SHORE)])
      if (!erases) work.push([paint('topology', DRY, true), below(0)])
      work.push([paint('topology', T.Lake), erases ? limits : below(0)])
    }
    for (const [what, where] of work) {
      if (isEverywhere) {
        paintAll(document, what, where)
        yield
      } else for (const [x, z] of spots()) {
        paintDab(document, ground.land, what, brush, where, x, z, seconds, 1)
        yield
      }
    }
  })
  if (!isDone) return { text: 'Nothing changed: it was like that already, or "only" left nothing over.' }
  return { text: isEverywhere ? 'Painted.' : `Painted. ${landAt(desk, points[Math.floor(points.length / 2)])}.` }
}

/** What the whole map is made of, looked at in so many places along each side. */
const LOOKED_AT = 160

export function landFacts({ document }: Desk) {
  const { size, grids } = document
  const grounds = new Map<string, number>()
  const biomes = new Map<string, number>()
  let land = 0
  let high = -Infinity
  let low = Infinity
  for (const value of grids.height.data) {
    if (value > high) high = value
    if (value < low) low = value
  }
  for (let i = 0; i < LOOKED_AT ** 2; i++) {
    const [x, z] = [((i % LOOKED_AT) + 0.5) / LOOKED_AT - 0.5, (Math.floor(i / LOOKED_AT) + 0.5) / LOOKED_AT - 0.5].map((v) => v * size)
    if (document.heightAt(x, z) <= 0) continue
    land++
    const [ground, biome] = [GROUNDS[sample(document, 'splat', x, z)], BIOMES[sample(document, 'biome', x, z)]]
    grounds.set(ground, (grounds.get(ground) ?? 0) + 1)
    biomes.set(biome, (biomes.get(biome) ?? 0) + 1)
  }
  const shares = (all: Map<string, number>) => [...all].sort((a, b) => b[1] - a[1]).map(([name, count]) => `${name} ${Math.round((count / land) * 100)}%`).join(', ')
  return [
    `The land goes from ${round(heightOf(low))} to ${round(heightOf(high))} m. ${Math.round((land / LOOKED_AT ** 2) * 100)}% of the map is above the sea.`,
    ...(land ? [`Of that, by ground: ${shares(grounds)}. By biome: ${shares(biomes)}.`] : []),
  ]
}
