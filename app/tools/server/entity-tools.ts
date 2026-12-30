import { list, strings } from './calls'
import type { Reader, ServerConnection, Writer } from './types'

/*
 * What the tools of the live map ask a server for: to spawn entities, move them, copy them, take them away and change what they are.
 * Carbon has the other side in Entities/ and WebControlPanel.Rpc.EntityTools.cs of its web panel. All of it needs entities_edit.
 */

/** In the game's space: Y is up and Z is north. The rotation is x, y, z, w. */
export interface WorldPlace {
  position: [x: number, y: number, z: number]
  rotation: [x: number, y: number, z: number, w: number]
  scale: number
}

/** What is new about where something is. The rest stays the way it is on the server by then. */
export const MOVED = { position: 1, rotation: 2, scale: 4 } as const

export interface EntityMove {
  id: number
  /** Of MOVED, added up. */
  parts: number
  place: WorldPlace
}

export interface EntityFlag {
  /** The way the game's code calls it. */
  name: string
  value: number
}

/** The server takes this many at once. */
export const MOST_ENTITIES = 500
/** Copying and bringing back a lot takes the server a while. */
const PATIENCE = 30_000

const id = (r: Reader) => Number(r.uint64())
const writeId = (w: Writer, value: number) => w.uint64(BigInt(value))
function writePlace(w: Writer, { position, rotation, scale }: WorldPlace) {
  for (const value of [...position, ...rotation, scale]) w.float(value)
}

/** What the server says is wrong, in the words of this page. */
const SAYS: [RegExp, string][] = [
  [/^That's too far outside of the map/, 'That’s too far outside of the map.'],
  [/^This entity is gone/, 'This entity is gone.'],
  [/^This server doesn't have that entity/, 'This server doesn’t have that entity.'],
  [/^The game doesn't let anyone spawn that/, 'The game doesn’t let anyone spawn that.'],
  [/^The game removed it right away/, 'The game removed it right away.'],
  [/^The game failed to spawn it/, 'The game failed to spawn it. The server console says why.'],
  [/^A code has 4 digits/, 'A code has 4 digits.'],
  [/^That isn't a number/, 'That isn’t a number.'],
  [/^That isn't a whole number/, 'That isn’t a whole number.'],
  [/^That number is too large/, 'That number is too large.'],
  [/^This block can't be made of that/, 'This block can’t be made of that.'],
  [/^There is no such skin for this block/, 'There is no such skin for this block.'],
  [/^There are items in the slots that would go away/, 'There are items in the slots that would go away.'],
  [/^It can have 1 to 1000 slots/, 'It can have 1 to 1000 slots.'],
  [/^This server doesn't have that flag/, 'This server doesn’t have that flag.'],
  [/^This entity doesn't have that/, 'This entity doesn’t have that.'],
  [/^That isn't one of the choices/, 'That isn’t one of the choices.'],
  [/^That isn't three numbers/, 'That isn’t three numbers.'],
]

/** Throws what the server says is wrong, if anything is. */
function check(problem: string) {
  if (problem) throw new Error(SAYS.find(([said]) => said.test(problem))?.[1] ?? problem)
}

/** All flags the game has. Servers without the tools don't answer. */
export const entityFlags = (server: ServerConnection) => server.call('EntityTools', (r) => list(r, (x): EntityFlag => ({ name: x.string(), value: x.int32() })), undefined, 6000)

/** The paths of everything the server can spawn, in small letters. */
export const spawnablePrefabs = (server: ServerConnection) => server.call('EntityPrefabs', strings)

/** Gives its number. */
export async function spawnEntity(server: ServerConnection, path: string, place: WorldPlace) {
  const [problem, spawned] = await server.call('EntitySpawn', (r) => [r.string(), id(r)] as const, (w) => {
    w.string(path)
    writePlace(w, place)
  })
  check(problem)
  return spawned
}

const writeMoves = (moves: EntityMove[], isFinal: boolean) => (w: Writer) => {
  w.bool(isFinal)
  w.int32(moves.length)
  for (const move of moves) {
    writeId(w, move.id)
    w.uint8(move.parts)
    writePlace(w, move.place)
  }
}

/** While they are dragged. Nothing comes back. */
export const dragEntities = (server: ServerConnection, moves: EntityMove[]) => server.send('EntitiesMove', writeMoves(moves, false))

/** Where they stay. */
export const moveEntities = async (server: ServerConnection, moves: EntityMove[]) => check(await server.call('EntitiesMove', (r) => r.string(), writeMoves(moves, true)))

/** Another one of each, with all that is in and on it. Gives their numbers in the same order, 0 for what can't be copied. */
export const copyEntities = (server: ServerConnection, copies: { id: number; place: WorldPlace }[]) =>
  server.call('EntitiesCopy', (r) => list(r, id), (w) => {
    w.int32(copies.length)
    for (const copy of copies) {
      writeId(w, copy.id)
      writePlace(w, copy.place)
    }
  }, PATIENCE)

/** Gives a number for each that brings it back. It's 0 for those that can't, and -1 for players, who stay. */
export const removeEntities = (server: ServerConnection, ids: number[]) =>
  server.call('EntitiesRemove', (r) => list(r, (x) => x.int32()), (w) => {
    w.int32(ids.length)
    for (const x of ids) writeId(w, x)
  }, PATIENCE)

/** Brings them back by those numbers. Gives what they are called now, and 0 for those that didn't come. */
export const restoreEntities = (server: ServerConnection, numbers: number[]) =>
  server.call('EntitiesRestore', (r) => list(r, id), (w) => {
    w.int32(numbers.length)
    for (const x of numbers) w.int32(x)
  }, PATIENCE)

/** In the order of the server's numbers. */
const VALUE_PARTS = ['usual', 'field', 'state'] as const
const VALUE_KINDS = ['toggle', 'whole', 'number', 'text', 'choice', 'vector', 'id'] as const

/** Something about an entity that can be changed, always as text: 1 or 0 for what is on or off, and three numbers with spaces between them. */
export interface EntityValue {
  key: string
  /** The class of the game that has the field. Empty for what is usual. */
  owner: string
  /** What people look for first, what the prefab sets, and what the game keeps about it while it runs. */
  part: (typeof VALUE_PARTS)[number]
  kind: (typeof VALUE_KINDS)[number]
  value: string
  choices: string[]
}

export interface EntityValues {
  path: string
  /** Its class in the game's code. */
  type: string
  flags: number
  place: WorldPlace
  /** What it is on, or 0. */
  parent: number
  values: EntityValue[]
}

/** Null when it's gone. The fields of its class are hundreds, so they only come when asked for. */
export const entityValues = (server: ServerConnection, entity: number, withFields: boolean) =>
  server.call('EntityValues', (r): EntityValues | null => {
    if (!r.bool()) return null
    const [path, type, flags] = [r.string(), r.string(), r.int32()]
    const floats = Array.from({ length: 8 }, () => r.float())
    const place = { position: floats.slice(0, 3), rotation: floats.slice(3, 7), scale: floats[7] } as WorldPlace
    const parent = id(r)
    const values = list(r, (x): EntityValue => ({ key: x.string(), owner: x.string(), part: VALUE_PARTS[x.int32()] ?? 'state', kind: VALUE_KINDS[x.int32()] ?? 'text', value: x.string(), choices: strings(x) }))
    return { path, type, flags, place, parent, values }
  }, (w) => {
    writeId(w, entity)
    w.bool(withFields)
  })

export const setEntityValue = async (server: ServerConnection, entity: number, key: string, value: string) =>
  check(await server.call('EntitySetValue', (r) => r.string(), (w) => {
    writeId(w, entity)
    w.string(key)
    w.string(value)
  }))

export const setEntityFlag = async (server: ServerConnection, entity: number, flag: number, isOn: boolean) =>
  check(await server.call('EntitySetFlag', (r) => r.string(), (w) => {
    writeId(w, entity)
    w.int32(flag)
    w.bool(isOn)
  }))
