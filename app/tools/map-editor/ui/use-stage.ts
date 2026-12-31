import { Vector3 } from 'three'
import { computed, nextTick, ref, type Ref, shallowRef, watch } from 'vue'
import type { Pose } from '../../control-panel/map3d/render/navigation'
import type { Editor, LogicTab, ToolId } from '../editor'
import { type CustomPrefab, customPrefabs, freeName, readCustomPrefabs, saveCustomPrefab } from '../model/custom-prefabs'
import { follow, followLand } from '../model/follow-prefab'
import type { MapObject } from '../model/objects'
import { groupsIn, ownOf, type PlacedOwn, type Shown } from '../model/own-placed'
import { readableName } from '../model/prefabs'
import { PrefabStage } from '../model/stage'
import type { EditorView } from '../render/view'
import { type MonumentSeat, seatOf } from '../terrain/monument-seat'
import type { WindowId, Workspace } from './workspace'

/** Roads, notes and pictures belong to a map. A prefab has no place for them. */
const TOOLS_THERE: ReadonlySet<ToolId> = new Set(['select', 'place', 'build', 'sculpt', 'paint', 'logic', 'measure'])
const TABS_THERE: ReadonlySet<LogicTab> = new Set(['wires', 'loot', 'shops', 'npcs'])
/** What these show is about the map. */
const NOT_THERE: ReadonlySet<WindowId> = new Set(['check', 'reports', 'share', 'test', 'ai', 'shots'])

export const isToolThere = (editor: Editor, id: ToolId) => !editor.stage.value || TOOLS_THERE.has(id)
export const isTabThere = (editor: Editor, id: LogicTab) => !editor.stage.value || TABS_THERE.has(id)

/** What a copy of a monument came from, and what it leaves out. */
export interface CopiedFrom {
  name: string
  /** What stands on the map, for as long as the copy wasn't put in its place. */
  object: MapObject | null
  seat: MonumentSeat | null
  /** What has no prefab of its own. */
  lost: { name: string; count: number }[]
}

/** How the map was left. */
interface Left {
  pose: Pose | null
  selection: ReadonlySet<number>
  hidden: ReadonlySet<number>
  locked: ReadonlySet<number>
}

interface Page {
  view: () => EditorView | null
  workspace: Workspace
  tell: (text: string, forMs?: number) => void
  problem: Ref<string>
}

export type Answer = 'save' | 'drop' | 'stay'

/** Editing one prefab by itself, away from the map. */
export function useStage(editor: Editor, { view, workspace, tell, problem }: Page) {
  const { stage, map } = editor
  let left: Left | null = null
  /** What it is doing that takes a moment. */
  const busy = ref('')
  /** Set while somebody is asked what to do with changes that aren't saved. */
  const asks = shallowRef<((answer: Answer) => void) | null>(null)
  const copied = shallowRef<CopiedFrom | null>(null)
  /** Whether a copy takes the place of the monument on the map once it is saved. */
  const replaces = ref(true)
  /** Where it stands on the map. */
  const placed = shallowRef<PlacedOwn[]>([])
  const count = computed(() => placed.value.length)

  watch(stage, (now) => {
    workspace.away.value = now ? NOT_THERE : new Set()
    if (!now) asks.value = copied.value = null
  }, { flush: 'sync' })
  // Something may pick one all the same, such as a lesson.
  watch(editor.tool, (id, last) => {
    if (isToolThere(editor, id)) return
    editor.route.isDrawing = false
    editor.tool.value = isToolThere(editor, last) ? last : 'select'
    tell('That belongs to a map, not to a prefab', 2600)
  }, { flush: 'sync' })

  function lookFor(prefab: CustomPrefab | null) {
    const document = map.value
    if (!prefab || !document) return []
    const shown: Shown = (x) => editor.prefabs.shown(x)
    const better = (list: PlacedOwn[]) => editor.betterOwn(list, document)
    return [...groupsIn(document.objects.values())].flatMap(([key, objects]) => {
      // Most groups are something else, and that is quick to see.
      if (!ownOf(key, objects, [prefab], shown, better)) return []
      const own = ownOf(key, objects, customPrefabs.value, shown, better)
      return own?.prefab.id === prefab.id ? [own] : []
    })
  }

  /** What is unsaved is saved or dropped, or it stays. */
  async function mayGo() {
    if (!stage.value?.isChanged.value) return true
    const answer = await new Promise<Answer>((resolve) => (asks.value = resolve))
    asks.value = null
    return answer === 'drop' || (answer === 'save' && save())
  }

  async function enter(next: PrefabStage, from: CopiedFrom | null) {
    const { selection, hidden, locked, tool, logic } = editor
    const pose = await poseOf(next)
    if (!stage.value) left = { pose: view()?.pose ?? null, selection: selection.value, hidden: hidden.value, locked: locked.value }
    tool.value = 'select'
    if (!TABS_THERE.has(logic.tab)) logic.tab = 'wires'
    editor.setStage(next)
    copied.value = from
    replaces.value = !!from?.object
    placed.value = lookFor(next.saved.value)
    // The view gets to know of it first, and looks at all of the island.
    await nextTick()
    const at = view()
    if (at) at.pose = pose
  }

  /** From where all of it can be seen. What is drawn is mirrored from the south to the north. */
  async function poseOf({ document, base }: PrefabStage): Promise<Pose> {
    const room = await editor.roomOf([...document.objects.values()])
    if (room.isEmpty()) room.setFromCenterAndSize(new Vector3(...base), new Vector3(20, 0, 20))
    // Tunnels say little about how large a place is from above.
    if (room.max.y > base[1]) room.min.y = Math.max(room.min.y, base[1] - 5)
    const { x, y, z } = room.getCenter(new Vector3())
    const far = Math.max(4, room.getSize(new Vector3()).length() * 0.8)
    return { target: [x, y, -z], position: [x + far * 0.45, y + far * 0.5, -z + far * 0.72] }
  }

  async function attempt(text: string, run: () => Promise<void>) {
    if (busy.value) return
    busy.value = text
    problem.value = ''
    try {
      await run()
    } catch (ex) {
      tell('')
      problem.value = ex instanceof Error ? ex.message : String(ex)
    }
    busy.value = ''
  }

  async function open(what: CustomPrefab | MapObject) {
    if (busy.value || !(await mayGo())) return
    await attempt('Opening it', async () => {
      if ('objects' in what) {
        const prefab = customPrefabs.value.find((x) => x.id === what.id) ?? what
        return enter(new PrefabStage(prefab, prefab, (x) => editor.prefabs.shown(x)), null)
      }
      const path = editor.prefabs.pathOf(what.prefab)!
      const from = map.value
      // The first one takes a while: a lot of Rust's files have to be read for it.
      tell(`Opening ${readableName(path)}…`, 120_000)
      const [{ plan, objects }, seat] = await Promise.all([editor.partsOf(what), seatOf(editor.client.value!, path), readCustomPrefabs()])
      tell('')
      const name = readableName(path)
      if (!objects.length) throw new Error(`${name} can’t be edited. Rust’s files have it in one piece.`)
      // Another map may have been opened meanwhile.
      if (!from || map.value !== from) return
      await enter(new PrefabStage({ name: freeName(name), objects, land: seat.stamp ?? undefined }, null, (x) => editor.prefabs.shown(x), seat.prefab?.swims), { name, object: what, seat, lost: plan.lost })
      tell(`This is a copy of ${name}. Saving makes it one of your own prefabs`, 5200)
    })
  }

  /** An empty island, to build something of one's own on. */
  async function begin(name: string) {
    if (busy.value || !(await mayGo())) return
    await attempt('Opening it', async () => {
      await readCustomPrefabs()
      await enter(new PrefabStage({ name: freeName(name), objects: [] }, null, (x) => editor.prefabs.shown(x)), null)
      editor.tool.value = 'build'
    })
  }

  /** Keeps it, and changes the ones on the map. Gives whether it is saved. `isNew` leaves the one it was as it is. */
  async function save(isNew = false) {
    const now = stage.value
    if (!now || busy.value) return false
    if (!isNew && now.saved.value && !now.isChanged.value) return true
    let isSaved = false
    await attempt('Saving', async () => {
      const { document } = now
      document.commit()
      if (!document.objects.size) throw new Error('There is nothing in it to save. Place something first, or delete the prefab under Prefabs, Your own.')
      const { made, origins, keep } = now.now()
      const last = isNew ? null : now.saved.value
      const prefab: CustomPrefab = { ...made, id: last?.id ?? crypto.randomUUID(), version: last ? (last.version ?? 0) + 1 : undefined }
      if (isNew && now.saved.value) prefab.name = freeName(prefab.name)
      // As it was found by what it was before, that has to come first.
      placed.value = lookFor(last)
      try {
        await saveCustomPrefab(prefab)
      } catch {
        throw new Error('It couldn’t be saved. The browser has no room for it, or keeps nothing for this page.')
      }
      hold(prefab)
      await changeMap(prefab, origins)
      keep(prefab)
      placed.value = lookFor(prefab)
      isSaved = true
    })
    return isSaved
  }

  /** What is about to be placed is the new one too. */
  function hold(prefab: CustomPrefab) {
    const { place } = editor
    if (place.custom?.id === prefab.id) place.custom = prefab
    place.mix.forEach((x, i) => x.custom?.id === prefab.id && (place.mix[i] = { ...x, custom: prefab }))
  }

  async function changeMap(prefab: CustomPrefab, origins: (number | null)[]) {
    const { value: document } = map
    if (!document) return
    const land = editor.land.isOn ? { ...editor.land.parts } : null
    const { value: from } = copied
    const stood = from?.object && document.objects.get(from.object.key)
    if (from && stood && replaces.value) {
      const object = editor.prefabs.shown(stood)
      let placedKeys: number[] = []
      await document.editSlowly(`Change ${prefab.name}`, function* () {
        const objects = editor.objectsOf(prefab, object, document)
        placedKeys = objects.map((x) => x.key)
        document.change('objects', objects, [object.key])
        document.change('logic', editor.logicAt(objects, { path: '', custom: prefab, category: '' }, [], document))
        yield* followLand(document, [{ object, before: from.seat?.stamp ?? undefined }], prefab.land, land, placedKeys, objects[0].group)
      })
      copied.value = { ...from, object: null }
      if (left) left.selection = new Set(placedKeys)
    } else if (placed.value.length) {
      const { value: all } = placed
      await document.editSlowly(`Change ${prefab.name}`, () => follow(document, all, { prefab, origins }, (x) => editor.prefabs.shown(x), land))
    }
  }

  /** Back to the map, the way it was left. */
  async function leave() {
    if (busy.value || !(await mayGo())) return
    await attempt('Going back to the map', async () => {
      const document = map.value
      if (!document) return editor.setDocument(null)
      document.commit()
      const { beside } = document
      if (beside) {
        // They are worked out beside the page, and have to have what was changed meanwhile.
        await beside.keeper.sync(document)
        beside.pictures = await beside.keeper.pictures(view()?.splats ?? null)
      }
      const there = (keys: ReadonlySet<number>) => [...keys].filter((x) => document.objects.has(x))
      editor.tool.value = 'select'
      editor.setDocument(document)
      if (!left) return
      editor.hidden.value = new Set(there(left.hidden))
      editor.locked.value = new Set(there(left.locked))
      // With what is new in it.
      editor.selection.value = editor.withGroups(there(left.selection))
      await nextTick()
      const at = view()
      if (at && left.pose) at.pose = left.pose
      left = null
    })
  }

  return { busy, asks, copied, replaces, count, open, begin, save, leave, /** Where the camera of the map is, also while that waits. */ get pose() { return stage.value ? left?.pose ?? null : view()?.pose ?? null } }
}

export type StageKeeper = ReturnType<typeof useStage>
