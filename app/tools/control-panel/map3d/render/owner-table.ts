/** What of an owner decides whether any of it can show. */
interface Spot {
  x: number
  y: number
  z: number
  radius: number
  /** Largest object, which decides how far any of it shows. */
  reach: number
  /** Where its coarsest detail level ends. */
  maxBand: number
  /** Where the game stops drawing the last of it. */
  maxCull: number
  /** The distance its detail levels go by is another one than to its middle. */
  whole: object | null
  isGone: boolean
}

/** Numbers of each owner in the rows: x, y, z, radius, reach, where its last detail level ends if that goes by its middle, and where the game stops drawing it. */
export const ROW = 7
/** Owners are put in order in steps of this many metres. What is closer together than that has no order. */
const STEP = 4
const STEPS = 4096
/** Those taken out stay in the list until they are this part of it, and at least this many. */
const GONE_PART = 0.25
const GONE_LEAST = 256

/**
 * All owners, with what rules most of them out side by side in one array. There are tens of thousands and only a few
 * show, and going to each of them in memory took longer than everything that is done with those that do.
 */
export class OwnerTable<T extends Spot> {
  private list: T[] = []
  private numbers: Float64Array = new Float64Array(1024 * ROW)
  /** How many have their numbers in there. */
  private filled = 0
  private gone = 0
  private spare: Float64Array | null = null
  private steps = new Uint16Array(0)
  private readonly starts = new Uint32Array(STEPS + 1)

  /** Its numbers are read the next time someone looks, so it has to be complete by then. */
  add(owner: T) {
    this.list.push(owner)
  }

  /** Whoever goes through the lists right now can go on with them. */
  remove(count: number) {
    this.gone += count
    if (this.gone < GONE_LEAST || this.gone < this.list.length * GONE_PART) return
    this.list = this.list.filter((o) => !o.isGone)
    this.numbers = new Float64Array(Math.max(1024, this.list.length * 1.25 | 0) * ROW)
    this.filled = this.gone = 0
  }

  clear() {
    this.list = []
    this.filled = this.gone = 0
  }

  /** The owners, some of which may be gone, and their numbers in the same order. Ask again after others may have been added. */
  read(): { list: T[]; rows: Float64Array } {
    const { list } = this
    if (this.numbers.length < list.length * ROW) {
      const more = new Float64Array(Math.max(this.numbers.length * 2, list.length * ROW))
      more.set(this.numbers.subarray(0, this.filled * ROW))
      this.numbers = more
    }
    const rows = this.numbers
    for (let i = this.filled; i < list.length; i++) {
      const o = list[i]
      const at = i * ROW
      rows[at] = o.x
      rows[at + 1] = o.y
      rows[at + 2] = o.z
      rows[at + 3] = o.radius
      rows[at + 4] = o.reach
      rows[at + 5] = o.whole ? Infinity : o.maxBand
      rows[at + 6] = o.maxCull
    }
    this.filled = list.length
    return { list, rows }
  }

  /** Puts them in order from near to far. Lists that were read before are of no use after this. */
  sort(cx: number, cy: number, cz: number) {
    const { list, rows } = this.read()
    const count = list.length
    if (this.steps.length < count) this.steps = new Uint16Array(rows.length / ROW)
    const { steps, starts } = this
    starts.fill(0)
    for (let i = 0, at = 0; i < count; i++, at += ROW) {
      const x = rows[at] - cx
      const y = rows[at + 1] - cy
      const z = rows[at + 2] - cz
      const step = Math.min(STEPS - 1, Math.max(0, (Math.sqrt(x * x + y * y + z * z) - rows[at + 3]) / STEP)) | 0
      steps[i] = step
      starts[step + 1]++
    }
    for (let i = 1; i <= STEPS; i++) starts[i] += starts[i - 1]
    const sorted = new Array<T>(count)
    const to = this.spare?.length === rows.length ? this.spare : new Float64Array(rows.length)
    for (let i = 0, at = 0; i < count; i++, at += ROW) {
      const n = starts[steps[i]]++
      sorted[n] = list[i]
      for (let k = 0, into = n * ROW; k < ROW; k++) to[into + k] = rows[at + k]
    }
    this.list = sorted
    this.numbers = to
    this.spare = rows
  }
}
