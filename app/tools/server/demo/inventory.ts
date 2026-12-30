import type { BinaryWriter } from '../protocol'
import { BOX, LOADOUTS, STACKS, type DemoItem } from './content'

interface Thing {
  uid: bigint
  id: number
  shortName: string
  amount: number
  position: number
  condition?: number
  name: string
  text: string
  ammo?: { loaded: number; capacity: number; shortName: string }
  /** Attachments, and what is in a backpack. */
  inside?: Box
}

/** Anything that holds items. */
export interface Box {
  uid: bigint
  flags: number
  capacity: number
  items: Thing[]
}

export interface Pockets {
  main: Box
  belt: Box
  wear: Box
}

/** What someone has open. */
export interface Opened {
  netId: bigint
  shortName: string
  item: string
  title: string
  steamId: bigint
  boxes: Box[]
}

const [PLAYERS, CLOTHING, BELT, SHOWS_SLOTS] = [1, 2, 4, 0x20]
const [DROP, DISCARD] = [10, 11]
/** The clothing slot for backpacks. */
const BACKPACK_SLOT = 7
/** Made up, and never sent back by the page. */
const UNKNOWN_STACK = 1000

let lastUid = 5_000_000n
const box = (capacity: number, flags = 0): Box => ({ uid: ++lastUid, flags, capacity, items: [] })

function thing([shortName, id, amount, condition]: DemoItem, position: number): Thing {
  const made: Thing = { uid: ++lastUid, id, shortName, amount, position, condition, name: '', text: '' }
  if (shortName === 'note') made.text = 'Meet at the dome, bring the diesel'
  if (shortName === 'rifle.ak') {
    made.name = 'Old Faithful'
    made.ammo = { loaded: 21, capacity: 30, shortName: 'ammo.rifle' }
    made.inside = { ...box(4, SHOWS_SLOTS) }
    made.inside.items.push(thing(['weapon.mod.holosight', 442289265, 1, 0.8], 0))
  }
  return made
}

function filled(into: Box, items: readonly DemoItem[]) {
  into.items.push(...items.map(thing))
  return into
}

export const demoBox = () => filled(box(48), BOX)

export function demoPockets(index: number): Pockets {
  const { main, belt, wear, backpack } = LOADOUTS[index % LOADOUTS.length]
  const pockets = { main: filled(box(24, PLAYERS), main), belt: filled(box(6, PLAYERS | BELT), belt), wear: filled(box(8, PLAYERS | CLOTHING), wear) }
  if (backpack) {
    const worn = thing(['largebackpack', -907422733, 1], BACKPACK_SLOT)
    worn.inside = filled(box(28), backpack)
    pockets.wear.items.push(worn)
  }
  return pockets
}

/** In the order the game puts them there, and not marked as anything. */
export function demoCorpse(index: number) {
  const { main, belt, wear } = demoPockets(index)
  return [main, wear, belt].map((x) => ({ ...x, flags: 0 }))
}

const at = ({ items }: Box, position: number) => items.find((x) => x.position === position)
const backpackOf = ({ wear }: Pockets) => at(wear, BACKPACK_SLOT)?.inside
const stackOf = ({ shortName, condition }: Thing) => (condition === undefined ? (STACKS[shortName] ?? UNKNOWN_STACK) : 1)

/** Everything that things can be in, also attachments. */
function* reachable(boxes: Box[]): Generator<Box> {
  for (const x of boxes) {
    yield x
    yield* reachable(x.items.flatMap(({ inside }) => inside ?? []))
  }
}
const allOf = ({ main, belt, wear }: Pockets, opened?: Opened) => [...reachable([main, belt, wear, ...(opened?.boxes ?? [])])]

const CLOTHES = /^(metal\.(facemask|plate)|hoodie|jacket|pants|shoes|burlap\.|sunglasses|hat\.|mask\.|coffeecan|roadsign\.|tactical|hazmat|(large|small)backpack|.*(shirt|gloves|boots|helmet|trousers))/

function fits(item: Thing, into: Box, position: number) {
  if (position >= into.capacity) return false
  if (into.flags & SHOWS_SLOTS) return item.shortName.startsWith('weapon.mod.')
  if (!(into.flags & CLOTHING)) return true
  return CLOTHES.test(item.shortName) && (position < 0 || (position === BACKPACK_SLOT) === item.shortName.endsWith('backpack'))
}

function firstFree(item: Thing, into: Box) {
  if (into.flags & CLOTHING && item.shortName.endsWith('backpack')) return at(into, BACKPACK_SLOT) ? undefined : BACKPACK_SLOT
  return Array.from({ length: into.capacity }, (_, i) => i).find((i) => !at(into, i) && fits(item, into, i))
}

/** Puts as many as fit on another stack, and says how many. */
function stackOn(other: Thing, item: Thing, amount: number) {
  const added = Math.max(0, Math.min(amount, stackOf(other) - other.amount))
  other.amount += added
  item.amount -= added
  return added
}

/** Says whether anything moved. */
export function moveThing(pockets: Pockets, opened: Opened | undefined, uid: bigint, target: number, boxUid: bigint, position: number, wanted: number) {
  const boxes = allOf(pockets, opened)
  const from = boxes.find((x) => x.items.some((item) => item.uid === uid))
  const item = from?.items.find((x) => x.uid === uid)
  if (!from || !item) return false
  const amount = wanted > 0 ? Math.min(wanted, item.amount) : item.amount
  const clear = () => {
    if (item.amount <= 0) from.items.splice(from.items.indexOf(item), 1)
    return true
  }
  if (target === DROP || target === DISCARD) {
    item.amount -= amount
    return clear()
  }
  const into = boxes.find((x) => x.uid === boxUid)
  if (!into || !fits(item, into, position) || (item.inside && [...reachable([item.inside])].includes(into))) return false

  let left = amount
  if (position < 0) {
    for (const other of into.items) if (other !== item && other.id === item.id) left -= stackOn(other, item, left)
    if (!left) return clear()
  }
  const free = position < 0 ? firstFree(item, into) : position
  if (free === undefined) return left < amount
  const other = at(into, free)
  if (other === item) return false
  if (other && other.id === item.id && stackOf(item) > 1) return stackOn(other, item, left) > 0 && clear()
  if (left < item.amount) {
    if (other) return false
    item.amount -= left
    into.items.push({ ...item, uid: ++lastUid, amount: left, position: free })
    return true
  }
  if (other) {
    if (!fits(other, from, item.position)) return false
    into.items.splice(into.items.indexOf(other), 1)
    from.items.push({ ...other, position: item.position })
  }
  from.items.splice(from.items.indexOf(item), 1)
  into.items.push(Object.assign(item, { position: free }))
  return true
}

/** Like the oldest call for it, which only knows slots of what a player carries. */
export function moveSlot(pockets: Pockets, [from, fromPosition, to, position]: number[]) {
  const boxes = [pockets.main, pockets.belt, pockets.wear, backpackOf(pockets)]
  const item = boxes[from] && at(boxes[from], fromPosition)
  if (item) moveThing(pockets, undefined, item.uid, to >= DROP ? to : 0, boxes[to]?.uid ?? 0n, position, 0)
}

export function giveThing({ main, belt }: Pockets, shortName: string, amount: number) {
  const known = LOADOUTS.flatMap((x) => [...x.main, ...x.belt, ...x.wear, ...(x.backpack ?? [])]).concat(BOX)
  const [, id, , condition] = known.find((x) => x[0] === shortName) ?? [shortName, numberFor(shortName), 1]
  const item = thing([shortName, id, amount, condition === undefined ? undefined : 1], 0)
  for (const other of [...main.items, ...belt.items]) if (other.id === id) stackOn(other, item, item.amount)
  while (item.amount > 0) {
    const into = [main, belt].find((x) => firstFree(item, x) !== undefined)
    if (!into) return item.amount < amount
    const part = Math.min(item.amount, stackOf(item))
    into.items.push({ ...thing([shortName, id, part, item.condition], firstFree(item, into)!) })
    item.amount -= part
  }
  return true
}

/** One that is the same every time, for items the demo doesn't have by itself. */
const numberFor = (shortName: string) => [...shortName].reduce((sum, x) => (sum * 31 + x.charCodeAt(0)) | 0, 7)

/** The player gets what was loaded. */
export function unloadThing(pockets: Pockets, opened: Opened | undefined, uid: bigint) {
  const ammo = allOf(pockets, opened)
    .flatMap((x) => x.items)
    .find((x) => x.uid === uid)?.ammo
  if (!ammo?.loaded || !giveThing(pockets, ammo.shortName, ammo.loaded)) return false
  ammo.loaded = 0
  return true
}

function writeList<T>(w: BinaryWriter, items: readonly T[], write: (item: T) => void) {
  w.int32(items.length)
  items.forEach(write)
}

function writeItem(w: BinaryWriter, item: Thing) {
  w.int32(item.id)
  w.string(item.shortName)
  w.int32(item.amount)
  w.int32(item.position)
  w.float(100)
  w.float((item.condition ?? 1) * 100)
  w.float(item.condition ?? 1)
  w.bool(item.condition !== undefined)
}

/** What is in a backpack has its own place in the message. */
const contentsOf = (item: Thing) => (item.shortName.endsWith('backpack') ? undefined : item.inside)

function writeDetails(w: BinaryWriter, item: Thing, photo: bigint) {
  w.uint64(item.uid)
  w.uint64(0n)
  w.string(item.name)
  w.string(item.text)
  w.string('')
  w.bool(!!item.ammo)
  if (item.ammo) {
    w.int32(item.ammo.loaded)
    w.int32(item.ammo.capacity)
    w.string(item.ammo.shortName)
  }
  writeList(w, contentsOf(item)?.items ?? [], (x) => writeItem(w, x))
  w.int32(0)
  w.uint64(item.shortName === 'photo' ? photo : 0n)
}

export function writeBox(w: BinaryWriter, { capacity, items }: Box, photo: bigint) {
  w.int32(capacity)
  writeList(w, items, (x) => writeItem(w, x))
  for (const item of items) writeDetails(w, item, photo)
}

function writeIds(w: BinaryWriter, { uid, items }: Box) {
  w.uint64(uid)
  for (const item of items) {
    const inside = contentsOf(item)
    w.bool(!!inside)
    if (!inside) continue
    w.uint64(inside.uid)
    w.int32(inside.flags)
    w.int32(inside.capacity)
    for (const x of inside.items) w.uint64(x.uid)
  }
}

/** Grew over time: every part is what a newer Carbon added behind the one before. */
export function writeInventory(w: BinaryWriter, pockets: Pockets, opened: Opened | undefined, isAwake: boolean, photo: bigint) {
  const { main, belt, wear } = pockets
  const backpack = backpackOf(pockets)
  const writeItems = ({ items }: Box) => writeList(w, items, (x) => writeItem(w, x))
  const writeAllDetails = ({ items }: Box) => items.forEach((x) => writeDetails(w, x, photo))
  /** The first version only had storage boxes. */
  const storage = opened && opened.steamId === 0n ? opened : undefined

  w.int32(isAwake && at(belt, 0) ? 0 : -1)
  ;[main, belt, wear].forEach(writeItems)
  w.bool(!!storage)
  if (storage) {
    w.string('generic_resizable')
    writeItems(storage.boxes[0])
  }

  w.bool(!!backpack)
  if (backpack) {
    w.int32(backpack.capacity)
    writeItems(backpack)
  }
  ;[main, belt, wear].forEach(writeAllDetails)
  if (storage) {
    writeAllDetails(storage.boxes[0])
    w.uint64(storage.netId)
    w.int32(storage.boxes[0].capacity)
  }
  if (backpack) writeAllDetails(backpack)

  ;[main, belt, wear].forEach((x) => writeIds(w, x))
  if (backpack) writeIds(w, backpack)
  w.bool(!!opened)
  if (!opened) return
  w.uint64(opened.netId)
  for (const text of [opened.shortName, opened.item, opened.title]) w.string(text)
  w.uint64(opened.steamId)
  w.int32(opened.boxes.length)
  for (const x of opened.boxes) {
    w.int32(x.flags)
    writeBox(w, x, photo)
    writeIds(w, x)
  }
}
