import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { toast } from '../../toasts'
import { worldKey } from '../camera-memory'
import type { Demo } from './demo'
import { Packer } from './packer'
import { DemoPlayer } from './player'
import { readPart } from './store'
import type { DemoOptions } from './use-demos'

export const SPEEDS = [0.25, 0.5, 1, 2, 4, 8]
/** How far the arrow keys and their buttons go (ms). */
export const JUMP = 10_000

interface Around {
  report: (error: unknown, or: string) => void
  mapKey: () => string
}

/** Plays a demo on the map, in place of what the server sends. */
export function usePlaying({ feed, hold, camera }: DemoOptions, { report, mapKey }: Around) {
  const playing = shallowRef<Demo | null>(null)
  /** The time goes on: it isn't paused. */
  const isRunning = ref(false)
  /** The next part isn't there yet. */
  const isWaiting = ref(false)
  const time = ref(0)
  const speed = ref(1)
  /** How fast it goes right now: a video is made at its own speed, whatever is set. */
  const pace = ref(1)
  const isLooping = ref(false)
  /** The camera goes where the one went that recorded it. */
  const isFollowing = ref(false)
  let player: DemoPlayer | null = null
  let packer: Packer | null = null
  let frame = 0
  let lastFrame = 0
  /** Something is made of it: where it was then, and whether its time only goes on with `step`. */
  let lent: { at: number; isStepped: boolean } | null = null
  let lending = 0

  function show(isExact = true) {
    if (!player) return
    isRunning.value = player.isRunning
    isWaiting.value = player.isWaiting
    // Nobody sees less than that, and the bar would be made anew for every frame.
    if (isExact || !player.isRunning || Math.abs(player.time - time.value) >= 100) time.value = player.time
  }

  function moveCamera() {
    const pose = isFollowing.value && player?.pose
    if (pose) camera.set(pose)
  }

  function onFrame(now: number) {
    if (!player) return
    frame = requestAnimationFrame(onFrame)
    if (isFollowing.value && camera.isTaken()) isFollowing.value = false
    if (lent?.isStepped) return void (lastFrame = now)
    const wasRunning = player.isRunning
    // Can close it, when a part is broken.
    player.update(now - lastFrame)
    lastFrame = now
    if (!wasRunning) return
    moveCamera()
    show(false)
  }

  /** Starts it from the beginning, with the camera where it was then. */
  async function play(demo: Demo) {
    if (!playing.value) hold(true)
    putAway()
    feed.clear()
    const mine = (packer = new Packer())
    const next = (player = new DemoPlayer(demo, async (index) => mine.unpack(await readPart(demo.id, index), demo.parts[index].raw), feed, (error) => {
      close()
      report(error, 'This demo can’t be played.')
    }))
    next.speed = pace.value = speed.value
    next.isLooping = isLooping.value
    playing.value = demo
    isFollowing.value = demo.pose !== null
    if (demo.pose) camera.set(demo.pose)
    await seek(0)
    if (player !== next) return
    next.play()
    lastFrame = performance.now()
    frame = requestAnimationFrame(onFrame)
    show()
  }

  function putAway() {
    cancelAnimationFrame(frame)
    player?.close()
    packer?.stop()
    player = packer = null
    lent = null
    pace.value = 1
  }

  /** Back to what the server sends. */
  function close() {
    if (!playing.value) return
    putAway()
    playing.value = null
    isRunning.value = isWaiting.value = isFollowing.value = false
    time.value = 0
    feed.clear()
    hold(false)
  }

  async function seek(to: number) {
    const current = player
    if (!current) return
    const isThere = current.seek(to)
    show()
    await isThere
    if (current !== player) return
    moveCamera()
    show()
  }

  function togglePlay() {
    if (player?.isRunning) player.pause()
    else player?.play()
    show()
  }

  /** From here on a video is made of it, or scenes are played over it as they would be in one: at its own speed, and seen by their camera. */
  async function lend(isStepped: boolean) {
    const current = player
    if (!current) return
    const mine = ++lending
    isFollowing.value = false
    // It may be on its way somewhere.
    await current.step(0)
    if (current !== player || mine !== lending) return
    lent = { at: current.time, isStepped }
    current.speed = pace.value = 1
    if (isStepped) current.pause()
    else if (!current.isAtEnd) current.play()
    show()
  }

  /** Lets so much time pass (ms). Fails when that can't be played. */
  async function step(ms: number) {
    const current = player
    await current?.step(ms)
    if (current !== player) throw new Error('The rest of the demo can’t be played.')
    show(false)
  }

  /** Back to where it was, and paused, so the next video begins there too. */
  async function takeBack() {
    lending++
    if (!player || !lent) return
    const { at } = lent
    lent = null
    player.pause()
    player.speed = pace.value = speed.value
    if (player.time === at) show()
    else await seek(at)
  }

  function follow() {
    isFollowing.value = true
    moveCamera()
  }

  watch(speed, (value) => player && !lent && (player.speed = pace.value = value))
  watch(isLooping, (value) => player && (player.isLooping = value))
  watch(mapKey, (key) => {
    // While the server is gone there is none for a moment.
    if (!playing.value || !key || key === worldKey(playing.value.world)) return
    close()
    toast('info', 'The map changed, so the demo was closed.')
  })
  onScopeDispose(putAway)

  return {
    playing,
    isPlaying: computed(() => playing.value !== null),
    isRunning,
    isWaiting,
    time,
    speed,
    pace,
    isLooping,
    isFollowing,
    play,
    close,
    togglePlay,
    seek,
    jump: (by: number) => seek(time.value + by),
    follow,
    lend,
    step,
    takeBack,
    /** For when someone moves the camera themselves. */
    letGo: () => void (isFollowing.value = false),
  }
}
