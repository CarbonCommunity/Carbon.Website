import type { Pose } from '../render/navigation'
import type { MapWorldInfo } from '../world/map-data'

/** What a demo is about: enough for the list, and to know which part has a moment in it. The parts themselves are kept apart from it. */
export interface DemoHead {
  name: string
  server: string
  world: DemoWorld
  /** When it was recorded, in ms. */
  date: number
  /** All times in a demo are ms from its start. */
  duration: number
  /** How many players were seen in it. */
  people: number
  /** Shots, explosions and all the other effects. */
  events: number
  /** Someone says something in it. */
  hasVoices?: boolean
  /** Where the camera was at the start. */
  pose: Pose | null
  marks: DemoMark[]
  parts: DemoPart[]
}

export type DemoWorld = Pick<MapWorldInfo, 'size' | 'seed' | 'worldName' | 'level'>

/** A moment worth a mark on the time line. */
export interface DemoMark {
  at: number
  kind: 'death' | 'explosion'
}

/** A few seconds of a demo, packed by themselves. */
export interface DemoPart {
  at: number
  /** It begins with everything there was at that time, so nothing before it is needed. */
  isWhole: boolean
  /** In bytes, as it's kept and unpacked. */
  size: number
  raw: number
}

/** One that is kept in this browser. */
export interface Demo extends DemoHead {
  id: number
}

export const sizeOf = (demo: DemoHead) => demo.parts.reduce((sum, x) => sum + x.size, 0)

/** The last part that began by then. */
export function partAt({ parts }: DemoHead, time: number) {
  let [from, to] = [0, parts.length - 1]
  while (from < to) {
    const middle = Math.ceil((from + to) / 2)
    if (parts[middle].at <= time) from = middle
    else to = middle - 1
  }
  return from
}

/** Something people should read, in words for them. */
export class DemoProblem extends Error {}

/** 3:24, or 1:02:03. */
export function clock(ms: number) {
  const seconds = Math.floor(ms / 1000)
  const two = (value: number) => String(value).padStart(2, '0')
  const [hours, minutes] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60]
  return hours ? `${hours}:${two(minutes)}:${two(seconds % 60)}` : `${minutes}:${two(seconds % 60)}`
}
