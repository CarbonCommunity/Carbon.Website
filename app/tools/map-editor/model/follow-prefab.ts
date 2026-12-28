import { Matrix4 } from 'three'
import type { PrefabStamp } from '../../rust-files/world-rules'
import { fitsLand, guessUnder, laidUnder, layLand, type LandParts, onlyParts, type Standing } from '../terrain/monument-land'
import { type CarriedLogic, giveLogic, namedIn } from './carried-logic'
import type { CustomPrefab } from './custom-prefabs'
import type { MapDocument } from './document'
import type { LogicItem, ObjectOptions } from './logic'
import type { MapObject } from './objects'
import { type PlacedOwn, partsOf, type Shown } from './own-placed'
import { matrixOf, placeOfMatrix } from './transform'

type Part = CustomPrefab['objects'][number]

/** What a prefab is now, and what each part of it was before that. */
export interface NewVersion {
  prefab: CustomPrefab
  origins: (number | null)[]
}

const isSame = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)
/** What a part has set, without the names of lists: those can have others on a map that had one of that name already. */
const settingsOf = ({ key: _, object: __, loot: ___, shop: ____, npc: _____, route: ______, ...x }: Partial<ObjectOptions>) => JSON.stringify(Object.entries(x).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)))

/** The part of a prefab as an object of a map. */
const standing = (part: Part, matrix: Matrix4, isScaled: boolean, shown: Shown) => ({ prefab: part.prefab, category: part.category, isScaled: part.isScaled || isScaled || undefined, ...placeOfMatrix(matrixOf(shown(part)).premultiply(matrix)) })
const isSized = ({ scale }: PlacedOwn['place']) => scale.some((x) => Math.abs(x - 1) > 1e-3)

/**
 * Brings the ones of a prefab that stand on a map in line with what was saved of it. What somebody moved, added or deleted
 * in one of them stays the way they left it. For a step that is done slowly. `land` is what of its land comes along, null for none.
 */
export function* follow(document: MapDocument, placed: PlacedOwn[], { prefab, origins }: NewVersion, shown: Shown, land: LandParts | null) {
  const [before] = placed.map((x) => x.prefab)
  if (!before) return
  const kept = new Set(origins)
  const members: number[] = []
  for (const own of placed) {
    const parts = partsOf(own, shown)
    const size = isSized(own.place)
    const put: MapObject[] = []
    const now = prefab.objects.map((part, i): MapObject | null => {
      const origin = origins[i]
      if (origin === null) {
        const object: MapObject = { key: document.nextKey(), group: own.place.key, ...standing(part, own.matrix, size, shown) }
        put.push(object)
        return object
      }
      const object = parts[origin]
      if (!object || isSame(before.objects[origin], part)) return object ?? null
      const next: MapObject = { ...object, ...standing(part, own.matrix, size, shown) }
      put.push(next)
      return next
    })
    document.change('objects', put, parts.flatMap((x, i) => (x && !kept.has(i) ? [x.key] : [])))
    if (!isSame(before.logic ?? [], prefab.logic ?? [])) followLogic(document, own, parts, now, before, { prefab, origins }, shown)
    members.push(...own.objects.map((x) => x.key), ...put.map((x) => x.key))
    yield
  }
  yield* followLand(document, placed.map((x) => ({ object: x.place, before: before.land })), prefab.land, land, members)
}

/** The wires and settings that are different, and only those. */
function followLogic(document: MapDocument, own: PlacedOwn, was: (MapObject | undefined)[], now: (MapObject | null)[], before: CustomPrefab, { prefab, origins }: NewVersion, shown: Shown) {
  const old = before.logic ?? []
  const wireOf = (from: number | null, output: number, to: number | null, input: number) => `${from}|${output}|${to}|${input}`
  const oldWires = new Set(old.flatMap((x) => (x.kind === 'wire' ? [wireOf(x.from, x.output, x.to, x.input)] : [])))
  const oldOptions = new Map(old.flatMap((x) => (x.kind === 'options' ? [[x.object, x] as const] : [])))
  const wires = new Set<string>()
  const options = new Set<number>()
  // A list that somebody changed is another one, for whatever has it.
  const oldLists = new Map(old.flatMap((x) => (x.kind === 'wire' || x.kind === 'options' ? [] : [[`${x.kind}|${x.name}`, x] as const])))
  const otherLists = new Set((prefab.logic ?? []).flatMap((x) => (x.kind === 'wire' || x.kind === 'options' || isSame(x, oldLists.get(`${x.kind}|${x.name}`)) ? [] : [`${x.kind}|${x.name}`])))
  const wanted: CarriedLogic = (prefab.logic ?? []).filter((x) => {
    if (x.kind === 'wire') {
      const wire = wireOf(origins[x.from], x.output, origins[x.to], x.input)
      wires.add(wire)
      return now[x.from] && now[x.to] && (origins[x.from] === null || origins[x.to] === null || !oldWires.has(wire))
    }
    if (x.kind !== 'options') return false
    const origin = origins[x.object]
    if (origin !== null) options.add(origin)
    const { object: _, ...last } = (origin === null ? undefined : oldOptions.get(origin)) ?? { object: 0 }
    const { object: __, ...next } = x
    return now[x.object] && (!isSame(last, next) || (['loot', 'shop', 'npc', 'route'] as const).some((kind) => x[kind] && otherLists.has(`${kind}|${x[kind]}`)))
  })
  wanted.push(...namedIn(wanted, (prefab.logic ?? []) as LogicItem[]))
  const items = [...document.logic.values()]
  const known = new Map(items.flatMap((x) => (x.kind === 'options' ? [[x.object, x] as const] : [])))
  // Every place counts for moving the bends of wires, also of what isn't there anymore.
  const places = prefab.objects.map((part, i): MapObject => now[i] ?? { key: -1, ...standing(part, own.matrix, false, shown) })
  const added = giveLogic(wanted, prefab.objects.map((x) => ({ ...x, ...shown(x) })), places, document.nextKey, items).flatMap((x): LogicItem[] => {
    if (x.kind !== 'options') return [x]
    const own = known.get(x.object)
    const origin = origins[places.findIndex((y) => y.key === x.object)]
    // Somebody set something else for this one.
    if (own && settingsOf(own) !== settingsOf((origin === null ? undefined : oldOptions.get(origin)) ?? {})) return []
    return [own ? { ...x, key: own.key } : x]
  })
  const index = new Map(was.flatMap((x, i) => (x ? [[x.key, i] as const] : [])))
  const gone = items.filter((x) => {
    if (x.kind === 'wire') {
      const [from, to] = [index.get(x.from), index.get(x.to)]
      if (from === undefined || to === undefined) return false
      const wire = wireOf(from, x.output, to, x.input)
      return oldWires.has(wire) && !wires.has(wire)
    }
    const origin = x.kind === 'options' ? index.get(x.object) : undefined
    return origin !== undefined && oldOptions.has(origin) && !options.has(origin) && settingsOf(x as ObjectOptions) === settingsOf(oldOptions.get(origin)!)
  })
  // One wire a socket: an old one leaves before a new one comes.
  document.change('logic', [], gone.map((x) => x.key))
  document.change('logic', added)
}

/** Lays land that changed again, but only where the one from before still lies. `key` is what it belongs to from now on, if that is another one. */
export function* followLand(document: MapDocument, placed: { object: Standing['object'] & Pick<MapObject, 'scale'>; before?: PrefabStamp }[], after: PrefabStamp | undefined, parts: LandParts | null, members: number[], key?: number) {
  const stands = placed.filter((x) => x.before !== after && fitsLand(x.object))
  const lands = stands.flatMap(({ object, before }): { object: Standing['object']; old: ReturnType<typeof guessUnder> }[] => {
    if (!before) return parts ? [{ object, old: null }] : []
    const old = laidUnder(document, object) ?? guessUnder(document, { object, stamp: before })
    return old ? [{ object, old }] : []
  })
  if (lands.length) yield* layLand(document, after ? lands.map(({ object }) => ({ object: { ...object, key: key ?? object.key }, stamp: onlyParts(after, parts ?? undefined) })) : [], lands.map((x) => x.old), members)
}
