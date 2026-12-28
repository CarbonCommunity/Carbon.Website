import type { Vec3 } from '../../format/world-file'

/** One thing of a base, the way the CopyPaste plugin writes it. Most numbers are text in there, and what else there is goes by the kind of thing. */
export interface PastedEntity {
  prefabname: string
  skinid?: number | string
  flags?: Record<string, boolean>
  pos: XYZ
  rot: XYZ
  scale?: XYZ
  children?: PastedEntity[]
  /** The bone of its parent it hangs on. */
  parentbone?: string
  /** Its number on the server it was copied from. */
  oldID?: number
  IOEntity?: PastedWires
  [more: string]: unknown
}

export interface XYZ {
  x: number | string
  y: number | string
  z: number | string
}

export interface PastedWire {
  /** The `oldID` of what is at the other end, or 0. */
  connectedID?: number
  connectedToSlot?: number
  niceName?: string
  wireColour?: number
  type?: number
  /** From the other end back to this one, as this one sees them. Only outputs have these. */
  linePoints?: XYZ[]
  slackLevels?: number[]
}

export interface PastedWires {
  oldID?: number
  inputs?: PastedWire[]
  outputs?: PastedWire[]
  [more: string]: unknown
}

export interface PasteFile {
  default: { position: XYZ; rotationy: string; rotationdiff: string }
  entities: PastedEntity[]
  protocol: { items: number; version: { Major: number; Minor: number; Patch: number } }
}

/** What a thing had in the file that a map has no place for, such as what is in a box. It is only kept to be written again. */
export interface PasteExtras {
  /** The path of the prefab it was read for. For any other it means nothing. */
  of: string
  data: Record<string, unknown>
  /** How its wires hang, by the output they start at. */
  slack?: Record<number, number[]>
  /** It hung on something else: on what, and how it stood on that. */
  on?: { prefab: string; position: Vec3; rotation: Vec3; slot?: number }
}

export const CODE_LOCK = 'assets/prefabs/locks/keypad/lock.code.prefab'
export const isCode = (x: unknown): x is string => typeof x === 'string' && /^\d{4}$/.test(x)

/** Servers that run in other languages write a comma. */
export function numberOf(x: unknown, or = 0) {
  const value = typeof x === 'string' ? Number(x.replace(',', '.')) : x
  return typeof value === 'number' && Number.isFinite(value) ? value : or
}

export const vecOf = (x: XYZ | undefined, or = 0): Vec3 => [numberOf(x?.x, or), numberOf(x?.y, or), numberOf(x?.z, or)]
export const xyzOf = ([x, y, z]: Vec3): XYZ => ({ x: String(x), y: String(y), z: String(z) })

const isEntity = (x: any): x is PastedEntity => typeof x?.prefabname === 'string' && x.pos && x.rot && typeof x.pos === 'object' && typeof x.rot === 'object'

/** Null for any other JSON file. */
export function parsePaste(text: string): { entities: PastedEntity[] } | null {
  let file: any
  try {
    file = JSON.parse(text)
  } catch {
    return null
  }
  if (!Array.isArray(file?.entities) || !file.entities.some(isEntity)) return null
  return { entities: file.entities.filter(isEntity) }
}

const LISTS = /^(authorizedPlayers|whitelistPlayers|guestPlayers|ownershipShares|dartsLeaderboard)$/
const NUMBERS = /^(ownerid|deployerUserID|lastPlayerID|playerId|userid|radioBy)$/i
const NAMES = /^(username|playerName)$/

/** Without the players it belonged to. A map goes to everyone who joins, and their numbers are nobody's business. */
export function withoutPlayers<T>(value: T): T {
  if (Array.isArray(value)) return value.map(withoutPlayers) as T
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).map(([name, x]) => [name, LISTS.test(name) ? [] : NUMBERS.test(name) ? 0 : NAMES.test(name) ? '' : withoutPlayers(x)])) as T
}
