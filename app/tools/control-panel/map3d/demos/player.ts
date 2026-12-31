import { LiveFeed } from '../live/live-feed'
import type { Pose } from '../render/navigation'
import { type CameraSpot, poseAt, spotsOf } from './camera-track'
import { type DemoHead, DemoProblem, partAt } from './demo'
import { ENTRY, type Entry, readEntries } from './entries'
import { BROKEN } from './gzip'

/** Parts that stay unpacked, for going back and forth. */
const MOST_READY = 6

interface Part {
  entries: Entry[]
  spots: CameraSpot[]
}

/** Plays a demo into a feed, as if the server sent it. Whoever has it calls `update` for every frame. */
export class DemoPlayer {
  /** In ms from the start. */
  time = 0
  isRunning = false
  /** The next part isn't there yet, so it stands still. */
  isWaiting = false
  speed = 1
  isLooping = false
  private index = 0
  /** The next entry of that part. */
  private next = 0
  private readonly ready = new Map<number, Part>()
  private readonly loading = new Map<number, Promise<Part>>()
  private spots: CameraSpot[] = []
  private wanted: number | null = null
  private seeking: Promise<void> | null = null
  private isClosed = false

  constructor(
    readonly head: DemoHead,
    /** Gives a part unpacked. */
    private readonly read: (index: number) => Promise<Uint8Array>,
    private readonly feed: LiveFeed,
    private readonly onProblem: (error: Error) => void
  ) {}

  get isAtEnd() {
    return this.time >= this.head.duration
  }

  /** At the end it starts over. */
  play() {
    if (this.isAtEnd) void this.seek(0)
    this.isRunning = true
  }

  pause() {
    this.isRunning = false
  }

  /** Goes to a time without what happened on the way. While it's on its way only the last place that was asked for counts. */
  seek(time: number) {
    this.wanted = this.time = Math.min(this.head.duration, Math.max(0, time))
    this.seeking ??= this.goThere().finally(() => (this.seeking = null))
    return this.seeking
  }

  /** Lets as much time pass as the demo's speed makes of it. Of a page in the background that is none. */
  update(ms: number) {
    if (!this.isRunning || this.seeking || this.isClosed) return
    try {
      this.advance(Math.min(this.head.duration, this.time + Math.min(100, ms) * this.speed))
    } catch (error) {
      return this.fail(error)
    }
    if (!this.isAtEnd) return
    if (this.isLooping) void this.seek(0)
    else this.isRunning = false
  }

  /** Goes on by so much of its own time, however long the next part takes to come: for whoever makes a video of it. */
  async step(ms: number) {
    await this.seeking
    const to = Math.min(this.head.duration, this.time + ms)
    try {
      while (!this.isClosed && this.time < to) {
        this.advance(to)
        if (this.isWaiting) await this.load(this.index + 1)
      }
    } catch (error) {
      this.fail(error)
    }
  }

  /** Where the camera was that recorded it. */
  get pose(): Pose | null {
    return poseAt(this.spots, this.time)
  }

  close() {
    this.isClosed = true
    this.isRunning = false
    this.ready.clear()
    this.loading.clear()
  }

  private advance(to: number) {
    const { parts } = this.head
    this.isWaiting = false
    for (;;) {
      const { entries } = this.ready.get(this.index)!
      for (; this.next < entries.length && entries[this.next].at <= to; this.next++) {
        const { kind, bytes } = entries[this.next]
        // Everything there was at the start of a part is there already.
        if (kind === ENTRY.message) this.feed.receive(bytes)
      }
      const following = parts[this.index + 1]
      if (!following || following.at > to) break
      if (!this.ready.has(this.index + 1)) {
        this.isWaiting = true
        to = Math.min(to, following.at)
        this.load(this.index + 1).catch((error) => this.fail(error))
        break
      }
      this.enter(this.index + 1)
    }
    this.time = Math.max(this.time, to)
  }

  private enter(index: number) {
    this.index = index
    this.next = 0
    this.gatherSpots()
    if (index + 1 < this.head.parts.length) this.load(index + 1).then(() => this.index === index && this.gatherSpots(), (error) => this.fail(error))
  }

  /** With those of the parts before and after, so the camera goes on smoothly from one to the next. */
  private gatherSpots() {
    this.spots = [this.index - 1, this.index, this.index + 1].flatMap((x) => this.ready.get(x)?.spots ?? [])
  }

  private load(index: number) {
    const ready = this.ready.get(index)
    if (ready) return Promise.resolve(ready)
    let loading = this.loading.get(index)
    if (loading) return loading
    loading = this.read(index)
      .then((bytes) => {
        const entries = readEntries(bytes)
        const part = { entries, spots: spotsOf(entries) }
        if (this.isClosed) return part
        this.ready.set(index, part)
        // Those furthest from where it is go first.
        const far = [...this.ready.keys()].sort((a, b) => Math.abs(b - this.index) - Math.abs(a - this.index))
        for (const x of far.slice(0, Math.max(0, this.ready.size - MOST_READY))) if (x !== index) this.ready.delete(x)
        return part
      })
      .finally(() => this.loading.delete(index))
    this.loading.set(index, loading)
    return loading
  }

  private async goThere() {
    try {
      while (this.wanted !== null && !this.isClosed) {
        const to = this.wanted
        this.wanted = null
        await this.jump(to)
      }
    } catch (error) {
      this.fail(error)
    }
  }

  private async jump(to: number) {
    const { parts } = this.head
    const last = partAt(this.head, to)
    let first = last
    while (first > 0 && !parts[first].isWhole) first--
    // Held here: more of them than stay ready may be needed.
    const needed: Part[] = []
    for (let i = first; i <= last; i++) {
      needed.push(await this.load(i))
      if (this.wanted !== null || this.isClosed) return
    }
    // Nobody listens to this one, so what is skipped makes no sound.
    const feed = new LiveFeed()
    let next = 0
    needed.forEach(({ entries }, i) => {
      for (next = 0; next < entries.length && entries[next].at <= to; next++) {
        const { kind, bytes } = entries[next]
        if (kind === ENTRY.message || (kind === ENTRY.state && i === 0)) feed.receive(bytes)
      }
    })
    this.feed.become(feed)
    this.ready.set(last, needed.at(-1)!)
    this.enter(last)
    this.next = next
    this.isWaiting = false
  }

  private fail(error: unknown) {
    if (this.isClosed) return
    this.close()
    this.onProblem(error instanceof DemoProblem ? error : new DemoProblem(BROKEN))
  }
}
