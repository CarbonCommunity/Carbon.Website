import { Matrix4, Vector3 } from 'three'
import type { CustomPrefab } from './custom-prefabs'
import type { MapObject } from './objects'
import { matrixOf, placeOfMatrix } from './transform'

/** One of somebody's own prefabs, found again among the objects of the map. */
export interface PlacedOwn {
  prefab: CustomPrefab
  /** All of its group. */
  objects: MapObject[]
  /** Where its base is, and how it is turned and sized. The key is that of the group. */
  place: ReturnType<typeof placeOfMatrix> & { key: number }
  matrix: Matrix4
  /** How much of it is the way it was saved, from 0 to 1. */
  share: number
}

/** So much of the group and of the prefab have to be the same. The rest can have been moved, added or deleted since. */
const LEAST = 0.6
/** Metres something may be off, as files don't have places as exactly as they are here. */
const NEAR = 0.1
/** The same for how it is turned and sized: this much of its own size. */
const TURNED = 0.02
/** So many places are tried for each prefab, and so many objects looked at before all of them are. */
const MOST_TRIES = 64
const SAMPLE = 16

export type Shown = (object: Pick<MapObject, 'prefab' | 'scale' | 'isScaled'> & { position: MapObject['position']; rotation: MapObject['rotation'] }) => Parameters<typeof matrixOf>[0]

function byPrefab(objects: { prefab: number }[]) {
  const out = new Map<number, number[]>()
  objects.forEach(({ prefab }, i) => {
    const list = out.get(prefab)
    if (list) list.push(i)
    else out.set(prefab, [i])
  })
  return out
}

/** Where a prefab stands if these objects are it. Null when they aren't. */
function placeIn(objects: MapObject[], known: Map<number, number[]>, { objects: parts }: CustomPrefab, shown: Shown): { matrix: Matrix4; share: number } | null {
  const least = Math.max(parts.length, objects.length) * LEAST
  if (objects.length < least || parts.length < least) return null
  const own = byPrefab(parts)
  let most = 0
  for (const [prefab, list] of own) most += Math.min(list.length, known.get(prefab)?.length ?? 0)
  if (most < least) return null

  const at = new Vector3()
  /** How many of the parts are where they would be. Most groups still have the order they were placed in, so the next one is looked at first. */
  const count = (matrix: Matrix4, step = 1) => {
    let found = 0
    let last = -1
    for (let i = 0; i < parts.length; i += step) {
      const { prefab, position } = parts[i]
      at.fromArray(position).applyMatrix4(matrix)
      const isHere = (k: number) => {
        const object = objects[k]
        return object?.prefab === prefab && Math.abs(object.position[0] - at.x) < NEAR && Math.abs(object.position[1] - at.y) < NEAR && Math.abs(object.position[2] - at.z) < NEAR
      }
      const here = isHere(last + step) ? last + step : (known.get(prefab)?.find(isHere) ?? -1)
      if (here < 0) continue
      found++
      last = here
    }
    return found
  }

  // Of what there are only a few of, there are only a few that can be the same one.
  const rare = [...own].flatMap(([prefab, list]) => (known.has(prefab) ? [{ list, others: known.get(prefab)! }] : [])).sort((a, b) => a.list.length * a.others.length - b.list.length * b.others.length)
  const pairs: [number, number][] = parts[0].prefab === objects[0].prefab ? [[0, 0]] : []
  for (const { list, others } of rare) {
    if (pairs.length >= MOST_TRIES) break
    for (const a of list) for (const b of others) if (pairs.length < MOST_TRIES) pairs.push([a, b])
  }
  const step = Math.max(1, Math.floor(parts.length / SAMPLE))
  let best: { matrix: Matrix4; share: number } | null = null
  for (const [a, b] of pairs) {
    const matrix = matrixOf(shown(objects[b])).multiply(matrixOf(shown(parts[a])).invert())
    if (step > 1 && count(matrix, step) < Math.ceil(parts.length / step) * LEAST * 0.5) continue
    const found = count(matrix)
    const share = found / Math.max(parts.length, objects.length)
    if (found < least || share <= (best?.share ?? 0)) continue
    best = { matrix, share }
    if (share === 1) break
  }
  return best
}

/** The object of the map for each part of the prefab. Undefined for what was moved or deleted there since. */
export function partsOf({ prefab: { objects: parts }, objects, matrix }: PlacedOwn, shown: Shown) {
  const known = byPrefab(objects)
  const taken = new Set<number>()
  const [wanted, is] = [new Matrix4(), new Matrix4()]
  return parts.map((part) => {
    wanted.multiplyMatrices(matrix, matrixOf(shown(part)))
    const at = known.get(part.prefab)?.find((i) => {
      if (taken.has(i)) return false
      const now = matrixOf(shown(objects[i]), is).elements
      return wanted.elements.every((x, k) => Math.abs(x - now[k]) < (k < 12 ? TURNED : NEAR))
    })
    if (at === undefined) return undefined
    taken.add(at)
    return objects[at]
  })
}

/** What is grouped, by the group. */
export function groupsIn(objects: Iterable<MapObject>) {
  const groups = new Map<number, MapObject[]>()
  for (const object of objects) {
    if (object.group === undefined) continue
    const group = groups.get(object.group)
    if (group) group.push(object)
    else groups.set(object.group, [object])
  }
  return groups
}

type Better = (list: PlacedOwn[]) => PlacedOwn

/**
 * Which of somebody's own prefabs a group is. The map only knows groups, so this also works for a map that was opened
 * again, for copies, and for what somebody else placed. `better` decides between prefabs that are the same but for their land.
 */
export function ownOf(key: number, objects: MapObject[], prefabs: CustomPrefab[], shown: Shown, better: Better): PlacedOwn | null {
  const known = byPrefab(objects)
  const found = prefabs.flatMap((prefab): PlacedOwn[] => {
    const place = prefab.objects.length ? placeIn(objects, known, prefab, shown) : null
    return place ? [{ prefab, objects, place: { ...placeOfMatrix(place.matrix), key }, ...place }] : []
  })
  if (!found.length) return null
  const most = Math.max(...found.map((x) => x.share))
  const same = found.filter((x) => x.share === most)
  return same.length > 1 ? better(same) : same[0]
}

/** Finds all of them on a map. Groups that are still the same aren't looked at again, as this goes on while the map is edited. */
export class OwnFinder {
  private prefabs: CustomPrefab[] = []
  private known = new Map<number, { objects: MapObject[]; own: PlacedOwn | null }>()

  constructor(private readonly shown: Shown, private readonly better: Better) {}

  find(groups: Map<number, MapObject[]>, prefabs: CustomPrefab[]) {
    const before = prefabs === this.prefabs ? this.known : null
    this.prefabs = prefabs
    this.known = new Map()
    const out: PlacedOwn[] = []
    if (!prefabs.length) return out
    for (const [key, objects] of groups) {
      let known = before?.get(key)
      if (known?.objects.length !== objects.length || known.objects.some((x, i) => x !== objects[i])) known = { objects, own: ownOf(key, objects, prefabs, this.shown, this.better) }
      this.known.set(key, known)
      if (known.own) out.push(known.own)
    }
    return out
  }
}
