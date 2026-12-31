import type { CameraView } from '../../../map-editor/model/showcase'
import type { Happening } from '../../../map-editor/model/showcase-host'
import type { Demos } from '../demos/use-demos'
import type { LiveView, useLive } from '../live/use-live'
import type { MapTools } from '../render/map-tools'

/** The server tells of small things only this close to where it looks, so it looks again after so much of the way (m). */
const APART = 90
/** What moves is drawn a bit behind, and has nowhere to go at first (s). A demo runs so long before a video of it starts. */
const RUN_IN = 0.2
const RUN_IN_STEPS = 6
/** A flight over the whole map has them farther apart. */
const MOST_PLACES = 24

interface Around {
  live: ReturnType<typeof useLive>
  demos: Demos
  tools: () => MapTools | null
  /** Where the server has to look for all that shows in a view. Null while there is no map. */
  placeOf: (view: CameraView) => LiveView | null
}

/** Where it has to be looked for what is on the server, along the way of the camera. */
function placesOn(way: LiveView[]) {
  const places: LiveView[] = []
  for (const at of way) {
    const last = places.at(-1)
    if (!last || Math.hypot(at.x - last.x, at.y - last.y, at.z - last.z) > APART) places.push(at)
  }
  if (places.length <= MOST_PLACES) return places
  return Array.from({ length: MOST_PLACES }, (_, i) => places[Math.round((i * (places.length - 1)) / (MOST_PLACES - 1))])
}

/**
 * What goes on on the map while pictures and videos are made of it, which takes longer than what they show. What is live stands still.
 * A demo goes on along with the video, and is back where it was afterwards.
 */
export function happeningOn({ live, demos, tools, placeOf }: Around): Happening {
  async function pass(seconds: number) {
    if (!demos.isPlaying) return
    tools()?.live?.pass(seconds)
    await demos.step(seconds * 1000)
  }

  return {
    async hold() {
      tools()?.live?.freeze(true)
      if (demos.isPlaying) await demos.lend(true)
      else live.keep(true)
    },
    async arrive(way, signal) {
      if (demos.isPlaying) return
      for (const at of placesOn(way.flatMap((x) => placeOf(x) ?? []))) await live.visit(at, signal)
    },
    async begin() {
      for (let i = 0; i < RUN_IN_STEPS; i++) await pass(RUN_IN / RUN_IN_STEPS)
    },
    pass,
    release() {
      tools()?.live?.freeze(false)
      live.keep(false)
      void demos.takeBack()
    },
    play: () => void demos.lend(false),
    stop: () => void demos.takeBack(),
  }
}
