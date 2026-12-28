import { inject, onUnmounted, watch } from 'vue'
import { editorKey } from '../editor'
import type { CameraView } from '../model/showcase'
import { useShots } from './use-shots'

/** By then one weather has given way to the other (ms). */
const THUMB_AFTER = 4000
/** Between two looks at where the camera is (ms). */
const LOOK_EVERY = 250

const isSame = (a: CameraView, b: CameraView, by: number) => [...a.position, ...a.target].every((x, i) => Math.abs(x - [...b.position, ...b.target][i]) < by) && Math.abs(a.fov - b.fov) < 0.01 && Math.abs(a.roll - b.roll) < 0.01

/** Keeps the view and the shot or scene that is picked alike, whichever panels are open. Used once, for as long as the Showcase is. */
export function useShowcaseSync() {
  const editor = inject(editorKey)!
  const { showcase, view, studio } = editor
  const { current, shot, change } = useShots()

  // Also follows what is undone.
  watch(() => current.value && JSON.stringify(current.value.still ?? null), (still) => still && (showcase.still = JSON.parse(still)))
  // What is seen is what a picture of it gets, also after scenes with other weather were played.
  watch(() => editor.tool.value === 'showcase' && !showcase.isPlaying && current.value && ([current.value.hour, current.value.weather ?? 'clear'] as const), (now, last) => {
    if (now && String(now) !== String(last)) [view.hour, view.weather] = now
  }, { immediate: true })
  // The time of day and the weather belong to it too, wherever they were picked. While scenes play, they are those of each scene.
  watch([() => view.hour, () => view.weather], ([hour, weather]) => {
    const { value: own } = current
    if (!own || editor.tool.value !== 'showcase' || showcase.isPlaying) return
    if (own.hour === hour && (own.weather ?? 'clear') === weather) return
    change({ hour, weather }, 'sky')
    renewSoon()
  })
  watch(() => showcase.stale, renewSoon)

  let thumbTimer = 0
  function renewSoon() {
    clearTimeout(thumbTimer)
    const { value: own } = shot
    if (own && !showcase.isVideo) thumbTimer = window.setTimeout(renewThumb, THUMB_AFTER, own.id, view.hour, view.weather)
  }
  /** The small picture of a shot shows its new weather too, if the camera is still there. */
  async function renewThumb(id: number, hour: number, weather: string) {
    const isStill = () => {
      const { value: own } = shot
      const here = studio.value?.here
      return own && here && isSame(own, here, 0.5) && !showcase.isVideo && !showcase.isPlaying && !showcase.job && own.id === id && own.hour === hour && (own.weather ?? 'clear') === weather
    }
    if (!isStill()) return
    const thumb = await studio.value!.snap()
    if (thumb && isStill()) change({ thumb }, 'sky')
  }

  /** On its way to a shot the camera isn't away from it, and while someone moves it nothing should jump around, so it only counts once it stands still. */
  let last: CameraView | null = null
  const looking = setInterval(() => {
    const { value: own } = current
    const here = studio.value?.here
    const goal = own && ('keys' in own ? own.keys[showcase.key] : own)
    if (!here || !goal || showcase.isPlaying || showcase.job || studio.value!.isGoing) {
      last = null
      showcase.isAway = false
      return
    }
    if (isSame(goal, here, 0.5)) showcase.isAway = false
    else if (last && isSame(last, here, 0.01)) {
      // A scene that was played ends at its last keyframe.
      const other = 'keys' in own ? own.keys.findIndex((x) => isSame(x, here, 0.5)) : -1
      if (other >= 0) showcase.key = other
      showcase.isAway = other < 0
    }
    last = here
  }, LOOK_EVERY)

  onUnmounted(() => {
    clearTimeout(thumbTimer)
    clearInterval(looking)
  })
}
