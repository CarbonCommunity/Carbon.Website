import type { Editor } from '../editor'
import { dragCard } from './drag-card'

/** Drags a prefab out of the library, or one of one's own. What was in the hand before comes back to it. */
export function dragPrefab(event: PointerEvent, editor: Editor, take: () => void) {
  const { place } = editor
  const before = { tool: editor.tool.value, path: place.path, custom: place.custom, category: place.category, isScatter: place.isScatter }
  dragCard(event, {
    onStart: () => {
      place.isScatter = false
      take()
      editor.tool.value = 'place'
    },
    onOver: (to) => editor.dragOver(to),
    onEnd: (at) => {
      const placed = at ? editor.dropPrefab(at) : []
      editor.dragOver(null)
      Object.assign(place, { path: before.path, custom: before.custom, category: before.category, isScatter: before.isScatter })
      editor.tool.value = placed.length ? 'select' : before.tool
      if (placed.length) editor.select(placed)
    },
  })
}
