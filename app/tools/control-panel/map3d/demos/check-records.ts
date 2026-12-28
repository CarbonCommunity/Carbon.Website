import { type LivePlace, type LiveVector, readLive } from '../../../server/live'
import { DemoProblem } from './demo'
import { ENTRY, type Entry } from './entries'
import { BROKEN } from './gzip'
import { FILE_LIMITS } from './limits'

/** Metres. Nothing in the game is that far away or that large. */
const FAR = 1e6
const LONGEST_TEXT = 1000

const isNear = (x: number) => Math.abs(x) < FAR
const isVector = ({ x, y, z }: LiveVector) => isNear(x) && isNear(y) && isNear(z)
const isPlace = ({ position, rotation }: LivePlace) => isVector(position) && rotation.every(Number.isFinite)

/**
 * Goes through all messages of a demo from a file, in their order, before the map gets them. They could be anything: places that aren't numbers, or so many
 * things that the page has no room for them.
 */
export class RecordCheck {
  private readonly cells = new Set<number>()
  private readonly looks = new Set<number>()
  /** Those that are there, with their cells. */
  private readonly entities = new Map<number, number>()
  private isFirst = true

  add(entries: Entry[]) {
    for (const { kind, bytes } of entries) {
      if (kind === ENTRY.camera) {
        if (bytes.length !== 24) throw new DemoProblem(BROKEN)
        continue
      }
      // Only the first one is played on the way. The others are where someone can start from.
      if (kind === ENTRY.state && !this.isFirst) new RecordCheck().read(bytes)
      else this.read(bytes)
      this.isFirst = false
    }
  }

  private read(message: Uint8Array) {
    let isFine = true
    try {
      readLive(message, (record) => {
        switch (record.type) {
          case 'start':
            this.cells.clear()
            this.looks.clear()
            this.entities.clear()
            break
          case 'look':
            this.looks.add(record.look.id)
            isFine &&= isVector(record.look.center) && isVector(record.look.size) && record.look.path.length < LONGEST_TEXT
            break
          case 'item':
            isFine &&= record.shortName.length < LONGEST_TEXT
            break
          case 'cellStart':
            this.cells.add(record.cell)
            break
          case 'cellGone':
            this.cells.delete(record.cell)
            for (const [id, cell] of this.entities) if (cell === record.cell) this.entities.delete(id)
            break
          case 'entity': {
            const { id, cell, place, parent, scale, person, block } = record
            this.entities.set(id, cell)
            isFine &&= isPlace(place) && (!parent || isPlace(parent.place)) && isNear(scale) && (!person || person.name.length < LONGEST_TEXT) && (!block?.wallpaper || block.wallpaper.every((x) => isNear(x.rotation)))
            break
          }
          case 'moved':
            isFine &&= isPlace(record.place)
            break
          case 'walked':
            isFine &&= isVector(record.position)
            break
          case 'gone':
            this.entities.delete(record.id)
            break
          case 'effect':
            isFine &&= isVector(record.position) && isVector(record.normal) && isNear(record.scale)
            break
        }
        // Out of the middle of a message, as one alone can have millions of them.
        if (!isFine || this.entities.size > FILE_LIMITS.entities || this.cells.size > FILE_LIMITS.cells || this.looks.size > FILE_LIMITS.looks) throw new DemoProblem(BROKEN)
      })
    } catch {
      throw new DemoProblem(BROKEN)
    }
  }
}
