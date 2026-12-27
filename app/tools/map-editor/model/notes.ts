import type { Editor } from '../editor'
import type { Vec3 } from '../format/world-file'

/** Something written down at a place on the map, for whoever works on it. The game and Carbon pass over it. */
export interface MapNote {
  key: number
  kind: 'note'
  position: Vec3
  title: string
  text: string
  color: string
}

export type NoteFile = Pick<MapNote, 'position' | 'title' | 'text' | 'color'>

export const NOTE_COLORS = [
  { name: 'Yellow', color: '#e8c93f' },
  { name: 'Red', color: '#e0584a' },
  { name: 'Green', color: '#7fb84e' },
  { name: 'Blue', color: '#4aa8e0' },
  { name: 'Purple', color: '#a678e8' },
  { name: 'White', color: '#e9e8e1' },
]
export const LONGEST_TITLE = 60
export const LONGEST_NOTE = 2000

export const notesIn = (items: Iterable<{ kind: string }>) => [...items].filter((x): x is MapNote => x.kind === 'note')

/** What to call it in lists and on its pin. */
export const noteName = ({ title, text }: Pick<MapNote, 'title' | 'text'>) => title || text.trim().split('\n')[0].slice(0, LONGEST_TITLE) || 'Note'

export const noteFile = ({ position, title, text, color }: MapNote): NoteFile => ({ position: position.map((x) => Math.round(x * 1000) / 1000) as Vec3, title, text, color })

/** Files can come from anywhere, so only what makes sense. */
export function readNotes(value: unknown): NoteFile[] {
  if (!Array.isArray(value)) return []
  const text = (x: unknown, most: number) => (typeof x === 'string' ? x.slice(0, most) : '')
  return value.flatMap((x): NoteFile[] => {
    const at = x?.position
    if (!Array.isArray(at) || at.length !== 3 || !at.every((v) => Number.isFinite(v))) return []
    return [{ position: at as Vec3, title: text(x.title, LONGEST_TITLE), text: text(x.text, LONGEST_NOTE), color: /^#[\da-f]{6}$/i.test(x.color) ? x.color : NOTE_COLORS[0].color }]
  })
}

export function pickedNote({ notes, document }: Editor): MapNote | null {
  const item = notes.key === null ? null : document.value?.logic.get(notes.key)
  return item?.kind === 'note' ? item : null
}

/** Pins an empty one there, to be written in the panel. */
export function addNote(editor: Editor, position: Vec3) {
  const document = editor.document.value!
  const note: MapNote = { key: document.nextKey(), kind: 'note', position, title: '', text: '', color: editor.notes.color }
  document.edit('Add note', () => document.change('logic', [note]))
  editor.tool.value = 'notes'
  editor.notes.key = note.key
}

export function changeNote(editor: Editor, key: number, name: string, change: Partial<NoteFile>) {
  const document = editor.document.value
  const note = document?.logic.get(key)
  // Someone else who edits the map may have deleted it meanwhile.
  if (note?.kind === 'note') document!.edit(name, () => document!.change('logic', [{ ...note, ...change }]))
}

export function removeNote(editor: Editor) {
  const note = pickedNote(editor)
  if (!note) return
  editor.document.value!.edit('Delete note', () => editor.document.value!.change('logic', [], [note.key]))
  editor.notes.key = null
}

export function lookAtNote(editor: Editor, note: MapNote) {
  editor.tool.value = 'notes'
  editor.notes.key = note.key
  editor.focus(note.position, 60)
}
