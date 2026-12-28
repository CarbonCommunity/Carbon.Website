import { type BlockLooks, partsIn, readBlockSkin } from './building/block-look'
import { colorSkin, readColorSkin } from './building/colors'
import { dimmed, plainMaterial, withoutGlow } from './entity-state'
import type { AssetLibrary } from './library'
import { joined, type Nested } from './nested'
import { readPicture } from './skin-picture'
import { isPaintable, paint, type GameSkin, type Skin, type Skinnable, splitSkin, wear, withSkin } from './skin'
import type { MaterialData } from './unity/material'
import type { RenderItem, TemplateData } from './unity/scene-extract'
import type { TextureData } from './unity/texture'

const PAINT_SHADER = /Blend Layer/

/** The game's models with skins on them. What has no skin comes straight from the library. */
export class SkinReader {
  private readonly skins = new Map<string, Skin>()
  private table: Promise<Map<string, Skinnable>> | null = null

  constructor(private readonly library: AssetLibrary) {}

  add(skin: Skin) {
    this.skins.set(skin.id, skin)
  }

  /** Adds a skin that comes with the game. Null when it isn't in the files, or what it is for isn't. */
  async fromGame(id: string): Promise<GameSkin | null> {
    const skin = await this.library.skin(id)
    const prefab = skin && (await this.skinnables()).get(skin.itemType)?.prefab
    if (!prefab) {
      return null
    }
    this.add(skin)
    return { skin, prefab }
  }

  private skinnables() {
    if (!this.table) {
      const table = this.library.skinnables().then((list) => new Map(list.map((x) => [x.itemType, x])))
      this.table = table
      // Everything with a skin needs it, so a read that failed isn't the last one.
      table.catch(() => this.table === table && (this.table = null))
    }
    return this.table
  }

  /** Which kinds of skins a prefab can have. */
  async typesFor(path: string): Promise<string[]> {
    const template = await this.library.prefab(path)
    const materials = new Set([...(template?.items ?? []), ...(template?.shadows ?? [])].flatMap((x) => x.materials))
    return [...(await this.skinnables()).values()].filter((x) => x.materials.some((key) => key && materials.has(key))).map((x) => x.itemType)
  }

  /** A skin for something else changes nothing, like in the game. */
  async prefab(path: string, withSkinned?: boolean): Promise<TemplateData | null> {
    const { name, id } = splitSkin(path)
    const template = await this.library.prefab(name, withSkinned)
    if (!template || !id) {
      return template
    }
    const looks = readBlockSkin(id)
    if (looks) {
      return this.built(name, looks)
    }
    if (readColorSkin(id)) {
      return this.dressed(template, async (keys) => new Map((await this.colorable(keys)).map((key) => [key, withSkin(key, id)])))
    }
    const own = this.skins.has(id) ? null : await this.library.itemSkin(id)
    if (own) {
      return this.dressed(template, async () => new Map(own.replaced.flatMap((key, i) => (key && own.materials[i] ? [[key, own.materials[i]] as const] : []))))
    }
    const skin = this.skins.get(id)
    if (template && skin && skin.isPicture) {
      return this.painted(template, id)
    }
    const replaced = skin && (await this.skinnables()).get(skin.itemType)?.materials.slice(0, skin.groups.length)
    if (!template || !replaced) {
      return template
    }
    const dress = (item: RenderItem): RenderItem => ({ ...item, materials: item.materials.map((key) => (key && replaced.includes(plainMaterial(key)) ? withSkin(key, id) : key)) })
    return { ...template, items: template.items.map(dress), shadows: template.shadows.map(dress) }
  }

  /** A building block with those of its parts that show, in its color and with its wallpaper. */
  private async built(name: string, { parts: shown, color, papers }: BlockLooks): Promise<TemplateData | null> {
    const { parts = [], colors } = (await this.library.skinParts(name)) ?? {}
    const painted = (path: string) => this.prefab(colors && color ? withSkin(path, colorSkin(colors, color)) : path)
    const read = async (i: number): Promise<Nested | null> => {
      const { path, matrix, wallpaper } = parts[i] ?? {}
      if (!path || !matrix) return null
      const paper = wallpaper === undefined ? null : papers[wallpaper]
      const template = wallpaper === undefined ? await painted(path) : await this.prefab(paper ? withSkin(path, paper.skin) : path)
      return template && { template, matrix: paper?.rotation ? turned(matrix, paper.rotation) : matrix }
    }
    const [own, ...nested] = await Promise.all([painted(name), ...partsIn(shown).map(read)])
    return own && joined(own, nested.filter((x) => x !== null))
  }

  private async dressed(template: TemplateData, change: (keys: string[]) => Promise<Map<string, string>>): Promise<TemplateData> {
    // A skin that is a material of its own takes the place of one that doesn't glow as well.
    const dark = (key: string) => {
      const own = plainMaterial(key) === key ? undefined : changed.get(plainMaterial(key))
      return own && withoutGlow(own)
    }
    const changed = await change([...new Set([...template.items, ...template.shadows].flatMap((x) => x.materials))].filter((x) => x !== null))
    const dress = (item: RenderItem): RenderItem => ({ ...item, materials: item.materials.map((key) => (key && (changed.get(key) ?? dark(key))) ?? key) })
    return { ...template, items: template.items.map(dress), shadows: template.shadows.map(dress) }
  }

  /** The ones with paint on them. */
  private async colorable(keys: string[]) {
    const materials = await Promise.all(keys.map((x) => this.library.material(x)))
    return keys.filter((_, i) => PAINT_SHADER.test(materials[i]?.shader ?? ''))
  }

  private async painted(template: TemplateData, id: string): Promise<TemplateData> {
    const keys = [...new Set([...template.items, ...template.shadows].flatMap((x) => x.materials))].filter((x) => x !== null)
    const materials = await Promise.all(keys.map((x) => this.library.material(x)))
    const paintable = new Set(keys.filter((_, i) => materials[i] && isPaintable(materials[i])))
    const dress = (item: RenderItem): RenderItem => ({ ...item, materials: item.materials.map((key) => (key && paintable.has(key) ? withSkin(key, id) : key)) })
    return { ...template, items: template.items.map(dress), shadows: template.shadows.map(dress) }
  }

  async material(key: string): Promise<MaterialData | null> {
    const { name, id } = splitSkin(key)
    const material = await this.library.material(name)
    const wanted = id ? readColorSkin(id) : null
    if (wanted) {
      const color = (await this.library.colorSets())[wanted.set]?.[wanted.color - 1]
      return material && color ? { ...material, colors: { ...material.colors, _DetailColor: color.material } } : material
    }
    const skin = id && this.skins.get(id)
    if (material && skin && skin.isPicture) {
      return paint(material, id)
    }
    const group = skin && skin.groups[(await this.skinnables()).get(skin.itemType)?.materials.indexOf(plainMaterial(name)) ?? -1]
    if (!material || !group) return material
    const worn = wear(material, group, id)
    return plainMaterial(name) === name ? worn : dimmed(worn)
  }

  async texture(key: string, maxSize: number): Promise<TextureData | null> {
    const { name, id } = splitSkin(key)
    if (!id) {
      return this.library.texture(key, maxSize)
    }
    const [map, file] = name.split('/')
    const skin = this.skins.get(id)
    const inGame = skin?.keys?.get(file)
    if (inGame) {
      return this.library.texture(inGame, maxSize)
    }
    const picture = skin?.files.get(file)
    return picture ? readPicture(picture, map, maxSize) : null
  }
}

/** The same place, turned around its own Y axis by degrees. */
function turned(m: number[], degrees: number) {
  const [cos, sin] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)]
  const out = [...m]
  for (let i = 0; i < 3; i++) {
    out[i] = m[i] * cos - m[8 + i] * sin
    out[8 + i] = m[i] * sin + m[8 + i] * cos
  }
  return out
}
