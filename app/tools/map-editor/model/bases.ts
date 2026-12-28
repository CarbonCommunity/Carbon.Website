import { computed } from 'vue'
import type { Editor } from '../editor'
import { downloadText } from '../../lib/download'
import type { Vec3 } from '../format/world-file'
import { isBlockPath } from './blocks'
import { isFoundation, type Known } from './copypaste/read'
import { writeBase } from './copypaste/write'
import { type CustomPrefab, packed } from './custom-prefabs'
import type { MapDocument } from './document'
import type { MapObject } from './objects'
import { type Upkeep, upkeepOf } from './upkeep'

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
    const all = await this.wholeOf(document, editor.selected.value)
    if (editor.document.value === document) editor.selectOnly(all)
  }

  /** What the last answer was about, for when the block that was built last is taken away. */
  private last: { document: MapDocument; keys: Set<number> } | null = null

  /** What the base that is selected costs to keep, or the one that was built on last. Null without one. */
  async upkeep(): Promise<Upkeep | null> {
    const { editor } = this
    const document = editor.document.value
    if (!document) return null
    await editor.blocks.load()
    let objects = [...document.objects.values()]
    if (!editor.stage.value) {
      const { built } = editor.blocks
      const known = this.last?.document === document ? [...this.last.keys] : []
      const key = [editor.build.latest ?? -1, ...known].find((x) => built.get(x))
      const from = this.isSelected.value ? editor.selected.value : key === undefined ? [] : [document.objects.get(key)!]
      const keys = await this.wholeOf(document, from)
      this.last = { document, keys }
      objects = objects.filter((x) => keys.has(x.key))
    }
    const parts = await Promise.all(objects.map(async ({ key, prefab }) => {
      const block = editor.blocks.blockOf(prefab)
      const facts = await editor.factsOf(editor.prefabs.pathOf(prefab) ?? '')
      const cost = block && editor.blocks.lookIn(block, editor.optionsOf(key)).cost.map((x) => ({ item: x.shortName, amount: x.amount }))
      return facts?.upkeep ? { upkeep: facts.upkeep, cost } : null
    }))
    return upkeepOf(parts.filter((x) => x !== null))
  }

  /** The keys of all that belongs to the same bases as these. */
  private async wholeOf(document: MapDocument, from: MapObject[]) {
    const { editor } = this
    await editor.blocks.load()
    const { built } = editor.blocks
    const waiting = from.flatMap((x) => built.get(x.key) ?? [...built.near(x.position, BESIDE)])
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
    return all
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
    const saved = `Saved ${counted(count, 'part')}. Put it into ${FOLDER}, then type /paste ${name}`
    this.editor.tell(left ? `${saved}. ${counted(left, 'object')} stayed behind, as servers don’t have them by themselves` : saved, 9000)
  }
}
