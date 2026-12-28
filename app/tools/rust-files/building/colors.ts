import type { AssetFile, AssetObject } from '../asset-source'

/** One of the colors that something can be painted in. */
export interface PaintColor {
  /** What the game's translations call it, like "colour.blue". */
  name: string
  material: [r: number, g: number, b: number, a: number]
  /** The one for menus. */
  shown: [r: number, g: number, b: number, a: number]
}

/** By the name of a set. The game counts the colors of one from 1. */
export type ColorSets = Record<string, PaintColor[]>

export const COLOR_SETS = 'assets/content/config/entitycolourswaplookup.asset'

export async function readColorSets(file: AssetFile, info: AssetObject): Promise<ColorSets> {
  const rgba = ({ r, g, b, a }: any): PaintColor['material'] => [r, g, b, a]
  const { colorDatasets = [] } = await file.read(info)
  return Object.fromEntries(colorDatasets.map((x: any) => [x.identifier, x.colorDataEntries.map((c: any) => ({ name: c.colorNamePhrase?.token ?? '', material: rgba(c.materialColor), shown: rgba(c.radialSelectMenuColor) }))]))
}

const MARK = 'color-'

/** What stands for a color where a model's name has its skin. */
export const colorSkin = (set: string, color: number) => `${MARK}${set}-${color}`

/** Null for the skins that aren't one. */
export function readColorSkin(id: string) {
  if (!id.startsWith(MARK)) return null
  const at = id.lastIndexOf('-')
  return { set: id.slice(MARK.length, at), color: Number(id.slice(at + 1)) }
}
