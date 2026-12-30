import { computed, ref, shallowRef } from 'vue'
import { noteUsed } from '../../../map-editor/model/favourites'
import { type HandleMode, newSnap } from '../../../map-editor/model/snap'
import { copyEntities, type EntityFlag, entityFlags, type EntityMove, MOST_ENTITIES, moveEntities, removeEntities, restoreEntities, setEntityFlag, setEntityValue, spawnablePrefabs, spawnEntity, type WorldPlace } from '../../../server/entity-tools'
import { CallError } from '../../../server/link'
import type { ServerConnection } from '../../../server/types'
import { ask } from '../../ask'
import { messageOf } from '../../toasts'
import type { LiveFeed } from '../live/live-feed'
import { History } from './history'

export type PickMode = 'set' | 'add' | 'toggle'

/** Something that goes somewhere else, with where it was. */
export interface Moved extends EntityMove {
  from: WorldPlace
}

/** What moves things on the map before the server says so. */
export interface Holder {
  /** Where the map shows it right now. */
  placeOf: (id: number) => WorldPlace | null
  hold: (moves: EntityMove[]) => void
  /** The server took them. */
  accept: (moves: EntityMove[]) => void
  release: (ids: number[]) => void
}

/** 'old': the server has a Carbon without the tools. */
export type EditState = 'unknown' | 'asking' | 'ready' | 'old'

const NOTHING: ReadonlySet<number> = new Set()
/** Removing more than this at once asks first. */
const MANY = 40

interface Around {
  connection: () => ServerConnection
  feed: LiveFeed
  /** A few words over the map. */
  say: (text: string, isProblem?: boolean) => void
}

/** What somebody does with the entities of a server on its live map. The server does it, and everybody there sees it. */
export class EntityEditor {
  readonly isOn = ref(false)
  readonly state = ref<EditState>('unknown')
  readonly snap = newSnap()
  readonly gizmo = ref<HandleMode>('move')
  /** In the order they were picked. */
  readonly selection = shallowRef<ReadonlySet<number>>(NOTHING)
  /** The path of what the next click spawns, and how it's turned (degrees). */
  readonly inHand = ref('')
  readonly turn = ref(0)
  readonly flags = shallowRef<EntityFlag[]>([])
  /** All that can be spawned. Null until the server said. */
  readonly prefabs = shallowRef<string[] | null>(null)
  readonly history = new History()
  /** Goes up with everything that was undone or done again. */
  readonly steps = ref(0)
  /** The 3D view, while it is open. */
  holder: Holder | null = null
  /** Puts what is selected onto the land below it. */
  ground: (() => void) | null = null
  /** Makes another one of each that is selected, in the same place. */
  copyHere: (() => void) | null = null
  /** Flies to what is selected. */
  focus: (() => void) | null = null
  /** Something from the drawer over the map. True once the map shows it. */
  dragOver: (event: PointerEvent | null) => boolean = () => false
  drop: (event: PointerEvent) => void = () => {}

  readonly last = computed(() => [...this.selection.value].at(-1) ?? null)

  private readonly stopListening: () => void

  constructor(private readonly around: Around) {
    this.stopListening = around.feed.listen({
      // What only went out of sight is still there.
      onGone: ({ id }, end) => end !== 'left' && this.forget(id),
    })
  }

  private get server() {
    return this.around.connection()
  }

  private say(error: unknown) {
    this.around.say(messageOf(error), true)
  }

  /** Turns the tools on, if the server has them. */
  async open() {
    this.isOn.value = true
    if (this.state.value === 'ready' || this.state.value === 'asking') return
    this.state.value = 'asking'
    const { server } = this
    try {
      const flags = await entityFlags(server)
      if (server !== this.server) return
      this.flags.value = flags
      this.state.value = 'ready'
      this.prefabs.value = (await spawnablePrefabs(server)).sort()
    } catch (error) {
      if (server !== this.server) return
      const isOld = error instanceof CallError && error.kind === 'timeout'
      if (this.state.value !== 'ready') {
        this.state.value = isOld ? 'old' : 'unknown'
        this.close()
      }
      if (isOld) this.around.say('Editing needs a newer Carbon on the server', true)
      else this.say(error)
    }
  }

  close() {
    this.isOn.value = false
    this.inHand.value = ''
    this.select([])
  }

  /** The server is asked again what it can do, the next time. */
  ask() {
    this.close()
    this.state.value = 'unknown'
    this.flags.value = []
    this.prefabs.value = null
  }

  /** It's another server, or another map. */
  reset() {
    this.ask()
    this.unsent.clear()
    this.history.clear()
  }

  select(ids: Iterable<number>, mode: PickMode = 'set') {
    const next = new Set(mode === 'set' ? [] : this.selection.value)
    for (const id of ids) {
      if (mode === 'toggle' && next.has(id)) next.delete(id)
      else {
        // Picked again it is the last one.
        next.delete(id)
        next.add(id)
      }
    }
    if (next.size > MOST_ENTITIES) this.around.say(`${MOST_ENTITIES} at once is the most`)
    const list = [...next].slice(0, MOST_ENTITIES)
    const { value: now } = this.selection
    if (list.length === now.size && [...now].every((x, i) => x === list[i])) return
    this.selection.value = list.length ? new Set(list) : NOTHING
  }

  /** It isn't there anymore. */
  forget(id: number) {
    if (!this.selection.value.has(id)) return
    this.selection.value = new Set([...this.selection.value].filter((x) => x !== id))
  }

  /** Those that aren't on another one that is selected as well: they go along with it. */
  roots(ids: Iterable<number> = this.selection.value) {
    const all = new Set(ids)
    const { entities } = this.around.feed
    return [...all].filter((id) => {
      let parent = entities.get(id)?.parent?.id
      for (let depth = 0; parent && depth < 8; depth++) {
        if (all.has(parent)) return false
        parent = entities.get(parent)?.parent?.id
      }
      return true
    })
  }

  // Moving. What is on its way to the server is replaced by what comes after it, so nothing piles up.

  private readonly unsent = new Map<number, EntityMove>()
  private sending: Promise<void> | null = null

  /** Puts things somewhere else. `key` makes it one step with the last one. */
  move(name: string, moves: Moved[], key?: string) {
    if (!moves.length) return Promise.resolve()
    const { history } = this
    const all = (isBack: boolean) => () => this.put(moves.map(({ id, parts, place, from }) => ({ id: history.now(id), parts, place: isBack ? from : place })))
    history.add({ name, undo: all(true), redo: all(false), key: key && `${key} ${moves.map((x) => x.id).join()}` })
    return this.put(moves)
  }

  /** The same without a way back. */
  put(moves: EntityMove[]) {
    this.holder?.hold(moves)
    for (const { id, parts, place } of moves) this.unsent.set(id, { id, parts: parts | (this.unsent.get(id)?.parts ?? 0), place })
    return (this.sending ??= this.sendAll().finally(() => (this.sending = null)))
  }

  private async sendAll() {
    while (this.unsent.size) {
      const moves = [...this.unsent.values()].slice(0, MOST_ENTITIES)
      for (const { id } of moves) this.unsent.delete(id)
      await moveEntities(this.server, moves).then(() => this.holder?.accept(moves), (error) => this.say(error))
      this.holder?.release(moves.map((x) => x.id).filter((x) => !this.unsent.has(x)))
    }
  }

  // Spawning, copying and removing. Undone and done again, they come back as others of the same.

  async spawn(path: string, place: WorldPlace) {
    noteUsed(path)
    try {
      const id = await spawnEntity(this.server, path, place)
      this.select([id])
      this.history.add({ name: 'Spawn', ...this.comingAndGoing([id], () => spawnEntity(this.server, path, place)) })
    } catch (error) {
      this.say(error)
    }
  }

  async copy(copies: { id: number; place: WorldPlace }[]) {
    if (!copies.length) return
    try {
      const made = await copyEntities(this.server, copies)
      const ids = made.filter(Boolean)
      if (ids.length < copies.length) this.around.say(ids.length ? `${copies.length - ids.length} of them can’t be copied` : 'That can’t be copied', true)
      if (!ids.length) return
      this.select(ids)
      this.history.add({ name: 'Copy', ...this.comingAndGoing(ids) })
    } catch (error) {
      this.say(error)
    }
  }

  async remove(ids = this.roots()) {
    if (!ids.length) return
    if (ids.length > MANY) {
      const count = ids.length.toLocaleString('en')
      const isSure = await ask({ title: `Remove ${count} entities?`, text: 'They go away on the server, for everybody. Ctrl Z brings back the last 200 of them at most.', confirm: 'Remove them', isDangerous: true })
      if (isSure === null) return
    }
    const { redo, undo } = this.comingAndGoing(ids, undefined, true)
    try {
      await redo()
      this.history.add({ name: 'Remove', undo, redo })
    } catch (error) {
      this.say(error)
    }
  }

  /** `undo` takes them away and `redo` brings them back, or the other way around for `isRemoving`. `again` makes one that the server can't bring back. */
  private comingAndGoing(ids: number[], again?: () => Promise<number>, isRemoving = false) {
    const { history } = this
    let left: { id: number; number: number }[] = []
    const go = async () => {
      const numbers = await removeEntities(this.server, ids.map((x) => history.now(x)))
      left = ids.map((id, i) => ({ id, number: numbers[i] ?? 0 })).filter((x) => x.number >= 0)
      if (left.length < ids.length) this.around.say('Players can’t be removed here', true)
      this.select([...this.selection.value].filter((x) => !left.some(({ id }) => history.now(id) === x)))
    }
    const come = async () => {
      const kept = left.filter((x) => x.number > 0)
      const came = kept.length ? await restoreEntities(this.server, kept.map((x) => x.number)) : []
      const back: number[] = []
      for (const { id, number } of left) {
        const next = (number > 0 && came[kept.findIndex((x) => x.id === id)]) || (await again?.()) || 0
        if (!next) continue
        history.rename(id, next)
        back.push(next)
      }
      if (back.length < left.length) this.around.say(back.length ? `${left.length - back.length} of them can’t be brought back` : 'That can’t be brought back', true)
      this.select(back)
    }
    return isRemoving ? { undo: come, redo: go } : { undo: go, redo: come }
  }

  // Values.

  /** Turns a flag on or off. */
  async setFlag(ids: number[], flag: EntityFlag, isOn: boolean) {
    const { history } = this
    const { entities } = this.around.feed
    const changed = ids.filter((id) => ((entities.get(id)?.flags ?? 0) & flag.value) !== 0 !== isOn)
    const set = (to: boolean) => async () => {
      for (const id of changed) await setEntityFlag(this.server, history.now(id), flag.value, to)
    }
    try {
      await set(isOn)()
      history.add({ name: flag.name, undo: set(!isOn), redo: set(isOn) })
    } catch (error) {
      this.say(error)
    }
  }

  /** Throws what the server says is wrong. */
  async setValue(id: number, key: string, name: string, before: string, value: string) {
    const { history } = this
    const set = (to: string) => () => setEntityValue(this.server, history.now(id), key, to)
    await set(value)()
    history.add({ name, undo: set(before), redo: set(value), key: `${key} ${id}` })
  }

  async undo() {
    await this.step('undo')
  }

  async redo() {
    await this.step('redo')
  }

  private async step(way: 'undo' | 'redo') {
    await this.sending
    try {
      const name = await this.history[way]()
      if (name === null) this.around.say(way === 'undo' ? 'Nothing to undo' : 'Nothing to redo')
      else this.around.say(way === 'undo' ? `Undone: ${name}` : `Done again: ${name}`)
    } catch (error) {
      this.say(error)
    }
    this.steps.value++
  }

  dispose() {
    this.stopListening()
  }
}
