import { computed, onScopeDispose, ref, type Ref, shallowRef, type ShallowRef, watch } from 'vue'
import { type EntitySummary, searchEntities } from '../../../server/calls'
import type { ServerConnection } from '../../../server/types'
import type { MapScene } from '../render/map-scene'
import { DEEP_SEA, type DeepSeaKind, type DeepSeaPlace, isInDeepSea } from './deep-sea-bounds'
import { loadFixtures } from './entities'
import { emptyPrefabs, eulerToQuaternion, joinPrefabs, type Monument, pickPrefabs, type PrefabSet } from './map-data'
import type { useWorld } from './use-world'

const KINDS: [DeepSeaKind, RegExp, string][] = [
  ['island', /\/deepsea_island_[^/]+\.prefab$/i, 'Tropical island'],
  ['city', /\/deepsea_floatingcity\d*\.prefab$/i, 'Floating city'],
  ['ship', /\/ghostships\/ghostship(_[a-z])?\.prefab$/i, 'Ghost ship'],
]
const PORTAL = /\/deepsea_portal\.prefab$/i
/** Together these find all of the above, and few other things: the server gives no more than MOST at once. */
const SEARCHES = ['deepsea_island_', 'deepsea_floatingcity', 'ghostships/ghostship', 'deepsea_portal']
const MOST = 200
/** Its flag for being open, which of the four entrances only one has. */
const OPEN = 1 << 1

/** What is only there for players who are far away. */
const BILLBOARD = /\/deepsea_billboard_/i

/** It opens and closes again every few hours. */
const LOOK_TIME = 30_000
/** The server keeps what grows for a minute, and goes on placing things for a while after it opens. */
const GROWN_TIME = 70_000

function placeOf({ netId, name, flags, position, rotation }: EntitySummary): DeepSeaPlace | null {
  const isInside = isInDeepSea(position[0], position[2])
  const turned = new Float32Array(4)
  eulerToQuaternion(...rotation, turned, 0)
  const place = { netId, prefab: name, position, rotation: [...turned] as Monument['rotation'], yaw: rotation[1] }
  if (PORTAL.test(name)) {
    if (isInside) return { ...place, kind: 'exit', label: 'Way back to the island' }
    return flags & OPEN ? { ...place, kind: 'entrance', label: 'Way to the deep sea' } : null
  }
  const known = isInside && KINDS.find(([, path]) => path.test(name))
  return known ? { ...place, kind: known[0], label: known[2] } : null
}

function setOf(places: DeepSeaPlace[]): PrefabSet {
  const solid = places.filter((x) => x.kind !== 'entrance' && x.kind !== 'exit')
  const paths = [...new Set(solid.map((x) => x.prefab))]
  const set = emptyPrefabs(paths, solid.length, false)
  solid.forEach(({ prefab, position, rotation }, i) => {
    set.pathIndex[i] = paths.indexOf(prefab)
    set.positions.set(position, i * 3)
    set.rotations.set(rotation, i * 4)
  })
  set.scales.fill(1)
  return set
}

export type DeepSeaState = 'unknown' | 'denied' | 'closed' | 'open'

interface Options {
  /** The scene knows what is on the map, so this can be added. */
  isListed: Ref<boolean>
  /** Trees and bushes that came with those of the map. */
  growing: ShallowRef<PrefabSet | null>
  /** The game's files leave out what the server spawns. */
  lacksEntities: () => boolean
}

/** Keeps the deep sea in the scene as it is on the server right now. */
export function useDeepSea(connection: () => ServerConnection, { world, client, step, hasWholeMap, isOnline, isAllowed }: ReturnType<typeof useWorld>, scene: ShallowRef<MapScene | null>, { isListed, growing, lacksEntities }: Options) {
  const places = shallowRef<DeepSeaPlace[]>([])
  const answer = ref<'unknown' | 'closed' | 'open'>('unknown')
  const state = computed<DeepSeaState>(() => (isAllowed('entities_view') ? answer.value : 'denied'))
  const isUnanswered = ref(false)
  /** Why there is nothing to see there. */
  const why = computed(() => {
    if (state.value === 'denied') return 'Your account needs the entities_view permission for the deep sea'
    if (state.value === 'closed') return 'The deep sea is closed right now. It opens again by itself'
    return isUnanswered.value ? 'This server doesn’t say what is in the deep sea' : 'Looking for the deep sea'
  })
  /** The server doesn't know these calls. */
  let isSilent = false
  let looking = 0

  async function look() {
    if (!world.value || step.value !== 'ready' || !isOnline.value || !isAllowed('entities_view') || isSilent) return
    const run = ++looking
    const server = connection()
    const found = new Map<string, DeepSeaPlace>()
    try {
      for (const text of SEARCHES) {
        for (const entity of await searchEntities(server, MOST, text)) {
          const place = placeOf(entity)
          if (place) found.set(place.netId, place)
        }
        if (run !== looking) return
      }
    } catch {
      if (run === looking && isOnline.value) isSilent = isUnanswered.value = true
      return
    }
    const now = [...found.values()].sort((a, b) => a.netId.localeCompare(b.netId))
    const looks = (list: DeepSeaPlace[]) => list.map((x) => `${x.netId} ${x.position.join()} ${x.yaw}`).join('|')
    if (looks(now) !== looks(places.value)) places.value = now
    isUnanswered.value = false
    answer.value = now.some((x) => x.kind !== 'entrance' && x.kind !== 'exit') ? 'open' : 'closed'
  }

  function forget() {
    looking++
    isSilent = isUnanswered.value = false
    places.value = []
    answer.value = 'unknown'
  }

  watch(client, forget, { flush: 'sync' })
  watch(
    [step, isOnline, () => isAllowed('entities_view')],
    () => {
      isSilent = false
      void look()
    },
    { immediate: true }
  )
  const timer = setInterval(() => !document.hidden && void look(), LOOK_TIME)

  // ---------- In the scene ----------

  let filling = 0
  let later: ReturnType<typeof setTimeout> | undefined

  /** The places first, then what stands and grows on them. */
  async function fill(grown: PrefabSet | null, isLast = false) {
    const run = ++filling
    clearTimeout(later)
    const { value: target } = scene
    const { value: data } = client
    if (!target || !data) return
    target.setDeepSea(places.value)
    if (!isListed.value) return
    const main = setOf(places.value)
    const isCurrent = () => run === filling && target === scene.value && data === client.value
    if (answer.value !== 'open') return void target.fillDeepSea(main)
    // What was on it before stays until the new things are known, unless the places themselves are gone.
    target.fillDeepSea(main, true)
    const parts = [main]
    const show = (part: PrefabSet | null, isAll = false) => {
      if (part) parts.push(part)
      if (isCurrent()) target.fillDeepSea(joinPrefabs(parts), !isAll)
    }
    if (hasWholeMap.value && isAllowed('map_data')) show(grown ?? (await data.resources().then((x) => pickPrefabs(x, isInDeepSea)).catch(() => null)))
    if (lacksEntities() && isCurrent()) {
      const area = { x: DEEP_SEA.x, z: DEEP_SEA.z, radius: DEEP_SEA.size * Math.SQRT1_2 }
      try {
        for await (const part of loadFixtures(connection(), null, { area, isIn: isInDeepSea, isKnown: (path) => PORTAL.test(path) || BILLBOARD.test(path) || KINDS.some(([, x]) => x.test(path)) })) {
          if (!isCurrent()) return
          show(part)
        }
      } catch {
        // Then recyclers and the like are missing there.
      }
    }
    show(null, true)
    if (!grown && !isLast && isCurrent()) later = setTimeout(() => isOnline.value && void fill(null, true), GROWN_TIME)
  }

  watch(
    [scene, places, isListed],
    (now, before) => {
      // What grows there came along, as long as nothing changed since.
      const isFirst = now[2] && !before[2]
      void fill(isFirst ? growing.value : null)
    },
    { flush: 'post' }
  )

  onScopeDispose(() => {
    looking++
    filling++
    clearInterval(timer)
    clearTimeout(later)
  })

  return { state, places, why }
}
