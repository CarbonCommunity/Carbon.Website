/** A file in an archive, which is only unpacked when somebody wants it. */
export interface ZipEntry {
  /** With its folders, split by slashes. */
  path: string
  bytes: () => Promise<Uint8Array>
}

const END = 0x06054b50
const ENTRY = 0x02014b50
const LOCAL = 0x04034b50
/** The end comes after all else but a comment of at most this much. */
const MOST_COMMENT = 65535
/** No single file in one is larger, whatever it says (bytes). */
const MOST = 256 * 1024 * 1024

const broken = () => new Error('This archive is damaged, or of a kind that can’t be opened here.')

export const isZip = (bytes: Uint8Array) => bytes.length > 4 && bytes[0] === 80 && bytes[1] === 75 && (bytes[2] === 3 || bytes[2] === 5)

/** What is in a ZIP archive. Folders are left out. */
export function readZip(bytes: Uint8Array): ZipEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let end = bytes.length - 22
  while (end >= 0 && end >= bytes.length - 22 - MOST_COMMENT && view.getUint32(end, true) !== END) end--
  if (end < 0 || view.getUint32(end, true) !== END) throw broken()
  const count = view.getUint16(end + 10, true)
  let at = view.getUint32(end + 16, true)
  const entries: ZipEntry[] = []
  for (let i = 0; i < count; i++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== ENTRY) throw broken()
    const flags = view.getUint16(at + 8, true)
    const method = view.getUint16(at + 10, true)
    const packed = view.getUint32(at + 20, true)
    const size = view.getUint32(at + 24, true)
    const name = view.getUint16(at + 28, true)
    const from = view.getUint32(at + 42, true)
    const path = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + name)).replaceAll('\\', '/')
    at += 46 + name + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
    if (path.endsWith('/')) continue
    entries.push({
      path,
      async bytes() {
        if (flags & 1) throw new Error(`“${path}” has a password.`)
        if (size > MOST || from + 30 > bytes.length || view.getUint32(from, true) !== LOCAL || (method !== 0 && method !== 8)) throw broken()
        const start = from + 30 + view.getUint16(from + 26, true) + view.getUint16(from + 28, true)
        const part = bytes.slice(start, start + packed)
        if (part.length !== packed) throw broken()
        return method ? inflate(part, size) : part
      },
    })
  }
  return entries
}

/** Stops at the size it is said to have, so that a small archive can't fill all of the memory. */
async function inflate(part: Uint8Array<ArrayBuffer>, size: number) {
  const out = new Uint8Array(size)
  const reader = new Blob([part]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
  let at = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (at + value.length > size) {
      await reader.cancel()
      throw broken()
    }
    out.set(value, at)
    at += value.length
  }
  if (at !== size) throw broken()
  return out
}
