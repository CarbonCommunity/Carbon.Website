import { gunzip, gzip } from './gzip'

export interface PackJob {
  id: number
  bytes: Uint8Array
  /** Unpacks to this many bytes. Without it, it packs. */
  size?: number
}
/** Without bytes it didn't work. */
export type PackDone = { id: number; bytes?: Uint8Array }

self.onmessage = async ({ data: { id, bytes, size } }: MessageEvent<PackJob>) => {
  try {
    const done = size === undefined ? await gzip(bytes) : await gunzip(bytes, size)
    self.postMessage({ id, bytes: done } satisfies PackDone, { transfer: [done.buffer as ArrayBuffer] })
  } catch {
    self.postMessage({ id } satisfies PackDone)
  }
}
