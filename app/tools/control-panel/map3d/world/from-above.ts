import { computed, ref, type Ref, type ShallowRef, shallowRef } from 'vue'
import { routeKind } from '../../../map-editor/model/routes'
import { MapPicture } from '../../../map-editor/terrain/map-picture'
import type { MapFromAbove, MapLayer } from '../../../map-editor/ui/map-from-above'
import type { MapScene } from '../render/map-scene'
import type { TerrainField } from '../render/terrain-field'
import type { useDeepSea } from './deep-sea'
import type { DeepSeaPlace } from './deep-sea-bounds'
import type { MapPath, PrefabSet, Vec3 } from './map-data'
import { type BuriedPrefab, type Underground, undergroundOf } from './underground'
import type { useWorld } from './use-world'

/** Where a server doesn't tell what the ground is, all of it is grass. */
const GRASS = 4

function pictureOf(field: TerrainField) {
  return new MapPicture(() => {
    const { heights, heightRes, water, waterRes, splatTextures, size } = field
    // Four layers in each, next to each other.
    const splats = splatTextures?.map((x) => x.image.data as Uint8Array)
    return {
      size: size[0],
      height: { res: heightRes, at: (cell) => heights![cell] },
      water: water && { res: waterRes, at: (cell) => water[cell] },
      splat: { res: splatTextures?.[0].image.width ?? 1024, share: splats ? (layer, cell) => splats[layer >> 2][cell * 4 + (layer & 3)] : (layer) => (layer === GRASS ? 255 : 0) },
    }
  })
}

const nodesOf = ({ points }: MapPath) => Array.from({ length: points.length / 3 }, (_, i) => points.subarray(i * 3, i * 3 + 3))

/** The way to the deep sea is off the map, so it's named at the side it is on. */
const atEdge = ([x, y, z]: Vec3, size: number): Vec3 => {
  const most = size * 0.48
  return [Math.max(-most, Math.min(most, x)), y, Math.max(-most, Math.min(most, z))]
}

/** The tunnels and labs among what a server placed on its map. */
function buriedIn({ count, paths, pathIndex, positions, rotations, categories }: PrefabSet) {
  const buried: BuriedPrefab[] = []
  for (let i = 0; i < count; i++) {
    if (!categories?.[i].startsWith('Dungeon')) continue
    const [x, y, z, w] = rotations.subarray(i * 4, i * 4 + 4)
    const yaw = (Math.atan2(2 * (x * z + w * y), 1 - 2 * (x * x + y * y)) * 180) / Math.PI
    buried.push({ path: paths[pathIndex[i]], position: [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]], yaw })
  }
  return undergroundOf(buried)
}

/** The server's map for the view from above. Null until all of the land is there. */
export function useMapFromAbove(session: ReturnType<typeof useWorld>, scene: ShallowRef<MapScene | null>, name: Readonly<Ref<string>>, deepSea: ReturnType<typeof useDeepSea>) {
  const { world, step, client, hasWholeMap, isAllowed } = session
  const lines = shallowRef<MapPath[]>([])
  /** Whose roads those are. */
  const from = shallowRef<unknown>(null)

  /** Only for those who look at it, as the 3D map asks for them on its own. */
  async function loadPaths() {
    const { value: data } = client
    if (!data || !hasWholeMap.value || from.value === data) return
    from.value = data
    lines.value = []
    const found = await data.paths().catch(() => null)
    if (client.value !== data) return
    if (found) lines.value = found
    else from.value = null
  }

  const buried = shallowRef<Underground | null>(null)
  /** Whose tunnels those are. */
  const buriedFrom = shallowRef<unknown>(null)
  const isBuriedKnown = ref(false)
  const hasFailed = ref(false)

  async function loadUnderground() {
    const { value: data } = client
    if (!data || !isAllowed('map_data') || buriedFrom.value === data) return
    buriedFrom.value = data
    buried.value = null
    isBuriedKnown.value = false
    hasFailed.value = false
    // With the game's files open, all of it came already.
    const known = scene.value?.placed.find((x) => x.categories)
    const found = known ?? (await (hasWholeMap.value ? data.prefabs() : data.legacyPrefabs()).catch(() => null))
    if (client.value !== data) return
    if (found) {
      buried.value = buriedIn(found)
      isBuriedKnown.value = true
    } else {
      // Asked for again the next time someone opens the map.
      buriedFrom.value = null
      hasFailed.value = true
    }
  }

  const underground: MapLayer<Underground> = computed(() => {
    if (!isAllowed('map_data')) return { shows: null, why: 'Your account needs the map_data permission for the tunnels' }
    if (hasFailed.value) return { shows: null, why: 'The server didn’t say where its tunnels are' }
    if (!isBuriedKnown.value || buriedFrom.value !== client.value) return { shows: null, why: 'The tunnels are still loading' }
    return buried.value ? { shows: buried.value } : { shows: null, why: 'This map has no train tunnels or underwater labs' }
  })
  const deep: MapLayer<DeepSeaPlace[]> = computed(() => (deepSea.state.value === 'open' ? { shows: deepSea.places.value } : { shows: null, why: deepSea.why.value }))

  /** What only those who open the map need. */
  function loadMap() {
    void loadPaths()
    void loadUnderground()
  }

  const map = computed<MapFromAbove | null>(() => {
    const { value: info } = world
    const field = scene.value?.field
    if (!info || !field || step.value !== 'ready') return null
    return {
      name: name.value,
      size: info.size,
      picture: pictureOf(field),
      heightAt: (x, z) => field.heightAt(x, z),
      isSea: (x, z) => field.sea.has(x, z),
      places: computed(() => [...info.monuments.filter((x) => x.label), ...deepSea.places.value.filter((x) => x.kind === 'entrance').map((x) => ({ label: x.label, position: atEdge(x.position, info.size) }))]),
      paths: computed(() => (from.value === client.value ? lines.value.map((path) => ({ kind: routeKind(path), width: path.width, nodes: nodesOf(path) })) : [])),
      underground,
      deepSea: deep,
    }
  })
  return { map, loadMap }
}
