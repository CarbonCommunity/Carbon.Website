import { computed } from 'vue'
import type { Editor } from '../editor'
import { downloadText } from '../../lib/download'
import type { Vec3 } from '../format/world-file'
import { isBlockPath } from './blocks'
import { isFoundation, type Known } from './copypaste/read'
import { writeBase } from './copypaste/write'
import { type CustomPrefab, packed } from './custom-prefabs'
import type { MapDocument } from './document'

/** How far out of the ground every foundation of a base stands at least (m). */
const LEAST = 0.1
/** What is this close to the parts of a base belongs to it (m). */
const BESIDE = 0.3
/** What players and servers put down. The rest is part of the land, such as trees and ore. */
const PUT_DOWN = /^assets\/(prefabs|content)\//
/** Where CopyPaste has its bases, in the folder of a server. */
const FOLDER = 'carbon/data/copypaste'

const counted = (count: number, one: string, more = `${one}s`) => `${count.toLocaleString('en-US')} ${count === 1 ? one : more}`

/** Bases as a whole: all that belongs to one, how one stands on the land, and as files of CopyPaste. */
export class Bases {
  constructor(private readonly editor: Editor) {}

  readonly known: Known = {
    pathOf: (prefab) => this.editor.prefabs.pathOf(prefab),
    factsOf: (path) => this.editor.factsOf(path),
    isKnown: () => this.editor.prefabs.isKnown.value,
  }

  /** Whether there is a part of one among what is selected. */
  readonly isSelected = computed(() => this.editor.selected.value.some((x) => isBlockPath(this.editor.prefabs.pathOf(x.prefab))))

  has(prefab: CustomPrefab) {
    return prefab.objects.some((x) => isBlockPath(this.editor.prefabs.pathOf(x.prefab)))
  }

  private readonly feet = new WeakMap<CustomPrefab, Vec3[]>()

  /** Where the foundations of an own prefab are. None for one that brings its land along. */
  private feetOf(prefab: CustomPrefab) {
    let feet = this.feet.get(prefab)
    if (!feet) this.feet.set(prefab, (feet = prefab.land ? [] : prefab.objects.filter((x) => isFoundation(this.editor.prefabs.pathOf(x.prefab) ?? '')).map((x) => x.position)))
    return feet
  }

  /** How high an own prefab stands at a place, so that no foundation of it is under the ground. */
  heightAt(prefab: CustomPrefab, document: MapDocument, [x, y, z]: Vec3, turn: number, size: number) {
    const [sin, cos] = [Math.sin((turn * Math.PI) / 180) * size, Math.cos((turn * Math.PI) / 180) * size]
    let height = y
    for (const [a, b, c] of this.feetOf(prefab)) height = Math.max(height, document.heightAt(x + a * cos + c * sin, z + c * cos - a * sin) + LEAST - b * size)
    return height
  }

  isBase(prefab: CustomPrefab | null): prefab is CustomPrefab {
    return !!prefab && this.feetOf(prefab).length > 0
  }

  /** Selects all that belongs to the bases that a part of is selected. */
  async selectWhole() {
    const { editor } = this
    const document = editor.document.value
    if (!document) return
    await editor.blocks.load()
    const { built } = editor.blocks
    const waiting = editor.selected.value.flatMap((x) => built.get(x.key) ?? [...built.near(x.position, BESIDE)])
    const blocks = new Set(waiting.map((x) => x.key))
    for (let x = waiting.pop(); x; x = waiting.pop()) {
      for (const { to } of built.linksOf(x).flat()) {
        if (blocks.has(to.key)) continue
        blocks.add(to.key)
        waiting.push(to)
      }
    }
    const isBeside = (at: Vec3) => [...built.near(at, BESIDE)].some((x) => blocks.has(x.key))
    const beside = [...document.objects.values()].filter((x) => !built.get(x.key) && PUT_DOWN.test(editor.prefabs.pathOf(x.prefab) ?? '') && isBeside(x.position))
    const isEntity = await Promise.all(beside.map(async (x) => !!(await editor.factsOf(editor.prefabs.pathOf(x.prefab)!))?.entity))
    const all = new Set([...blocks, ...beside.filter((_, i) => isEntity[i]).map((x) => x.key)])
    // What it is wired to can stand farther away.
    const wires = [...document.logic.values()].filter((x) => x.kind === 'wire')
    for (let last = 0; last !== all.size; ) {
      last = all.size
      for (const { from, to } of wires) if (all.has(from) !== all.has(to)) all.add(from).add(to)
    }
    if (editor.document.value === document) editor.selectOnly(all)
  }

  /** Writes what is selected as a file of CopyPaste, or all of a prefab that is open by itself. */
  async save() {
    const { editor } = this
    const document = editor.document.value
    if (!document) return
    const { value: stage } = editor.stage
    const objects = stage ? [...document.objects.values()] : editor.selected.value
    if (!objects.length) throw new Error(stage ? 'There is nothing in it to save yet.' : 'Select a base first.')
    await this.download({ name: stage ? document.name.value : 'base', ...packed(objects, document.logic.values(), [0, 0, 0], (x) => editor.prefabs.shown(x)) })
  }

  async download(prefab: Pick<CustomPrefab, 'name' | 'objects' | 'logic'>) {
    if (!this.known.isKnown()) throw new Error('Open Rust’s folder first. Its files say what everything is called.')
    const { text, count, left } = await writeBase(prefab, this.known)
    // The command takes a name in one word.
    const name = prefab.name.trim().replace(/[\\/:*?"<>|\s]+/g, '-') || 'base'
    downloadText(`${name}.json`, text, 'application/json')
    this.editor.tell(`Saved ${counted(count, 'part')}. Put it into ${FOLDER}, then type /paste ${name}${left ? `. ${counted(left, 'object')} stayed behind, as servers don’t have them by themselves` : ''}`, 9000)
  }
}
