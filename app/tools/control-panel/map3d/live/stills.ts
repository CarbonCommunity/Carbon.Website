import * as THREE from 'three'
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
  /** Something else draws these until they show here. */
  private readonly awaited = new Set<number>()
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

  /** `isAwaited`: something else draws it until it shows here. */
  put(entity: LiveEntity, matrix: THREE.Matrix4, isAwaited: boolean) {
    const { id } = entity
    const pieces = this.piecesOf(entity)
    const old = this.all.get(id)
    if (old && old.models.length === pieces.length && old.models.every(({ path }, i) => path === pieces[i].path) && isSame(old.models[0].placement.matrix, matrix.elements)) {
      if (isAwaited) this.awaitSoon(id)
      return
    }
    if (old) this.take(id, old)
    const biome = this.scene.field?.dominantBiome(matrix.elements[12], matrix.elements[14]) ?? 0
    const still: Still = { id, entity, models: [] }
    this.all.set(id, still)
    if (isAwaited) this.awaited.add(id)
    for (const piece of pieces) {
      const { elements: m } = piece.at ? at.multiplyMatrices(matrix, piece.at) : matrix
      const { path } = piece
      const cell = this.loader?.cellOf(m[12], m[14]) ?? 0
      const model: Model = { still, path, cell, placement: { matrix: Float32Array.from(m), biome } }
      still.models.push(model)
      let cells = this.cells.get(path)
      if (!cells) this.cells.set(path, (cells = new Map()))
      const models = cells.get(cell)
      if (models) models.add(model)
      else cells.set(cell, new Set([model]))
      if (!this.isBoxed(path)) this.spoil(path, cell, GATHER)
    }
    this.boxUp(still)
  }

  /** A block is what its parts look like. Anything else without a model is a box. */
  private boxUp(still: Still) {
    if (still.models.length === 1 && this.isBoxed(still.models[0].path)) this.showBox(still)
  }

  /** It's on its way into the picture already. */
  private awaitSoon(id: number) {
    this.awaited.add(id)
    setTimeout(() => this.show([id]), SHOWN_AFTER)
  }

  drop(id: number) {
    const still = this.all.get(id)
    if (still) this.take(id, still)
  }

  private take(id: number, { models }: Still) {
    this.all.delete(id)
    this.awaited.delete(id)
    this.boxes.delete(id)
    for (const model of models) {
      const { path, cell } = model
      const cells = this.cells.get(path)
      const there = cells?.get(cell)
      there?.delete(model)
      if (there && !there.size) cells!.delete(cell)
      if (cells && !cells.size) this.cells.delete(path)
      if (!this.isBoxed(path)) this.spoil(path, cell, GATHER)
    }
  }

  /** What was there goes once all of it had the time to come again. */
  startOver() {
    for (const [path, cells] of this.cells) if (!this.isBoxed(path)) for (const cell of cells.keys()) this.spoil(path, cell, START_OVER)
    for (const id of this.all.keys()) this.boxes.delete(id)
    this.all.clear()
    this.cells.clear()
    this.awaited.clear()
  }

  private isBoxed(path: string) {
    return !this.loader || this.isDrawn.get(path) === false
  }

  private spoil(path: string, cell: number, wait: number) {
    let cells = this.dirty.get(path)
    if (!cells) this.dirty.set(path, (cells = new Map()))
    if (!cells.has(cell)) cells.set(cell, performance.now() + wait)
  }

  private showBox({ id, entity, models: [{ placement }] }: Still) {
    if (!(this.loader && isUnseen(entity)) && boxAt(entity.shown, at.fromArray(placement.matrix), box)) this.boxes.set(id, box, colorOf(entity.look.kind))
    if (this.awaited.delete(id)) this.onShown(id)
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
    const awaited: number[] = []
    for (const cell of cells) {
      const models = this.isBoxed(path) ? [] : [...(this.cells.get(path)?.get(cell) ?? [])]
      placed.set(cell, models.map((x) => x.placement))
      for (const { still: { id } } of models) if (this.awaited.has(id)) awaited.push(id)
    }
    this.busy.add(path)
    this.version++
    void loader.setPlacements(path, placed, true).catch(() => {}).then(() => {
      this.busy.delete(path)
      this.version++
      if (awaited.length) setTimeout(() => this.show(awaited), SHOWN_AFTER)
    })
  }

  private show(ids: number[]) {
    if (this.isGone) return
    for (const id of ids) if (this.awaited.delete(id)) this.onShown(id)
  }

  private judge(now: number, loader: PropLoader) {
    this.judged = now
    for (const [path, cells] of this.cells) {
      if (this.isDrawn.has(path)) continue
      if (loader.isSeen(path, true)) this.isDrawn.set(path, true)
      else if (loader.isUnseen(path, true)) {
        this.isDrawn.set(path, false)
        for (const [cell, models] of cells) {
          this.spoil(path, cell, 0)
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
