import { LiveRecordWriter, readLive, type LiveEffectRecord, type LiveEnd, type LiveEntityRecord, type LiveLook, type LivePersonRecord, type LiveRecord, type LiveRefusal } from '../../../server/live'

/** An entity with the names that its record only had numbers for. The objects stay the same for as long as it's known, with new values in them. */
export interface LiveEntity extends Omit<LiveEntityRecord, 'type' | 'look' | 'shown' | 'person'> {
  look: LiveLook
  shown: LiveLook
  person: (Omit<LivePersonRecord, 'held' | 'worn'> & { /** Short names of items. */ held: string; worn: string[] }) | null
}

export interface LiveEffect extends Omit<LiveEffectRecord, 'type' | 'look'> {
  look: LiveLook
}

export interface LiveListener {
  /** Everything is gone, and what is there now comes after this. */
  onStart?(): void
  onAdded?(entity: LiveEntity): void
  /** Anything but only its place: how it looks, its flags, what it's attached to. The place can be another one too. */
  onChanged?(entity: LiveEntity): void
  /** Only its place, or how a person stands and looks. */
  onMoved?(entity: LiveEntity): void
  onGone?(entity: LiveEntity, end: LiveEnd): void
  /** A recording went to another time, and all that is different was told just now: things are where they are at once, instead of having moved there. */
  onJump?(): void
  onEffect?(effect: LiveEffect): void
  /** An animal begins to do something, by the hash of its name. 0 is an end to it. */
  onActed?(entity: LiveEntity, act: number): void
  onCost?(cost: { average: number; longest: number; viewers: number }): void
  onRefused?(why: LiveRefusal): void
}

/**
 * What is around the camera on the server now, out of the messages it sends. It's the same whether they come from the server or from a recording:
 * whoever has them gives them to `receive`, and whoever draws or saves them listens.
 */
export class LiveFeed {
  readonly entities = new Map<number, LiveEntity>()
  private readonly looks = new Map<number, LiveLook>()
  private readonly items = new Map<number, string>()
  private readonly cells = new Map<number, Set<number>>()
  /** The cells that come right now, with what came of them so far. */
  private readonly loading = new Map<number, Set<number>>()
  private readonly listeners = new Set<LiveListener>()
  private readonly taps = new Set<(message: Uint8Array) => void>()

  listen(listener: LiveListener) {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  /** Gets every message as it came, once the feed took it in. For recordings: with `snapshot` in front they are complete. */
  tap(onMessage: (message: Uint8Array) => void) {
    this.taps.add(onMessage)
    return () => void this.taps.delete(onMessage)
  }

  /** Records without the number in front of them. It keeps nothing of the array. */
  receive(message: Uint8Array) {
    readLive(message, (record) => this.apply(record))
    for (const tap of this.taps) tap(message)
  }

  /** Forgets everything, as for a start. */
  clear() {
    this.entities.clear()
    this.looks.clear()
    this.items.clear()
    this.cells.clear()
    this.loading.clear()
    this.tell((x) => x.onStart?.())
  }

  /**
   * Becomes what another feed is, which is used up by it. Listeners only hear what is different, and of no effects, so going to another time of a
   * recording doesn't build everything anew.
   */
  become(other: LiveFeed) {
    // After a restart the server counts its looks anew, and what is drawn goes by those numbers.
    if ([...other.looks.values()].some(({ id, path }) => (this.looks.get(id)?.path ?? path) !== path)) this.clear()
    for (const id of [...this.entities.keys()]) if (!other.entities.has(id)) this.remove(id, 'left')
    for (const [id, look] of other.looks) if (!this.looks.has(id)) this.looks.set(id, look)
    const refill = <T>(own: Map<number, T>, from: Map<number, T>) => {
      own.clear()
      for (const [key, value] of from) own.set(key, value)
    }
    refill(this.items, other.items)
    refill(this.cells, other.cells)
    refill(this.loading, other.loading)
    for (const next of other.entities.values()) {
      next.look = this.looks.get(next.look.id)!
      next.shown = this.looks.get(next.shown.id)!
      const known = this.entities.get(next.id)
      if (!known) this.entities.set(next.id, next)
      const [isSame, isThere] = known ? [isAlike(known, next), isAtSamePlace(known, next)] : [false, false]
      if (isSame && isThere) continue
      if (known) Object.assign(known, next)
      this.tell((x) => (!known ? x.onAdded?.(next) : isSame ? x.onMoved?.(known) : x.onChanged?.(known)))
    }
    this.tell((x) => x.onJump?.())
  }

  /** All there is now as one message. Taking it in after a `clear` or on another feed leads to the same state. */
  snapshot() {
    const to = new LiveRecordWriter()
    const add = (record: LiveRecord) => to.add(record)
    add({ type: 'start' })
    for (const look of this.looks.values()) add({ type: 'look', look })
    const items = new Map<string, number>()
    for (const [id, shortName] of this.items) {
      add({ type: 'item', id, shortName })
      items.set(shortName, id)
    }
    const numberOf = (shortName: string) => items.get(shortName) ?? 0
    const put = (id: number) => {
      const x = this.entities.get(id)
      if (!x) return
      const person = x.person && { ...x.person, held: numberOf(x.person.held), worn: x.person.worn.map(numberOf) }
      add({ ...x, type: 'entity', look: x.look.id, shown: x.shown.id, person })
    }
    for (const [cell, ids] of this.cells) {
      const came = this.loading.get(cell)
      // Of a cell that is sent anew, those that didn't come again so far. In front of its start they don't count as having come, and still go when it's done without them.
      if (came) for (const id of ids) if (!came.has(id)) put(id)
      add({ type: 'cellStart', cell })
      for (const id of ids) if (!came || came.has(id)) put(id)
      // The rest of one that is still on its way comes in the messages after this.
      if (!came) add({ type: 'cellDone', cell })
    }
    return to.finish()
  }

  private tell(what: (listener: LiveListener) => void) {
    for (const listener of this.listeners) what(listener)
  }

  private apply(record: LiveRecord) {
    switch (record.type) {
      case 'start':
        this.clear()
        break
      case 'refused':
        this.tell((x) => x.onRefused?.(record.why))
        break
      case 'look':
        this.looks.set(record.look.id, record.look)
        break
      case 'item':
        this.items.set(record.id, record.shortName)
        break
      case 'cellStart':
        this.loading.set(record.cell, new Set())
        if (!this.cells.has(record.cell)) this.cells.set(record.cell, new Set())
        break
      case 'cellDone': {
        const came = this.loading.get(record.cell)
        this.loading.delete(record.cell)
        if (came) for (const id of [...(this.cells.get(record.cell) ?? [])]) if (!came.has(id)) this.remove(id, 'left')
        break
      }
      case 'cellGone':
        for (const id of [...(this.cells.get(record.cell) ?? [])]) this.remove(id, 'left')
        this.cells.delete(record.cell)
        this.loading.delete(record.cell)
        break
      case 'entity':
        this.put(record)
        break
      case 'moved': {
        const entity = this.entities.get(record.id)
        if (!entity) break
        entity.place = record.place
        this.tell((x) => x.onMoved?.(entity))
        break
      }
      case 'walked': {
        const entity = this.entities.get(record.id)
        if (!entity?.person) break
        entity.place.position = record.position
        entity.person.pose = record.pose
        this.tell((x) => x.onMoved?.(entity))
        break
      }
      case 'gone':
        this.remove(record.id, record.end)
        break
      case 'effect': {
        const look = this.looks.get(record.look)
        if (look) this.tell((x) => x.onEffect?.({ ...record, look }))
        break
      }
      case 'acted': {
        const entity = this.entities.get(record.id)
        if (entity) this.tell((x) => x.onActed?.(entity, record.act))
        break
      }
      case 'cost':
        this.tell((x) => x.onCost?.(record))
        break
    }
  }

  private put({ type: _, look: lookId, shown: shownId, person, ...rest }: LiveEntityRecord) {
    const look = this.looks.get(lookId)
    if (!look) return
    const nameOf = (id: number) => this.items.get(id) ?? ''
    const next: LiveEntity = {
      ...rest,
      look,
      shown: this.looks.get(shownId) ?? look,
      person: person && { ...person, held: nameOf(person.held), worn: person.worn.map(nameOf).filter(Boolean) },
    }
    const known = this.entities.get(next.id)
    if (known && known.cell !== next.cell) this.cells.get(known.cell)?.delete(next.id)
    let cell = this.cells.get(next.cell)
    if (!cell) this.cells.set(next.cell, (cell = new Set()))
    cell.add(next.id)
    this.loading.get(next.cell)?.add(next.id)
    if (known) Object.assign(known, next)
    else this.entities.set(next.id, next)
    this.tell((x) => (known ? x.onChanged?.(known) : x.onAdded?.(next)))
  }

  private remove(id: number, end: LiveEnd) {
    const entity = this.entities.get(id)
    if (!entity) return
    this.entities.delete(id)
    this.cells.get(entity.cell)?.delete(id)
    this.tell((x) => x.onGone?.(entity, end))
  }
}

/** The same in everything but its place, and how a person stands. */
function isAlike(a: LiveEntity, b: LiveEntity) {
  if (a.cell !== b.cell || a.look !== b.look || a.shown !== b.shown || a.flags !== b.flags || a.scale !== b.scale || a.skin !== b.skin || a.isDead !== b.isDead || a.isWounded !== b.isWounded) return false
  const rest = ({ parent, person, block, damage }: LiveEntity) => (parent || person || block || damage ? JSON.stringify([parent, person && { ...person, pose: null }, block, damage]) : '')
  return rest(a) === rest(b)
}

function isAtSamePlace({ place: a, person: one }: LiveEntity, { place: b, person: other }: LiveEntity) {
  if (a.position.x !== b.position.x || a.position.y !== b.position.y || a.position.z !== b.position.z || a.rotation.some((x, i) => x !== b.rotation[i])) return false
  return one?.pose.state === other?.pose.state && one?.pose.yaw === other?.pose.yaw && one?.pose.pitch === other?.pose.pitch
}
