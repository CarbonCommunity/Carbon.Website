import * as THREE from 'three'

const CELLS = 64
/** Its size (m): together they reach 24 m around the camera. */
const CELL = 0.75
/** How far above the camera roofs are looked for (m). */
const ABOVE = 80
/** Time a frame may spend on it (ms). */
const WORK = 0.4

/** What rain lands on at a place, all in Unity space. */
export interface Landing {
  y: number
  /** Drops don't splash on water, they make rings. */
  isWater: boolean
}

/** How high up rain lands around the camera, so it stays out from under roofs. A square that moves along: each cell keeps its place while it is in reach. */
export class RainCover {
  /** For each cell: a point in it (three.js's x and z), how high it is and whether drops splash there. */
  private readonly data = new Float32Array(CELLS * CELLS * 4)
  readonly texture = new THREE.DataTexture(this.data, CELLS, CELLS, THREE.RGBAFormat, THREE.FloatType)
  private readonly places = new Int32Array(CELLS * CELLS * 2).fill(-(2 ** 31))
  private readonly waiting: number[] = []
  private next = 0
  private readonly landing: Landing = { y: 0, isWater: false }

  /** `landAt` is quick and knows the ground, `solidAt` finds what stands on it: how far below `from` something is, or null. */
  constructor(
    private readonly landAt: (x: number, z: number, out: Landing) => void,
    private readonly solidAt: (x: number, from: number, z: number, length: number) => number | null
  ) {
    this.texture.name = 'What rain lands on'
  }

  /** Around the camera (three.js space). */
  update(camera: THREE.Vector3, isPatient = false) {
    const x0 = Math.floor(camera.x / CELL) - CELLS / 2
    const z0 = Math.floor(camera.z / CELL) - CELLS / 2
    for (let i = 0; i < CELLS * CELLS; i++) {
      const column = i % CELLS
      const row = (i - column) / CELLS
      const x = x0 + ((((column - x0) % CELLS) + CELLS) % CELLS)
      const z = z0 + ((((row - z0) % CELLS) + CELLS) % CELLS)
      if (this.places[i * 2] === x && this.places[i * 2 + 1] === z) continue
      this.places[i * 2] = x
      this.places[i * 2 + 1] = z
      // Not all in the middle, which would show as rows of splashes.
      const chance = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453
      const other = chance * 1.37
      this.data[i * 4] = (x + chance - Math.floor(chance)) * CELL
      this.data[i * 4 + 1] = (z + other - Math.floor(other)) * CELL
      this.look(i, camera.y, false)
      this.waiting.push(i)
    }
    const end = performance.now() + (isPatient ? 50 : WORK)
    // The new ones first, then all of them over and over, as things are still coming in.
    for (let i = 0; i < CELLS * CELLS && (i % 16 || performance.now() < end); i++) {
      const cell = this.waiting.pop()
      this.look(cell ?? this.next, camera.y, true)
      if (cell === undefined) this.next = (this.next + 1) % (CELLS * CELLS)
    }
    this.texture.needsUpdate = true
  }

  private look(cell: number, height: number, looksUp: boolean) {
    const { data, landing } = this
    const x = data[cell * 4]
    const z = -data[cell * 4 + 1]
    this.landAt(x, z, landing)
    const from = height + ABOVE
    const above = looksUp && from > landing.y ? this.solidAt(x, from, z, from - landing.y) : null
    data[cell * 4 + 2] = above === null ? landing.y : from - above
    data[cell * 4 + 3] = above === null && landing.isWater ? 0 : 1
  }

  dispose() {
    this.texture.dispose()
  }
}

/** The cell a place (three.js space) is in: xy is its point, z how high it is, w whether drops splash. Out of reach nothing is in the way. */
export const COVER_GLSL = /* glsl */ `
uniform highp sampler2D tCover;
vec4 coverOf(vec2 at) {
  ivec2 cell = ivec2(floor(at / ${CELL.toFixed(2)}));
  vec4 found = texelFetch(tCover, ivec2(mod(vec2(cell), ${CELLS.toFixed(1)})), 0);
  return max(abs(found.x - at.x), abs(found.y - at.y)) > ${CELL.toFixed(2)} ? vec4(at, -1e5, 0.0) : found;
}
`
export const COVER_REACH = (CELLS / 2 - 1) * CELL
