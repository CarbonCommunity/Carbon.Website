import type { Pose } from '../render/navigation'
import { type DemoHead, DemoProblem } from './demo'
import { BROKEN } from './gzip'
import { FILE_LIMITS, LONGEST_NAME } from './limits'

/** Without line breaks, and without what turns the direction of the text around it. */
export const cleanText = (text: unknown) => (typeof text === 'string' ? text.slice(0, 1000).replace(/[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]/gu, ' ').trim().slice(0, LONGEST_NAME) : '')

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)

function whole(x: unknown, most: number, least = 0) {
  if (!Number.isSafeInteger(x) || (x as number) < least || (x as number) > most) throw new DemoProblem(BROKEN)
  return x as number
}

function list(x: unknown, most: number) {
  if (!Array.isArray(x) || x.length > most || !x.every(isObject)) throw new DemoProblem(BROKEN)
  return x as Record<string, unknown>[]
}

function cleanPose(x: unknown): Pose | null {
  if (!isObject(x)) return null
  const spot = (at: unknown) => (Array.isArray(at) && at.length === 3 && at.every((n) => Number.isFinite(n) && Math.abs(n) < 1e6) ? (at as Pose['position']) : null)
  const [position, target] = [spot(x.position), spot(x.target)]
  return position && target && { position, target }
}

/** Takes only what belongs there out of what a file says, or throws. */
export function cleanHead(from: unknown): DemoHead {
  if (!isObject(from) || !isObject(from.world)) throw new DemoProblem(BROKEN)
  const { world } = from
  const duration = whole(from.duration, FILE_LIMITS.duration)
  const parts = list(from.parts, FILE_LIMITS.parts).map((x) => ({
    at: whole(x.at, duration),
    isWhole: x.isWhole === true,
    size: whole(x.size, FILE_LIMITS.file, 1),
    raw: whole(x.raw, FILE_LIMITS.raw),
  }))
  if (!parts[0]?.isWhole || parts[0].at !== 0 || parts.some((x, i) => i > 0 && x.at < parts[i - 1].at) || parts.reduce((sum, x) => sum + x.raw, 0) > FILE_LIMITS.allRaw) throw new DemoProblem(BROKEN)
  return {
    name: cleanText(from.name) || 'Demo',
    server: cleanText(from.server),
    world: { size: whole(world.size, 100_000), seed: whole(world.seed, 2 ** 32, -(2 ** 32)), worldName: String(world.worldName ?? '').slice(0, 300), level: String(world.level ?? '').slice(0, 300) },
    // As far as dates go. Beyond that they can't be written out.
    date: whole(from.date, 8.64e15),
    duration,
    people: whole(from.people, 1e6),
    events: whole(from.events, 1e9),
    hasVoices: from.hasVoices === true,
    pose: cleanPose(from.pose),
    marks: list(from.marks, FILE_LIMITS.marks).map((x) => ({ at: whole(x.at, duration), kind: x.kind === 'death' ? 'death' : 'explosion' })),
    parts,
  }
}
