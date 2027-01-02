import { RecordCheck } from './check-records'
import { cleanHead } from './clean-head'
import { type DemoHead, DemoProblem, sizeOf } from './demo'
import { ENTRY, readEntries } from './entries'
import { BROKEN } from './gzip'
import { FILE_LIMITS } from './limits'
import type { Packer } from './packer'

/*
 * A .carbondemo file: "CARBDEMO", the version of the format and how long the head is (two uint32, little-endian), the head as JSON, and then the parts one
 * after the other. The head says when each of them begins and how long it is (see DemoHead). A part is packed with gzip, and entries.ts says what is in it.
 */
const MAGIC = 'CARBDEMO'
/** Pages from before there were voices can't play them, and say so for the second one. */
const VERSION = 2
const WITHOUT_VOICES = 1
const FRONT = MAGIC.length + 8

const CUT = 'This demo is cut short. Download or copy it again.'

/** The parts can be blobs, so nothing has to have all of them in memory. */
export function writeDemo(head: DemoHead, parts: BlobPart[]) {
  const json = new TextEncoder().encode(JSON.stringify(head))
  const front = new Uint8Array(FRONT)
  new TextEncoder().encodeInto(MAGIC, front)
  const view = new DataView(front.buffer)
  view.setUint32(MAGIC.length, head.hasVoices ? VERSION : WITHOUT_VOICES, true)
  view.setUint32(MAGIC.length + 4, json.length, true)
  return new Blob([front, json, ...parts], { type: 'application/octet-stream' })
}

const bytesOf = async (file: Blob, from: number, to: number) => new Uint8Array(await file.slice(from, to).arrayBuffer())

/** What a file says about itself, and where its parts begin. Throws a DemoProblem when it can't be opened. */
export async function readHead(file: Blob) {
  if (file.size > FILE_LIMITS.file) throw new DemoProblem('This file is too large for a demo.')
  const front = await bytesOf(file, 0, FRONT)
  if (new TextDecoder().decode(front.subarray(0, MAGIC.length)) !== MAGIC) throw new DemoProblem('This file isn’t a demo of the 3D map.')
  if (front.length < FRONT) throw new DemoProblem(CUT)
  const view = new DataView(front.buffer)
  const version = view.getUint32(MAGIC.length, true)
  if (version > VERSION) throw new DemoProblem('This demo was made with a newer version of this page. Reload the page and try again.')
  const long = view.getUint32(MAGIC.length + 4, true)
  if (version < 1 || long > FILE_LIMITS.head) throw new DemoProblem(BROKEN)
  const from = FRONT + long
  if (file.size < from) throw new DemoProblem(CUT)
  let json: unknown
  try {
    json = JSON.parse(new TextDecoder().decode(await bytesOf(file, FRONT, from)))
  } catch {
    throw new DemoProblem(BROKEN)
  }
  const head = cleanHead(json)
  if (file.size < from + sizeOf(head)) throw new DemoProblem(CUT)
  return { head, from }
}

/** Goes through a whole file and gives each part to `take` once it's sure that it can be played. What `take` throws ends it. */
export async function readDemo(file: Blob, packer: Pick<Packer, 'unpack'>, take: (head: DemoHead, index: number, packed: Uint8Array) => Promise<void>) {
  const { head, from } = await readHead(file)
  const check = new RecordCheck()
  let at = from
  for (const [i, part] of head.parts.entries()) {
    const packed = await bytesOf(file, at, (at += part.size))
    const entries = readEntries(await packer.unpack(packed, part.raw))
    const until = head.parts[i + 1]?.at ?? head.duration
    if (part.isWhole !== (entries[0]?.kind === ENTRY.state)) throw new DemoProblem(BROKEN)
    if (entries.some((x, n) => x.at < part.at || x.at > until || (n > 0 && x.kind === ENTRY.state))) throw new DemoProblem(BROKEN)
    check.add(entries)
    await take(head, i, packed)
  }
}
