import { between, betweenSigned, plus, rotate, type Three } from '../rust-files/building/space'
import type { PartTest, SkinPart } from '../rust-files/building/skin-parts'
import type { Built, BuiltBlocks, Link } from './built'

const FORWARD: Three = [0, 0, 1]
/** Degrees that walls and roofs can be off from the angle a part is for. */
const SLACK = 10
const [STONE, TOP] = [2, 4]
const NO_ANGLE = -1
const WALLS = ['wall', 'wall.half', 'wall.low', 'wall.doorway', 'wall.window']
const ROOFS = ['roof', 'roof.triangle']
const STAIRS = ['block.stair.spiral', 'block.stair.spiral.triangle']
const FULL = 2n ** 64n

const named = (blocks: string[], socket: string) => blocks.map((x) => `${x}/sockets/${socket}`)
const facing = ({ rotation }: Built) => rotate(rotation, FORWARD)

/** Which parts of a block show where it stands, a bit for each: the corners of walls, the sides of foundations… as the game's own tests have it. */
export function partsShown(built: Built, parts: SkinPart[], blocks: BuiltBlocks): bigint {
  const known: (boolean | undefined)[] = []
  const shows = (i: number): boolean => (known[i] ??= parts[i].tests.every((x) => passes(x, built, blocks, shows)))
  let mask = 0n
  for (let i = 0; i < parts.length; i++) if (shows(i)) mask |= 1n << BigInt(i)
  return mask
}

function passes({ kind, way, set, of }: PartTest, built: Built, blocks: BuiltBlocks, shows: (part: number) => boolean): boolean {
  const at = (names: string[]) => blocks.linksAt(built, names)
  const isFree = (names: string[], fallback: boolean) => {
    const links = at(names)
    return links ? !links.length : fallback
  }
  switch (kind) {
    case 'True':
    case 'False':
      return of !== undefined && shows(of) === (kind === 'True')
    case 'Outside':
    case 'Inside': {
      const { block: { center, extents }, position, rotation, key } = built
      return blocks.isCovered(plus(position, rotate(rotation, [center[0], center[1] + extents[1], center[2]])), key) === (kind === 'Inside')
    }
    case 'Variant':
      return Number(scatter(BigInt(built.key) + BigInt(set.VariantSeed)) % BigInt(set.VariantCount)) === set.VariantIndex
    case 'Wallpaper':
      return built.hasPaper[set.softSide ? 0 : 1] === !!set.wantsWallpaper
    case 'FoundationSide':
      return !!at([sideOf(built, way, 'foundation-top/', '')])?.every(({ to }) => to.block.token === 'foundation_steps' || to.look.grade < STONE || to.look.grade > TOP)
    case 'FoundationCornerLeft':
    case 'FoundationCornerRight':
      return !!at([sideOf(built, way, 'corner/', kind.endsWith('Left') ? '-l' : '-r')])?.every(({ to }) => to.block.token !== 'foundation' && to.block.token !== 'foundation_triangle')
    case 'RampHigh':
      return isFree(['ramp/sockets/block-male/1'], false)
    case 'RampLow':
      return !isFree(['ramp/sockets/block-male/1'], true)
    case 'RoofLeft':
      return isRoofSide(at(named(ROOFS, 'neighbour/4')), 'neighbour/3', 1, set, built)
    case 'RoofRight':
      return isRoofSide(at(named(ROOFS, 'neighbour/3')), 'neighbour/4', -1, set, built)
    case 'RoofBottom':
      return isRoofEnd(at(named(ROOFS, 'neighbour/3')), 'neighbour/5', at(named(ROOFS, 'neighbour/4')), 'neighbour/6')
    case 'RoofTop':
      return isRoofEnd(at(named(ROOFS, 'neighbour/5')), 'neighbour/3', at(named(ROOFS, 'neighbour/6')), 'neighbour/4')
    case 'RoofTriangle':
      return isFree(['roof/sockets/wall-female'], true)
    case 'SpiralStairs': {
      const above = at(named(STAIRS, 'stairs-female/1'))
      return !!above && above.every(({ to }) => to.look.grade !== built.look.grade) && isFree(named(STAIRS, 'floor-female/1'), true)
    }
    case 'WallCornerLeft':
      return isCorner(at(named(WALLS, 'stability/2')), 'stability/2', -1, built)
    case 'WallCornerRight':
      return isCorner(at(named(WALLS, 'stability/1')), 'stability/1', 1, built)
    case 'Wall':
      return !isUnderRoof(built, blocks, 1) && !isUnderRoof(built, blocks, 2)
    case 'WallTriangleLeft':
      return isUnderRoof(built, blocks, 1)
    case 'WallTriangleRight':
      return isUnderRoof(built, blocks, 2)
    default:
      return false
  }
}

/** The socket on the side of a foundation that a part is for. */
function sideOf({ block, look }: Built, [x, , z]: Three, socket: string, end: string) {
  let side = 0
  if (look.path.includes('foundation.triangle')) {
    if (z < -0.9) side = 1
    if (x < -0.1) side = 2
    if (x > 0.1) side = 3
  } else {
    if (z < -0.9) side = 1
    if (z > 0.9) side = 3
    if (x < -0.9) side = 2
    if (x > 0.9) side = 4
  }
  return `${block.path.includes('triangle') ? 'foundation.triangle' : 'foundation'}/sockets/${socket}${side}${end}`
}

/** `side`: 1 for the left end, and -1 for the right one, where angles are the other way around. */
function isRoofSide(links: Link[] | null, socket: string, side: number, { angle, shape }: Record<string, number>, built: Built) {
  if (!links) return false
  const roofs = links.filter((x) => x.socket.name.endsWith(socket))
  if (angle === NO_ANGLE) return !roofs.length
  const isConvex = angle > SLACK
  let isIt = false
  for (const { to } of roofs) {
    const isTriangle = to.block.path.includes('triangle')
    if ((shape === 0 && isTriangle) || (shape === 1 && !isTriangle) || to.look.grade !== built.look.grade) continue
    if (Math.abs(side * betweenSigned(facing(built), facing(to)) - angle) <= SLACK) isIt = true
    else if (isConvex) return false
  }
  return isIt
}

const isRoofEnd = (right: Link[] | null, toRight: string, left: Link[] | null, toLeft: string) => !!right && !!left && !(right.some((x) => x.socket.name.endsWith(toRight)) && left.some((x) => x.socket.name.endsWith(toLeft)))

/** `side`: -1 for the left end of a wall and 1 for the right one. */
function isCorner(links: Link[] | null, socket: string, side: number, built: Built) {
  let isIt = false
  for (const { to, socket: other } of links ?? []) {
    const angle = side * betweenSigned(facing(built), facing(to))
    if (other.name.endsWith(socket)) {
      if (angle < SLACK || angle > 100) return false
    } else if (angle > -SLACK) return false
    else if (to.look.grade === built.look.grade) isIt = true
  }
  return isIt
}

/** Whether a wall fills the space under the side of a roof. `side`: 1 when that goes up to the left, 2 to the right. */
function isUnderRoof(built: Built, blocks: BuiltBlocks, side: 1 | 2) {
  const taken = ['wall-female', 'floor-female/1', 'floor-female/2', 'floor-female/3', 'floor-female/4', `stability/${side}`]
  if (taken.some((x) => blocks.linksAt(built, [`wall/sockets/${x}`])?.length)) return false
  const way = facing(built)
  return !!blocks.linksAt(built, ['wall/sockets/neighbour/1'])?.some(({ to }) => {
    const off = between(way, facing(to))
    const angle = side === 1 ? off : 180 - off
    return (to.block.token === 'roof' && angle < 10) || (to.block.token === 'roof_triangle' && angle < 40)
  })
}

/** Which one of several versions a block has is up to chance, but always the same for it. */
function scatter(x: bigint) {
  for (let i = 0; i < 3; i++) {
    x ^= x >> 30n
    x = (x * 13787848793156543929n) % FULL
    x ^= x >> 27n
    x = (x * 10723151780598845931n) % FULL
    x ^= x >> 31n
  }
  return x
}
