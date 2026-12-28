import { DemoProblem } from './demo'
import { BROKEN } from './gzip'
import { FILE_LIMITS } from './limits'

/** What a part is made of: everything there was at a time (a message too), a message as the server sent it, and where the camera was. */
export const ENTRY = { state: 0, message: 1, camera: 2 } as const
const KINDS = 3
/** Its kind, the time in ms and how long it is. */
const FRONT = 9

export interface Entry {
  kind: number
  at: number
  bytes: Uint8Array
}

/** Puts them down one after the other. Copies them, as nobody else keeps the messages. */
export class EntryWriter {
  private data = new Uint8Array(1 << 16)
  private view = new DataView(this.data.buffer)
  length = 0

  add(kind: number, at: number, bytes: Uint8Array) {
    const start = this.length
    this.length += FRONT + bytes.length
    if (this.length > this.data.length) {
      const larger = new Uint8Array(Math.max(this.length, this.data.length * 2))
      larger.set(this.data.subarray(0, start))
      this.data = larger
      this.view = new DataView(larger.buffer)
    }
    this.view.setUint8(start, kind)
    this.view.setUint32(start + 1, at, true)
    this.view.setUint32(start + 5, bytes.length, true)
    this.data.set(bytes, start + FRONT)
  }

  /** All of them, and starts over. */
  take() {
    const all = this.data.slice(0, this.length)
    this.length = 0
    return all
  }
}

/** Views on the bytes, not copies. */
export function readEntries(part: Uint8Array): Entry[] {
  const view = new DataView(part.buffer, part.byteOffset, part.byteLength)
  const out: Entry[] = []
  // The camera's are written a little later than the time they are for.
  const last = [0, 0]
  for (let at = 0; at < part.length; ) {
    if (at + FRONT > part.length || out.length >= FILE_LIMITS.entries) throw new DemoProblem(BROKEN)
    const entry = { kind: view.getUint8(at), at: view.getUint32(at + 1, true) }
    const from = at + FRONT
    at = from + view.getUint32(at + 5, true)
    const row = entry.kind === ENTRY.camera ? 1 : 0
    if (at > part.length || entry.kind >= KINDS || entry.at < last[row]) throw new DemoProblem(BROKEN)
    last[row] = entry.at
    out.push({ ...entry, bytes: part.subarray(from, at) })
  }
  return out
}
