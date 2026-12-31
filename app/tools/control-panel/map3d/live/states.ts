import type { AssetClient } from '../../../rust-files/client'
import { damageBits, type EntityLooks, withState } from '../../../rust-files/entity-state'
import type { LiveEntity } from './live-feed'

/** What this isn't known of shows the way it is stored after this long, until it is (ms). */
const PATIENCE = 1500
/** These have nothing that is switched on and off, and there are the most of them. */
const PLAIN = new Set<LiveEntity['look']['kind']>(['player', 'npc', 'animal', 'item', 'corpse', 'resource'])

/** Which prefab something looks like with the flags it has: lamps that are lit, ovens with a fire in them, helicopters with their engine on, or on fire. */
export class EntityStates {
  private readonly looks = new Map<string, EntityLooks | null>()
  private readonly asked = new Map<string, number>()

  constructor(
    private readonly client: AssetClient,
    /** What matters for a prefab turned out, or takes too long to. */
    private readonly onKnown: (path: string) => void
  ) {}

  /** How many answers are still to come. */
  get left() {
    return this.asked.size - this.looks.size
  }

  /** False while it is worth to wait for the answer. */
  isKnown(entity: LiveEntity) {
    const { path } = entity.shown
    if (!this.matters(entity) || this.looks.has(path)) return true
    const asked = this.asked.get(path)
    if (asked !== undefined) return performance.now() - asked >= PATIENCE
    this.read(path)
    return false
  }

  /** The prefab to draw. */
  pathOf(entity: LiveEntity) {
    const { path } = entity.shown
    const looks = this.looksOf(entity)
    return looks ? withState(path, entity.flags & looks.used, entity.damage ? damageBits(looks.damage, entity.damage) : 0) : path
  }

  /** Whether it looks the way the map shows it, which knows nothing of entities. */
  isPlain(entity: LiveEntity) {
    const looks = this.looksOf(entity)
    return !looks || (looks.plain !== null && (entity.flags & looks.used) >>> 0 === (looks.plain & looks.used) >>> 0)
  }

  private looksOf(entity: LiveEntity) {
    return this.matters(entity) ? this.looks.get(entity.shown.path) : null
  }

  private matters({ look, block }: LiveEntity) {
    return !block && !PLAIN.has(look.kind)
  }

  private read(path: string) {
    this.asked.set(path, performance.now())
    const late = setTimeout(() => this.onKnown(path), PATIENCE)
    void this.client.entityLooks(path).catch(() => null).then((looks) => {
      clearTimeout(late)
      this.looks.set(path, looks)
      this.onKnown(path)
    })
  }
}
