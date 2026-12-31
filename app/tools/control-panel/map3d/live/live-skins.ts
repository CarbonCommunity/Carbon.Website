import { SkinStore } from '../../../map-editor/model/skin-store'
import type { LiveEntity, LiveFeed } from './live-feed'

/** The skins of what is on the server around the camera. */
export class LiveSkins extends SkinStore {
  /** Set by whoever draws them: what has this skin looks different now. */
  onFound: (id: string) => void = () => {}

  constructor(private readonly feed: LiveFeed) {
    super()
  }

  protected *worn() {
    for (const { skin } of this.feed.entities.values()) if (skin) yield skin
  }

  protected found(id: string) {
    this.onFound(id)
  }

  /** The prefab with the skin that the entity has. The plain one while that is being read, and where there is none. */
  lookOf({ skin }: LiveEntity, path: string) {
    if (!skin) return path
    this.look(skin)
    return this.wear(path, skin)
  }
}
