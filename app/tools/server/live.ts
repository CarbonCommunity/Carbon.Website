import { BinaryWriter } from './protocol'

/*
 * What Carbon's live map sends (src/Carbon.Components/Carbon.WebPanel/src/Live in Carbon's code, LiveRecord.cs says the same in C#).
 *
 * The panel sends "LiveLook" with where its camera is and whether it plays voices, again whenever that moved and at least every few seconds. The server answers with "LiveWorld"
 * for as long as it hears that: a uint32 of how much it sent so far, which goes back as "LiveSeen", and then records until the end of the message.
 * Everything around the camera comes cell by cell, and after that only what changed.
 */

/** In the order of the server's numbers. Hidden ones never come. */
export const LIVE_KINDS = ['hidden', 'other', 'player', 'npc', 'animal', 'vehicle', 'building', 'deployed', 'loot', 'item', 'corpse', 'resource', 'danger'] as const
export type LiveKind = (typeof LIVE_KINDS)[number]

export const LIVE_ENDS = ['left', 'removed', 'destroyed'] as const
export type LiveEnd = (typeof LIVE_ENDS)[number]

export const LIVE_REFUSALS = ['off', 'full', 'broken'] as const
export type LiveRefusal = (typeof LIVE_REFUSALS)[number]

/** Effects with this type are bullets, and their normal is a velocity (m/s). */
export const PROJECTILE = 1

/** Flags of the game's ModelState that matter for how someone stands. */
export const POSE = { ducked: 1, jumped: 2, onGround: 4, sleeping: 8, sprinting: 16, onLadder: 32, flying: 64, aiming: 128, mounted: 512, relaxed: 1024, crawling: 4096, parachute: 32768 } as const
/** Flags of the game's entities. */
export const ENTITY_FLAGS = { on: 2, onFire: 4, open: 8, locked: 16 } as const

export interface LiveVector {
  x: number
  y: number
  z: number
}

/** In the game's space: Y is up and Z is north. The rotation is x, y, z, w. */
export interface LivePlace {
  position: LiveVector
  rotation: [number, number, number, number]
}

/** Yaw and pitch in degrees, as the game has them: facing north at 0, and looking up is negative. */
export interface LivePose {
  state: number
  yaw: number
  pitch: number
}

export interface LiveLook {
  id: number
  path: string
  kind: LiveKind
  /** The box around it, from where it is. Sizes are 0 for effects. */
  center: LiveVector
  size: LiveVector
}

export interface LivePersonRecord {
  pose: LivePose
  name: string
  /** Empty for NPCs. */
  steamId: string
  /** IDs of items, 0 for empty hands. */
  held: number
  worn: number[]
}

export interface LiveEntityRecord {
  type: 'entity'
  id: number
  cell: number
  look: number
  /** What to draw: another prefab than its own for building blocks and dropped items. */
  shown: number
  flags: number
  place: LivePlace
  /** The place in here is relative to that entity, and what counts while that one is known. */
  parent: { id: number; place: LivePlace } | null
  scale: number
  /** The number of its skin. Empty without one, for building blocks, which show another prefab instead, and where Carbon doesn't say it yet. */
  skin: string
  person: LivePersonRecord | null
  block: LiveBlock | null
  isDead: boolean
  isWounded: boolean
  /** What a vehicle lost of its health. Null for one that is whole, for everything else, and where Carbon doesn't say it yet. */
  damage: LiveDamage | null
}

/** How much is left of a vehicle, from 0 to 1. */
export interface LiveDamage {
  health: number
  /** The same for its weak spots, which only the patrol helicopter has. */
  spots: number[]
}

/** What there is to a building block besides its skin, which is the prefab that is shown. */
export interface LiveBlock {
  /** The places of the models that its skin has under conditions, of those that are there now. */
  parts: number[]
  /** Counted from 1, or 0 for a skin without colors. */
  color: number
  /** The soft side, then the hard one. Whether there is any is in the parts. */
  wallpaper: [LiveWallpaper, LiveWallpaper] | null
}

export interface LiveWallpaper {
  skin: string
  /** Degrees. */
  rotation: number
}

export interface LiveEffectRecord {
  type: 'effect'
  look: number
  kind: number
  /** The entity it is on, or 0. */
  entity: number
  position: LiveVector
  normal: LiveVector
  scale: number
  number: number
}

export type LiveRecord =
  | { type: 'start' }
  | { type: 'refused'; why: LiveRefusal }
  | { type: 'look'; look: LiveLook }
  | { type: 'item'; id: number; shortName: string }
  | { type: 'cellStart' | 'cellDone' | 'cellGone'; cell: number }
  | LiveEntityRecord
  | { type: 'moved'; id: number; place: LivePlace }
  | { type: 'walked'; id: number; position: LiveVector; pose: LivePose }
  | { type: 'gone'; id: number; end: LiveEnd }
  | LiveEffectRecord
  /** Milliseconds of the server's frames that go into all of this, and how many watch. */
  | { type: 'cost'; average: number; longest: number; viewers: number }
  /** An animal does something: the hash of the animation's name, or 0 when it's interrupted. */
  | { type: 'acted'; id: number; act: number }
  /** What a player says, as Steam packed it (see voice-packet.ts). The bytes are a part of the message, so they are only there for now. */
  | { type: 'voice'; id: number; data: Uint8Array }

/** In the order of the server's numbers. The skin is part of the entity right after it, as one record. */
const TYPES = ['start', 'refused', 'look', 'item', 'cellStart', 'cellDone', 'cellGone', 'entity', 'moved', 'walked', 'gone', 'effect', 'cost', 'acted', 'skin', 'voice'] as const satisfies (LiveRecord['type'] | 'skin')[]

const BITS = { parent: 1, scale: 2, person: 4, dead: 8, wounded: 16, block: 32, wallpaper: 64, damage: 128 }
const TURN = 32767
/** A byte that says how much is left of something. */
const WHOLE = 255

const decoder = new TextDecoder()

/** Reads the records of a message, without the number in front of them. */
export function readLive(message: Uint8Array, take: (record: LiveRecord) => void) {
  const view = new DataView(message.buffer, message.byteOffset, message.byteLength)
  let at = 0
  const byte = () => view.getUint8(at++)
  const uint32 = () => view.getUint32((at += 4) - 4, true)
  const int32 = () => view.getInt32((at += 4) - 4, true)
  const float = () => view.getFloat32((at += 4) - 4, true)
  const int16 = () => view.getInt16((at += 2) - 2, true)
  const uint16 = () => view.getUint16((at += 2) - 2, true)
  /** The game counts them up from 1, so they never get too large for a number. */
  const id = () => uint32() + uint32() * 2 ** 32
  const long = () => view.getBigUint64((at += 8) - 8, true)
  const vector = (): LiveVector => ({ x: float(), y: float(), z: float() })
  const rotation = (): LivePlace['rotation'] => [int16() / TURN, int16() / TURN, int16() / TURN, int16() / TURN]
  const place = (): LivePlace => ({ position: vector(), rotation: rotation() })
  const pose = (): LivePose => ({ state: uint32(), yaw: int16() / 100, pitch: int16() / 100 })
  const text = () => {
    const length = uint32()
    return decoder.decode(message.subarray(at, (at += length)))
  }
  const list = (length: number) => Array.from({ length }, int32)
  const places = () => {
    const out: number[] = []
    for (const from of [0, 32]) for (let bits = uint32(), i = from; bits; bits >>>= 1, i++) if (bits & 1) out.push(i)
    return out
  }
  const paper = (): LiveWallpaper => ({ skin: long().toString(), rotation: float() })
  const block = (bits: number): LiveBlock | null => {
    if (!(bits & (BITS.block | BITS.wallpaper))) return null
    const [parts, color] = bits & BITS.block ? [places(), uint32()] : [[], 0]
    return { parts, color, wallpaper: bits & BITS.wallpaper ? [paper(), paper()] : null }
  }
  const share = () => byte() / WHOLE
  let skin = ''

  while (at < message.length) {
    const type = TYPES[byte()]
    switch (type) {
      case 'start':
        take({ type })
        break
      case 'refused':
        take({ type, why: LIVE_REFUSALS[byte()] ?? 'broken' })
        break
      case 'look':
        take({ type, look: { id: uint32(), path: text(), kind: LIVE_KINDS[byte()] ?? 'other', center: vector(), size: vector() } })
        break
      case 'item':
        take({ type, id: int32(), shortName: text() })
        break
      case 'cellStart':
      case 'cellDone':
      case 'cellGone':
        take({ type, cell: uint32() })
        break
      case 'entity': {
        const [net, cell, look, shown, bits, flags] = [id(), uint32(), uint32(), uint32(), byte(), uint32()]
        take({
          type,
          id: net,
          cell,
          look,
          shown,
          flags,
          place: place(),
          parent: bits & BITS.parent ? { id: id(), place: place() } : null,
          scale: bits & BITS.scale ? float() : 1,
          skin,
          person: bits & BITS.person ? { pose: pose(), name: text(), steamId: steamId(long()), held: int32(), worn: list(byte()) } : null,
          block: block(bits),
          isDead: (bits & BITS.dead) !== 0,
          isWounded: (bits & BITS.wounded) !== 0,
          damage: bits & BITS.damage ? { health: share(), spots: Array.from({ length: byte() }, share) } : null,
        })
        skin = ''
        break
      }
      case 'moved':
        take({ type, id: id(), place: place() })
        break
      case 'walked':
        take({ type, id: id(), position: vector(), pose: pose() })
        break
      case 'gone':
        take({ type, id: id(), end: LIVE_ENDS[byte()] ?? 'left' })
        break
      case 'effect':
        take({ type, look: uint32(), kind: byte(), entity: id(), position: vector(), normal: vector(), scale: float(), number: int32() })
        break
      case 'cost':
        take({ type, average: float(), longest: float(), viewers: byte() })
        break
      case 'acted':
        take({ type, id: id(), act: uint32() })
        break
      case 'skin':
        skin = long().toString()
        break
      case 'voice': {
        const [net, length] = [id(), uint16()]
        if (at + length > message.length) throw new RangeError('The message ended too early')
        take({ type, id: net, data: message.subarray(at, (at += length)) })
        break
      }
      default:
        // Nothing after it can be read, as only the server knows how long it is.
        throw new Error('This server’s Carbon sends something newer than this page knows. Reload the page.')
    }
  }
}

const steamId = (id: bigint) => (id ? id.toString() : '')

/** Writes records the way the server does, for what a recording starts with. */
export class LiveRecordWriter {
  private readonly to = new BinaryWriter()
  private readonly small = new DataView(new ArrayBuffer(2))

  add(record: LiveRecord) {
    const { to } = this
    if (record.type === 'entity' && record.skin) {
      this.byte(TYPES.indexOf('skin'))
      to.uint64(BigInt(record.skin))
    }
    this.byte(TYPES.indexOf(record.type))
    switch (record.type) {
      case 'start':
        break
      case 'refused':
        this.byte(LIVE_REFUSALS.indexOf(record.why))
        break
      case 'look':
        to.uint32(record.look.id)
        to.string(record.look.path)
        this.byte(LIVE_KINDS.indexOf(record.look.kind))
        this.vector(record.look.center)
        this.vector(record.look.size)
        break
      case 'item':
        to.int32(record.id)
        to.string(record.shortName)
        break
      case 'cellStart':
      case 'cellDone':
      case 'cellGone':
        to.uint32(record.cell)
        break
      case 'entity': {
        const { parent, scale, person, block, damage } = record
        const hasParts = !!block && (block.parts.length > 0 || block.color > 0)
        this.id(record.id)
        to.uint32(record.cell)
        to.uint32(record.look)
        to.uint32(record.shown)
        this.byte((parent ? BITS.parent : 0) | (scale !== 1 ? BITS.scale : 0) | (person ? BITS.person : 0) | (record.isDead ? BITS.dead : 0) | (record.isWounded ? BITS.wounded : 0) | (hasParts ? BITS.block : 0) | (block?.wallpaper ? BITS.wallpaper : 0) | (damage ? BITS.damage : 0))
        to.uint32(record.flags)
        this.place(record.place)
        if (parent) {
          this.id(parent.id)
          this.place(parent.place)
        }
        if (scale !== 1) to.float(scale)
        if (person) {
          this.pose(person.pose)
          to.string(person.name)
          to.uint64(BigInt(person.steamId || 0))
          to.int32(person.held)
          this.byte(person.worn.length)
          for (const item of person.worn) to.int32(item)
        }
        if (block && hasParts) {
          for (const from of [0, 32]) to.uint32(block.parts.reduce((bits, i) => (i >= from && i < from + 32 ? bits | (1 << (i - from)) : bits), 0) >>> 0)
          to.uint32(block.color)
        }
        for (const { skin, rotation } of block?.wallpaper ?? []) {
          to.uint64(BigInt(skin))
          to.float(rotation)
        }
        if (damage) {
          this.share(damage.health)
          this.byte(damage.spots.length)
          for (const spot of damage.spots) this.share(spot)
        }
        break
      }
      case 'moved':
        this.id(record.id)
        this.place(record.place)
        break
      case 'walked':
        this.id(record.id)
        this.vector(record.position)
        this.pose(record.pose)
        break
      case 'gone':
        this.id(record.id)
        this.byte(LIVE_ENDS.indexOf(record.end))
        break
      case 'effect':
        to.uint32(record.look)
        this.byte(record.kind)
        this.id(record.entity)
        this.vector(record.position)
        this.vector(record.normal)
        to.float(record.scale)
        to.int32(record.number)
        break
      case 'cost':
        to.float(record.average)
        to.float(record.longest)
        this.byte(record.viewers)
        break
      case 'acted':
        this.id(record.id)
        to.uint32(record.act)
        break
      case 'voice':
        this.id(record.id)
        this.int16(record.data.length)
        to.bytes(record.data)
        break
    }
  }

  finish() {
    return this.to.finish()
  }

  private byte(value: number) {
    this.to.bytes(Uint8Array.of(value))
  }

  private share(value: number) {
    this.byte(Math.round(value * WHOLE))
  }

  private int16(value: number) {
    // Unsigned ones come out the same.
    this.small.setInt16(0, value, true)
    this.to.bytes(new Uint8Array(this.small.buffer))
  }

  private id(value: number) {
    this.to.uint32(value % 2 ** 32)
    this.to.uint32(Math.floor(value / 2 ** 32))
  }

  private vector({ x, y, z }: LiveVector) {
    this.to.float(x)
    this.to.float(y)
    this.to.float(z)
  }

  private place({ position, rotation }: LivePlace) {
    this.vector(position)
    for (const value of rotation) this.int16(Math.round(value * TURN))
  }

  private pose({ state, yaw, pitch }: LivePose) {
    this.to.uint32(state)
    this.int16(Math.round(yaw * 100))
    this.int16(Math.round(pitch * 100))
  }
}
