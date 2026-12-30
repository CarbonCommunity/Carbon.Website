import type { PlacedPrefabs } from '../render/placed-prefabs'
import type { LiveEntity } from './live-feed'

/** Two of the same prefab this close together are the same thing (m). */
const SAME_PLACE = 0.5
/** Turned by no more than this it stands as the map has it, as the cosine of half the angle. */
const SAME_WAY = Math.cos(Math.PI / 180)

/** What the map has already of what the server tells: recyclers, doors and lamps of monuments. Only one of the two may be in the picture. */
export class OnMap {
  /** By the path in small letters. */
  private readonly keys = new Map<string, number[]>()
  /** Which entity each is. Of two lamps side by side each has its own. */
  private readonly owners = new Map<number, number>()
  private hidden = new Set<number>()
  /** Who waits until the map draws something again. */
  private after: (() => void)[] = []
  private isDirty = false
  private isBusy = false
  private isGone = false

  constructor(private readonly placed: PlacedPrefabs) {}

  /** More of the map came. */
  add(keys: Iterable<number>) {
    for (const key of keys) {
      const path = this.placed.pathOf(key).toLowerCase()
      const list = this.keys.get(path)
      if (list) list.push(key)
      else this.keys.set(path, [key])
    }
  }

  /** The key of the same thing on the map, or null. It belongs to this entity until `free`. */
  find(entity: LiveEntity) {
    let found: number | null = null
    let least = SAME_PLACE
    for (const path of new Set([entity.look.path, entity.shown.path])) {
      for (const key of this.keys.get(path.toLowerCase()) ?? []) {
        const far = this.farFrom(key, entity)
        if (far >= least || (this.owners.get(key) ?? entity.id) !== entity.id) continue
        least = far
        found = key
      }
    }
    if (found !== null) this.owners.set(found, entity.id)
    return found
  }

  free(key: number) {
    this.owners.delete(key)
  }

  /** Whether something is as the map has it. It can have been moved since, or turned, like the arm of the giant excavator. */
  isThere(key: number, entity: LiveEntity) {
    const [ax, ay, az, aw] = this.placed.rotationOf(key)
    const [bx, by, bz, bw] = entity.place.rotation
    return this.farFrom(key, entity) < SAME_PLACE && Math.abs(ax * bx + ay * by + az * bz + aw * bw) > SAME_WAY
  }

  private farFrom(key: number, { place: { position: { x, y, z } } }: LiveEntity) {
    const at = this.placed.positionOf(key)
    return Math.hypot(at[0] - x, at[1] - y, at[2] - z)
  }

  isHidden(key: number) {
    return this.hidden.has(key)
  }

  hide(key: number) {
    if (this.hidden.has(key)) return
    this.hidden.add(key)
    this.isDirty = true
  }

  /** `onShown` is called once the map has it in the picture. */
  show(key: number, onShown?: () => void) {
    if (!this.hidden.delete(key)) return onShown?.()
    this.isDirty = true
    if (onShown) this.after.push(onShown)
  }

  /** The server starts over: until it says otherwise the map is right about everything. */
  clear() {
    if (this.hidden.size) this.isDirty = true
    this.hidden.clear()
    this.owners.clear()
    this.after = []
  }

  update() {
    if (!this.isDirty || this.isBusy) return
    this.isDirty = false
    this.isBusy = true
    const { after } = this
    this.after = []
    void this.placed.lift(this.hidden, 'live').catch(() => {}).then(() => {
      this.isBusy = false
      if (!this.isGone) for (const x of after) x()
    })
  }

  dispose() {
    if (this.isGone) return
    this.isGone = true
    if (this.hidden.size || this.isBusy) void this.placed.lift([], 'live').catch(() => {})
    this.hidden = new Set()
  }
}
