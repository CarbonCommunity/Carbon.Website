import type { AssetClient } from '../../rust-files/client'
import type { MapCheck } from '../check/checker'
import type { Editor } from '../editor'
import type { FileHandle } from '../format/file-handle'
import type { AiAnswer, MapAi } from '../model/desktop'
import type { MapDocument } from '../model/document'
import type { MapKeeper } from '../model/keeper'
import type { GroundLayer } from '../render/ground-layer'
import type { EditorView } from '../render/view'
import type { Limits } from '../terrain/brush'

/** What goes back to the AI. */
export type Answer = Omit<AiAnswer, 'isError'>

/** Why something can't be done, in words the AI can go by. */
export class Refusal extends Error {}

/** What the page has to tell and do. */
export interface Page {
  editor: Editor
  check: MapCheck
  view: () => EditorView | null
  keeper: () => MapKeeper | null
  /** The file the open map came from or was saved to. */
  place: () => { handle: FileHandle | null; fileTime?: number }
  /** A map is being opened, made or saved. */
  isBusy: () => boolean
  /** As Ctrl S does. Gives what went wrong. */
  save: () => Promise<string>
  fileFor: MapAi['fileFor']
}

/** Rust's own files, or a word about how to get them. */
export function filesOf({ editor }: Desk): AssetClient {
  const { value: client } = editor.client
  if (!client || !editor.prefabs.isKnown.value) throw new Refusal('Rust’s folder isn’t open in the editor, so it doesn’t know the game’s prefabs. Ask the person to open it with “Show Rust’s models”, at the top left of the map.')
  return client
}

/** What the commands work with: the open map and everything around it. */
export interface Desk {
  editor: Editor
  document: MapDocument
  view: EditorView
  ground: GroundLayer
  check: MapCheck
  page: Page
  /** Does one step that can be undone. The land is ready for brushes in it, also after each `yield`. Gives whether anything changed. */
  step: (name: string, work: () => Generator<void>) => Promise<boolean>
  /** Whether the newest step was made here. */
  isOwnStep: () => boolean
}

/** How long somebody may be in the middle of a change before the AI is told to come back (ms). */
const PATIENCE = 30_000

export async function waitUntilFree(document: MapDocument) {
  const end = performance.now() + PATIENCE
  while (document.isOpen) {
    const left = end - performance.now()
    if (left <= 0) throw new Refusal('The person is in the middle of a change. Try again in a moment.')
    await new Promise<void>((resolve) => {
      document.whenFree(resolve)
      setTimeout(resolve, left)
    })
  }
}

/** Makes steps, and remembers which ones they were. */
export function stepsOn(document: MapDocument, ground: GroundLayer, own: WeakSet<object>): Desk['step'] {
  return async (name, work) => {
    await waitUntilFree(document)
    const before = document.newest.step
    try {
      let made: object | null = null
      await document.editSlowly(name, function* () {
        ground.settle()
        for (const _ of work()) {
          yield
          // Somebody may be looking at a stamp meanwhile, and that would end up in the land.
          ground.settle()
        }
      }, (step) => (made = step))
      if (made) own.add(made)
      return !!made
    } catch (ex) {
      // Half of a change is worse than none.
      if (document.newest.step !== before) document.undo()
      throw ex
    }
  }
}

export type Place = [x: number, z: number]

/** Somewhere on the map, or a word about where that ends. */
export function onMap({ size }: MapDocument, [x, z]: Place): Place {
  const half = size / 2
  if (Math.abs(x) <= half && Math.abs(z) <= half) return [x, z]
  throw new Refusal(`${round(x)}, ${round(z)} is outside of the map, which goes from ${-half} to ${half}.`)
}

export interface Only {
  min_height?: number
  max_height?: number
  min_slope?: number
  max_slope?: number
}

export const limitsOf = (only: Only = {}): Limits => ({ isOn: Object.values(only).some((x) => x !== undefined), minHeight: only.min_height ?? -500, maxHeight: only.max_height ?? 500, minSlope: only.min_slope ?? 0, maxSlope: only.max_slope ?? 90, fade: 0.1 })

/** Degrees. */
export const slopeAt = (document: MapDocument, x: number, z: number) => (Math.acos(Math.min(1, document.normalAt(x, z)[1])) * 180) / Math.PI

export const round = (value: number) => (Math.abs(value) >= 1000 ? Math.round(value) : Math.round(value * 10) / 10)
export const counted = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`
