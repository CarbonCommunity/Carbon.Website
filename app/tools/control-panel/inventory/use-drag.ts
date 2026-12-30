import { onScopeDispose, ref } from 'vue'
import type { Container, Slot } from '../../server/calls'
import type { InventoryState } from './use-inventory'

/** How far the pointer goes before it's a drag and not a click (px). */
const SLACK = 5
const [LEFT, MIDDLE, RIGHT] = [0, 1, 2]

/** What an element under the pointer takes, as `main:3`. */
export const placeOf = ({ container, position }: Slot) => `${container}:${position}`

function slotOf(place: string): Slot {
  const at = place.lastIndexOf(':')
  return { container: place.slice(0, at) as Container, position: Number(place.slice(at + 1)) }
}

/**
 * Dragging the way the game does it: the left mouse button takes all of it, the middle one half, the right one a single
 * piece. Without going anywhere, the right one sends it to the other side. Fingers scroll instead, and have the Move button.
 */
export function useDrag({ canMove, itemAt, lift, drop, letGo, lifted, over, send }: InventoryState) {
  /** Where the pointer is while it carries something. */
  const pointer = ref({ x: 0, y: 0 })
  /** The click that comes after a drag isn't one. */
  let wasDragged = false
  let stop: (() => void) | undefined

  /** `most` is how many the left button takes. */
  function grab(event: PointerEvent, slot: Slot, most?: number) {
    wasDragged = false
    const item = itemAt(slot)
    if (event.pointerType === 'touch' || !item || stop) return
    const { button, clientX, clientY, pointerId } = event
    if (![LEFT, MIDDLE, RIGHT].includes(button)) return
    const amount = { [LEFT]: most ?? item.amount, [MIDDLE]: Math.ceil(item.amount / 2), [RIGHT]: 1 }[button]!

    const move = (now: PointerEvent) => {
      if (now.pointerId !== pointerId) return
      if (!lifted.value) {
        if (Math.hypot(now.clientX - clientX, now.clientY - clientY) < SLACK) return
        if (!lift(slot, amount)) return stop?.()
        wasDragged = true
      }
      pointer.value = { x: now.clientX, y: now.clientY }
      const place = document.elementFromPoint(now.clientX, now.clientY)?.closest<HTMLElement>('[data-place]')?.dataset.place
      const next = place ? slotOf(place) : null
      over.value = next && canMove(next.container) ? next : null
    }
    const up = (now: PointerEvent) => {
      if (now.pointerId !== pointerId) return
      const isDrag = !!lifted.value
      stop?.()
      setTimeout(() => (wasDragged = false))
      if (isDrag) drop()
      else if (button === RIGHT) void send(slot)
    }
    const cancel = () => {
      stop?.()
      letGo()
    }
    stop = () => {
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', up)
      removeEventListener('pointercancel', cancel)
      removeEventListener('blur', cancel)
      stop = undefined
    }
    addEventListener('pointermove', move)
    addEventListener('pointerup', up)
    addEventListener('pointercancel', cancel)
    addEventListener('blur', cancel)
  }

  /** Whether a click is one, and not the end of a drag. */
  function isClick() {
    const is = !wasDragged
    wasDragged = false
    return is
  }

  /** Puts back what the pointer carries. Says whether there was something. */
  function cancel() {
    if (!lifted.value) return false
    stop?.()
    letGo()
    return true
  }

  onScopeDispose(() => stop?.())
  return { pointer, grab, isClick, cancel }
}

export type Drag = ReturnType<typeof useDrag>
