/** The server has news 10 times a second (ms). */
const USUAL = 100
const SHORTEST = 40
const LONGEST = 500
/** Messages this close together came for the same moment (ms). */
const SAME = 20
/** After a pause this long the next one starts over (ms). */
const PAUSE = 2000
const GAPS = 9
/** Things are drawn this many steps behind, so the next place is always there before they get to it. */
const BEHIND = 1.5
const SPARE = 20
/** The way behind changes this many ms a second at most, so nobody sees it. */
const SHIFT = 250
/** Farther off than this it isn't worth catching up slowly (ms). */
const LOST = 400

const clamp = (value: number, least: number, most: number) => Math.min(most, Math.max(least, value))

/**
 * Places come in steps, and never quite evenly. This says when each was meant to come, and which moment is drawn now: a bit
 * behind, between two of them. It goes by how often they come, as a recording can be played slower or faster.
 */
export class LiveClock {
  /** How far apart they usually are (ms). */
  interval = USUAL
  /** The moment that is drawn. */
  time = -Infinity
  private readonly gaps: number[] = []
  private came = -Infinity
  private meant = -Infinity
  private lag = USUAL * BEHIND + SPARE
  private current: number | null = null
  /** The time while it stands still. */
  private held: number | null = null

  /** From here on time only passes when `pass` says so. */
  freeze(isFrozen: boolean) {
    this.held = isFrozen ? performance.now() : null
  }

  pass(ms: number) {
    if (this.held !== null) this.held += ms
  }

  /** The moment of what is being read right now. All of a message belongs to the same one. */
  stamp() {
    if (this.current === null) {
      this.current = this.arrive(this.held ?? performance.now())
      queueMicrotask(() => (this.current = null))
    }
    return this.current
  }

  /** A message came now. Gives the moment it was meant to. */
  arrive(now: number) {
    const gap = now - this.came
    if (gap < SAME) return this.meant
    this.came = now
    if (gap > PAUSE) return (this.meant = Math.max(this.meant, now))
    this.gaps.push(gap)
    if (this.gaps.length > GAPS) this.gaps.shift()
    this.interval = clamp([...this.gaps].sort((a, b) => a - b)[this.gaps.length >> 1], SHORTEST, LONGEST)
    const steps = Math.max(1, Math.round((now - this.meant) / this.interval))
    const expected = this.meant + steps * this.interval
    const off = now - expected
    return (this.meant = Math.max(this.meant + 1, Math.abs(off) > this.interval ? now : expected + off * 0.2))
  }

  /** On to the next frame. */
  step(seconds: number, now = this.held ?? performance.now()) {
    if (this.held !== null && !seconds && this.time > -Infinity) return this.time
    this.lag += clamp(this.interval * BEHIND + SPARE - this.lag, -seconds * SHIFT, seconds * SHIFT)
    const wanted = now - this.lag
    const next = this.time + seconds * 1000
    this.time = Math.abs(wanted - next) < LOST ? Math.max(this.time, next + (wanted - next) * 0.1) : wanted
    return this.time
  }
}
