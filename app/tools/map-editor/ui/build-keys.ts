import type { Editor } from '../editor'

/** The keys of the Build tool, before anything else hears of them. Gives whether it was one of them. */
export function onBuildKey(editor: Editor, { code, key, ctrlKey, metaKey, altKey, shiftKey }: KeyboardEvent, isOnFoot: boolean, hasDoor: boolean) {
  const { build } = editor
  if (editor.tool.value !== 'build' || ctrlKey || metaKey || altKey || !build.block.value) return false
  const { value: wheel } = build.wheel
  if (code === 'KeyQ') build.nextSkin(-1)
  else if (code === 'KeyE' && !hasDoor) build.nextSkin(1)
  // As on the belt in the game. From above the panel has both.
  else if (isOnFoot && !wheel && code === 'Digit1') build.state.mode = 'plan'
  else if (isOnFoot && !wheel && code === 'Digit2') build.state.mode = 'hammer'
  else if (code === 'KeyR') build.turn(shiftKey ? -1 : 1)
  else if (wheel && key === 'Escape') build.wheel.value = null
  else if (wheel && (key === 'Enter' || code === 'Space')) build.finishWheel(editor.document.value)
  else if (wheel && /^Arrow(Left|Right)$/.test(key)) build.pick((wheel.picked + (key === 'ArrowRight' ? 1 : -1) + wheel.slices.length) % wheel.slices.length)
  // Nothing else happens behind it, but walking goes on.
  else return !!wheel && !wheel.pull
  return true
}
