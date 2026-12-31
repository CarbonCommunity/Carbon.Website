import { computed, provide, reactive, ref, type Ref, shallowRef, watch } from 'vue'
import type { CameraView } from '../../../map-editor/model/showcase'
import { newShowcaseState, type ShowcaseHost, showcaseKey } from '../../../map-editor/model/showcase-host'
import type { Studio } from '../../../map-editor/render/studio'
import type { WindowId, Workspace } from '../../../map-editor/ui/workspace'
import type { AssetClient } from '../../../rust-files/client'
import type { WeatherId } from '../../../rust-files/climate'
import type { Demos } from '../demos/use-demos'
import type { LiveView, useLive } from '../live/use-live'
import type { MapScene } from '../render/map-scene'
import type { MapTools } from '../render/map-tools'
import type { MapSettings } from '../settings'
import { skyAt } from '../world/places'
import { happeningOn } from './happening'
import { useLiveShelf } from './live-shelf'

/** What is only there while entities are edited, or pictures are made. */
const ITS_OWN: Record<'edit' | 'showcase' | 'none', WindowId[]> = { edit: ['shots'], showcase: ['prefabs'], none: ['tool', 'prefabs', 'shots'] }
export const awayFor = (mode: keyof typeof ITS_OWN): ReadonlySet<WindowId> => new Set(ITS_OWN[mode])

interface Around {
  /** Whether it is open. */
  isOpen: Ref<boolean>
  scene: Ref<MapScene | null>
  tools: () => MapTools | null
  settings: MapSettings
  client: Ref<AssetClient | null>
  live: ReturnType<typeof useLive>
  demos: Demos
  workspace: Workspace
  /** Which map it is. Empty while there is none. */
  world: Ref<string>
  server: () => string
  /** Of the map. */
  name: Ref<string>
  /** The time of day on the map while it is closed. */
  hour: Ref<number>
  /** Where the server has to look for what shows in a view. */
  placeOf: (view: CameraView) => LiveView | null
  isWalking: Ref<boolean>
  editor: { isOn: Ref<boolean>; close: () => void }
}

/** The Showcase of the Map Editor on the map of a server: pictures and videos of it, with what is there right now or in a demo. */
export function useLiveShowcase({ isOpen, scene, tools, settings, client, live, demos, workspace, world, server, name, hour, placeOf, isWalking, editor }: Around) {
  const showcase = newShowcaseState()
  const studio = shallowRef<Studio | null>(null)
  /** Every shot has its own. The server's comes back afterwards. */
  const sky = reactive({
    hour: 12,
    weather: 'clear' as WeatherId,
    get fog() {
      return settings.fog
    },
    set fog(isOn: boolean) {
      settings.fog = isOn
    },
  })
  const key = computed(() => `${server()} ${world.value}`)
  const { shelf, undo, redo } = useLiveShelf({ showcase, key, world, name })
  const host: ShowcaseHost = { showcase, isShowcase: isOpen, shelf, studio, view: sky, graphics: settings, client, isPosing: ref(false), happening: happeningOn({ live, demos, tools, placeOf }) }
  provide(showcaseKey, host)

  async function open() {
    const { value: drawn } = scene
    if (isOpen.value || !drawn || !world.value) return
    if (!studio.value) {
      const { Studio } = await import('../../../map-editor/render/studio')
      const { value: now } = scene
      const navigation = tools()?.navigation
      if (now !== drawn || !navigation || !world.value) return
      const made = (studio.value ??= new Studio(drawn, navigation, host))
      drawn.onDrawn = () => made.drawn()
    }
    if (isWalking.value) tools()?.walk(false)
    if (editor.isOn.value) editor.close()
    Object.assign(sky, { hour: hour.value, weather: settings.weather })
    isOpen.value = true
  }

  function close() {
    isOpen.value = false
  }

  function openStrip() {
    if (workspace.isHidden.value) workspace.get('shots').isOpen = true
    else workspace.open('shots')
  }

  watch(isOpen, (isOn) => {
    if (isOn) {
      workspace.away.value = awayFor('showcase')
      if (!workspace.isNarrow.value) workspace.open('tool')
      openStrip()
    } else if (!editor.isOn.value) workspace.away.value = awayFor('none')
    tools()?.setTidy(isOn)
  }, { flush: 'sync' })
  watch(() => isOpen.value && workspace.isSeen('shots'), (isSeen) => (showcase.hasStrip = isSeen), { immediate: true })

  watch([isOpen, () => sky.hour], ([isOn, now]) => {
    if (!isOn) return
    const { sun, moon } = skyAt(now)
    scene.value?.setTime(sun, moon, now)
  })
  watch([scene, () => (isOpen.value ? sky.weather : settings.weather)], ([drawn, weather]) => drawn?.setWeather(weather))

  // What ends it.
  watch([isWalking, editor.isOn], ([walks, edits]) => (walks || edits) && close(), { flush: 'sync' })
  watch(key, () => {
    showcase.job = null
    Object.assign(showcase, { shot: null, scene: null, marked: new Set(), key: 0 })
    close()
  }, { flush: 'sync' })
  watch(scene, () => {
    close()
    studio.value?.dispose()
    studio.value = null
  }, { flush: 'sync' })

  /** Gives whether a key was for it. */
  function press(event: KeyboardEvent) {
    if (!isOpen.value) return false
    if (event.ctrlKey && event.code === 'KeyZ') event.shiftKey ? redo() : undo()
    else if (event.ctrlKey && event.code === 'KeyY') redo()
    else return false
    return true
  }

  /** For Escape: stops what plays first. */
  function leave() {
    if (showcase.isPlaying) studio.value?.stop()
    else close()
  }

  return { showcase, sky, open, close, leave, openStrip, press }
}
