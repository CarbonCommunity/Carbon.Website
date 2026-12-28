import type * as THREE from 'three'
import type { AssetClient } from '../../../rust-files/client'
import type { HeldData } from '../../../rust-files/held'
import { build } from './player'
import type { PropLoader } from './prop-loader'

/** Something for one pair of hands. */
export interface HeldItem {
  /** The bone it hangs on. */
  hand: string
  model: THREE.Object3D
  release: () => void
}

/** What players can have in their hands, from the game's files. */
export class HeldItems {
  /** By short name. Many people hold the same few things, and go back and forth between them. */
  private readonly known = new Map<string, Promise<HeldData | null>>()

  constructor(
    private readonly client: AssetClient,
    private readonly loader: PropLoader
  ) {}

  /** Null for what nobody sees in someone's hands. */
  read(shortName: string) {
    let pending = this.known.get(shortName)
    if (!pending) {
      pending = this.client.held(shortName).catch(() => {
        this.known.delete(shortName)
        return null
      })
      this.known.set(shortName, pending)
    }
    return pending
  }

  async make({ hand, bones, parts }: HeldData): Promise<HeldItem> {
    const { whole, release } = await build({ bones, parts, idle: null, missing: [], leanBack: 0 }, this.loader)
    whole.name = 'Held item'
    return { hand, model: whole, release }
  }
}
