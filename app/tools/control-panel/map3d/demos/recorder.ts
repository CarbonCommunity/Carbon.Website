import type { Pose } from '../render/navigation'
import type { LiveEntity, LiveFeed } from '../live/live-feed'
import { bytesOf, isSamePlace, placeOf } from './camera-track'
import { type DemoHead, type DemoMark, DemoProblem, sizeOf } from './demo'
import { ENTRY, EntryWriter } from './entries'
import { LARGEST, LONGEST } from './limits'
import type { Packer } from './packer'
import type { DemoKeeper } from './store'

/** A part ends after this long (ms), or once this much came. When the tab closes, only the last one is lost. */
const PART_TIME = 10_000
const PART_BYTES = 4 * 2 ** 20
/** A part begins with everything there is once as much as that came since the last time, as all of it again and again would be most of the file. Or after this long. */
const WHOLE_TIME = 60_000
const LEAST_WHOLE = 256 * 2 ** 10
const CAMERA_TIME = 100
/** Packed ones that wait for a slow disk. More than that, and it won't catch up. */
const MOST_WAITING = 12

const MOST_MARKS = 1000
/** One blast is many effects, and a raid is many blasts. */
const EXPLOSIONS_APART = 3000
/** Not the hits of explosive bullets. */
const EXPLOSION = /^(?!.*\/impacts\/).*explosion/

export type RecordingEnd = 'stopped' | 'long' | 'large' | 'failed'

interface RecorderOptions {
  feed: LiveFeed
  about: Pick<DemoHead, 'name' | 'server' | 'world' | 'date'>
  camera: () => Pose | null
  keeper: DemoKeeper
  packer: Pick<Packer, 'pack'>
  /** It ended by itself. `stop` still has to be waited for. */
  onEnd: (why: RecordingEnd) => void
  limits?: { longest: number; largest: number }
  now?: () => number
}

/** Writes down what a feed gets, from right now on: everything there is, and then every message with its time. Parts are kept as soon as they are full. */
export class DemoRecorder {
  /** Its number in the store, once the first part is there. */
  id: number | null = null
  problem: Error | null = null
  private readonly head: DemoHead
  private readonly writer = new EntryWriter()
  private readonly now: () => number
  private readonly startedAt: number
  private readonly people = new Set<string>()
  private readonly dead = new Set<number>()
  private readonly timer: ReturnType<typeof setInterval>
  private readonly undo: (() => void)[]
  private part = { at: 0, isWhole: true }
  /** What everything there was took, the last time, and what came since. */
  private whole = { at: 0, size: 0 }
  private since = 0
  private came = 0
  private spot: { at: number; writtenAt: number; place: Float32Array } | null = null
  private explodedAt = -Infinity
  private writing = Promise.resolve()
  private waiting = 0
  private ending: Promise<number | null> | null = null
  isEnded = false
  /** What the feed takes in now says that the server sends nothing. Played back, the map would say so too. */
  private isRefusal = false

  constructor(private readonly options: RecorderOptions) {
    const { feed, about, camera } = options
    this.now = options.now ?? (() => performance.now())
    this.startedAt = this.now()
    this.head = { ...about, duration: 0, people: 0, events: 0, hasVoices: false, pose: camera(), marks: [], parts: [] }
    for (const entity of feed.entities.values()) this.meet(entity)
    this.begin(0, true)
    this.undo = [
      feed.tap((message) => {
        if (this.isRefusal) return void (this.isRefusal = false)
        this.writer.add(ENTRY.message, this.elapsed, message)
        this.came += message.length
        this.since += message.length
        this.check()
      }),
      feed.follow({
        onStart: () => this.dead.clear(),
        onRefused: () => (this.isRefusal = true),
        onAdded: (x) => this.meet(x),
        onChanged: (x) => this.meet(x, true),
        onGone: (x, end) => {
          if (end === 'destroyed' && x.look.kind === 'player' && !this.dead.has(x.id)) this.mark('death')
          this.dead.delete(x.id)
        },
        onEffect: ({ look }) => {
          this.head.events++
          if (EXPLOSION.test(look.path)) this.mark('explosion')
        },
        onVoice: () => (this.head.hasVoices = true),
      }),
    ]
    this.timer = setInterval(() => this.look(), CAMERA_TIME)
  }

  /** In ms. */
  get elapsed() {
    return Math.max(0, Math.round(this.now() - this.startedAt))
  }

  /** How much of it is kept already, in bytes. */
  get size() {
    return sizeOf(this.head)
  }

  /** Puts away what there is until now, and goes on. */
  save() {
    if (this.isEnded) return
    this.end(this.elapsed)
    this.begin(this.elapsed, false)
  }

  /** Keeps what there is. Gives its number, or null when nothing could be kept. */
  stop() {
    if (!this.isEnded) this.ending = this.finish()
    return this.ending!
  }

  private async finish() {
    this.isEnded = true
    const duration = this.elapsed
    clearInterval(this.timer)
    this.undo.forEach((x) => x())
    this.end(duration)
    await this.writing
    if (this.id !== null && !this.problem) await this.options.keeper.change(this.id, { duration }).catch(() => {})
    return this.id
  }

  private endItself(why: RecordingEnd) {
    if (this.isEnded) return
    void this.stop()
    this.options.onEnd(why)
  }

  private begin(at: number, isWhole: boolean) {
    this.part = { at, isWhole }
    this.came = 0
    if (isWhole) {
      const state = this.options.feed.snapshot()
      this.writer.add(ENTRY.state, at, state)
      this.whole = { at, size: state.length }
      this.since = 0
    }
    // So that a part has the camera even when it stood still.
    const pose = this.options.camera()
    if (!pose) return
    this.spot = { at, writtenAt: at, place: placeOf(pose) }
    this.writer.add(ENTRY.camera, at, bytesOf(this.spot.place))
  }

  private look() {
    const { spot, elapsed } = this
    const pose = this.options.camera()
    if (pose) {
      const place = placeOf(pose)
      if (!spot || !isSamePlace(place, spot.place)) {
        this.writeStill()
        this.writer.add(ENTRY.camera, elapsed, bytesOf(place))
        this.spot = { at: elapsed, writtenAt: elapsed, place }
      } else spot.at = elapsed
    }
    this.check()
  }

  /** The camera stood still until a moment ago. Without this it would drift to its next place all that time. */
  private writeStill() {
    const { spot } = this
    if (spot && spot.at > spot.writtenAt) this.writer.add(ENTRY.camera, (spot.writtenAt = spot.at), bytesOf(spot.place))
  }

  private check() {
    if (this.isEnded) return
    const { elapsed } = this
    const { longest, largest } = this.options.limits ?? { longest: LONGEST, largest: LARGEST }
    if (elapsed >= longest) return this.endItself('long')
    if (this.size >= largest) return this.endItself('large')
    if (elapsed - this.part.at < PART_TIME && this.came < PART_BYTES) return
    this.end(elapsed)
    this.begin(elapsed, this.since >= Math.max(LEAST_WHOLE, this.whole.size) || (this.since > 0 && elapsed - this.whole.at >= WHOLE_TIME))
  }

  /** Packs the part and puts it away, after those before it. */
  private end(at: number) {
    const { part } = this
    this.writeStill()
    const raw = this.writer.take()
    const { events, hasVoices } = this.head
    const [people, marks] = [this.people.size, [...this.head.marks]]
    const packing = this.options.packer.pack(raw)
    // Its failure is dealt with below, when it's its turn.
    packing.catch(() => {})
    if (++this.waiting > MOST_WAITING) this.fail(new DemoProblem('This computer can’t write the demo as fast as it comes in.'))
    this.writing = this.writing.then(async () => {
      try {
        if (this.problem) return
        const packed = await packing
        const parts = [...this.head.parts, { ...part, size: packed.length, raw: raw.length }]
        this.id = await this.options.keeper.append(this.id, { ...this.head, events, hasVoices, people, marks, duration: at, parts }, packed)
        this.head.parts = parts
      } catch (error) {
        this.fail(error as Error)
      } finally {
        this.waiting--
      }
    })
  }

  /** The parts until then stay. */
  private fail(error: Error) {
    if (this.problem) return
    this.problem = error
    this.endItself('failed')
  }

  private meet(entity: LiveEntity, isChange = false) {
    const { person, look, isDead, id } = entity
    if (look.kind !== 'player' || !person) return
    if (person.steamId) this.people.add(person.steamId)
    if (!isDead) this.dead.delete(id)
    else if (!this.dead.has(id)) {
      this.dead.add(id)
      if (isChange) this.mark('death')
    }
  }

  private mark(kind: DemoMark['kind']) {
    const { marks } = this.head
    const at = this.elapsed
    if (kind === 'explosion') {
      const isOne = at - this.explodedAt < EXPLOSIONS_APART
      this.explodedAt = at
      if (isOne) return
    }
    if (marks.length < MOST_MARKS) marks.push({ at, kind })
  }
}
