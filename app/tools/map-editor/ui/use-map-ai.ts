import { onMounted, type Ref, ref, shallowRef } from 'vue'
import type { Page } from '../ai/desk'
import { type AiConnection, desktopApp } from '../model/desktop'

/** What an AI does right now, by the name of its command. */
const DOING: Record<string, string> = {
  get_map: 'AI looks at the map',
  read_land: 'AI looks at the map',
  list_objects: 'AI looks at the map',
  list_paths: 'AI looks at the map',
  list_logic: 'AI looks at the map',
  read_objects: 'AI looks at the map',
  picture_from_above: 'AI takes a picture',
  picture_from_camera: 'AI takes a picture',
  sculpt_land: 'AI shapes the land',
  stamp_landform: 'AI shapes the land',
  paint_land: 'AI paints',
  find_prefabs: 'AI looks for prefabs',
  place_objects: 'AI places things',
  scatter_objects: 'AI places things',
  move_objects: 'AI moves things',
  draw_path: 'AI draws lines',
  remove_paths: 'AI removes things',
  connect_objects: 'AI connects wires',
  set_objects: 'AI sets things up',
  find_items: 'AI looks for items',
  set_loot: 'AI fills crates and shops',
  set_shop: 'AI fills crates and shops',
  draw_ship_route: 'AI draws lines',
  draw_patrol: 'AI draws lines',
  set_zone: 'AI sets things up',
  set_rules: 'AI sets things up',
  remove_logic: 'AI removes things',
  remove_objects: 'AI removes things',
  check_map: 'AI checks the map',
  undo: 'AI undoes a step',
  save_map: 'AI saves the map',
}
/** It says so for this long after each, as they come in quick succession (ms). */
const LINGER = 4000

export interface MapAiLink {
  connection: Readonly<Ref<AiConnection | null>>
  /** Empty when nothing is going on. */
  doing: Readonly<Ref<string>>
}

/** Lets AI programs work on the open map. Only the Windows app can, null elsewhere. */
export function useMapAi(page: Omit<Page, 'fileFor'>): MapAiLink | null {
  const app = desktopApp()?.ai
  if (!app) return null
  const connection = shallowRef<AiConnection | null>(null)
  const doing = ref('')
  let timer: ReturnType<typeof setTimeout> | undefined

  onMounted(() => {
    app.onChange((next) => (connection.value = next))
    app.onCall(async (name, input) => {
      clearTimeout(timer)
      doing.value = DOING[name] ?? 'AI works on the map'
      try {
        // Only whoever uses it has to load it.
        const { runCommand } = await import('../ai/hands')
        return await runCommand({ ...page, fileFor: app.fileFor }, name, input)
      } finally {
        timer = setTimeout(() => (doing.value = ''), LINGER)
      }
    })
  })

  return { connection, doing }
}
