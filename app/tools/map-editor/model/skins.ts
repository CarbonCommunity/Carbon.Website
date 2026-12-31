import { pictureSkin } from '../../rust-files/skin'
import type { Blocks } from './blocks'
import type { LogicItem } from './logic'
import { blobOf, pictureId } from './pictures'
import { SkinStore } from './skin-store'

/** A picture of someone's own hides what the skin would show. */
const lookIn = (item: LogicItem | null) => {
  if (item?.kind !== 'options') return undefined
  return item.pictures?.[0] ? pictureId(item.pictures[0]) : item.skin || undefined
}

/** The skins of what is placed, and people's own pictures on signs. */
export class Skins extends SkinStore {
  /** The skin of each object that has one, or the picture on it. */
  private readonly ids = new Map<number, string>()
  /** Set by the view: these look different now. */
  onChange: (keys: number[]) => unknown = () => {}

  constructor(private readonly blocks: Blocks) {
    super()
  }

  protected worn() {
    return this.ids.values()
  }

  protected found(id: string) {
    void this.onChange([...this.ids].flatMap(([key, x]) => (x === id ? [key] : [])))
  }

  /** Starts over with another map. */
  follow(items: Iterable<LogicItem>) {
    this.ids.clear()
    for (const item of items) this.put(item)
  }

  /** Behavior changed. Gives the objects that have another skin now. */
  change(items: { before: unknown; after: unknown }[]): number[] {
    const keys: number[] = []
    for (const { before, after } of items as { before: LogicItem | null; after: LogicItem | null }[]) {
      const old = before?.kind === 'options' ? before : null
      const next = after?.kind === 'options' ? after : null
      const [was, is] = [lookIn(old), lookIn(next)]
      if (was === is && old?.object === next?.object) continue
      if (old && was) {
        this.ids.delete(old.object)
        keys.push(old.object)
      }
      if (next && is) {
        this.put(next)
        keys.push(next.object)
      }
    }
    return [...new Set(keys)]
  }

  private put(item: LogicItem) {
    const id = lookIn(item)
    if (!id || item.kind !== 'options') return
    this.ids.set(item.object, id)
    const picture = item.pictures?.[0]
    if (!picture) this.look(id)
    // Its file is in the map, so there is nothing to look for.
    else if (!this.known.has(id)) {
      const skin = pictureSkin(id, blobOf(picture))
      this.known.set(id, skin)
      this.tell(skin)
    }
  }

  /** The skins of these objects count as loading until `work` is done. */
  async during(objects: number[], work: Promise<unknown>) {
    const ids = new Set(objects.flatMap((x) => this.ids.get(x) ?? []).filter((x) => this.known.get(x)))
    await this.wait(ids, work)
  }

  /** What to draw an object with: its prefab, or that with a skin on it. */
  lookOf(object: number, path: string): string
  lookOf(object: number, path: string | undefined): string | undefined
  lookOf(object: number, path: string | undefined) {
    const block = path && this.blocks.lookOf(object)
    if (block) return block
    return path && this.wear(path, this.ids.get(object))
  }
}
