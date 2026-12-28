import { type Demo, type DemoHead, DemoProblem } from './demo'

/** Demos kept in this browser. Their parts are apart from what the list needs, as an hour of them can be hundreds of megabytes. */
const NAME = 'carbon-demos'
const DEMOS = 'demos'
const PARTS = 'parts'

const REFUSED = 'This browser doesn’t let the page keep anything, so there is no place for demos. That’s often so in private windows.'
export const FULL = 'There is no more room for demos in this browser.'
const GONE = 'This demo isn’t in this browser anymore.'

/** Where a recording goes. */
export interface DemoKeeper {
  /** Puts the last part of `head` in, and the demo itself along with the first one. Gives its number. */
  append(id: number | null, head: DemoHead, part: Uint8Array): Promise<number>
  change(id: number, update: Partial<DemoHead>): Promise<void>
}

let opening: Promise<IDBDatabase> | null = null

function open() {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    // Some browsers throw right here where they don't allow it.
    const request = indexedDB.open(NAME, 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore(DEMOS, { keyPath: 'id', autoIncrement: true })
      request.result.createObjectStore(PARTS)
    }
    request.onsuccess = () => {
      const { result } = request
      const close = () => {
        result.close()
        opening = null
      }
      // A later version of the page in another tab may want to change it.
      result.onversionchange = close
      result.onclose = close
      resolve(result)
    }
    request.onerror = () => reject(request.error)
  }).catch(() => {
    opening = null
    throw new DemoProblem(REFUSED)
  })
  return opening
}

const answer = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

/** All or nothing, so a demo never says it has a part that isn't there. */
async function change<T>(run: (demos: IDBObjectStore, parts: IDBObjectStore) => Promise<T>) {
  const transaction = (await open()).transaction([DEMOS, PARTS], 'readwrite')
  const isDone = new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onerror = transaction.onabort = () => reject(transaction.error)
  })
  isDone.catch(() => {})
  try {
    const out = await run(transaction.objectStore(DEMOS), transaction.objectStore(PARTS))
    await isDone
    return out
  } catch (error) {
    try {
      transaction.abort()
    } catch {
      // It ended by itself already.
    }
    if (error instanceof DemoProblem) throw error
    // The reason is in the transaction when it's the storage that failed.
    const reason = transaction.error ?? error
    throw new DemoProblem(reason instanceof DOMException && reason.name === 'QuotaExceededError' ? FULL : 'This browser couldn’t save the demo.')
  }
}

/** Says why when nothing can be kept here. */
export const checkStore = async () => void (await open())

/** The newest first. */
export async function listDemos() {
  const list = await answer<Demo[]>((await open()).transaction(DEMOS).objectStore(DEMOS).getAll())
  return list.sort((a, b) => b.date - a.date || b.id - a.id)
}

export async function readPart(id: number, index: number) {
  const part = await answer<Uint8Array | undefined>((await open()).transaction(PARTS).objectStore(PARTS).get([id, index]))
  if (!part) throw new DemoProblem(GONE)
  return part
}

export const removeDemo = (id: number) =>
  change(async (demos, parts) => {
    demos.delete(id)
    // Lists come after all numbers, so this is every part of it.
    await answer(parts.delete(IDBKeyRange.bound([id], [id, []])))
  })

export const keeper: DemoKeeper = {
  append: (id, head, part) =>
    change(async (demos, parts) => {
      const known = id === null ? null : await answer<Demo | undefined>(demos.get(id))
      // Deleted in another tab. Without its first parts the rest is of no use.
      if (known === undefined) throw new DemoProblem(GONE)
      // It can have another name by now.
      const next = known ? { ...head, id: known.id, name: known.name } : head
      const key = Number(await answer(demos.put(next)))
      await answer(parts.put(part, [key, head.parts.length - 1]))
      return key
    }),
  change: (id, update) =>
    change(async (demos) => {
      const known = await answer<Demo | undefined>(demos.get(id))
      if (!known) throw new DemoProblem(GONE)
      await answer(demos.put({ ...known, ...update }))
    }),
}
