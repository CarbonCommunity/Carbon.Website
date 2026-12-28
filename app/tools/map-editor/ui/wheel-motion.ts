import { onScopeDispose, type Ref, ref, watch } from 'vue'

export interface Sweep {
  from: number
  to: number
}

/** The part that is picked covers this much of the way that is left each second, as an exponent. In a recording of the game it's 45 % a frame. */
const PACE = 35
/** Degrees it can be off and is there. */
const THERE = 0.05
/** The whole wheel jumps a little when another part is picked: how large it is then, one after the other. */
const BUMP = [1, 1.008, 1.025, 1.016, 1, 0.995, 1.005, 1]
const BUMP_MS = 120

const isCalm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
/** The short way around. */
const turnTo = (from: number, to: number) => ((((to - from) % 360) + 540) % 360) - 180

/** Moves the picked part of the wheel over to the next one, the way the game does. */
export function useWheelMotion(target: Ref<Sweep | null>, wheel: Ref<HTMLElement | null>) {
  const sweep = ref<Sweep | null>(target.value)
  let frame = 0
  let last = 0

  function step(now: number) {
    const { value: at } = sweep
    const { value: end } = target
    if (!at || !end) return void (frame = 0)
    const share = 1 - Math.exp((-PACE * Math.min(100, now - last)) / 1000)
    last = now
    const [from, to] = [turnTo(at.from, end.from), turnTo(at.to, end.to)]
    const isThere = Math.abs(from) < THERE && Math.abs(to) < THERE
    sweep.value = isThere ? end : { from: at.from + from * share, to: at.to + to * share }
    frame = isThere ? 0 : requestAnimationFrame(step)
  }

  watch(target, (end, before) => {
    // It opens with the part that is in the hand, and doesn't come from somewhere else.
    if (!end || !before || isCalm()) {
      sweep.value = end
      return
    }
    if (end.from === before.from && end.to === before.to) return
    wheel.value?.animate(BUMP.map((scale) => ({ scale })), { duration: BUMP_MS })
    if (frame) return
    last = performance.now()
    frame = requestAnimationFrame(step)
  }, { flush: 'post' })
  onScopeDispose(() => cancelAnimationFrame(frame))
  return sweep
}
