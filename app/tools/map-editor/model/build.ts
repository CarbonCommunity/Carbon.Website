import { computed, reactive, shallowReactive, shallowRef } from 'vue'
import type { AssetClient } from '../../rust-files/client'
import { RAISED } from '../../building/placing'
import { drawnPicture } from '../../rust-files/render/drawn-picture'
import type { Block, BlockLook } from '../../rust-files/building/blocks'
import type { Vec3 } from '../format/world-file'
import type { BlockSettings, Blocks } from './blocks'
import type { MapDocument } from './document'
import type { ObjectOptions } from './logic'
import type { MapObject } from './objects'
import { prefabId } from '../../server/protocol'

/** The building plan puts blocks down, the hammer changes the ones there are. */
export type BuildMode = 'plan' | 'hammer'

export interface Slice {
  id: string
  name: string
  about: string
  /** The path of its picture in the game's files. */
  icon: string
  cost: BlockLook['cost']
  /** How much of the wheel it takes, next to the others. */
  size: number
  /** For a grade: what Q and E go through. */
  grade?: number
}

/** The wheel, as long as it is open. */
export interface Wheel {
  kind: 'blocks' | 'grades'
  slices: Slice[]
  picked: number
  /** The block it is about, for the hammer. */
  key: number | null
  /** On foot the mouse is hidden: this is how far it went from the middle (pixels). */
  pull: { x: number; y: number } | null
}

const GRADES = ['Twigs', 'Wood', 'Stone', 'Metal', 'Armored']
/** The game gives these less room in its menu. */
const NARROW = /foundation\.steps|\/ramp\/|frame\.prefab$|stairs|roof/
const WIDE = /wall\.frame/
const ICONS = { twigs: 'assets/icons/construction.png', rotate: 'assets/icons/rotate.png', demolish: 'assets/icons/demolish.png' }
const round = (at: readonly number[]) => at.map((x) => Math.round(x * 10000) / 10000) as Vec3

/** What the Build tool has in its hand. */
export class Build {
  readonly state = reactive({
    mode: 'plan' as BuildMode,
    /** The path of the block. */
    path: 'assets/prefabs/building core/foundation/foundation.prefab',
    grade: 2,
    /** The skin that was used last of each grade. */
    skins: ['0', '0', '0', '0', '0'],
    color: 1,
    /** How often it was turned. */
    turns: 0,
    /** How far out of the ground the first foundation stands (m). */
    lift: RAISED,
    /** Puts blocks anywhere, whatever the game would say. */
    isFree: false,
  })
  /** Why the block can't go where it is shown. */
  readonly problem = shallowRef('')
  readonly wheel = shallowRef<Wheel | null>(null)
  /** By their path, once they were read. */
  readonly pictures = shallowReactive(new Map<string, string>())
  private client: AssetClient | null = null

  constructor(private readonly blocks: Blocks) {}

  /** The blocks in the menu, without those that only go the other way around. */
  readonly menu = computed(() => this.blocks.catalog.value.filter((x) => !x.isMirror))
  readonly block = computed(() => this.blocks.catalog.value.find((x) => x.path === this.state.path) ?? this.menu.value[0] ?? null)
  readonly look = computed(() => (this.block.value ? this.blocks.lookIn(this.block.value, this.settings.value) : null))
  readonly settings = computed<BlockSettings>(() => this.settingsWith(this.state.grade, this.state.skins[this.state.grade]))

  settingsWith(grade: number, skin: string): BlockSettings {
    const color = this.blocks.paintOf(this.blocks.catalog.value[0]?.looks.find((x) => x.grade === grade && x.skin === skin)?.path) ? this.state.color : undefined
    return { skin: skin === '0' ? undefined : skin, device: { grade, ...(color ? { color } : {}) } }
  }

  /** Reads what the wheel and the panel show. */
  async open(client: AssetClient) {
    if (client !== this.client) {
      this.client = client
      this.forget()
    }
    await this.blocks.load()
    const paths = new Set([...Object.values(ICONS), ...this.blocks.catalog.value.map((x) => x.icon), ...(this.blocks.catalog.value[0]?.looks ?? []).map((x) => x.icon)])
    await Promise.all([...paths].map((x) => this.readPicture(client, x)))
  }

  private async readPicture(client: AssetClient, path: string) {
    if (!path || this.pictures.has(path)) return
    const picture = await client.picture(path, 256).catch(() => null)
    const blob = picture && (await drawnPicture(picture))
    if (blob && client === this.client && !this.pictures.has(path)) this.pictures.set(path, URL.createObjectURL(blob))
  }

  private forget() {
    for (const url of this.pictures.values()) URL.revokeObjectURL(url)
    this.pictures.clear()
  }

  dispose() {
    this.client = null
    this.wheel.value = null
    this.forget()
  }

  take(path: string) {
    this.state.path = path
    this.state.turns = 0
    this.state.mode = 'plan'
  }

  setLook({ grade, skin }: Pick<BlockLook, 'grade' | 'skin'>) {
    this.state.grade = grade
    this.state.skins = this.state.skins.map((x, i) => (i === grade ? skin : x))
  }

  /** The next material, or the one before: of everything the game has, from twigs to armored. In the wheel of grades only the skins of the one that is picked. */
  nextSkin(by: number) {
    const looks = this.block.value?.looks ?? []
    const { value: wheel } = this.wheel
    const only = wheel?.kind === 'grades' ? wheel.slices[wheel.picked]?.grade : undefined
    if (only !== undefined) {
      const same = looks.filter((x) => x.grade === only)
      const at = Math.max(0, same.findIndex((x) => x.skin === this.state.skins[only]))
      const next = same[(at + by + same.length) % same.length]
      this.state.skins = this.state.skins.map((x, i) => (i === only ? next.skin : x))
      this.wheel.value = { ...wheel!, slices: wheel!.slices.map((x) => (x.grade === undefined ? x : this.gradeSlice(x.grade)!)) }
      return
    }
    const at = looks.findIndex((x) => x === this.look.value)
    if (looks.length) this.setLook(looks[(at + by + looks.length) % looks.length])
  }

  turn(by = 1) {
    this.state.turns += by
  }

  openWheel(kind: Wheel['kind'], key: number | null = null, isOnFoot = false) {
    const slices = kind === 'blocks' ? this.menu.value.map((x) => this.blockSlice(x)) : this.gradeSlices(key)
    if (!slices.length) return
    const picked = kind === 'blocks' ? this.menu.value.findIndex((x) => x === this.block.value) : slices.findIndex((x) => x.grade === this.state.grade)
    this.wheel.value = { kind, slices, picked: Math.max(0, picked), key, pull: isOnFoot ? { x: 0, y: 0 } : null }
  }

  pick(at: number) {
    const { value: wheel } = this.wheel
    if (wheel && wheel.picked !== at) this.wheel.value = { ...wheel, picked: at }
  }

  /** What Q and E go through right now, for the middle of the wheel. */
  readonly skinOf = computed<{ name: string; count: number } | null>(() => {
    const { value: wheel } = this.wheel
    const looks = this.block.value?.looks ?? []
    if (wheel?.kind !== 'grades') return this.look.value && { name: this.look.value.name, count: looks.length }
    const { grade } = wheel.slices[wheel.picked]
    if (grade === undefined) return null
    const same = looks.filter((x) => x.grade === grade)
    return { name: (same.find((x) => x.skin === this.state.skins[grade]) ?? same[0]).name, count: same.length }
  })

  private blockSlice(block: Block): Slice {
    return { id: block.path, name: block.name, about: block.about, icon: block.icon, cost: this.blocks.lookIn(block, this.settings.value).cost, size: NARROW.test(block.path) && !WIDE.test(block.path) ? 0.75 : 1 }
  }

  private gradeSlice(grade: number, block = this.block.value): Slice | null {
    const same = block?.looks.filter((x) => x.grade === grade) ?? []
    const look = same.find((x) => x.skin === this.state.skins[grade]) ?? same[0]
    // The game never shows twigs in a menu, so it has no text for them either.
    return look ? { id: GRADES[grade], name: look.name, about: grade ? look.about : 'What everything starts as. Anyone can tear it down by hand.', icon: look.icon || ICONS.twigs, cost: look.cost, size: 1, grade } : null
  }

  private gradeSlices(key: number | null): Slice[] {
    const grades = GRADES.flatMap((_, i) => this.gradeSlice(i) ?? [])
    if (key === null) return grades
    return [
      ...grades,
      { id: 'rotate', name: 'Rotate', about: 'Turns it, or makes stairs go the other way around', icon: ICONS.rotate, cost: [], size: 1 },
      { id: 'demolish', name: 'Demolish', about: 'Takes it away', icon: ICONS.demolish, cost: [], size: 1 },
    ]
  }

  /** Does what the picked part of the wheel says, and closes it. */
  finishWheel(document: MapDocument | null) {
    const { value: wheel } = this.wheel
    this.wheel.value = null
    const slice = wheel?.slices[wheel.picked]
    if (!wheel || !slice) return
    if (wheel.kind === 'blocks') return this.take(slice.id)
    if (slice.grade !== undefined) this.setLook({ grade: slice.grade, skin: this.state.skins[slice.grade] })
    if (wheel.key === null || !document) return
    if (slice.id === 'demolish') this.demolish(document, wheel.key)
    else if (slice.id === 'rotate') this.rotate(document, wheel.key)
    else this.change(document, [wheel.key])
  }

  /** Puts the block down. Gives its key. */
  place(document: MapDocument, { block, position, rotation }: { block: Block; position: readonly number[]; rotation: Vec3 }) {
    const object: MapObject = { key: document.nextKey(), prefab: prefabId(block.path), category: 'Decor', position: round(position), rotation, scale: [1, 1, 1] }
    document.edit(`Build ${block.name.toLowerCase()}`, () => {
      document.change('objects', [object])
      document.change('logic', [{ key: document.nextKey(), kind: 'options', object: object.key, ...this.settings.value }])
    })
    this.placed.push(object.key)
    this.latest = object.key
    return object.key
  }

  /** The block that was put down or changed last. It may be gone by now. */
  latest: number | null = null

  /** For another map, where the same numbers are other things. */
  startOver() {
    this.latest = null
    this.placed = []
    this.wheel.value = null
  }

  /** What was put down, the newest at the end. */
  private placed: number[] = []

  removeLast(document: MapDocument) {
    while (this.placed.length) {
      const key = this.placed.pop()!
      if (document.objects.has(key)) return this.demolish(document, key)
    }
  }

  /** Makes blocks out of what is in the hand. */
  change(document: MapDocument, keys: number[], settings = this.settings.value, name = 'Change material') {
    const items = keys.flatMap((object): ObjectOptions[] => {
      if (!this.blocks.built.get(object)) return []
      const options = this.blocks.optionsOf(object) ?? { key: document.nextKey(), kind: 'options' as const, object }
      const { grade, color } = settings.device!
      return [{ ...options, skin: settings.skin, device: { ...options.device, grade, color } }]
    })
    if (!items.length) return
    this.latest = items.at(-1)!.object
    document.edit(name, () => document.change('logic', items))
  }

  demolish(document: MapDocument, key: number) {
    document.edit('Demolish', () => document.change('objects', [], [key]))
  }

  /** Like the hammer: by the steps the block has, or for the other one that goes around the other way. */
  rotate(document: MapDocument, key: number) {
    const object = document.objects.get(key)
    const block = object && this.blocks.blockOf(object.prefab)
    if (!block) return
    const [x, y, z] = object.rotation
    const next = block.mirror ? { ...object, prefab: prefabId(block.mirror) } : { ...object, rotation: [x, (y + (block.turn || 90)) % 360, z] as Vec3 }
    document.edit('Rotate', () => document.change('objects', [next]))
  }
}
