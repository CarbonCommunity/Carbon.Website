import { computed, type MaybeRefOrGetter, onScopeDispose, reactive, toValue, watch } from 'vue'
import { worldKey } from '../camera-memory'
import type { LiveFeed } from '../live/live-feed'
import type { Pose } from '../render/navigation'
import type { MapWorldInfo } from '../world/map-data'
import type { Demo } from './demo'
import { useDemoList } from './use-demo-list'
import { usePlaying } from './use-playing'
import { useRecording } from './use-recording'

export interface DemoOptions {
  feed: LiveFeed
  /** Stops what the server sends for as long as a demo plays. */
  hold: (isHeld: boolean) => void
  world: MaybeRefOrGetter<MapWorldInfo | null>
  serverName: MaybeRefOrGetter<string>
  camera: {
    get(): Pose | null
    /** Also ends walking. */
    set(pose: Pose): void
    /** Something else has it right now: someone walks, or it flies somewhere. */
    isTaken(): boolean
  }
  /** The server sends what happens. Recording needs that, and ends without it. */
  isLive: MaybeRefOrGetter<boolean>
}

/** Records what the live map shows, and plays it back. DemosPanel.vue and DemoBar.vue show what is in here. */
export function useDemos(options: DemoOptions) {
  let isGone = false
  onScopeDispose(() => (isGone = true))
  const mapKey = () => {
    const info = toValue(options.world)
    return info ? worldKey(info) : ''
  }

  const { report, ...kept } = useDemoList(() => isGone)
  const { play, ...player } = usePlaying(options, { report, mapKey })
  const { list, refresh, problem } = kept
  const { playing, close } = player
  const recording = useRecording(options, { list: () => list.value, refresh, report, mapKey, isPlaying: () => playing.value !== null })
  const { isRecording, isSettling } = recording

  const isOfThisMap = ({ world }: Demo) => worldKey(world) === mapKey()

  /** Renamed or deleted, here or in another tab. */
  watch(list, (all) => {
    if (!playing.value) return
    const same = all.find((x) => x.id === playing.value!.id)
    if (same) playing.value = same
    else close()
  })

  return reactive({
    ...kept,
    ...player,
    ...recording,
    hasMap: computed(() => mapKey() !== ''),
    isOfThisMap,
    toggleRecording: () => {
      problem.value = ''
      return recording.toggleRecording()
    },
    play: async (demo: Demo) => {
      if (isRecording.value || isSettling.value || !isOfThisMap(demo)) return
      problem.value = ''
      await play(demo)
    },
  })
}

export type Demos = ReturnType<typeof useDemos>
