import type { MeshData } from '../../../rust-files/unity/mesh'
import type { ColliderData } from '../../../rust-files/unity/scene-extract'

/** Where the body touches something: how high, and which way it is pushed. */
export interface Contact {
  y: number
  nx: number
  ny: number
  nz: number
  /** It is of something that moves. */
  body?: Floor
}

export interface RayHit {
  distance: number
  /** The way the surface faces, or the other way. */
  nx: number
  ny: number
  nz: number
  /** What it's made of, by the game's name for it. */
  material: string
}

/** Something that moves, and takes along who stands on it. */
export interface Floor {
  /** From where it was in the last frame to where it is now, column-major. */
  readonly step: ArrayLike<number>
}

/** A box that isn't solid, with what takes the world to it, by rows. */
export interface Zone {
  matrix: Float64Array
  inverse: Float64Array
}

/** Grid cell size of the triangle index (m). */
const CELL = 2
/** Triangles bigger than this many cells a side go in a list every query checks instead. */
const MAX_CELL_SPAN = 24

// Unit cube triangles (12), as corner indices into BOX_CORNERS.
const BOX_CORNERS = [
  [-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, -0.5],
  [-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5],
]
const BOX_TRIS = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 3, 7, 6, 3, 6, 2, 0, 4, 7, 0, 7, 3, 1, 2, 6, 1, 6, 5]

/** Sides of a round collider, and rings from its middle to its top. */
const ROUND_SIDES = 12
const ROUND_RINGS = 3

/** Corners each side takes: two triangles for the straight part, the rest for the round ends. */
const ROUND_SIDE_CORNERS = 6 + 2 * 3 * (2 * ROUND_RINGS - 1)

/** A sphere one across, as triangle corners. Those of the upper half say so, for capsules to move them apart. */
const ROUND_TRIS = (() => {
  const out: [x: number, y: number, z: number, half: number][] = []
  const at = (ring: number, side: number, half: number): [number, number, number, number] => {
    const up = (ring / ROUND_RINGS) * (Math.PI / 2)
    const around = (side / ROUND_SIDES) * Math.PI * 2
    return [Math.cos(up) * Math.cos(around) * 0.5, Math.sin(up) * 0.5 * half, Math.cos(up) * Math.sin(around) * 0.5, half]
  }
  for (let side = 0; side < ROUND_SIDES; side++) {
    // The straight part, flat for a sphere.
    out.push(at(0, side, -1), at(0, side, 1), at(0, side + 1, 1), at(0, side, -1), at(0, side + 1, 1), at(0, side + 1, -1))
    for (const half of [-1, 1]) {
      for (let ring = 0; ring < ROUND_RINGS; ring++) {
        out.push(at(ring, side, half), at(ring + 1, side, half), at(ring, side + 1, half))
        if (ring + 1 < ROUND_RINGS) out.push(at(ring, side + 1, half), at(ring + 1, side, half), at(ring + 1, side + 1, half))
      }
    }
  }
  return out
})()

/** A built triangle set: positions (9 floats a triangle) and a uniform grid over them. */
export class TriangleGrid {
  readonly cells = new Map<number, number[]>()
  readonly large: number[] = []
  private stamp: Uint32Array
  private stampId = 0

  constructor(
    readonly tris: Float32Array,
    readonly count: number,
    /** From which triangle on they are made of what. */
    readonly materials: { from: number; name: string }[]
  ) {
    this.stamp = new Uint32Array(count)
    for (let t = 0; t < count; t++) this.insert(t)
  }

  materialOf(t: number) {
    return this.materials.findLast((x) => x.from <= t)?.name ?? ''
  }

  static key(cx: number, cz: number) {
    return (cx + 32768) * 65536 + (cz + 32768)
  }

  private insert(t: number) {
    const v = this.tris
    const o = t * 9
    const minX = Math.min(v[o], v[o + 3], v[o + 6])
    const maxX = Math.max(v[o], v[o + 3], v[o + 6])
    const minZ = Math.min(v[o + 2], v[o + 5], v[o + 8])
    const maxZ = Math.max(v[o + 2], v[o + 5], v[o + 8])
    const x0 = Math.floor(minX / CELL)
    const x1 = Math.floor(maxX / CELL)
    const z0 = Math.floor(minZ / CELL)
    const z1 = Math.floor(maxZ / CELL)
    if (x1 - x0 > MAX_CELL_SPAN || z1 - z0 > MAX_CELL_SPAN) {
      this.large.push(t)
      return
    }
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const k = TriangleGrid.key(cx, cz)
        let list = this.cells.get(k)
        if (!list) {
          list = []
          this.cells.set(k, list)
        }
        list.push(t)
      }
    }
  }

  /** Calls fn once for each triangle whose cells overlap the XZ box. */
  query(minX: number, minZ: number, maxX: number, maxZ: number, fn: (t: number) => void) {
    this.stampId = (this.stampId + 1) >>> 0
    if (this.stampId === 0) {
      this.stamp.fill(0)
      this.stampId = 1
    }
    const id = this.stampId
    const stamp = this.stamp
    for (const t of this.large) {
      fn(t)
    }
    const x0 = Math.floor(minX / CELL)
    const x1 = Math.floor(maxX / CELL)
    const z0 = Math.floor(minZ / CELL)
    const z1 = Math.floor(maxZ / CELL)
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const list = this.cells.get(TriangleGrid.key(cx, cz))
        if (!list) continue
        for (const t of list) {
          if (stamp[t] === id) continue
          stamp[t] = id
          fn(t)
        }
      }
    }
  }

  private readonly contact: Contact = { y: 0, nx: 0, ny: 1, nz: 0 }

  /**
   * Pushes a sphere out of every triangle it overlaps. Returns true if it touched any;
   * `out` is its centre and gets the corrected one, and `onContact` each push.
   */
  push(out: Float64Array, r: number, onContact?: (contact: Contact) => void) {
    let hit = false
    const [cx, , cz] = out
    const v = this.tris
    this.query(cx - r, cz - r, cx + r, cz + r, (t) => {
      const o = t * 9
      closestPointOnTriangle(v, o, out[0], out[1], out[2])
      const dx = out[0] - closest[0]
      const dy = out[1] - closest[1]
      const dz = out[2] - closest[2]
      const d2 = dx * dx + dy * dy + dz * dz
      if (d2 >= r * r) return
      hit = true
      const { contact } = this
      contact.y = closest[1]
      const d = Math.sqrt(d2)
      if (d > 1e-6) {
        const k = (r - d) / d
        out[0] += dx * k
        out[1] += dy * k
        out[2] += dz * k
        contact.nx = dx / d
        contact.ny = dy / d
        contact.nz = dz / d
      } else {
        // Centre exactly on the surface: push along the face normal.
        const ux = v[o + 3] - v[o], uy = v[o + 4] - v[o + 1], uz = v[o + 5] - v[o + 2]
        const wx = v[o + 6] - v[o], wy = v[o + 7] - v[o + 1], wz = v[o + 8] - v[o + 2]
        let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx
        const nl = Math.hypot(nx, ny, nz) || 1
        nx /= nl; ny /= nl; nz /= nl
        out[0] += nx * r
        out[1] += ny * r
        out[2] += nz * r
        contact.nx = nx
        contact.ny = ny
        contact.nz = nz
      }
      onContact?.(contact)
    })
    return hit
  }

  /** Whether a sphere overlaps any of it. */
  touches(cx: number, cy: number, cz: number, r: number) {
    let isHit = false
    this.query(cx - r, cz - r, cx + r, cz + r, (t) => {
      if (!isHit) {
        closestPointOnTriangle(this.tris, t * 9, cx, cy, cz)
        const dx = cx - closest[0]
        const dy = cy - closest[1]
        const dz = cz - closest[2]
        isHit = dx * dx + dy * dy + dz * dz < r * r
      }
    })
    return isHit
  }

  /** The first surface along a ray (unit direction), from either side, or null. */
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, length: number): RayHit | null {
    const v = this.tris
    let distance = length
    const facing = [0, 0, 0]
    let triangle = -1
    const ex = ox + dx * length
    const ez = oz + dz * length
    this.query(Math.min(ox, ex), Math.min(oz, ez), Math.max(ox, ex), Math.max(oz, ez), (t) => {
      const o = t * 9
      const ax = v[o + 3] - v[o], ay = v[o + 4] - v[o + 1], az = v[o + 5] - v[o + 2]
      const bx = v[o + 6] - v[o], by = v[o + 7] - v[o + 1], bz = v[o + 8] - v[o + 2]
      const px = dy * bz - dz * by, py = dz * bx - dx * bz, pz = dx * by - dy * bx
      const det = ax * px + ay * py + az * pz
      if (Math.abs(det) < 1e-12) return
      const sx = ox - v[o], sy = oy - v[o + 1], sz = oz - v[o + 2]
      const u = (sx * px + sy * py + sz * pz) / det
      if (u < 0 || u > 1) return
      const qx = sy * az - sz * ay, qy = sz * ax - sx * az, qz = sx * ay - sy * ax
      const w = (dx * qx + dy * qy + dz * qz) / det
      if (w < 0 || u + w > 1) return
      const at = (bx * qx + by * qy + bz * qz) / det
      if (at < 0 || at >= distance) return
      distance = at
      triangle = t
      const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx
      const area = Math.hypot(nx, ny, nz) || 1
      facing[0] = nx / area
      facing[1] = ny / area
      facing[2] = nz / area
    })
    if (triangle < 0) return null
    const [nx, ny, nz] = facing
    return { distance, nx, ny, nz, material: this.materialOf(triangle) }
  }
}

const closest = new Float64Array(3)

/** Closest point on triangle (a, b, c) to p, into `closest` (Ericson, Real-Time Collision Detection 5.1.5). */
function closestPointOnTriangle(v: Float32Array, o: number, px: number, py: number, pz: number) {
  const ax = v[o], ay = v[o + 1], az = v[o + 2]
  const abx = v[o + 3] - ax, aby = v[o + 4] - ay, abz = v[o + 5] - az
  const acx = v[o + 6] - ax, acy = v[o + 7] - ay, acz = v[o + 8] - az
  const apx = px - ax, apy = py - ay, apz = pz - az
  const d1 = abx * apx + aby * apy + abz * apz
  const d2 = acx * apx + acy * apy + acz * apz
  if (d1 <= 0 && d2 <= 0) return set(ax, ay, az)
  const bpx = px - v[o + 3], bpy = py - v[o + 4], bpz = pz - v[o + 5]
  const d3 = abx * bpx + aby * bpy + abz * bpz
  const d4 = acx * bpx + acy * bpy + acz * bpz
  if (d3 >= 0 && d4 <= d3) return set(v[o + 3], v[o + 4], v[o + 5])
  const vc = d1 * d4 - d3 * d2
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const t = d1 / (d1 - d3)
    return set(ax + abx * t, ay + aby * t, az + abz * t)
  }
  const cpx = px - v[o + 6], cpy = py - v[o + 7], cpz = pz - v[o + 8]
  const d5 = abx * cpx + aby * cpy + abz * cpz
  const d6 = acx * cpx + acy * cpy + acz * cpz
  if (d6 >= 0 && d5 <= d6) return set(v[o + 6], v[o + 7], v[o + 8])
  const vb = d5 * d2 - d1 * d6
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const t = d2 / (d2 - d6)
    return set(ax + acx * t, ay + acy * t, az + acz * t)
  }
  const va = d3 * d6 - d5 * d4
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const t = (d4 - d3) / (d4 - d3 + (d5 - d6))
    return set(v[o + 3] + (v[o + 6] - v[o + 3]) * t, v[o + 4] + (v[o + 7] - v[o + 4]) * t, v[o + 5] + (v[o + 8] - v[o + 5]) * t)
  }
  const denom = 1 / (va + vb + vc)
  const s = vb * denom
  const t = vc * denom
  return set(ax + abx * s + acx * t, ay + aby * s + acy * t, az + abz * s + acz * t)
}

function set(x: number, y: number, z: number) {
  closest[0] = x
  closest[1] = y
  closest[2] = z
}

interface Bounds {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

/** So many triangles are put in before the next frame can come. */
const AT_ONCE = 40_000

/** Gathers what colliders are made of. Only what is in the bounds, if there are any. */
export class Triangles {
  private tris = new Float32Array(9 * 512)
  private count = 0
  private work = 0
  private readonly materials: { from: number; name: string }[] = []
  readonly openings: Zone[] = []
  readonly ladders: Zone[] = []
  private readonly p = new Float64Array(9)

  constructor(private readonly bounds?: Bounds) {}

  private push() {
    const { p, bounds } = this
    if (bounds) {
      if (Math.max(p[0], p[3], p[6]) < bounds.minX || Math.min(p[0], p[3], p[6]) > bounds.maxX) return
      if (Math.max(p[2], p[5], p[8]) < bounds.minZ || Math.min(p[2], p[5], p[8]) > bounds.maxZ) return
    }
    if (this.count * 9 + 9 > this.tris.length) {
      const grown = new Float32Array(this.tris.length * 2)
      grown.set(this.tris)
      this.tris = grown
    }
    this.tris.set(p, this.count * 9)
    this.count++
  }

  private corner(k: number, m: ArrayLike<number>, x: number, y: number, z: number) {
    const { p } = this
    p[k * 3] = m[0] * x + m[4] * y + m[8] * z + m[12]
    p[k * 3 + 1] = m[1] * x + m[5] * y + m[9] * z + m[13]
    p[k * 3 + 2] = m[2] * x + m[6] * y + m[10] * z + m[14]
  }

  /** From here on it is made of this. */
  private setMaterial(name: string) {
    if (this.materials.at(-1)?.name !== name) this.materials.push({ from: this.count, name })
  }

  addMesh(m: ArrayLike<number>, positions: ArrayLike<number>, indices: ArrayLike<number>, material: string) {
    this.setMaterial(material)
    for (let i = 0; i + 2 < indices.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        const v = indices[i + k] * 3
        this.corner(k, m, positions[v], positions[v + 1], positions[v + 2])
      }
      this.push()
    }
  }

  /** All of a prefab at a place, without the meshes that aren't known. Lets frames through, and stops with false once `isGone`. */
  async add(matrix: ArrayLike<number>, colliders: ColliderData[], meshes: Map<string, MeshData | null>, isGone: () => boolean) {
    const m = new Float64Array(16)
    for (const c of colliders) {
      multiply(matrix, c.matrix, m)
      if (c.kind === 'opening' || c.kind === 'ladder') {
        const inverse = invert(m)
        if (inverse) (c.kind === 'opening' ? this.openings : this.ladders).push({ matrix: m.slice(), inverse })
      } else if (c.kind === 'box') {
        this.setMaterial(c.material ?? '')
        for (let t = 0; t < 36; t += 3) {
          for (let k = 0; k < 3; k++) {
            const [x, y, z] = BOX_CORNERS[BOX_TRIS[t + k]]
            this.corner(k, m, x, y, z)
          }
          this.push()
        }
      } else if (c.kind === 'round') {
        this.setMaterial(c.material ?? '')
        const { length = 0 } = c
        for (let t = 0; t < ROUND_TRIS.length; t++) {
          const [x, y, z, half] = ROUND_TRIS[t]
          this.corner(t % 3, m, x, y + (half * length) / 2, z)
          // Without a straight part its sides would have no area.
          if (t % 3 === 2 && (length > 0 || t % ROUND_SIDE_CORNERS >= 6)) this.push()
        }
      } else {
        const mesh = c.mesh ? meshes.get(c.mesh) : null
        if (!mesh) continue
        this.addMesh(m, mesh.positions, mesh.indices, c.material ?? '')
        // Big monuments carry hundreds of thousands of triangles.
        this.work += mesh.indices.length / 3
        if (this.work > AT_ONCE) {
          this.work = 0
          await new Promise((r) => setTimeout(r, 0))
          if (isGone()) return false
        }
      }
    }
    return true
  }

  build() {
    return new TriangleGrid(this.tris, this.count, this.materials)
  }
}

/** Whether a capsule standing at a point overlaps a box, looked at in a few places up its middle. */
export function isBodyIn({ matrix: m, inverse: i }: Zone, x: number, y: number, z: number, radius: number, height: number) {
  const inner = height - radius * 2
  const steps = Math.max(1, Math.ceil(inner / 0.4))
  for (let s = 0; s <= steps; s++) {
    const py = y + radius + (inner * s) / steps
    const ux = clampHalf(i[0] * x + i[1] * py + i[2] * z + i[3])
    const uy = clampHalf(i[4] * x + i[5] * py + i[6] * z + i[7])
    const uz = clampHalf(i[8] * x + i[9] * py + i[10] * z + i[11])
    const dx = m[0] * ux + m[4] * uy + m[8] * uz + m[12] - x
    const dy = m[1] * ux + m[5] * uy + m[9] * uz + m[13] - py
    const dz = m[2] * ux + m[6] * uy + m[10] * uz + m[14] - z
    if (dx * dx + dy * dy + dz * dz < radius * radius) return true
  }
  return false
}

const clampHalf = (v: number) => Math.min(0.5, Math.max(-0.5, v))

/** The inverse of an affine column-major matrix, by rows (3x4), or null for a flat one. */
export function invert(m: ArrayLike<number>) {
  const c0 = m[5] * m[10] - m[9] * m[6]
  const c1 = m[8] * m[6] - m[4] * m[10]
  const c2 = m[4] * m[9] - m[8] * m[5]
  const det = m[0] * c0 + m[1] * c1 + m[2] * c2
  if (Math.abs(det) < 1e-12) return null
  const r = Float64Array.of(
    c0, c1, c2, 0,
    m[9] * m[2] - m[1] * m[10], m[0] * m[10] - m[8] * m[2], m[8] * m[1] - m[0] * m[9], 0,
    m[1] * m[6] - m[5] * m[2], m[4] * m[2] - m[0] * m[6], m[0] * m[5] - m[4] * m[1], 0
  )
  for (let row = 0; row < 12; row += 4) {
    for (let k = 0; k < 3; k++) r[row + k] /= det
    r[row + 3] = -(r[row] * m[12] + r[row + 1] * m[13] + r[row + 2] * m[14])
  }
  return r
}

export function multiply(a: ArrayLike<number>, b: ArrayLike<number>, out: Float64Array) {
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      out[col * 4 + row] = a[row] * b[col * 4] + a[4 + row] * b[col * 4 + 1] + a[8 + row] * b[col * 4 + 2] + a[12 + row] * b[col * 4 + 3]
    }
  }
}
