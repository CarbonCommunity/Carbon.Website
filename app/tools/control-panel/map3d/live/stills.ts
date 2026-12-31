import * as THREE from 'three'
import { splitState } from '../../../rust-files/entity-state'
import { splitSkin } from '../../../rust-files/skin'
import type { MapScene } from '../render/map-scene'
import type { PropLoader } from '../render/prop-loader'
import type { Placement } from '../render/prop-renderer'
import type { Piece } from './block-parts'
import type { LiveBoxes } from './boxes'
import { boxAt, colorOf, isUnseen } from './kinds'
import type { LiveEntity } from './live-feed'

interface Still {
  id: number
  entity: LiveEntity
  /** The thing itself comes first. */
  models: Model[]
}

interface Model {
  still: Still
  path: string
  cell: number
  placement: Placement
  /** It was given to the map. */
  isPlaced: boolean
}

/** News of the same place waits this long, as more of it comes right after (ms). */
const GATHER = 120
/** What starts over is mostly there again a moment later. Until then the old picture stays (ms). */
const START_OVER = 1500
/** How long changes may take in a frame (ms). */
const FLUSH_SHARE = 2
/** Which prefabs draw nothing only turns out as they are read. It is looked at this often (ms). */
const JUDGE_EVERY = 600
/** What takes over from something else shows this long after it was placed (ms). */
const SHOWN_AFTER = 900

const at = new THREE.Matrix4()
const isSame = (a: ArrayLike<number>, b: ArrayLike<number>) => Array.prototype.every.call(a, (x, i) => Math.abs(x - b[i]) < 1e-3)
const box = new THREE.Matrix4()

/**
 * What stands still, of which there can be tens of thousands. It goes where the map's own things are, which come and go with the
 * distance and cost next to nothing. What there is no model of is a box.
 */
export class LiveStills {
  private readonly all = new Map<number, Still>()
  private readonly cells = new Map<string, Map<number, Set<Model>>>()
  /** What has to be placed anew, and from when on. */
  private readonly dirty = new Map<string, Map<number, number>>()
  /** Prefabs whose last change isn't in the picture yet. The next one waits, or both would be. */
  private readonly busy = new Set<string>()
  /** Whether prefabs draw something, once that's known. */
  private readonly isDrawn = new Map<string, boolean>()
  /** Something else draws these until they show here, or they did themselves before they changed. */
  private readonly awaited = new Map<number, Still>()
  /** How things looked before they changed, which stays until the new looks show. */
  private readonly leaving = new Map<number, Still>()
  private judged = 0
  private isGone = false
  /** Goes up whenever something solid came or went. */
  version = 0

  constructor(
    private readonly scene: MapScene,
    /** Null without the game's files. */
    private readonly loader: PropLoader | null,
    private readonly boxes: LiveBoxes,
    private readonly piecesOf: (entity: LiveEntity) => Piece[],
    private readonly onShown: (id: number) => void
  ) {}

  has(id: number) {
    return this.all.has(id)
  }

  /** How much isn't in the picture of the map yet. */
  get left() {
    return this.dirty.size + this.busy.size + this.awaited.size
  }

  /** `isAwaited`: something else draws it until it shows here. */
  put(entity: LiveEntity, matrix: THREE.Matrix4, isAwaited: boolean) {
    const { id } = entity
    const pieces = this.piecesOf(entity)
    const old = this.all.get(id)
    if (old && old.models.length === pieces.length && old.models.every(({ path }, i) => path === pieces[i].path) && isSame(old.models[0].placement.matrix, matrix.elements)) {
      if (isAwaited) this.awaitSoon(old)
      return
    }
    if (old) this.change(old, matrix)
    const biome = this.scene.field?.dominantBiome(matrix.elements[12], matrix.elements[14]) ?? 0
    const still: Still = { id, entity, models: [] }
    this.all.set(id, still)
    if (isAwaited || this.leaving.has(id)) this.awaited.set(id, still)
    for (const piece of pieces) {
      const { elements: m } = piece.at ? at.multiplyMatrices(matrix, piece.at) : matrix
      const { path } = piece
      const cell = this.loader?.cellOf(m[12], m[14]) ?? 0
      const model: Model = { still, path, cell, placement: { matrix: Float32Array.from(m), biome }, isPlaced: this.isBoxed(path) }
      still.models.push(model)
      let cells = this.cells.get(path)
      if (!cells) this.cells.set(path, (cells = new Map()))
      const models = cells.get(cell)
      if (models) models.add(model)
      else cells.set(cell, new Set([model]))
      if (!this.isLeftOut(path)) this.spoil(path, cell, GATHER)
    }
    this.boxUp(still)
  }

  /** A block is what its parts look like. Anything else without a model is a box. */
  private boxUp(still: Still) {
    if (still.models.length === 1 && this.isBoxed(still.models[0].path)) this.showBox(still)
  }

  /** It's on its way into the picture already. */
  private awaitSoon(still: Still) {
    this.awaited.set(still.id, still)
    setTimeout(() => this.show([still]), SHOWN_AFTER)
  }

  /** Another one is about to be put in its place. If it is still there it stays that long, or there would be nothing for a moment. */
  private change(old: Still, matrix: THREE.Matrix4) {
    const { id, models } = old
    // Of two changes in a row only the first one was from what shows.
    if (this.leaving.has(id) || !models.every((x) => x.isPlaced && !this.isBoxed(x.path)) || !isSame(models[0].placement.matrix, matrix.elements)) return this.take(id, old)
    this.all.delete(id)
    this.awaited.delete(id)
    this.leaving.set(id, old)
  }

  private dropLeaving(id: number) {
    const old = this.leaving.get(id)
    if (!old) return
    this.leaving.delete(id)
    this.empty(old)
  }

  drop(id: number) {
    const still = this.all.get(id)
    if (still) this.take(id, still)
    this.dropLeaving(id)
  }

  private take(id: number, still: Still) {
    this.all.delete(id)
    this.awaited.delete(id)
    this.boxes.delete(id)
    this.empty(still)
  }

  private empty({ models }: Still) {
    for (const model of models) {
      const { path, cell } = model
      const cells = this.cells.get(path)
      const there = cells?.get(cell)
      there?.delete(model)
      if (there && !there.size) cells!.delete(cell)
      if (cells && !cells.size) this.cells.delete(path)
      if (!this.isLeftOut(path)) this.spoil(path, cell, GATHER)
    }
  }

  /** What was there goes once all of it had the time to come again. */
  startOver() {
    for (const [path, cells] of this.cells) if (!this.isLeftOut(path)) for (const cell of cells.keys()) this.spoil(path, cell, START_OVER)
    for (const id of this.all.keys()) this.boxes.delete(id)
    this.all.clear()
    this.cells.clear()
    this.awaited.clear()
    this.leaving.clear()
  }

  private isBoxed(path: string) {
    return !this.loader || this.isDrawn.get(path) === false
  }

  /** Nothing of it is on the map. What only can't be seen is there: some floors are drawn by their parts alone, and people still stand on them. */
  private isLeftOut(path: string) {
    return this.isBoxed(path) && !this.loader?.isSolid(path, true)
  }

  private spoil(path: string, cell: number, wait: number) {
    let cells = this.dirty.get(path)
    if (!cells) this.dirty.set(path, (cells = new Map()))
    if (!cells.has(cell)) cells.set(cell, performance.now() + wait)
  }

  private showBox(still: Still) {
    const { id, entity, models: [{ path, placement }] } = still
    // In a state in which it shows nothing there is nothing to see.
    if (!(this.loader && (isUnseen(entity) || splitState(splitSkin(path).name).flags !== null)) && boxAt(entity.shown, at.fromArray(placement.matrix), box)) this.boxes.set(id, box, colorOf(entity.look.kind))
    this.show([still])
  }

  update() {
    const { loader } = this
    if (!loader) return
    const now = performance.now()
    if (now - this.judged > JUDGE_EVERY) this.judge(now, loader)
    for (const [path, cells] of this.dirty) {
      if (this.busy.has(path)) continue
      const due = [...cells].filter(([, from]) => from <= now).map(([cell]) => cell)
      if (!due.length) continue
      for (const cell of due) cells.delete(cell)
      if (!cells.size) this.dirty.delete(path)
      this.flush(path, due, loader)
      if (performance.now() - now > FLUSH_SHARE) break
    }
  }

  private flush(path: string, cells: number[], loader: PropLoader) {
    const placed = new Map<number, Placement[]>()
    const flushed: Model[] = []
    for (const cell of cells) {
      const models = this.isLeftOut(path) ? [] : [...(this.cells.get(path)?.get(cell) ?? [])]
      placed.set(cell, models.map((x) => x.placement))
      flushed.push(...models)
    }
    this.busy.add(path)
    this.version++
    void loader.setPlacements(path, placed, true).catch(() => {}).then(() => {
      this.busy.delete(path)
      this.version++
      for (const model of flushed) model.isPlaced = true
      // What is made of several shows once all of them do.
      const whole = new Set(flushed.map((x) => x.still).filter((x) => this.awaited.get(x.id) === x && x.models.every((model) => model.isPlaced || this.isBoxed(model.path))))
      if (whole.size) setTimeout(() => this.show(whole), SHOWN_AFTER)
    })
  }

  private show(stills: Iterable<Still>) {
    if (this.isGone) return
    for (const still of stills) {
      // It can have changed again since.
      if (this.awaited.get(still.id) !== still) continue
      this.awaited.delete(still.id)
      this.dropLeaving(still.id)
      this.onShown(still.id)
    }
  }

  private judge(now: number, loader: PropLoader) {
    this.judged = now
    for (const [path, cells] of this.cells) {
      if (this.isDrawn.has(path)) continue
      if (loader.isSeen(path, true)) this.isDrawn.set(path, true)
      else if (loader.isUnseen(path, true)) {
        this.isDrawn.set(path, false)
        for (const [cell, models] of cells) {
          if (this.isLeftOut(path)) this.spoil(path, cell, 0)
          for (const { still } of models) this.boxUp(still)
        }
      }
    }
  }

  /** All of it goes at once. */
  dispose() {
    this.isGone = true
    this.startOver()
    // With another map or other files it went already.
    if (this.loader && this.loader === this.scene.loader) for (const [path, cells] of this.dirty) void this.loader.setPlacements(path, new Map([...cells.keys()].map((cell) => [cell, []])), true).catch(() => {})
    this.dirty.clear()
  }
}
