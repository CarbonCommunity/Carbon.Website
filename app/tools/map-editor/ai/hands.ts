import type { AiAnswer } from '../model/desktop'
import { commandOf } from './definitions'
import { connectObjects, readObjects, setObjects } from './devices'
import { type Answer, type Desk, type Page, Refusal, stepsOn } from './desk'
import { findItems, setLoot, setShop } from './goods'
import { paintLand, readLand, sculptLand, stampLandform } from './land'
import { drawPatrol, drawShipRoute, listLogic, removeLogic, setRules } from './logic'
import { mapFacts, pictureFromAbove, pictureFromCamera } from './look'
import { drawPath, listPaths, removePaths } from './paths'
import { saveMap } from './save'
import { faultIn } from './schema'
import { findPrefabs, listObjects, moveObjects, placeObjects, removeObjects, scatterObjects } from './things'
import { checkMap, undo } from './work'
import { setZone } from './zones'

/** What was asked for is looked at by `faultIn` before it gets here. */
const RUN: Record<string, (desk: Desk, input: never) => Answer | Promise<Answer>> = {
  get_map: mapFacts,
  read_land: readLand,
  picture_from_above: pictureFromAbove,
  picture_from_camera: pictureFromCamera,
  sculpt_land: sculptLand,
  stamp_landform: stampLandform,
  paint_land: paintLand,
  find_prefabs: findPrefabs,
  list_objects: listObjects,
  place_objects: placeObjects,
  scatter_objects: scatterObjects,
  move_objects: moveObjects,
  remove_objects: removeObjects,
  list_paths: listPaths,
  draw_path: drawPath,
  remove_paths: removePaths,
  read_objects: readObjects,
  connect_objects: connectObjects,
  set_objects: setObjects,
  find_items: findItems,
  set_loot: setLoot,
  set_shop: setShop,
  draw_ship_route: drawShipRoute,
  draw_patrol: drawPatrol,
  set_zone: setZone,
  set_rules: setRules,
  list_logic: listLogic,
  remove_logic: removeLogic,
  check_map: checkMap,
  undo,
  save_map: saveMap,
}

/** How long opening or saving a map may take before the AI is told to come back (ms). */
const PATIENCE = 60_000

/** The steps that were made here, of all maps. */
const own = new WeakSet<object>()

/** Does one command of an AI on the open map. Whoever calls it does so one after the other. */
export async function runCommand(page: Page, name: string, input: unknown): Promise<AiAnswer> {
  const command = commandOf(name)
  if (!command) return { text: `There is no command “${name}”.`, isError: true }
  const fault = faultIn(input ?? {}, command.inputSchema)
  if (fault) return { text: fault, isError: true }
  try {
    const { editor, check } = page
    const end = performance.now() + PATIENCE
    while (page.isBusy()) {
      if (performance.now() > end) throw new Refusal('The editor is still opening, making or saving a map. Try again in a moment.')
      await new Promise((resolve) => setTimeout(resolve, 150))
    }
    if (editor.showcase.job || editor.showcase.isPlaying) throw new Refusal('The editor makes pictures or a video right now. Try again when it is done.')
    const { value: document } = editor.map
    if (!document) throw new Refusal('No map is open in the Map Editor. Ask the person to open one or make a new one.')
    if (editor.stage.value) throw new Refusal('The person has one prefab open by itself, away from the map. Ask them to go back to the map.')
    const view = page.view()
    const ground = view?.ground
    if (!view || !ground) throw new Refusal('The map is still being opened. Try again in a moment.')
    const desk: Desk = { editor, document, view, ground, check, page, step: stepsOn(document, ground, own), isOwnStep: () => !!document.newest.step && own.has(document.newest.step) }
    return await RUN[name](desk, (input ?? {}) as never)
  } catch (ex) {
    if (!(ex instanceof Refusal)) console.error(`“${name}” didn’t work`, ex)
    return { text: ex instanceof Refusal ? ex.message : `It didn’t work: ${ex instanceof Error ? ex.message : String(ex)}`, isError: true }
  }
}
