import type { GaitNode, GaitValue } from '../../../rust-files/gait'
import type { ClipShare, FittedClip, Rig } from '../../../rust-files/render/rig'

/** One goes over into the next in this time (s). The game also ends each this much early. */
const FADE = 0.25
/** How quickly it gets to another speed, and leans into a turn (per second). */
const FOLLOW = 7
/** Less than this can't be seen. */
const LEAST = 0.001

/** What it does by itself for a moment, on top of going somewhere: a bite, a howl. */
interface Act {
  fitted: FittedClip
  pace: number
  /** Seconds since it began. */
  time: number
  weight: number
  isEnding: boolean
}

/** What an animal's clips make of how fast it goes and what it was told to do. */
export class AnimalMotion {
  private readonly values: Record<GaitValue, number> = { walkSpeed: 0, turn: 0, swimWeight: 0 }
  /** How far it is through its steps, from 0 to 1. All the clips it goes by are at the same step, so they can be mixed. */
  private step = Math.random()
  private acts: Act[] = []
  private isFirst = true
  private readonly shares: ClipShare[] = []

  constructor(
    private readonly rig: Rig,
    private readonly moves: GaitNode,
    /** Those of its moves, by their key. */
    private readonly clips: ReadonlyMap<string, FittedClip>
  ) {}

  /** It does more than to stand there. */
  get isBusy() {
    return this.acts.length > 0 || this.values.walkSpeed > 0.05
  }

  /** `since` is how long ago it began (s). */
  act(fitted: FittedClip, pace: number, since: number) {
    if (since * pace >= fitted.clip.duration) return
    this.acts.push({ fitted, pace, time: Math.max(0, since), weight: 0, isEnding: false })
  }

  /** It was interrupted. */
  stop() {
    for (const x of this.acts) x.isEnding = true
  }

  /** Nothing of what it did before counts anymore. */
  settle() {
    this.acts = []
    this.isFirst = true
  }

  update(seconds: number, wanted: Record<GaitValue, number>) {
    const { values, shares } = this
    const part = this.isFirst ? 1 : 1 - Math.exp(-seconds * FOLLOW)
    this.isFirst = false
    for (const key of Object.keys(values) as GaitValue[]) values[key] += (wanted[key] - values[key]) * part

    for (const act of this.acts) {
      act.time += seconds
      if (act.time * act.pace >= act.fitted.clip.duration - FADE * act.pace) act.isEnding = true
      act.weight = Math.min(1, Math.max(0, act.weight + (act.isEnding ? -seconds : seconds) / FADE))
    }
    // One that began later lies on top of those before.
    const covered = this.acts.findLastIndex((x) => x.weight >= 1)
    this.acts = this.acts.filter((x, i) => i >= covered && (!x.isEnding || x.weight > 0))

    shares.length = 0
    let left = 1
    for (let i = this.acts.length - 1; i >= 0; i--) {
      const { fitted, pace, time, weight } = this.acts[i]
      if (left * weight > LEAST) shares.push({ fitted, time: time * pace, weight: left * weight })
      left *= 1 - weight
    }
    const steps = this.weigh(this.moves, 1)
    const takes = steps.reduce((sum, x) => sum + (x.fitted.clip.duration / x.pace) * x.weight, 0)
    if (takes > 0) this.step = (this.step + seconds / takes) % 1
    if (left > LEAST) for (const { fitted, weight } of steps) shares.push({ fitted, time: this.step * fitted.clip.duration, weight: weight * left })
    this.rig.mix(shares)
  }

  /** How much of each clip there is in what it does now. */
  private weigh(node: GaitNode, weight: number): { fitted: FittedClip; pace: number; weight: number }[] {
    if (weight < LEAST) return []
    if ('clip' in node) return [{ fitted: this.clips.get(node.clip)!, pace: node.pace, weight }]
    const { at, nodes } = node
    const value = this.values[node.by]
    const next = at.findIndex((x) => x > value)
    if (next <= 0) return this.weigh(nodes[next < 0 ? nodes.length - 1 : 0], weight)
    const part = (value - at[next - 1]) / (at[next] - at[next - 1])
    return [...this.weigh(nodes[next - 1], weight * (1 - part)), ...this.weigh(nodes[next], weight * part)]
  }
}

/** The clips it goes by. */
export const clipsOf = (node: GaitNode): string[] => ('clip' in node ? [node.clip] : [...new Set(node.nodes.flatMap(clipsOf))])
