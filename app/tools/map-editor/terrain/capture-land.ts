import type { PrefabStamp, StampPicture } from '../../rust-files/world-rules'
import type { Vec3 } from '../format/world-file'
import { type Grid, type Grids, heightOf } from '../model/grids'
import { T } from '../model/layers'

/** What of the land's topology belongs to what stands there. The rest, like tiers and the sea, is about where it was. */
export const OWN = T.Monument | T.Building | T.Decor | T.Clutter | T.Road | T.Roadside | T.Rail | T.Railside | T.Lake | T.Lakeside | T.Swamp | T.Alt
/** Metres around it over which it blends into other land. */
const FADE = 24
const MOST = 512
export const STEPS = 32766

/** Metres over which land that is taken along so far around its middle blends in. */
export const fadeFor = (radius: number) => Math.min(FADE, radius * 0.6)

/** The land a picture is of: its middle, and how far it goes to each side. */
export interface Area {
  middle: [x: number, z: number]
  half: [x: number, z: number]
}

/** Runs for every pixel of a picture, with where that is on the map. */
export function eachPixel(width: number, height: number, { middle, half }: Area, run: (x: number, z: number, at: number) => void) {
  for (let i = 0; i < width * height; i++) run(middle[0] - half[0] + ((i % width) / (width - 1)) * half[0] * 2, middle[1] - half[1] + (Math.floor(i / width) / (height - 1)) * half[1] * 2, i * 4)
}

/** A picture as fine as the grid it is of. */
export function paintArea({ res }: Grid, size: number, area: Area, pixel: (x: number, z: number, out: Uint8Array, at: number) => void): StampPicture {
  // One pixel more on each side: the game never reads the outermost.
  const [width, height] = area.half.map((x) => Math.min(MOST, Math.max(8, Math.ceil((x * 2 * res) / size) + 3)))
  const pixels = new Uint8Array(width * height * 4)
  eachPixel(width, height, area, (x, z, at) => pixel(x, z, pixels, at))
  return { width, height, pixels }
}

/** The cell a place is in, or the closest one at the edge. */
export function cellAt({ res }: Grid, size: number, x: number, z: number) {
  const [cx, cz] = [x, z].map((v) => Math.min(res - 1, Math.max(0, Math.floor((v / size + 0.5) * res))))
  return cz * res + cx
}

/** Metres above the sea, between the cells of the grid. */
export function heightIn({ res, data }: Grid, size: number, x: number, z: number) {
  const [fx, fz] = [x, z].map((v) => Math.min(res - 1.001, Math.max(0, (v / size + 0.5) * (res - 1))))
  const i = Math.floor(fz) * res + Math.floor(fx)
  const [tx, tz] = [fx % 1, fz % 1]
  const low = data[i] + (data[i + 1] - data[i]) * tx
  const high = data[i + res] + (data[i + res + 1] - data[i + res]) * tx
  return heightOf(low + (high - low) * tz)
}

/** 16 bits in the red and the blue. `value` goes from 0 to 1. */
export function writeHeight(out: Uint8Array, at: number, value: number) {
  const steps = Math.round(value * STEPS)
  out[at] = steps & 255
  out[at + 2] = steps >> 8
}

/** Four layers of a grid, from one on. */
export const layersOf = (grid: Grid, size: number, area: Area, from: number) => paintArea(grid, size, area, (x, z, out, at) => {
  const i = cellAt(grid, size, x, z)
  for (let c = 0; c < 4; c++) out[at + c] = grid.data[(from + c) * grid.res * grid.res + i]
})

export const topologyOf = (grid: Grid, size: number, area: Area) => paintArea(grid, size, area, (x, z, out, at) => {
  const bits = grid.data[cellAt(grid, size, x, z)] & OWN
  for (let k = 0; k < 4; k++) out[at + k] = (bits >>> (k * 8)) & 255
})

export const holesOf = (grid: Grid, size: number, area: Area) => paintArea(grid, size, area, (x, z, out, at) => (out[at + 3] = grid.data[cellAt(grid, size, x, z)]))

/** Heights with how low and how high they go. `size` and `offset` of a stamp have them as metres from its base. */
export function heightsOf(grid: Grid, size: number, area: Area) {
  let [low, high] = [Infinity, -Infinity]
  paintArea(grid, size, area, (x, z) => {
    const y = heightIn(grid, size, x, z)
    low = Math.min(low, y)
    high = Math.max(high, y)
  })
  const range = Math.max(0.5, high - low)
  return { low, range, picture: paintArea(grid, size, area, (x, z, out, at) => writeHeight(out, at, (heightIn(grid, size, x, z) - low) / range)) }
}

/** Takes the land around a place along, in the pictures that the game's own monuments have. `middle` is where the prefab has its base. */
export function captureLand({ height, splat, biome, topology, alpha }: Grids, size: number, middle: Vec3, radius: number): PrefabStamp {
  const fade = fadeFor(radius)
  const reach = radius + fade
  const area: Area = { middle: [middle[0], middle[2]], half: [reach, reach] }
  const { low, range, picture } = heightsOf(height, size, area)
  return {
    size: [reach * 2, range, reach * 2],
    extents: [reach, range / 2, reach],
    offset: [0, low - middle[1], 0],
    radius: reach,
    fade,
    splatMask: 255,
    biomeMask: 31,
    topologyMask: OWN,
    removesTopology: false,
    cliffSplat: false,
    cliffTopology: true,
    height: picture,
    splat0: layersOf(splat, size, area, 0),
    splat1: layersOf(splat, size, area, 4),
    biome: layersOf(biome, size, area, 0),
    topology: topologyOf(topology, size, area),
    alpha: holesOf(alpha, size, area),
  }
}
