import { computed, type ComputedRef } from 'vue'
import type { DeepSeaPlace } from '../../control-panel/map3d/world/deep-sea-bounds'
import { type BuriedPrefab, type Underground, undergroundOf } from '../../control-panel/map3d/world/underground'
import type { Editor } from '../editor'
import type { Vec3 } from '../format/world-file'
import type { MapDocument } from '../model/document'
import { heightOf } from '../model/grids'
import { namedOn, UNNAMED } from '../model/named'
import { noteName, notesIn } from '../model/notes'
import { routeKind, type RouteKind } from '../model/routes'
import { MapPicture, type PaintedLand } from '../terrain/map-picture'

export interface PathFromAbove {
  kind: RouteKind
  /** Metres. */
  width: number
  nodes: ArrayLike<number>[]
}

/** A part of the map with a view of its own. `why` says what is missing when there is nothing to show. */
export type MapLayer<T> = ComputedRef<{ shows: T; why?: undefined } | { shows: null; why: string }>

/** What the whole map from above shows, whether it is a file or the one of a server. The parts are only worked out while it is open. */
export interface MapFromAbove {
  name: string
  /** Metres. */
  size: number
  picture: MapPicture
  heightAt: (x: number, z: number) => number
  /** Whether the sea is there where the land is low enough. */
  isSea: (x: number, z: number) => boolean
  /** Those named ? are places nobody knows the name of. */
  places: ComputedRef<{ label: string; position: Vec3 }[]>
  paths: ComputedRef<PathFromAbove[]>
  /** Only where things can be selected. */
  selected?: ComputedRef<Vec3[]>
  underground: MapLayer<Underground>
  /** Only servers have one. */
  deepSea?: MapLayer<DeepSeaPlace[]>
  /** Only in the editor. */
  notes?: ComputedRef<{ name: string; color: string; position: Vec3 }[]>
}

const pictures = new WeakMap<MapDocument, MapPicture>()

export function paintedLand({ grids: { height, water, splat }, size }: MapDocument): PaintedLand {
  const cells = splat.res * splat.res
  return {
    size,
    height: { res: height.res, at: (cell) => heightOf(height.data[cell]) },
    water: { res: water.res, at: (cell) => heightOf(water.data[cell]) },
    splat: { res: splat.res, share: (layer, cell) => splat.data[layer * cells + cell] },
  }
}

function pictureOf(document: MapDocument) {
  const known = pictures.get(document)
  if (known) return known
  const picture = new MapPicture(() => paintedLand(document))
  document.listen({ onGrid: () => picture.spoil() })
  pictures.set(document, picture)
  return picture
}

/** Without the game's files nobody knows which monument it is. */
const NAMELESS = '?'

/** The tunnels and labs of a map file. */
function buriedIn(map: MapDocument, prefabs: Editor['prefabs']) {
  const buried: BuriedPrefab[] = []
  for (const { category, prefab, position, rotation } of map.objects.values()) {
    const path = /^Dungeon/.test(category) && prefabs.pathOf(prefab)
    if (path) buried.push({ path, position, yaw: rotation[1] })
  }
  return undergroundOf(buried)
}

/** The map that is open in the editor. */
export function fromAbove({ document, prefabs, selected }: Editor, isSea: MapFromAbove['isSea']) {
  return computed<MapFromAbove | null>(() => {
    const { value: map } = document
    if (!map) return null
    return {
      name: map.name.value,
      size: map.size,
      picture: pictureOf(map),
      heightAt: (x, z) => map.heightAt(x, z),
      isSea,
      // Worked out again only when something was placed or taken away.
      places: computed(() => {
        void map.revision.value
        return namedOn(map, prefabs).map(({ label, position }) => ({ label: label === UNNAMED ? NAMELESS : label, position }))
      }),
      paths: computed(() => {
        void map.revision.value
        return [...map.paths.values()].map((path) => ({ kind: routeKind(path), width: path.width, nodes: path.nodes }))
      }),
      selected: computed(() => selected.value.map((x) => x.position)),
      underground: computed(() => {
        void map.revision.value
        if (!prefabs.isKnown.value) return { shows: null, why: 'Open Rust’s folder first. Its files say which tunnels these are' }
        const shows = buriedIn(map, prefabs)
        return shows ? { shows } : { shows: null, why: 'This map has no train tunnels or underwater labs' }
      }),
      notes: computed(() => {
        void map.revision.value
        return notesIn(map.logic.values()).map((x) => ({ name: noteName(x), color: x.color, position: x.position }))
      }),
    }
  })
}
