import { Matrix4, Vector3 } from 'three'
import type { Vec3 } from '../format/world-file'
import type { PasteExtras } from './copypaste/file'
import { type Connection, type DeviceSettings, isPicture, type LogicItem, type LootProfile, type NpcProfile, type NpcRoute, type ObjectOptions, type Shop, WIRE_COLORS } from './logic'
import type { MapObject } from './objects'
import { matrixOf } from './transform'

type Place = Pick<MapObject, 'position' | 'rotation' | 'scale'>

/** What objects only have the name of: what is in crates and shops, and how NPCs are and walk. */
export type Named = LootProfile | Shop | NpcProfile | NpcRoute
type CarriedNamed = Omit<LootProfile, 'key'> | Omit<Shop, 'key'> | Omit<NpcProfile, 'key'> | Omit<NpcRoute, 'key'>

/** The wires and settings of objects that get copied. They point at the objects by their place in the list. */
export type CarriedLogic = (Omit<Connection, 'key'> | Omit<ObjectOptions, 'key'> | CarriedNamed)[]

const NAMED = ['loot', 'shop', 'npc', 'route'] as const
type NamedKind = (typeof NAMED)[number]
const isNamed = (x: { kind: string }): x is Named => (NAMED as readonly string[]).includes(x.kind)

/** What there is between these objects. Wires to others stay behind. */
export function takeLogic(items: Iterable<LogicItem>, keys: number[]): CarriedLogic {
  const index = new Map(keys.map((key, i) => [key, i]))
  const taken: CarriedLogic = []
  for (const item of items) {
    if (item.kind === 'wire') {
      const from = index.get(item.from)
      const to = index.get(item.to)
      if (from !== undefined && to !== undefined) {
        const { key: _, ...rest } = item
        taken.push({ ...rest, from, to })
      }
    } else if (item.kind === 'options') {
      const object = index.get(item.object)
      if (object !== undefined) {
        const { key: _, ...rest } = item
        taken.push({ ...rest, object })
      }
    }
  }
  return taken
}

/** The lists, settings and routes that logic has the names of, to take along to another map. */
export function namedIn(logic: CarriedLogic, items: Iterable<LogicItem>): CarriedLogic {
  const all = [...items].filter(isNamed)
  const wanted = new Set<string>()
  const want = (kind: NamedKind, name?: string) => name && wanted.add(`${kind}|${name}`)
  for (const x of logic) if (x.kind === 'options') for (const kind of NAMED) want(kind, x[kind])
  for (const x of all) if (x.kind === 'npc' && wanted.has(`npc|${x.name}`)) want('loot', x.loot)
  return all.flatMap(({ key: _, ...x }) => (wanted.delete(`${x.kind}|${x.name}`) ? [x] : []))
}

/** Two that only differ in their keys and names do the same. */
const sameAs = (item: object) => JSON.stringify(Object.entries(item).filter(([name, x]) => name !== 'key' && name !== 'name' && x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)))

/** Puts lists and the like in a map that may have them already, or others with the same names. The answer has what each is called now. */
function settle(logic: CarriedLogic, known: Iterable<LogicItem>, nextKey: () => number, move: Matrix4) {
  const own = logic.filter(isNamed as (x: CarriedLogic[number]) => x is CarriedNamed)
  const added: Named[] = []
  const names = new Map<string, string>()
  if (!own.length) return { added, names }
  const there = new Map(NAMED.map((x) => [x, new Map<string, string>()]))
  for (const x of known) if (isNamed(x)) there.get(x.kind)!.set(x.name, sameAs(x))
  // NPCs have the names of loot, so that has to have its own by then.
  for (const kind of ['loot', 'shop', 'route', 'npc'] as const) {
    const taken = there.get(kind)!
    for (const x of own) {
      if (x.kind !== kind) continue
      const item = { ...x, key: nextKey() } as Named
      if (item.kind === 'route') item.nodes = moved(item.nodes, move)
      if (item.kind === 'npc' && item.loot) item.loot = names.get(`loot|${item.loot}`) ?? item.loot
      const same = sameAs(item)
      let name = x.name
      for (let i = 2; taken.has(name) && taken.get(name) !== same; i++) name = `${x.name} ${i}`
      names.set(`${kind}|${x.name}`, name)
      if (taken.has(name)) continue
      taken.set(name, same)
      added.push({ ...item, name })
    }
  }
  return { added, names }
}

/** The same for the copies, with the bends of wires and the routes moved the way the objects were. `known` is what the map has already. */
export function giveLogic(logic: CarriedLogic, before: Place[], after: MapObject[], nextKey: () => number, known: Iterable<LogicItem>): LogicItem[] {
  if (!logic.length || !after.length) return []
  const move = matrixOf(after[0]).multiply(matrixOf(before[0]).invert())
  const { added, names } = settle(logic, known, nextKey, move)
  const items = logic.flatMap((item): LogicItem[] => {
    if (item.kind === 'wire') return [{ ...item, key: nextKey(), from: after[item.from].key, to: after[item.to].key, points: moved(item.points, move) }]
    if (item.kind !== 'options') return []
    const options: ObjectOptions = { ...item, key: nextKey(), object: after[item.object].key }
    for (const kind of names.size ? NAMED : []) if (options[kind]) options[kind] = names.get(`${kind}|${options[kind]}`) ?? options[kind]
    return [options]
  })
  return [...added, ...items]
}

/** Lists and the like on their own, for a map. The answer has what was added. */
export const addNamed = (logic: CarriedLogic, known: Iterable<LogicItem>, nextKey: () => number): Named[] => settle(logic, known, nextKey, new Matrix4()).added

const moved = (points: Vec3[], by: Matrix4) => points.map((x) => new Vector3(...x).applyMatrix4(by).toArray())

const isPaste = (x: any): x is PasteExtras => typeof x?.of === 'string' && !!x.data && typeof x.data === 'object' && !Array.isArray(x.data)

/** From a file somebody made: only what makes sense for this many objects. */
export function readLogic(value: unknown, count: number): CarriedLogic {
  if (!Array.isArray(value)) return []
  const isObject = (x: unknown) => Number.isInteger(x) && (x as number) >= 0 && (x as number) < count
  const isSocket = (x: unknown) => Number.isInteger(x) && (x as number) >= 0
  const isPoint = (x: unknown) => Array.isArray(x) && x.length === 3 && x.every((v) => Number.isFinite(v))
  const flag = (x: unknown) => (typeof x === 'boolean' ? x : undefined)
  const amount = (x: unknown) => (typeof x === 'number' && x >= 0 ? x : undefined)
  const text = (x: unknown) => (typeof x === 'string' ? x : undefined)
  const device = (x: unknown) => (x && typeof x === 'object' && !Array.isArray(x) ? (Object.fromEntries(Object.entries(x).filter(([, v]) => ['string', 'number', 'boolean'].includes(typeof v))) as DeviceSettings) : undefined)
  const pictures = (x: unknown) => (Array.isArray(x) && x.some(isPicture) ? x.map((v) => (isPicture(v) ? v : null)) : undefined)
  const number = (x: unknown, or: number, least = 0) => (typeof x === 'number' && x >= least ? x : or)
  const list = <X>(x: unknown, read: (y: any) => X | null) => (Array.isArray(x) ? x.map((y) => (y && typeof y === 'object' ? read(y) : null)).filter((y) => y !== null) : [])
  const logic: CarriedLogic = []
  for (const x of value) {
    if (x?.kind === 'wire' && isObject(x.from) && isObject(x.to) && isSocket(x.output) && isSocket(x.input)) {
      logic.push({ kind: 'wire', from: x.from, output: x.output, to: x.to, input: x.input, color: WIRE_COLORS.includes(x.color) ? x.color : 'Gray', points: Array.isArray(x.points) ? x.points.filter(isPoint) : [] })
    } else if (x?.kind === 'options' && isObject(x.object)) {
      logic.push({ kind: 'options', object: x.object, isInvincible: flag(x.isInvincible), isLocked: flag(x.isLocked), isOn: flag(x.isOn), isPowered: flag(x.isPowered), code: text(x.code), skin: text(x.skin), pictures: pictures(x.pictures), respawnMinutes: amount(x.respawnMinutes), loot: text(x.loot), shop: text(x.shop), device: device(x.device), health: amount(x.health) || undefined, npc: text(x.npc), route: text(x.route), paste: isPaste(x.paste) ? x.paste : undefined })
    } else if (isNamed(x ?? { kind: '' }) && typeof x.name === 'string' && x.name) {
      const { name } = x
      if (x.kind === 'loot') {
        const items = list(x.items, (y) => (Number.isInteger(y.item) ? { item: y.item as number, min: number(y.min, 1), max: number(y.max, 1), weight: number(y.weight, 10), blueprint: y.blueprint === true } : null))
        logic.push({ kind: 'loot', name, min: number(x.min, 1), max: number(x.max, 1), refreshMinutes: number(x.refreshMinutes, 0), stays: x.stays === true, items })
      } else if (x.kind === 'shop') {
        const orders = list(x.orders, (y) => (Number.isInteger(y.item) && Number.isInteger(y.currency) ? { item: y.item as number, amount: number(y.amount, 1, 1), blueprint: y.blueprint === true, skin: text(y.skin), currency: y.currency as number, currencySkin: text(y.currencySkin), price: number(y.price, 1, 1), stock: number(y.stock, 10), refillMinutes: number(y.refillMinutes, 10) } : null))
        logic.push({ kind: 'shop', name, fixedPrices: x.fixedPrices === true, orders })
      } else if (x.kind === 'route') {
        logic.push({ kind: 'route', name, isLoop: x.isLoop === true, nodes: Array.isArray(x.nodes) ? x.nodes.filter(isPoint) : [] })
      } else {
        const outfit = list(x.outfit, (y) => (Number.isInteger(y.item) ? { item: y.item as number, skin: text(y.skin) } : null))
        logic.push({ kind: 'npc', name, health: amount(x.health), outfit, weapon: number(x.weapon, 0, -Infinity), weaponSkin: text(x.weaponSkin), damage: number(x.damage, 1), spread: number(x.spread, 1), sees: amount(x.sees), hears: amount(x.hears), loses: amount(x.loses), roams: amount(x.roams), loot: text(x.loot) })
      }
    }
  }
  return logic
}
