/** Further than this it is a drag, and not a click with a shaky hand. */
const FAR = 5

/** What a card stands for, on its way over the map. */
export interface CardDrag {
  onStart: () => void
  /** Gives whether the map shows it now, instead of the card. */
  onOver: (event: PointerEvent) => boolean
  /** Null when it wasn't dropped. */
  onEnd: (event: PointerEvent | null) => void
}

/** Starts with a press on a card in the library. Moving it over the map shows there what it is of, and letting go places it. */
export function dragCard(event: PointerEvent, { onStart, onOver, onEnd }: CardDrag) {
  // On touch screens a drag scrolls the list.
  if (event.button !== 0 || event.pointerType === 'touch') return
  const card = event.currentTarget as HTMLElement
  let picture: HTMLElement | null = null

  const move = (to: PointerEvent) => {
    if (!picture) {
      if (Math.hypot(to.clientX - event.clientX, to.clientY - event.clientY) < FAR) return
      picture = card.cloneNode(true) as HTMLElement
      Object.assign(picture.style, { position: 'fixed', top: '0', left: '0', zIndex: '100', width: `${card.offsetWidth}px`, height: `${card.offsetHeight}px`, pointerEvents: 'none' })
      card.closest('.map-editor')!.append(picture)
      document.documentElement.style.cursor = 'grabbing'
      onStart()
    }
    // Until its model is there, the picture stays with the mouse.
    picture.style.visibility = onOver(to) ? 'hidden' : 'visible'
    picture.style.transform = `translate(${to.clientX + 10}px, ${to.clientY + 10}px)`
  }

  const end = (at: PointerEvent | null) => {
    removeEventListener('pointermove', move)
    removeEventListener('pointerup', drop)
    removeEventListener('pointercancel', cancel)
    removeEventListener('keydown', press, true)
    if (!picture) return
    picture.remove()
    document.documentElement.style.cursor = ''
    // Letting go over the same card would click it.
    addEventListener('click', stop, true)
    setTimeout(() => removeEventListener('click', stop, true))
    onEnd(at)
  }
  const stop = (click: Event) => {
    click.preventDefault()
    click.stopPropagation()
  }
  const drop = (at: PointerEvent) => end(at)
  const cancel = () => end(null)
  const press = (key: KeyboardEvent) => {
    if (key.key !== 'Escape') return
    key.preventDefault()
    key.stopImmediatePropagation()
    end(null)
  }
  addEventListener('pointermove', move)
  addEventListener('pointerup', drop)
  addEventListener('pointercancel', cancel)
  addEventListener('keydown', press, true)
}
