import type { PrefabStamp, StampPicture } from '../../rust-files/world-rules'
import type { Vec3 } from '../format/world-file'
import { between, HalfReader, VectorReader } from '../generate/ground'
import type { Grid, GridName, Grids } from '../model/grids'
import { type Area, cellAt, eachPixel, heightIn, heightsOf, layersOf, OWN, paintArea, writeHeight } from './capture-land'

/** Metres somebody has to change land by for all of it to count where it only blends in. With less, it counts that much less. */
const FULL = 2
/** Land that only counts for less than this says too little about how high it would be by itself. */
const LEAST_SHARE = 0.25
/** Metres that count as a change. The grid has steps of three centimetres. */
const SAME = 0.02

/** Land that a prefab was laid on by itself: before anything was there, as it was laid, and as it is now. */
export interface Worked {
  size: number
  base: Vec3
  bare: Grid
  before: Grids
  now: Grids
}

const isOther = (a: Grid, b: Grid, i: number) => {
  const cells = a.res * a.res
  for (let c = 0; c < a.channels; c++) if (a.data[c * cells + i] !== b.data[c * cells + i]) return true
  return false
}

const hasChanged = (a: Grid, b: Grid) => a.data.some((x, i) => x !== b.data[i])

const smoothed = (amount: number) => amount * amount * (3 - 2 * amount)
/** What `smoothed` makes this of. */
const unsmoothed = (share: number) => 0.5 - Math.sin(Math.asin(1 - 2 * share) / 3)

const areaOf = ({ offset, size }: PrefabStamp, base: Vec3): Area => ({ middle: [base[0] + offset[0], base[2] + offset[2]], half: [size[0] / 2, size[2] / 2] })

/**
 * Land that goes farther than it did, or less far. `captured` has the heights of that. Where the land had no ground, topology
 * or holes of its own it still has none, so nothing comes along of what it was laid on.
 */
export function widened(stamp: PrefabStamp, captured: PrefabStamp, base: Vec3, grid: Grid, size: number): PrefabStamp {
  const area = areaOf(captured, base)
  const { middle } = areaOf(stamp, base)
  const radius = stamp.radius || stamp.extents[0]
  const painted = (picture: StampPicture | undefined, pixel: (reader: VectorReader, u: number, v: number, amount: number, out: Uint8Array, at: number) => void, isEverywhere = false) => {
    if (!picture) return undefined
    const reader = new VectorReader(picture)
    return paintArea(grid, size, area, (x, z, out, at) => {
      const [dx, dz] = [x - middle[0], z - middle[1]]
      const far = Math.hypot(dx, dz)
      const back = isEverywhere ? Math.min(1, (radius * 0.95) / Math.max(far, 1e-6)) : 1
      pixel(reader, (dx * back) / stamp.size[0] + 0.5, (dz * back) / stamp.size[2] + 0.5, between(radius, radius - stamp.fade, far), out, at)
    })
  }
  const ground = (picture: StampPicture | undefined, from: number) => painted(picture, (reader, u, v, amount, out, at) => {
    for (let c = 0; c < 4; c++) out[at + c] = stamp.splatMask & (1 << (from + c)) ? reader.at(u, v, c) * amount * 255 : 0
  })
  const { splatMask, biomeMask, topologyMask, removesTopology, cliffSplat, cliffTopology } = stamp
  return {
    ...captured,
    ...{ splatMask, biomeMask, topologyMask, removesTopology, cliffSplat, cliffTopology },
    height: stamp.height && captured.height,
    splat0: ground(stamp.splat0, 0),
    splat1: ground(stamp.splat1, 4),
    // There is always one, so the one at its edge goes on.
    biome: painted(stamp.biome, (reader, u, v, _, out, at) => {
      for (let c = 0; c < 4; c++) out[at + c] = reader.at(u, v, c) * 255
    }, true),
    topology: painted(stamp.topology, (reader, u, v, amount, out, at) => {
      const bits = amount > 0 ? reader.bitsAt(u, v) & topologyMask : 0
      for (let k = 0; k < 4; k++) out[at + k] = (bits >>> (k * 8)) & 255
    }),
    alpha: painted(stamp.alpha, (reader, u, v, amount, out, at) => (out[at + 3] = 255 + (reader.at(u, v, 3) - 1) * 255 * amount)),
  }
}

/**
 * The land of a prefab with what somebody changed about it. What they left alone stays as it was, to the last bit: pictures
 * of the game are finer than a map, and reading them back from one again and again would wear them down.
 */
export function retouched(stamp: PrefabStamp, { size, base, bare, before, now }: Worked): PrefabStamp {
  const area = areaOf(stamp, base)
  const radius = stamp.radius || stamp.extents[0]
  const farOf = (x: number, z: number) => Math.hypot(x - area.middle[0], z - area.middle[1])
  const isWorked = (name: GridName) => hasChanged(before[name], now[name])
  const out = { ...stamp }
  let isNew = false

  /** Changes pixels of a picture. `run` says whether it did something with one. */
  function repaint(picture: StampPicture, run: (x: number, z: number, pixels: Uint8Array, at: number) => boolean) {
    const pixels = picture.pixels.slice()
    let isChanged = false
    eachPixel(picture.width, picture.height, area, (x, z, at) => (isChanged = run(x, z, pixels, at) || isChanged))
    isNew ||= isChanged
    return isChanged ? { ...picture, pixels } : picture
  }

  /** Nothing of its own anywhere. What is zero leaves the ground, the topology and so on as they are where it stands. */
  const blank = (grid: Grid, alpha = 0) => paintArea(grid, size, area, (x, z, pixels, at) => (pixels[at + 3] = alpha))

  /** The same for one of a grid that goes by its cells. When there was no picture, `fresh` makes one. */
  function reread(name: 'splat' | 'biome' | 'topology' | 'alpha', picture: StampPicture | undefined, fresh: () => StampPicture, write: (cell: number, pixels: Uint8Array, at: number) => void) {
    const [was, is] = [before[name], now[name]]
    let isAny = false
    const next = repaint(picture ?? fresh(), (x, z, pixels, at) => {
      const cell = cellAt(is, size, x, z)
      if (!isOther(was, is, cell) || (!picture && farOf(x, z) > radius)) return false
      write(cell, pixels, at)
      return (isAny = true)
    })
    return isAny ? next : picture
  }

  if (isWorked('height')) {
    const change = (x: number, z: number) => heightIn(now.height, size, x, z) - heightIn(before.height, size, x, z)
    const place = (x: number, z: number) => [(x - area.middle[0]) / stamp.size[0] + 0.5, (z - area.middle[1]) / stamp.size[2] + 0.5] as const
    if (stamp.height) {
      const old = new HalfReader(stamp.height)
      const was = stamp.blend && new VectorReader(stamp.blend)
      // Land shaped where the prefab has hardly any of its own has to count there from now on.
      if (stamp.blend) {
        out.blend = repaint(stamp.blend, (x, z, pixels, at) => {
          const wanted = Math.min(1, Math.abs(change(x, z)) / FULL)
          if (wanted * FULL < SAME || smoothed(pixels[at + 3] / 255) >= wanted) return false
          pixels[at + 3] = Math.round(unsmoothed(wanted) * 255)
          return true
        })
      }
      const is = out.blend && new VectorReader(out.blend)
      const shareAt = (blend: VectorReader | undefined, x: number, z: number, u: number, v: number) => smoothed(blend ? blend.at(u, v, 3) : between(radius, radius - stamp.fade, farOf(x, z)))
      const { width, height } = stamp.height
      const values = new Float64Array(width * height)
      const [floor, range] = [stamp.offset[1], stamp.size[1]]
      let [low, high] = [floor, floor + range]
      let isShaped = false
      eachPixel(width, height, area, (x, z, at) => {
        const [u, v] = place(x, z)
        const by = change(x, z)
        const i = at / 4
        values[i] = floor + old.at(u, v) * range
        const share = Math.abs(by) < SAME ? 0 : shareAt(is, x, z, u, v)
        if (share < 0.02) return
        const before = shareAt(was, x, z, u, v)
        // What is on the map is a mix of this and of the land around it, so by itself it has to be more.
        if (share - before < 0.004) values[i] += by / Math.max(share, LEAST_SHARE)
        else {
          const ground = heightIn(bare, size, x, z) - base[1]
          values[i] = ground + (heightIn(now.height, size, x, z) - base[1] - ground) / Math.max(share, LEAST_SHARE)
        }
        low = Math.min(low, values[i])
        high = Math.max(high, values[i])
        isShaped = true
      })
      if (isShaped) {
        const [bottom, top] = [low, high]
        const isSame = bottom === floor && top === floor + range
        const pixels = stamp.height.pixels.slice()
        eachPixel(width, height, area, (x, z, at) => (!isSame || Math.abs(change(x, z)) >= SAME) && writeHeight(pixels, at, (values[at / 4] - bottom) / (top - bottom)))
        out.height = { width, height, pixels }
        if (!isSame) {
          out.size = [stamp.size[0], top - bottom, stamp.size[2]]
          out.extents = [stamp.extents[0], (top - bottom) / 2, stamp.extents[2]]
          out.offset = [stamp.offset[0], bottom, stamp.offset[2]]
        }
        isNew = true
      }
    } else {
      const { low, range, picture } = heightsOf(now.height, size, area)
      out.height = picture
      out.size = [stamp.size[0], range, stamp.size[2]]
      out.extents = [stamp.extents[0], range / 2, stamp.extents[2]]
      out.offset = [stamp.offset[0], low - base[1], stamp.offset[2]]
      isNew = true
    }
  }

  /** What a mask left out was never looked at, so it may be anything. Only then can it be let in. */
  function letIn(picture: StampPicture, isNow: (at: number) => boolean, clear: (pixels: Uint8Array, at: number) => void) {
    const pixels = picture.pixels.slice()
    for (let at = 0; at < pixels.length; at += 4) if (!isNow(at)) clear(pixels, at)
    return { ...picture, pixels }
  }

  if (isWorked('splat')) {
    const { data, res } = now.splat
    const cells = res * res
    const [touched, used] = [new Set<number>(), new Set<number>()]
    for (const [k, name] of (['splat0', 'splat1'] as const).entries()) {
      out[name] = reread('splat', stamp[name], () => blank(now.splat), (cell, pixels, at) => {
        touched.add(at)
        for (let c = 0; c < 4; c++) if ((pixels[at + c] = data[(k * 4 + c) * cells + cell])) used.add(k * 4 + c)
      })
    }
    const more = [...used].filter((c) => !(stamp.splatMask & (1 << c)))
    for (const c of stamp.splat0 ? more : []) {
      const name = c < 4 ? 'splat0' : 'splat1'
      out[name] = letIn(out[name]!, (at) => touched.has(at), (pixels, at) => (pixels[at + (c & 3)] = 0))
    }
    out.splatMask = stamp.splat0 ? more.reduce((mask, c) => mask | (1 << c), stamp.splatMask) : used.size ? 255 : stamp.splatMask
  }
  if (isWorked('biome')) {
    const { data, res } = now.biome
    // It always has one of them, so there is no leaving it as it is.
    out.biome = reread('biome', stamp.biome, () => layersOf(now.biome, size, area, 0), (cell, pixels, at) => {
      for (let c = 0; c < 4; c++) pixels[at + c] = data[c * res * res + cell]
    })
    if (out.biome !== stamp.biome) out.biomeMask = 31
  }
  if (isWorked('topology')) {
    const mask = stamp.topologyMask | OWN
    const touched = new Set<number>()
    let used = 0
    out.topology = reread('topology', stamp.topology, () => blank(now.topology), (cell, pixels, at) => {
      const bits = now.topology.data[cell] & mask
      used |= bits
      touched.add(at)
      for (let k = 0; k < 4; k++) pixels[at + k] = (bits >>> (k * 8)) & 255
    })
    const more = used & ~stamp.topologyMask
    if (more && stamp.topology) {
      out.topology = letIn(out.topology!, (at) => touched.has(at), (pixels, at) => {
        for (let k = 0; k < 4; k++) pixels[at + k] &= ~(more >>> (k * 8)) & 255
      })
    }
    out.topologyMask = stamp.topologyMask | used
  }
  if (isWorked('alpha')) out.alpha = reread('alpha', stamp.alpha, () => blank(now.alpha, 255), (cell, pixels, at) => (pixels[at + 3] = now.alpha.data[cell]))
  return isNew ? out : stamp
}
