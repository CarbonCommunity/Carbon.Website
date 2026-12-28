import { computed, onScopeDispose, ref, shallowRef, toValue, watch } from 'vue'
import { toast } from '../../toasts'
import { cleanText } from './clean-head'
import type { Demo } from './demo'
import { LARGEST, LONGEST } from './limits'
import { Packer } from './packer'
import { DemoRecorder, type RecordingEnd } from './recorder'
import { seenClock } from './seen-clock'
import { checkStore, keeper } from './store'
import type { DemoOptions } from './use-demos'

/** Why a recording is over, for those who didn't end it themselves. */
const ENDS: Partial<Record<RecordingEnd | 'gone' | 'moved', string>> = {
  long: `The recording stopped by itself, as ${Math.round(LONGEST / 3_600_000)} hours is the longest a demo gets. It’s in the list.`,
  large: `The recording stopped by itself, as ${Math.round(LARGEST / 2 ** 20)} MB is the most a demo takes. It’s in the list.`,
  gone: 'The server doesn’t send anything anymore, so the recording stopped. It’s in the list.',
  moved: 'The map changed, so the recording stopped. It’s in the list.',
}

interface Around {
  list: () => Demo[]
  refresh: () => Promise<void>
  report: (error: unknown, or: string) => void
  /** Of the map that is open. Empty without one. */
  mapKey: () => string
  isPlaying: () => boolean
}

/** Records what the feed gets into the list of demos. */
export function useRecording({ feed, world, serverName, camera, isLive }: DemoOptions, { list, refresh, report, mapKey, isPlaying }: Around) {
  const recorder = shallowRef<DemoRecorder | null>(null)
  const recordedTime = ref(0)
  const recordedSize = ref(0)
  /** From the click until it runs, and from the last one until all of it is kept. */
  const isSettling = ref(false)
  let packer: Packer | null = null
  let seen: ReturnType<typeof seenClock> | null = null
  let timer: ReturnType<typeof setInterval> | undefined
  let isGone = false
  /** Of the map it records. */
  let recordedMap = ''

  const whyNoRecording = computed(() => {
    if (isPlaying()) return 'Close the demo to record.'
    if (!mapKey()) return 'Recording works once the map is there.'
    return toValue(isLive) ? '' : 'Recording works while the map shows live what happens on the server.'
  })

  function nextName() {
    const numbers = list().map((x) => Number(/^Demo (\d{1,6})$/.exec(x.name)?.[1] ?? 0))
    return `Demo ${Math.max(0, ...numbers) + 1}`
  }

  async function start() {
    if (recorder.value || isSettling.value || whyNoRecording.value) return
    isSettling.value = true
    try {
      await checkStore()
      await refresh()
      const info = toValue(world)
      // It can be over again by now.
      if (!info || whyNoRecording.value || isGone) return
      const { size, seed, worldName, level } = info
      packer = new Packer()
      // A page that goes to the background may be closed there.
      seen = seenClock(() => recorder.value?.save())
      const next = new DemoRecorder({
        feed,
        keeper,
        packer,
        camera: camera.get,
        about: { name: nextName(), server: cleanText(toValue(serverName)), world: { size, seed, worldName, level }, date: Date.now() },
        onEnd: (why) => void stop(why),
        now: seen.now,
      })
      recorder.value = next
      recordedMap = mapKey()
      recordedTime.value = recordedSize.value = 0
      timer = setInterval(() => {
        recordedTime.value = next.elapsed
        recordedSize.value = next.size
      }, 250)
    } catch (error) {
      report(error, 'The recording couldn’t start.')
    } finally {
      isSettling.value = false
    }
  }

  /** Keeps what there is. */
  async function stop(why: keyof typeof ENDS = 'stopped') {
    const { value: ending } = recorder
    if (!ending) return
    recorder.value = null
    isSettling.value = true
    clearInterval(timer)
    const id = await ending.stop()
    seen?.stop()
    packer?.stop()
    isSettling.value = false
    if (isGone) return
    await refresh()
    if (ending.problem) report(ending.problem, 'The recording stopped, as something went wrong.')
    const text = ending.problem ? (id === null ? '' : 'What was recorded until then is in the list.') : ENDS[why]
    if (text) toast('info', text)
  }

  watch([() => toValue(isLive), mapKey], ([isOn, key]) => {
    if (!isOn) void stop('gone')
    else if (key && key !== recordedMap) void stop('moved')
  })
  onScopeDispose(() => {
    isGone = true
    void stop()
  })

  return { isRecording: computed(() => recorder.value !== null), isSettling, recordedTime, recordedSize, whyNoRecording, toggleRecording: () => (recorder.value ? stop() : start()) }
}
