import type { Block, BlockSocket, PlaceCheck } from '../rust-files/building/blocks'
import { apart, around, back, between, dot, minus, plus, rotate, type Three, times, type Turn } from '../rust-files/building/space'
import { boxOf, type Built, type BuiltBlocks, isConnected, isMatch, type Placed } from './built'
import { boxFrom, boxHits, roundHits, type Solid } from './solid'

/** Where someone looks. */
export interface Aim {
  from: Three
  /** Of length 1. */
  way: Three
  /** How far away the first solid thing is, and whether that is the ground. */
  distance: number
  isGround: boolean
}

export interface World {
  /** The height of the ground, or null where there is none. */
  ground: (x: number, z: number) => number | null
  /** What a block is solid with. Null while that isn't loaded. */
  solidOf: (built: Built) => Solid | null
}

export interface Spot extends Placed {
  /** Why it can't go there. */
  problem?: string
}

/** Metres that a place to put a block may be behind what is looked at. */
const BEHIND = 0.6
/** Along what is looked at, sockets are only looked for in the last part of the way (m). */
const LOOKED = 240
/** Metres. The game has arms this long. */
export const REACH = 5
/** How far out of the ground the first foundation of a base stands (m). In the game it's about this much for someone who looks straight ahead. */
export const RAISED = 0.9
/** Walls closer than this to a foundation they aren't connected to are too close (m). */
const TOO_CLOSE = 1.49
/** What only touches is fine (m). */
const TOUCHING = 0.001
/** The types of sockets where what is put in turns together with the one it goes into. */
const TURNING = [4, 10, 11, 12, 13, 14]
const WALL = 5
const UP: Three = [0, 1, 0]
const FORWARD: Three = [0, 0, 1]
/** Turned around. */
const AROUND: Turn = [0, 1, 0, 0]
const SPACE = 'Not enough space'
const GROUND = 'Has to be in the ground'

const flat = ([x, , z]: Three): Three => {
  const size = Math.hypot(x, z) || 1
  return [x / size, 0, z / size]
}
const yawOf = ([x, , z]: Three) => (Math.atan2(x, z) * 180) / Math.PI

/** Finds where a block goes, by the rules of the game. */
export class Placing {
  constructor(
    private readonly blocks: BuiltBlocks,
    private readonly world: World
  ) {}

  /**
   * The best place for a block where someone looks, or one where it can't go together with why. Null where there is none.
   * `turn` is how far it was turned by hand (degrees), and `lift` how far out of the ground it stands (m).
   */
  find(block: Block, aim: Aim, turn: number, lift: number, reach = Infinity): Spot | null {
    let refused: Spot | null = null
    for (const { to, socket } of this.targets(block, aim, reach)) {
      const spot = this.onto(block, to, socket, aim.way, turn)
      if (spot && !spot.problem) return spot
      refused ??= spot
    }
    return refused ?? this.onGround(block, aim, turn, lift)
  }

  /** The sockets of other blocks in sight where a block can go, the nearest first. */
  private targets(block: Block, { from, way, distance }: Aim, reach: number) {
    const own = block.sockets.filter((x) => x.kind === 'construction' && x.isMale && !x.isMaleDummy)
    const end = Math.min(distance + BEHIND, reach)
    const found = new Map<Built, null>()
    const out: { to: Built; socket: BlockSocket; far: number }[] = []
    if (!this.blocks.size) return out
    for (let i = Math.max(0, Math.floor((end - LOOKED) / 6)); i <= Math.ceil(end / 6); i++) {
      for (const to of this.blocks.near(plus(from, [way[0] * i * 6, way[1] * i * 6, way[2] * i * 6]), 3)) {
        if (found.has(to)) continue
        found.set(to, null)
        for (const socket of to.block.sockets) {
          if (!socket.isFemale || socket.isFemaleDummy || !own.some((x) => isMatch(x, socket))) continue
          const box = boxOf(to, socket)
          const far = rayIntoBox(rotate(back(box.rotation), minus(from, box.center)), rotate(back(box.rotation), way), box.half)
          if (far !== null && far <= end && !(socket.isSingle && this.blocks.linksOf(to)[to.block.sockets.indexOf(socket)].length)) out.push({ to, socket, far })
        }
      }
    }
    return out.sort((a, b) => a.far - b.far)
  }

  /** A block put onto one socket of another. Null when none of its own goes in there. */
  onto(block: Block, to: Built, socket: BlockSocket, way: Three, turn: number): Spot | null {
    let refused: Spot | null = null
    for (const own of block.sockets) {
      if (own.kind !== 'construction' || !own.isMale || own.isMaleDummy || !isMatch(own, socket)) continue
      const spot = this.through(block, own, to, socket, way, turn)
      if (!spot) continue
      const problem = this.failsChecks(spot, own.checks) ? GROUND : this.problemOf(spot, own)
      if (!problem) return spot
      refused ??= { ...spot, problem }
    }
    return refused
  }

  private through(block: Block, own: BlockSocket, to: Built, socket: BlockSocket, way: Three, turn: number): Placed | null {
    const target = plus(to.position, rotate(to.rotation, socket.position))
    const facing = times(times(to.rotation, socket.rotation), socket.isMale && socket.isFemale ? AROUND : [0, 0, 0, 1])
    const straight = times(facing, back(own.rotation))
    const at = (rotation: Turn): Placed => ({ block, rotation, position: minus(target, rotate(rotation, own.position)) })
    if (own.turns > 0 && !socket.isFixed) {
      const steps = Array.from({ length: Math.ceil(360 / own.turns) }, (_, i) => i * own.turns)
      const off = steps.map((x) => between(way, rotate(times(around(own.turnOffset + x), facing), UP)))
      const best = steps[off.indexOf(Math.min(...off))]
      for (const step of steps) {
        const spot = at(times(times(around(turn), around(own.turnOffset + step + best)), straight))
        if (!this.failsChecks(spot, own.checks)) return spot
      }
    }
    if (own.facing) {
      const wanted = flat(rotate(times(around(own.facing.angle), facing), FORWARD))
      if (between(flat(way), wanted) > own.facing.within / 2) return null
    }
    return at(TURNING.includes(own.type) ? times(straight, around(turn)) : straight)
  }

  /** On the ground, where nothing else is. */
  private onGround(block: Block, { from, way, distance, isGround }: Aim, turn: number, lift: number): Spot | null {
    const own = block.sockets.find((x) => x.kind === 'terrain')
    if (!own || !isGround || !Number.isFinite(distance)) return null
    const [x, y, z] = plus(from, [way[0] * distance, way[1] * distance, way[2] * distance])
    const rotation = times(around(yawOf(way)), around(turn))
    const spot: Spot = { block, rotation, position: [x, this.heightFor(own, rotation, [x, y + lift, z]), z] }
    const problem = this.failsChecks(spot, own.checks) ? GROUND : this.problemOf(spot, own)
    return problem ? { ...spot, problem } : spot
  }

  /** As high as wanted, or as close to that as it goes on a slope: with its feet in the ground, and its floor out of it. */
  private heightFor(own: BlockSocket, rotation: Turn, [x, y, z]: Three) {
    let [least, most] = [-Infinity, Infinity]
    for (const { kind, at, wants } of own.checks) {
      if (kind !== 'ground') continue
      const from = rotate(rotation, at)
      const ground = this.world.ground(x + from[0], z + from[2])
      if (ground === null) continue
      if (wants) most = Math.min(most, ground - from[1] - TOUCHING)
      else least = Math.max(least, ground - from[1])
    }
    return least <= most ? Math.min(most, Math.max(least, y)) : y
  }

  failsChecks(spot: Placed, checks: PlaceCheck[]): boolean {
    return checks.some((x) => !this.passes(spot, x))
  }

  private passes(spot: Placed, { kind, at, wants, of, degrees }: PlaceCheck): boolean {
    if (kind === 'any') return !!of?.some((x) => this.passes(spot, x))
    if (kind === 'upright') return between(rotate(spot.rotation, UP), UP) < degrees!
    const [x, y, z] = plus(spot.position, rotate(spot.rotation, at))
    const ground = this.world.ground(x, z)
    return ground === null || ground > y === wants
  }

  /** Why something can't be there, once it is put in by one of its sockets. */
  problemOf(spot: Placed, own: BlockSocket): string | undefined {
    const { block, position, rotation } = spot
    const near = [...this.blocks.near(plus(position, rotate(rotation, block.center)), Math.hypot(...block.extents) + 2)]
    for (const volume of block.volumes) {
      if (volume.skips.includes(own.name)) continue
      const center = plus(position, rotate(rotation, volume.position))
      const turned = times(rotation, volume.rotation)
      for (const built of near) {
        const { path } = built.block
        if (volume.only ? !volume.only.includes(path) : volume.except?.includes(path)) continue
        const solid = this.world.solidOf(built)
        if (!solid) continue
        const box = boxFrom(built, { center, rotation: turned, half: [volume.size[0] - TOUCHING, volume.size[1] - TOUCHING, volume.size[2] - TOUCHING] })
        if (volume.kind === 'box') {
          if (boxHits(solid, box)) return SPACE
          continue
        }
        const [radius, long] = volume.size
        if (roundHits(solid, { center: box.center, way: rotate(box.rotation, [0, Math.max(0, long - radius), 0]), radius })) return SPACE
      }
    }
    const close = near.find((x) => isTooClose(spot, x))
    return close && `Too close to ${close.block.name}`
  }
}

/** Whether a wall of one is right next to a foundation of the other without being connected to it. */
function isTooClose(a: Placed, b: Placed) {
  const one = nearestWall(a, b)
  const other = nearestWall(b, a)
  const line = !one || (other && dot(other, other) < dot(one, one)) ? other : one
  return !!line && Math.abs(line[1]) <= TOO_CLOSE && Math.hypot(line[0], line[2]) <= TOO_CLOSE
}

/** From a socket for walls of `a` to a point of `b`. Null when they are connected. */
function nearestWall(a: Placed, b: Placed): Three | null {
  if (!a.block.points.length) return null
  for (const x of a.block.sockets) {
    if (x.kind === 'corner') continue
    for (const y of b.block.sockets) if (!x.isStrict && !y.isStrict && isConnected(a, x, b, y)) return null
  }
  let best: Three | null = null
  for (const { kind, type, position } of a.block.sockets) {
    if (kind !== 'construction' || type !== WALL) continue
    const from = plus(a.position, rotate(a.rotation, position))
    for (const point of b.block.points) {
      const to = plus(b.position, rotate(b.rotation, point))
      if (!best || apart(from, to) < Math.hypot(...best)) best = minus(to, from)
    }
  }
  return best
}

/** How far away a ray gets into a box around the middle of the world, 0 from inside of it. Null when it misses. */
function rayIntoBox(from: Three, way: Three, half: Three) {
  let [near, far] = [0, Infinity]
  for (let i = 0; i < 3; i++) {
    if (Math.abs(way[i]) < 1e-9) {
      if (Math.abs(from[i]) > half[i]) return null
      continue
    }
    const [a, b] = [(-half[i] - from[i]) / way[i], (half[i] - from[i]) / way[i]]
    near = Math.max(near, Math.min(a, b))
    far = Math.min(far, Math.max(a, b))
  }
  return near <= far ? near : null
}
