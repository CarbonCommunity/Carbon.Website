/** Further than this it is a drag, and not a click with a shaky hand. */
const FAR = 5
/** So close to an end of the strip it scrolls there, at most so far with each frame (px). */
const EDGE = 44
const PACE = 14

interface Drag {
  /** What scrolls while it is held near an end. */
  strip: HTMLElement
  /** How many there are, for the picture at the mouse. */
  count: number
  onStart: () => void
  /** What is below the pointer now, or null outside of the strip. */
  onOver: (target: Element | null, x: number, y: number) => void
  onEnd: (isDropped: boolean) => void
}

/** Starts with a press on a card or a folder of the strip. */
export function dragInStrip(event: PointerEvent, { strip, count, onStart, onOver, onEnd }: Drag) {
  // On touch screens a drag scrolls. The menu of each moves it there.
  if (event.button !== 0 || event.pointerType === 'touch' || event.ctrlKey || event.shiftKey || event.metaKey) return
  const card = event.currentTarget as HTMLElement
  let picture: HTMLElement | null = null
  let at = { x: event.clientX, y: event.clientY }
  let frame = 0

  const look = () => {
    const target = document.elementFromPoint(at.x, at.y)
    onOver(target && strip.contains(target) ? target : null, at.x, at.y)
  }
  const pull = (value: number, from: number, to: number) => Math.round((Math.max(0, value - to + EDGE) - Math.max(0, from + EDGE - value)) * (PACE / EDGE))
  const scroll = () => {
    const box = strip.getBoundingClientRect()
    if (at.y > box.top - EDGE && at.y < box.bottom + EDGE) {
      const [left, top] = [strip.scrollLeft, strip.scrollTop]
      strip.scrollLeft += Math.max(-PACE, Math.min(PACE, pull(at.x, box.left, box.right)))
      strip.scrollTop += Math.max(-PACE, Math.min(PACE, pull(at.y, box.top, box.bottom)))
      if (left !== strip.scrollLeft || top !== strip.scrollTop) look()
    }
    frame = requestAnimationFrame(scroll)
  }

  const move = (to: PointerEvent) => {
    at = { x: to.clientX, y: to.clientY }
    if (!picture) {
      if (Math.hypot(at.x - event.clientX, at.y - event.clientY) < FAR) return
      picture = card.cloneNode(true) as HTMLElement
      Object.assign(picture.style, { position: 'fixed', top: '0', left: '0', zIndex: '100', width: `${card.offsetWidth}px`, height: `${card.offsetHeight}px`, pointerEvents: 'none', opacity: '0.9' })
      if (count > 1) {
        const badge = document.createElement('b')
        badge.textContent = String(count)
        Object.assign(badge.style, { position: 'absolute', top: '4px', left: '4px', padding: '0 6px', background: 'var(--ember-deep)', color: '#fff' })
        picture.append(badge)
      }
      card.closest('.map-editor')!.append(picture)
      document.documentElement.style.cursor = 'grabbing'
      onStart()
      frame = requestAnimationFrame(scroll)
    }
    picture.style.transform = `translate(${at.x + 10}px, ${at.y + 10}px)`
    look()
  }

  const end = (isDropped: boolean) => {
    removeEventListener('pointermove', move)
    removeEventListener('pointerup', drop)
    removeEventListener('pointercancel', cancel)
    removeEventListener('keydown', press, true)
    cancelAnimationFrame(frame)
    if (!picture) return
    picture.remove()
    document.documentElement.style.cursor = ''
    // Letting go over the same card would click it.
    addEventListener('click', stop, true)
    setTimeout(() => removeEventListener('click', stop, true))
    onEnd(isDropped)
  }
  const stop = (click: Event) => {
    click.preventDefault()
    click.stopPropagation()
  }
  const drop = () => end(true)
  const cancel = () => end(false)
  const press = (key: KeyboardEvent) => {
    if (key.key !== 'Escape' || !picture) return
    key.preventDefault()
    key.stopImmediatePropagation()
    end(false)
  }
  addEventListener('pointermove', move)
  addEventListener('pointerup', drop)
  addEventListener('pointercancel', cancel)
  addEventListener('keydown', press, true)
}
