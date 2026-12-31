import * as THREE from 'three'
import { colorSkin } from '../../../rust-files/building/colors'
import type { SkinParts } from '../../../rust-files/building/skin-parts'
import type { AssetClient } from '../../../rust-files/client'
import { withSkin } from '../../../rust-files/skin'
import type { LiveEntity } from './live-feed'

/** One of the models that something is made of. */
export interface Piece {
  path: string
  /** Where it is relative to the whole, or null for right there. */
  at: THREE.Matrix4 | null
}

const NO_SKIN = '0'
const UP = new THREE.Vector3(0, 1, 0)

/** Which models building blocks are made of. A wall is nothing but such parts, as how it looks depends on what is around it. */
export class BlockParts {
  private readonly skins = new Map<string, SkinParts | null>()
  private readonly asked = new Set<string>()
  /** Thousands of blocks in a base are made of the same. */
  private readonly made = new Map<string, Piece[]>()
  private readonly plain = new Map<string, Piece[]>()

  constructor(
    private readonly client: AssetClient,
    /** What a skin has is known now, so what is made of it has to be asked for again. */
    private readonly onKnown: (path: string) => void
  ) {}

  /** `whole`: the prefab it looks like with its flags and its skin, for all but blocks. */
  piecesOf({ shown: { path }, look, block }: LiveEntity, whole = path): Piece[] {
    const skin = look.kind === 'building' ? this.skins.get(path) : null
    if (skin === undefined) this.read(path)
    if (!skin || !block) return this.plainOf(whole)
    const key = `${path}|${block.parts}|${block.color}|${block.wallpaper?.map((x) => `${x.skin},${x.rotation}`) ?? ''}`
    let pieces = this.made.get(key)
    if (!pieces) this.made.set(key, (pieces = this.make(path, skin, block)))
    return pieces
  }

  private plainOf(path: string) {
    let pieces = this.plain.get(path)
    if (!pieces) this.plain.set(path, (pieces = [{ path, at: null }]))
    return pieces
  }

  private make(path: string, { parts, colors }: SkinParts, { parts: shown, color, wallpaper }: NonNullable<LiveEntity['block']>): Piece[] {
    const painted = (x: string) => (colors && color ? withSkin(x, colorSkin(colors, color)) : x)
    const pieces: Piece[] = [{ path: painted(path), at: null }]
    for (const i of shown) {
      const part = parts[i]
      if (!part?.path) continue
      const at = new THREE.Matrix4().fromArray(part.matrix)
      const paper = part.wallpaper === undefined ? null : wallpaper?.[part.wallpaper]
      if (paper?.rotation) at.multiply(new THREE.Matrix4().makeRotationAxis(UP, paper.rotation * THREE.MathUtils.DEG2RAD))
      pieces.push({ path: part.wallpaper === undefined ? painted(part.path) : paper && paper.skin !== NO_SKIN ? withSkin(part.path, paper.skin) : part.path, at })
    }
    return pieces
  }

  private read(path: string) {
    if (this.asked.has(path)) return
    this.asked.add(path)
    void this.client.skinParts(path).catch(() => null).then((skin) => {
      this.skins.set(path, skin)
      if (skin) this.onKnown(path)
    })
  }
}
