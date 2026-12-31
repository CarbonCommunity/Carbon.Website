import type { Vec3 } from '../../format/world-file'
import { ProtoReader } from '../../format/protobuf'
import { CODE_LOCK, type PastedEntity, type PastedWire, type PastedWires, xyzOf } from './file'
import type { Known } from './read'

/** One thing in a file of the game's own `copybuilding`, as the server saves it. */
interface SavedEntity {
  id: number
  prefab: number
  position: Vec3
  rotation: Vec3
  flags: number
  skin: number
  /** What it hangs on, by its id. */
  parent: number
  /** What sits in its places for locks and such: the ids, by the number of the place. */
  slots: Map<number, number>
  block?: { grade: number; color: number; papers: { id: number; health: number; rotation: number }[] }
  code?: string
  wires?: { inputs: PastedWire[]; outputs: PastedWire[]; whole: [number, number, number]; length: number }
  identifier?: string
  view?: { pitch: number; yaw: number }
  hasItems: boolean
  hasPicture: boolean
  /** Players, corpses, and what somebody holds: a map has no place for these, nor for what hangs on them. */
  isLeftOut: boolean
}

export interface RustPaste {
  entities: PastedEntity[]
  /** How many of them have something in them. */
  filled: number
  /** How many signs had a picture. The file doesn't have the pictures. */
  pictures: number
  /** How many are of a prefab the game doesn't have any more. */
  gone: number
}

/** The names of the flags, by their bits. */
const FLAGS = ['Placeholder', 'On', 'OnFire', 'Open', 'Locked', 'Debugging', 'Disabled', 'Reserved1', 'Reserved2', 'Reserved3', 'Reserved4', 'Reserved5', 'Broken', 'Busy', 'Reserved6', 'Reserved7', 'Reserved8', 'Reserved9', 'Reserved10', 'Reserved11', 'InUse', 'Reserved12', 'Reserved13', 'Unused23', 'Protected', 'Transferring', 'Reserved14', 'Reserved15', 'Reserved16', 'Reserved17', 'Reserved18', 'Reserved19']
/** The places of a thing for others, by the number they have in its message. */
const SLOTS: Record<number, number | undefined> = { 1: 0, 2: 1, 3: 2, 4: 5, 5: 6, 6: 7 }
/** The bone that locks hang on. */
const LOCK_BONE = 'lock'

const flagsOf = (bits: number) => Object.fromEntries(FLAGS.flatMap((name, i) => ((bits >>> i) & 1 ? [[name, true]] : [])))

/** The message at this place, field by field. What nobody asks for is skipped. */
function read(file: ProtoReader, take: (field: number, type: number) => boolean) {
  file.message((tag) => {
    if (!take(tag >>> 3, tag & 7)) file.skip(tag)
  })
}

/** Up to four numbers. */
function numbers(file: ProtoReader) {
  const all: [number, number, number, number] = [0, 0, 0, 0]
  read(file, (field, type) => {
    if (field > 4 || type !== 5) return false
    all[field - 1] = file.float()
    return true
  })
  return all
}

const placeIn = (file: ProtoReader) => numbers(file).slice(0, 3) as Vec3

function readWire(file: ProtoReader): PastedWire {
  const wire: PastedWire = { connectedID: 0, connectedToSlot: 0, niceName: '', wireColour: 0, type: 0, linePoints: [], slackLevels: [] }
  read(file, (field) => {
    if (field === 1) wire.niceName = file.string()
    else if (field === 2) wire.type = file.varint()
    else if (field === 3) wire.connectedID = file.varint()
    else if (field === 4) wire.connectedToSlot = file.varint()
    else if (field === 7) wire.wireColour = file.varint()
    else if (field === 6) {
      read(file, (part) => {
        if (part !== 1) return false
        const [x, y, z, slack] = numbers(file)
        wire.linePoints!.push({ x, y, z })
        wire.slackLevels!.push(slack)
        return true
      })
    } else return false
    return true
  })
  return wire
}

function readWires(file: ProtoReader): SavedEntity['wires'] {
  const wires: NonNullable<SavedEntity['wires']> = { inputs: [], outputs: [], whole: [0, 0, 0], length: 0 }
  read(file, (field) => {
    if (field === 1) wires.inputs.push(readWire(file))
    else if (field === 2) wires.outputs.push(readWire(file))
    else if (field === 6 || field === 7) wires.whole[field - 6] = file.int32()
    else if (field === 10) wires.whole[2] = file.int32()
    else if (field === 9) wires.length = file.float()
    else return false
    return true
  })
  return wires
}

function readBlock(file: ProtoReader): NonNullable<SavedEntity['block']> {
  const block = { grade: 0, color: 0, papers: [{ id: 0, health: 0, rotation: 0 }, { id: 0, health: 0, rotation: 0 }] }
  const [front, back] = block.papers
  read(file, (field) => {
    if (field === 2) block.grade = file.varint()
    else if (field === 4) front.id = file.varint()
    else if (field === 5) front.health = file.float()
    else if (field === 6) back.id = file.varint()
    else if (field === 7) back.health = file.float()
    else if (field === 8) front.rotation = file.float()
    else if (field === 9) back.rotation = file.float()
    else return false
    return true
  })
  return block
}

/** Whether one of the numbers under these fields isn't zero. */
function hasNumber(file: ProtoReader, fields: number[]) {
  let has = false
  read(file, (field, type) => {
    if (!fields.includes(field) || type !== 0) return false
    has = file.varint() !== 0 || has
    return true
  })
  return has
}

function readEntity(file: ProtoReader): SavedEntity | null {
  const entity: SavedEntity = { id: 0, prefab: 0, position: [0, 0, 0], rotation: [0, 0, 0], flags: 0, skin: 0, parent: 0, slots: new Map(), hasItems: false, hasPicture: false, isLeftOut: false }
  let color = 0
  let isPlaced = false
  const parts: Record<number, () => void> = {
    1: () => read(file, (field) => {
      if (field === 1) entity.id = file.varint()
      else if (field === 3) entity.prefab = file.varint()
      else return false
      return true
    }),
    2: () => {
      isPlaced = true
      read(file, (field) => {
        if (field === 1) entity.position = placeIn(file)
        else if (field === 2) entity.rotation = placeIn(file)
        else if (field === 3) entity.flags = file.int32()
        else if (field === 5) entity.skin = file.varint()
        else return false
        return true
      })
    },
    6: () => (entity.block = readBlock(file)),
    10: () => read(file, (field) => field === 1 && ((entity.parent = file.varint()), true)),
    // The code itself is in a part of its own.
    12: () => read(file, (field) => {
      if (field !== 1) return false
      read(file, (part) => part === 1 && ((entity.code = file.string()), true))
      return true
    }),
    13: () => read(file, (field) => {
      const slot = SLOTS[field]
      if (slot === undefined) return false
      entity.slots.set(slot, file.varint())
      return true
    }),
    15: () => read(file, (field) => {
      if (field !== 1) return false
      read(file, (part) => {
        if (part === 100) entity.hasItems = true
        return false
      })
      return true
    }),
    23: () => (entity.hasPicture = hasNumber(file, [4, 5])),
    45: () => (entity.wires = readWires(file)),
    57: () => read(file, (field) => {
      if (field === 1) {
        const [pitch, yaw] = numbers(file)
        entity.view = { pitch, yaw }
      } else if (field === 3) entity.identifier = file.string()
      else return false
      return true
    }),
    120: () => read(file, (field) => field === 1 && ((color = file.varint()), true)),
  }
  read(file, (field, type) => {
    // Players, corpses, what is held, bags of the dead, and what is on a gun.
    if ([3, 8, 16, 22, 181].includes(field)) entity.isLeftOut = true
    if (type !== 2 || !parts[field]) return false
    parts[field]()
    return true
  })
  if (entity.block) entity.block.color = color
  return entity.prefab && isPlaced ? entity : null
}

/** Null when it is any other kind of file. */
function readSaved(bytes: Uint8Array): SavedEntity[] | null {
  const file = new ProtoReader(bytes)
  const all: SavedEntity[] = []
  try {
    while (file.hasMore) {
      const tag = file.varint()
      if (tag !== 10) {
        file.skip(tag)
        continue
      }
      const entity = readEntity(file)
      if (!entity) return null
      all.push(entity)
    }
  } catch {
    return null
  }
  return all.length ? all : null
}

/** What the numbers of a device mean goes by its script. */
async function wiresOf({ id, wires }: SavedEntity, path: string, factsOf: Known['factsOf']): Promise<PastedWires> {
  const { inputs, outputs, whole, length } = wires!
  const scripts = (await factsOf(path))?.scripts ?? []
  return {
    oldID: id,
    inputs,
    outputs,
    ...(scripts.some((x) => x === 'TimerSwitch' || x === 'CustomTimerSwitch') && { timerLength: length }),
    ...(scripts.includes('ElectricalBranch') && { branchAmount: whole[0] }),
    ...(scripts.includes('PowerCounter') && { targetNumber: whole[2] }),
    ...(scripts.some((x) => x === 'RFBroadcaster' || x === 'RFReceiver') && { frequency: whole[0] }),
  }
}

/** Reads a file that Rust's own `copybuilding`, `copybox` or `copyradius` wrote, as what CopyPaste would have written. Null for any other file. */
export async function readRustPaste(bytes: Uint8Array, { pathOf, factsOf }: Pick<Known, 'pathOf' | 'factsOf'>): Promise<RustPaste | null> {
  const saved = readSaved(bytes)
  if (!saved) return null
  const byId = new Map(saved.map((x) => [x.id, x]))
  const isLeftOut = (x: SavedEntity): boolean => {
    // A damaged file could go around in a circle.
    for (let at: SavedEntity | undefined = x, i = 0; at && i < 20; at = byId.get(at.parent), i++) if (at.isLeftOut || (at.parent && !byId.has(at.parent))) return true
    return false
  }
  const paste: RustPaste = { entities: [], filled: 0, pictures: 0, gone: 0 }
  const made = new Map<number, PastedEntity>()
  for (const x of byId.values()) {
    if (isLeftOut(x)) continue
    const path = pathOf(x.prefab)
    if (!path) {
      paste.gone++
      continue
    }
    if (x.hasItems) paste.filled++
    if (x.hasPicture) paste.pictures++
    // CopyPaste has radians for what stands by itself, and degrees for what hangs on something.
    const rotation = x.parent ? x.rotation : (x.rotation.map((y) => (y * Math.PI) / 180) as Vec3)
    const entity: PastedEntity = { prefabname: path, skinid: x.skin, flags: flagsOf(x.flags), pos: xyzOf(x.position), rot: xyzOf(rotation), oldID: x.id }
    if (x.block) {
      const [front, back] = x.block.papers
      Object.assign(entity, { grade: x.block.grade, customColour: x.block.color })
      if (front.id) Object.assign(entity, { wallpaperID: front.id, wallpaperHealth: front.health, wallpaperRotation: front.rotation })
      if (back.id) Object.assign(entity, { wallpaperID2: back.id, wallpaperHealth2: back.health, wallpaperRotation2: back.rotation })
    }
    if (x.code) entity.code = x.code
    if (x.wires) entity.IOEntity = await wiresOf(x, path, factsOf)
    if (x.identifier) entity.cctv = { yaw: x.view?.yaw ?? 0, pitch: x.view?.pitch ?? 0, rcIdentifier: x.identifier }
    made.set(x.id, entity)
  }
  for (const [id, entity] of made) {
    const { parent } = byId.get(id)!
    if (!parent) {
      paste.entities.push(entity)
      continue
    }
    const on = made.get(parent)
    if (!on) continue
    const slot = [...byId.get(parent)!.slots].find(([, x]) => x === id)?.[0]
    if (slot !== undefined) entity.slot = slot
    if (entity.prefabname === CODE_LOCK) entity.parentbone = LOCK_BONE
    ;(on.children ??= []).push(entity)
  }
  return paste
}
