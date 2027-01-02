import { computed, onScopeDispose, ref, shallowRef, watch, type ShallowRef } from 'vue'
import type { ServerConnection } from '../../../server/types'
import type { MapScene } from '../render/map-scene'
import type { MapSettings } from '../settings'
import { MapDataClient, type MapTime, type MapWorldInfo, NoAnswerError, PROTOCOL_VERSION, TerrainMapKind } from './map-data'
import { skyAt } from './places'
import { ServerClock } from './server-clock'

/** What the account may ask for. Anything not listed counts as allowed. */
export type MapPermissions = Partial<Record<'map_view' | 'map_terrain' | 'map_data' | 'map_entities' | 'map_voices' | 'players_view' | 'entities_view' | 'entities_edit', boolean>>

export type WorldStep = 'world' | 'heights' | 'ground' | 'ready'

/** The server is asked for its time this often, and this soon when it isn't known yet how fast that goes (ms). */
const TIME_INTERVAL = 10_000
const TIME_SOON = 3000
/** The sun goes on this often in between (ms). */
const TIME_STEP = 1000

/** Loads the server's terrain into the scene, and keeps the sky at the server's time. */
export function useWorld(connection: () => ServerConnection, permissions: () => MapPermissions | undefined, scene: ShallowRef<MapScene | null>, settings: MapSettings, /** The sky is somebody else's for now. */ isSkyTaken: () => boolean = () => false) {
  const world = shallowRef<MapWorldInfo | null>(null)
  const client = shallowRef<MapDataClient | null>(null)
  const step = ref<WorldStep>('world')
  const error = ref('')
  /** The server has all map calls. Older Carbon versions only have two. */
  const hasWholeMap = ref(true)
  const isOutdated = ref(false)
  const serverHour = ref<number | null>(null)

  const isAllowed = (name: keyof MapPermissions) => permissions()?.[name] !== false
  const isOnline = computed(() => connection().state.value.status === 'online')
  const hour = computed(() => (settings.followServerTime && serverHour.value !== null ? serverHour.value : settings.hour))

  let clock = new ServerClock()
  let soon: ReturnType<typeof setTimeout> | undefined
  let shownHour = NaN
  let shownOn: MapScene | null = null
  let run = 0

  async function load() {
    const current = ++run
    const target = scene.value
    if (!target) return
    const isStale = () => current !== run

    client.value?.dispose()
    const data = new MapDataClient(connection())
    client.value = data
    world.value = null
    serverHour.value = null
    clock = new ServerClock()
    error.value = ''
    hasWholeMap.value = true
    isOutdated.value = false
    step.value = 'world'

    try {
      const answer = isAllowed('map_view') ? await data.worldInfo().catch(allowSilence) : null
      if (isStale()) return
      step.value = 'heights'
      hasWholeMap.value = answer !== null
      isOutdated.value = answer !== null && answer.protocol !== PROTOCOL_VERSION

      const { info, height } = answer ? { info: answer, height: await data.terrainMap(TerrainMapKind.Height) } : await data.legacyTerrain()
      const { TerrainField } = await import('../render/terrain-field')
      if (isStale()) return
      if (!height) throw new Error('The server has no terrain to show.')
      const field = new TerrainField(info, height)
      target.setWorld(info, field)
      world.value = info
      if (info.time) takeTime(info.time)
      applySky()

      step.value = 'ground'
      if (answer) {
        const kinds = [TerrainMapKind.Splat, TerrainMapKind.Biome, TerrainMapKind.Water, TerrainMapKind.Alpha, TerrainMapKind.Topology]
        const [splat, biome, water, alpha, topology] = await Promise.all(kinds.map((kind) => data.terrainMap(kind).catch(allowSilence)))
        if (isStale()) return
        if (biome) field.setBiome(biome)
        if (splat) field.setSplat(splat)
        if (water) field.setWater(water)
        if (alpha) field.setAlpha(alpha)
        if (topology) field.setTopology(topology)
        target.refreshTerrainMaps(info)
      } else if (isAllowed('map_view')) {
        const monuments = await data.legacyMonuments(info).catch(() => [])
        if (isStale()) return
        target.setMonuments(monuments)
        world.value = { ...info, monuments }
      }
      step.value = 'ready'
    } catch (ex) {
      if (!isStale()) error.value = ex instanceof Error ? ex.message : String(ex)
    }
  }

  function allowSilence(ex: unknown) {
    if (ex instanceof NoAnswerError) return null
    throw ex
  }

  function applySky() {
    if (!scene.value || isSkyTaken() || (settings.followServerTime && serverHour.value !== null)) return
    const { sun, moon } = skyAt(settings.hour)
    scene.value.setTime(sun, moon, settings.hour)
  }

  async function followTime() {
    const data = client.value
    if (!data || !world.value || !hasWholeMap.value || !settings.followServerTime || !isOnline.value || document.hidden) return
    const time = await data.time().catch(() => null)
    if (!time || data !== client.value || !settings.followServerTime) return
    takeTime(time)
    showTime()
  }

  function takeTime(time: MapTime) {
    clearTimeout(soon)
    if (clock.take(time, performance.now())) soon = setTimeout(followTime, TIME_SOON)
    serverHour.value = time.hour
  }

  /** The time goes on between two answers, as fast as it does on the server. */
  function showTime() {
    const time = clock.now(performance.now())
    if (!time || !world.value || !settings.followServerTime || document.hidden) return
    if (isSkyTaken()) return void (serverHour.value = time.hour)
    // Where it stands still there is nothing to do.
    if (time.hour === shownHour && scene.value === shownOn) return
    shownHour = time.hour
    shownOn = scene.value
    serverHour.value = time.hour
    scene.value?.setTime(time.sunDirection, time.moonDirection, time.hour)
  }

  /** After a reconnect the map stays, unless it wasn't complete yet or the server now runs another one. */
  async function resume() {
    const shown = world.value
    if (!shown || !client.value || error.value || step.value !== 'ready') return load()
    if (!hasWholeMap.value) return
    const now = await client.value.worldInfo().catch(() => null)
    if (now && (now.size !== shown.size || now.seed !== shown.seed || now.worldName !== shown.worldName)) load()
    else followTime()
  }

  watch(
    [connection, scene, isOnline],
    ([server, target, online], [oldServer, oldTarget]) => {
      if (server !== oldServer || target !== oldTarget) {
        run++
        world.value = null
        step.value = 'world'
        error.value = ''
        client.value?.dispose()
        client.value = null
        if (online && isAllowed('map_terrain')) load()
      } else if (online && isAllowed('map_terrain')) resume()
    },
    { immediate: true }
  )
  watch(
    () => isAllowed('map_terrain') && isAllowed('map_view'),
    (allowed) => {
      if (allowed && isOnline.value && !world.value) load()
    }
  )
  watch([() => settings.followServerTime, () => settings.hour, isSkyTaken], () => {
    shownHour = NaN
    applySky()
    showTime()
    followTime()
  })

  const timers = [setInterval(followTime, TIME_INTERVAL), setInterval(showTime, TIME_STEP)]
  // Nobody asked while the page was hidden.
  document.addEventListener('visibilitychange', followTime)
  onScopeDispose(() => {
    run++
    for (const timer of timers) clearInterval(timer)
    clearTimeout(soon)
    document.removeEventListener('visibilitychange', followTime)
    client.value?.dispose()
  })

  return { world, client, step, error, hasWholeMap, isOutdated, isOnline, isAllowed, serverHour, hour, load }
}
