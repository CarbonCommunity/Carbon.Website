import type { Block, BlockLook, BlockSocket } from '../rust-files/building/blocks'
import { apart, back, between, boxesTouch, minus, plus, rotate, type Three, times, type Turn } from '../rust-files/building/space'

/** A block that stands somewhere. Never changed in place. */
export interface Built {
  key: number
  block: Block
  look: BlockLook
  position: Three
  rotation: Turn
  color: number
  /** Whether there is wallpaper on the soft side, and on the hard one. */
  hasPaper: [boolean, boolean]
}

export type Placed = Pick<Built, 'block' | 'position' | 'rotation'>

/** The socket of another block that one is connected to. */
export interface Link {
  to: Built
  socket: BlockSocket
}

/** Metres. No block reaches farther than its cell and those next to it. */
const CELL = 6
/** Metres and degrees two sockets can be off and still are at the same place. */
const EXACT = 0.02
const STRAIGHT_ENOUGH = 2
const FORWARD: Three = [0, 0, 1]

const middleOf = ({ block, position, rotation }: Placed) => plus(position, rotate(rotation, block.center))
const sizeOf = ({ extents }: Block) => Math.hypot(...extents)

/** The box to look at to pick a socket. */
export const boxOf = ({ position, rotation }: Placed, { position: at, rotation: turn, center, size }: BlockSocket) => {
  const own = times(rotation, turn)
  return { center: plus(plus(position, rotate(rotation, at)), rotate(own, center)), rotation: own, half: [size[0] / 2, size[1] / 2, size[2] / 2] as Three }
}

/** Whether two sockets are of a kind that goes together. */
export function isMatch(a: BlockSocket, b: BlockSocket) {
  if (a.kind !== b.kind || a.kind === 'terrain' || a.kind === 'other' || !(a.isMale || b.isMale) || !(a.isFemale || b.isFemale)) return false
  return a.kind !== 'construction' || (a.type === b.type && a.type > 0 && a.isBoat === b.isBoat)
}

/** Whether two blocks are connected by these sockets, the way they stand. */
export function isConnected(one: Placed, a: BlockSocket, other: Placed, b: BlockSocket) {
  if (!isMatch(a, b)) return false
  if (a.kind === 'construction' && apart(plus(one.position, rotate(one.rotation, a.position)), plus(other.position, rotate(other.rotation, b.position))) > EXACT) return false
  if (a.kind === 'construction' || a.kind === 'corner') {
    const [from, to] = [rotate(times(one.rotation, a.rotation), FORWARD), rotate(times(other.rotation, b.rotation), FORWARD)]
    const off = between(from, to)
    const isEither = a.kind === 'construction' && ((a.isMale && a.isFemale) || (b.isMale && b.isFemale))
    if ((isEither ? Math.min(off, 180 - off) : off) > STRAIGHT_ENOUGH) return false
  }
  return a.kind === 'construction' || boxesTouch(boxOf(one, a), boxOf(other, b))
}

/** All the blocks there are, and how they are connected. */
export class BuiltBlocks {
  private readonly all = new Map<number, Built>()
  /** By their place on the ground, and in there by how high up they are. */
  private readonly columns = new Map<string, Map<number, Set<Built>>>()
  private readonly links = new Map<number, Link[][]>()

  get size() {
    return this.all.size
  }

  get(key: number) {
    return this.all.get(key)
  }

  values() {
    return this.all.values()
  }

  clear() {
    for (const x of [this.all, this.columns, this.links]) x.clear()
  }

  /** Many at once, before anyone asks about any of them. */
  fill(all: Iterable<Built>) {
    for (const x of all) this.put(x)
    this.links.clear()
  }

  /** Gives the keys of those whose looks may be others now. */
  set(built: Built) {
    const touched = this.delete(built.key)
    this.put(built)
    for (const x of this.touch(built)) touched.add(x)
    return touched.add(built.key)
  }

  delete(key: number) {
    const old = this.all.get(key)
    if (!old) return new Set<number>()
    this.all.delete(key)
    this.links.delete(key)
    const [i, j, k] = cellOf(old)
    const column = this.columns.get(`${i},${k}`)!
    column.get(j)!.delete(old)
    return this.touch(old)
  }

  private put(built: Built) {
    this.all.set(built.key, built)
    const [i, j, k] = cellOf(built)
    let column = this.columns.get(`${i},${k}`)
    if (!column) this.columns.set(`${i},${k}`, (column = new Map()))
    const there = column.get(j)
    if (there) there.add(built)
    else column.set(j, new Set([built]))
  }

  private touch(built: Built) {
    const keys = new Set<number>()
    const middle = middleOf(built)
    for (const { key } of this.near(middle, sizeOf(built.block) + 1)) {
      this.links.delete(key)
      if (key !== built.key) keys.add(key)
    }
    // Whatever is below may be out of the rain now, or in it.
    const [x, y, z] = middle
    for (const column of this.columnsNear(x, z, sizeOf(built.block) + 3)) {
      for (const [j, there] of column) if (j * CELL <= y + CELL) for (const { key } of there) if (key !== built.key) keys.add(key)
    }
    return keys
  }

  private *columnsNear(x: number, z: number, reach: number) {
    for (let i = Math.floor((x - reach) / CELL); i <= Math.floor((x + reach) / CELL); i++) {
      for (let k = Math.floor((z - reach) / CELL); k <= Math.floor((z + reach) / CELL); k++) {
        const column = this.columns.get(`${i},${k}`)
        if (column) yield column
      }
    }
  }

  /** Those with a part within a distance of a place. */
  *near([x, y, z]: Three, radius: number): Generator<Built> {
    const reach = radius + 3
    for (const column of this.columnsNear(x, z, reach)) {
      for (let j = Math.floor((y - reach) / CELL); j <= Math.floor((y + reach) / CELL); j++) {
        for (const built of column.get(j) ?? []) if (apart(middleOf(built), [x, y, z]) <= radius + sizeOf(built.block)) yield built
      }
    }
  }

  /** What a block's sockets are connected to, in the order of its sockets. */
  linksOf(built: Built): Link[][] {
    const known = this.links.get(built.key)
    if (known) return known
    const links: Link[][] = built.block.sockets.map(() => [])
    this.links.set(built.key, links)
    for (const other of this.near(middleOf(built), sizeOf(built.block) + 1)) {
      if (other.key === built.key) continue
      built.block.sockets.forEach((a, i) => {
        for (const b of other.block.sockets) {
          if (a.isSingle && links[i].length) return
          if (isConnected(built, a, other, b)) links[i].push({ to: other, socket: b })
        }
      })
    }
    return links
  }

  /** The links of the first socket with one of these names. Null when the block has none of them. */
  linksAt(built: Built, names: readonly string[]): Link[] | null {
    const i = built.block.sockets.findIndex((x) => names.includes(x.name))
    return i < 0 ? null : this.linksOf(built)[i]
  }

  /** Whether another block is somewhere above a point. */
  isCovered([x, y, z]: Three, except: number) {
    for (const column of this.columnsNear(x, z, 3)) {
      for (const [j, there] of column) {
        if ((j + 2) * CELL < y) continue
        for (const built of there) if (built.key !== except && covers(built, [x, y, z])) return true
      }
    }
    return false
  }
}

function cellOf(placed: Placed) {
  const [x, y, z] = middleOf(placed)
  return [Math.floor(x / CELL), Math.floor(y / CELL), Math.floor(z / CELL)]
}

/** Half of a cell, and how wide the rim of a frame is (m). */
const HALF = 1.5
const RIM = 0.25
/** From the middle of a side of a triangle to its tip (m). */
const TIP = HALF * Math.sqrt(3)

/** Whether something falling straight down onto a point would land on a block first. */
function covers({ block: { path, center, extents }, position, rotation }: Built, point: Three) {
  const [x, y, z] = rotate(back(rotation), minus(point, position))
  if (y > center[1] + extents[1] - 0.05) return false
  const rim = path.includes('floor') && path.includes('frame') ? RIM : 0
  if (path.includes('triangle')) {
    // Those of roofs go around their middle, the other way.
    const along = path.includes('roof') ? TIP / 3 - z : z
    const inside = Math.min(along, (TIP - along) / 2 - (Math.abs(x) * Math.sqrt(3)) / 2)
    return inside >= -0.01 && (!rim || inside < rim)
  }
  const inside = Math.min(...[x - center[0], z - center[2]].map((v, i) => Math.min(HALF, extents[i * 2]) - Math.abs(v)))
  return inside >= -0.01 && (!rim || inside < rim)
}
