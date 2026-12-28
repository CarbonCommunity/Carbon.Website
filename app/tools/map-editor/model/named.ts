import { prefabId } from '../../server/protocol'
import type { MapDocument } from './document'
import type { MapObject } from './objects'
import { type Prefabs, readableName } from './prefabs'

/** What map makers place to give something a name on the map. The name is its category. */
const MARKER = 'assets/bundled/prefabs/modding/volumes_and_triggers/monument_marker.prefab'
export const MARKER_ID = prefabId(MARKER)

/** Whether an object can have its name on the map: monuments and the markers map makers place. */
export const isLabelled = (object: MapObject | null) => !!object && !/^(Decor|River \d+|Road \d+|Powerline \d+|Rail \d+|Dungeon|DungeonBase)$/.test(object.category)

/** What it is called without the game's files, as nobody knows which monument it is then. */
export const UNNAMED = 'Monument'

/** What has a name on the map, and where it is. */
export function namedOn(document: MapDocument, prefabs: Prefabs) {
  const named: { label: string; position: MapObject['position'] }[] = []
  for (const object of document.objects.values()) {
    if (!isLabelled(object)) continue
    const path = prefabs.pathOf(object.prefab)
    const isMarker = !!path?.includes('monument_marker')
    if (!path && object.category !== 'Monument') continue
    if (path && !isMarker && object.category !== 'Monument') continue
    named.push({ label: isMarker ? object.category : path ? readableName(path) : UNNAMED, position: object.position })
  }
  return named
}
