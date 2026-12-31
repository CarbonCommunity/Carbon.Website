import { computed, onScopeDispose, type Ref, watch } from 'vue'
import { itemNames } from '../../../map-editor/model/prefabs'
import type { Workspace } from '../../../map-editor/ui/workspace'
import type { AssetClient } from '../../../rust-files/client'
import type { ServerConnection } from '../../../server/types'
import { pageColorOf } from '../live/kinds'
import type { useLive } from '../live/use-live'
import { entityId, isEntity, numberOf, type ThingId } from '../nearby/finder'
import { nameOf } from '../nearby/rows'
import type { MapScene } from '../render/map-scene'
import type { MapTools } from '../render/map-tools'
import { awayFor } from '../showcase/use-live-showcase'
import { EntityEditor } from './entity-editor'

/** What has a frame around it, picked in the list of what is around the camera. */
export interface Picked {
  id: ThingId
  name: string
  color: string
}

interface Around {
  connection: () => ServerConnection
  scene: Ref<MapScene | null>
  tools: () => MapTools | null
  /** Null until Rust's folder is open. */
  client: () => AssetClient | null
  live: ReturnType<typeof useLive>
  workspace: Workspace
  /** Which map it is. Empty while there is none. */
  world: () => string
  picked: Ref<Picked | null>
  /** The account may change entities, and this isn't a phone. */
  mayEdit: () => boolean
  isOnline: () => boolean
  isWalking: () => boolean
  /** Nothing on the server can be changed while its live view is off. */
  turnOnLive: () => void
  say: (text: string, ms?: number) => void
}

/** Whether somebody edits the entities of the server on its map, and everything that begins and ends with that. */
export function useEditing({ connection, scene, tools, client, live, workspace, world, picked, mayEdit, isOnline, isWalking, turnOnLive, say }: Around) {
  const editor = new EntityEditor({ connection, feed: live.feed, say: (text, isProblem) => say(text, isProblem ? 5000 : undefined) })
  /** Why it can't be done right now. */
  const why = computed(() => {
    if (!isOnline()) return 'The server isn’t connected'
    if (live.isHeld.value) return 'A demo is playing. Close it to edit what is on the server'
    if (isWalking()) return 'Stop walking first (G)'
    return ''
  })

  function start() {
    if (editor.isOn.value || !mayEdit() || why.value) return editor.isOn.value
    turnOnLive()
    void editor.open()
    const { value: known } = picked
    if (known && isEntity(known.id)) editor.select([numberOf(known.id)])
    return true
  }

  function toggle() {
    if (editor.isOn.value) editor.close()
    else start()
  }

  /** The drawer with what can be spawned. */
  function toggleSpawn() {
    if (editor.isOn.value && workspace.isSeen('prefabs')) return workspace.close('prefabs')
    if (!start()) return
    workspace.open('prefabs')
  }

  watch(editor.isOn, (isOn) => {
    workspace.away.value = awayFor(isOn ? 'edit' : 'none')
    if (isOn && !workspace.isNarrow.value) workspace.open('tool')
    if (!isOn && picked.value && isEntity(picked.value.id)) picked.value = null
  }, { immediate: true, flush: 'sync' })
  watch([scene, () => editor.isOn.value && editor.state.value === 'ready'], ([drawn, isReady]) => drawn && tools()?.setEditor(isReady ? editor : null, connection))

  // What players know by a name is called that, in what can be spawned as well as on the map.
  watch([editor.isOn, client], ([isOn, from]) => {
    if (isOn && from && !Object.keys(itemNames.value).length) void from.placedNames().then((names) => (itemNames.value = names)).catch(() => {})
  })

  // What ends it.
  watch([why, mayEdit, live.isShown, live.status], ([reason, may, isShown, status]) => {
    if (editor.isOn.value && (reason || !may || !isShown || status === 'refused' || status === 'outdated')) editor.close()
  })
  watch(connection, () => editor.reset())
  // It can come back with another Carbon.
  watch(isOnline, (isOn) => !isOn && editor.ask())
  watch(world, (now, before) => before && now !== before && editor.reset())

  // The list around the camera and the map have the same one picked.
  watch(editor.last, (id) => {
    if (!editor.isOn.value) return
    const entity = id === null ? null : live.feed.entities.get(id)
    if (entity) picked.value = { id: entityId(entity.id), name: nameOf(entity), color: pageColorOf(entity.look.kind) }
    else if (picked.value && isEntity(picked.value.id)) picked.value = null
  })
  watch(picked, (now) => {
    if (!editor.isOn.value || !now) return
    if (!isEntity(now.id)) editor.select([])
    else if (editor.last.value !== numberOf(now.id)) editor.select([numberOf(now.id)])
  })
  /** Those that are selected have lines around them already. */
  const isFramed = computed(() => !!picked.value && !(editor.isOn.value && isEntity(picked.value.id)))

  /** Gives whether a key was for the tools. */
  function press(event: KeyboardEvent) {
    return editor.isOn.value && !!tools()?.edit?.pressKey(event)
  }

  onScopeDispose(() => editor.dispose())
  return { editor, why, isFramed, toggle, toggleSpawn, start, press }
}
