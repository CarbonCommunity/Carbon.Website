import './note-pins.css'
import type { Editor } from '../editor'
import type { Vec3 } from '../format/world-file'
import type { MapDocument } from '../model/document'
import { changeNote, type MapNote, noteName, notesIn } from '../model/notes'

/** From this far away a pin is only a speck (m). */
const FAR = 1800
/** How far around the mark a click still counts, as the mark is small (CSS pixels). */
const REACH = 11
const TALL = 22
/** The bar over the map, which what a pin says shouldn't go under. */
const BAR = 36

interface Stage {
  container: HTMLElement
  editor: Editor
  document: () => MapDocument | null
  onScreen: (at: Vec3) => { x: number; y: number; far: number } | null
  /** Where the pointer is, in CSS pixels. */
  pointer: () => { x: number; y: number }
}

interface Pin {
  note: MapNote
  element: HTMLElement
  /** On the screen, and null behind the camera. */
  at: { x: number; y: number; far: number } | null
  state: string
  label: HTMLElement
}

/** The notes of a map as pins over it. */
export class NotePins {
  private readonly pins = new Map<number, Pin>()
  private hovered: number | null = null
  private drag: { key: number; to: Vec3 | null } | null = null
  isDirty = true
  /** Off on foot and in pictures. */
  isVisible = true

  constructor(private readonly stage: Stage) {}

  private get isShown() {
    const { tool, view } = this.stage.editor
    return this.isVisible && (view.notes || tool.value === 'notes')
  }

  // ---------- The mouse ----------

  /** The pin under the pointer, the nearest if there are several. */
  private pinHere() {
    const { x, y } = this.stage.pointer()
    let best: Pin | null = null
    for (const pin of this.pins.values()) {
      const { at } = pin
      if (!at || Math.abs(x - at.x) > REACH || y > at.y + 6 || y < at.y - TALL) continue
      if (!best || at.far < best.at!.far) best = pin
    }
    return best
  }

  /** Takes the pin under the pointer. Gives how far its lower end is from there, or null without one. */
  down() {
    const pin = this.pinHere()
    if (!pin?.at) return null
    this.drag = { key: pin.note.key, to: null }
    const { x, y } = this.stage.pointer()
    return { x: pin.at.x - x, y: pin.at.y - y }
  }

  /** Whether the press was for a pin. */
  up(isDrag: boolean, spot: Vec3 | null) {
    const { drag } = this
    const { editor } = this.stage
    this.drag = null
    if (!drag) return false
    editor.notes.key = drag.key
    const to = spot ?? drag.to
    if (isDrag && to) changeNote(editor, drag.key, 'Move note', { position: to })
    return true
  }

  // ---------- Every frame ----------

  /** `canHover` is whether the pointer is over the map and free. */
  update(spot: Vec3 | null, canHover: boolean, isDrag: boolean) {
    if (this.isDirty) this.rebuild()
    const { container, editor } = this.stage
    const { isShown, drag } = this
    if (drag && isDrag && spot) drag.to = spot
    for (const pin of this.pins.values()) {
      const moved = drag?.key === pin.note.key ? drag.to : null
      pin.at = isShown ? this.stage.onScreen(moved ?? pin.note.position) : null
    }
    const isTool = editor.tool.value === 'notes'
    const hovered = drag?.key ?? (canHover && (isTool || editor.tool.value === 'select') ? this.pinHere()?.note.key ?? null : null)
    if (hovered !== this.hovered && (isTool || !container.style.cursor)) container.style.cursor = isTool && hovered !== null ? 'pointer' : ''
    this.hovered = hovered
    for (const pin of this.pins.values()) this.place(pin, isTool && editor.notes.key === pin.note.key, isDrag && !!drag)
  }

  private place(pin: Pin, isPicked: boolean, isMoving: boolean) {
    const { element, label, at, note } = pin
    if (element.hidden !== !at) element.hidden = !at
    if (!at) return
    const isOpen = !isMoving && (isPicked || this.hovered === note.key)
    const state = `note-pin${isPicked ? ' picked' : ''}${isOpen ? ' open' : at.far > FAR && !isPicked ? ' far' : ''}${isOpen && at.y - label.offsetHeight - 25 < BAR ? ' below' : ''}`
    if (state !== pin.state) element.className = pin.state = state
    element.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px)`
  }

  private rebuild() {
    this.isDirty = false
    const document = this.stage.document()
    const notes = new Map((document ? notesIn(document.logic.values()) : []).map((x) => [x.key, x]))
    for (const [key, { note, element }] of this.pins) {
      if (notes.get(key) === note) continue
      element.remove()
      this.pins.delete(key)
    }
    for (const [key, note] of notes) if (!this.pins.has(key)) this.pins.set(key, this.make(note))
  }

  private make(note: MapNote): Pin {
    const element = window.document.createElement('div')
    element.hidden = true
    element.style.setProperty('--note', note.color)
    element.appendChild(window.document.createElement('i'))
    const label = element.appendChild(window.document.createElement('div'))
    // Never as HTML: a map can come from anyone.
    label.appendChild(window.document.createElement('b')).textContent = noteName(note)
    label.appendChild(window.document.createElement('p')).textContent = note.title ? note.text.trim() : note.text.trim().split('\n').slice(1).join('\n')
    this.stage.container.append(element)
    return { note, element, at: null, state: '', label }
  }

  dispose() {
    for (const { element } of this.pins.values()) element.remove()
    this.pins.clear()
  }
}
