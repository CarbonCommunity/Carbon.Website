import { DemoProblem } from './demo'

export const BROKEN = 'This demo is broken and can’t be opened.'

const through = (bytes: Uint8Array, by: CompressionStream | DecompressionStream) => new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(by)

export const gzip = async (bytes: Uint8Array) => new Uint8Array(await new Response(through(bytes, new CompressionStream('gzip'))).arrayBuffer())

/** Stops as soon as it's more than it should be. */
export async function gunzip(bytes: Uint8Array, size: number) {
  const out = new Uint8Array(size)
  const reader = through(bytes, new DecompressionStream('gzip')).getReader()
  let at = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (at + value.length > size) throw new DemoProblem(BROKEN)
      out.set(value, at)
      at += value.length
    }
  } catch {
    reader.cancel().catch(() => {})
    throw new DemoProblem(BROKEN)
  }
  if (at !== size) throw new DemoProblem(BROKEN)
  return out
}
