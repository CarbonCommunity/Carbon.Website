/*
 * What Steam makes of a microphone, which is what Rust sends around as voice chat: the Steam ID (uint64), then parts until the last four bytes, and those
 * are a CRC32 of everything before them. A part is a byte that says what it is and a uint16:
 *
 *    0  silence, and the number is how many samples of it
 *    6  sound, and the number is how many bytes of it follow: frames, each with a uint16 length, a uint16 that counts them, and a packet of Opus
 *   11  the number is the sample rate
 *
 * A frame is 20 ms of one channel. Instead of one, the length 0xffff says that someone stopped talking, and the next ones are counted from 0 again.
 */

const STEAM_ID = 8
const CHECKSUM = 4
const PART = { silence: 0, sound: 6, rate: 11 } as const
const END = 0xffff
const USUAL_RATE = 24_000
const LOWEST_RATE = 8000
/** Nobody's game sends frames as long as this (bytes), which Opus has as its limit. */
const LONGEST_FRAME = 1275

export const VOICE_FRAME = 20

export type VoicePart =
  /** The bytes are a part of the message. */
  | { type: 'frame'; count: number; opus: Uint8Array }
  /** Nothing to hear for so long (ms). */
  | { type: 'silence'; time: number }
  | { type: 'end' }

/** Gives the parts in their order. Anything can be in there, as it comes from the computers of players, so it stops at the first thing that makes no sense. */
export function readVoice(data: Uint8Array, take: (part: VoicePart) => void) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const end = data.length - CHECKSUM
  let rate = USUAL_RATE
  for (let at = STEAM_ID; at + 3 <= end; ) {
    const [kind, number] = [view.getUint8(at), view.getUint16(at + 1, true)]
    at += 3
    if (kind === PART.rate) rate = number >= LOWEST_RATE ? number : USUAL_RATE
    else if (kind === PART.silence) take({ type: 'silence', time: (number / rate) * 1000 })
    else if (kind === PART.sound && at + number <= end) readFrames(data, view, at, (at += number), take)
    else return
  }
}

function readFrames(data: Uint8Array, view: DataView, at: number, end: number, take: (part: VoicePart) => void) {
  while (at + 2 <= end) {
    const length = view.getUint16(at, true)
    at += 2
    if (length === END) {
      take({ type: 'end' })
      continue
    }
    if (!length || length > LONGEST_FRAME || at + 2 + length > end) return
    take({ type: 'frame', count: view.getUint16(at, true), opus: data.subarray(at + 2, (at += 2 + length)) })
  }
}
