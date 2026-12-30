import { shallowRef } from 'vue'
import { CallError } from '../../../server/link'

/** Something that was done, with the way back and there again. */
export interface Step {
  name: string
  undo: () => Promise<unknown>
  redo: () => Promise<unknown>
  /** What this one goes on with: a number that is dragged is one step, not a hundred. */
  key?: string
  at?: number
}

const MOST = 200
/** Changes of the same thing this soon after each other are one (ms). */
const SOON = 1200

/** What somebody did to the entities of a server. Everybody else goes on meanwhile, so each step only touches its own. */
export class History {
  private readonly done = shallowRef<Step[]>([])
  private readonly undone = shallowRef<Step[]>([])
  /** One after another, as each has to be answered. */
  private last: Promise<unknown> = Promise.resolve()
  /** What came out of undoing something is called something else by now. */
  private readonly newIds = new Map<number, number>()

  add(step: Step) {
    const last = this.done.value.at(-1)
    const at = performance.now()
    this.undone.value = []
    if (last && step.key && last.key === step.key && at - last.at! < SOON) return void (this.done.value = [...this.done.value.slice(0, -1), { ...step, undo: last.undo, at }])
    this.done.value = [...this.done.value, { ...step, at }].slice(-MOST)
  }

  /** What an entity is called now that had this number once. */
  now(id: number) {
    for (let next = this.newIds.get(id); next !== undefined; next = this.newIds.get(id)) id = next
    return id
  }

  rename(id: number, to: number) {
    const now = this.now(id)
    if (now !== to) this.newIds.set(now, to)
  }

  undo() {
    return this.step(this.done, this.undone, 'undo')
  }

  redo() {
    return this.step(this.undone, this.done, 'redo')
  }

  private step(from: typeof this.done, to: typeof this.done, way: 'undo' | 'redo') {
    const work = this.last.then(async () => {
      const step = from.value.at(-1)
      if (!step) return null
      from.value = from.value.slice(0, -1)
      try {
        await step[way]()
      } catch (error) {
        // Without an answer it can be tried again. What the server refuses, like for something that is gone, would be in the way of all before it.
        if (error instanceof CallError) from.value = [...from.value, step]
        throw error
      }
      // The next change of the same thing is one of its own.
      to.value = [...to.value, { ...step, key: undefined }]
      return step.name
    })
    this.last = work.catch(() => {})
    return work
  }

  clear() {
    this.done.value = []
    this.undone.value = []
    this.newIds.clear()
  }
}
