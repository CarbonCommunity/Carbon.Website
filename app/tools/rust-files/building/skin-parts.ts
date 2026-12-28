import type { AssetFile, AssetObject, AssetSource } from '../asset-source'
import { type Mat4, mat4FromTRS, mat4Identity, mat4Multiply } from '../unity/scene-extract'

/** One of the game's ModelConditionTests. */
export interface PartTest {
  /** The end of its class name, as in "FoundationSide". */
  kind: string
  /** The X axis of its object, which the ones about a side of the block go by. */
  way: [x: number, y: number, z: number]
  /** The numbers and switches it is set up with. */
  set: Record<string, number>
  /** For those that ask how it is for another part: which one. */
  of?: number
}

/** A model that a building block only has under conditions: the sides of a foundation, the corners of a wall, wallpaper… */
export interface SkinPart {
  /** Empty for one that only servers have. */
  path: string
  /** Column-major 4x4, relative to the block. */
  matrix: number[]
  /** All of them have to be so. */
  tests: PartTest[]
  /** Only for wallpaper: 0 on the soft side, 1 on the hard one. */
  wallpaper?: 0 | 1
}

/** What a skin of a building block is made of, besides what its prefab always shows. */
export interface SkinParts {
  /** In the game's order. Servers name them by their place in here. */
  parts: SkinPart[]
  /** The name of the colors it can have. */
  colors?: string
}

const CLASS_MONOBEHAVIOUR = 114
const PART = /^ConditionalModel(Wallpaper)?$/
const TEST = 'ModelConditionTest_'

/** Null for what isn't the skin of a building block. */
export async function readSkinParts(db: AssetSource, file: AssetFile, root: AssetObject, pathOf: (guid: string) => Promise<string | undefined>): Promise<SkinParts | null> {
  const parts: SkinPart[] = []
  /** By the id of their component, for the tests that point at one. */
  const places = new Map<bigint, number>()
  const pointing: [PartTest, bigint][] = []
  let isSkin = false
  let colors: string | undefined

  // The components of an object, then its children: that's the order in which the game numbers them.
  const visit = async (info: AssetObject, matrix: Mat4, above: SkinPart[]) => {
    const transform = await file.read(info)
    const owner = file.getObject(transform.m_GameObject.m_PathID)
    if (!owner) return
    const own: { name: string; id: bigint; data: any }[] = []
    for (const { component } of (await file.read(owner)).m_Component ?? []) {
      const found = component.m_FileID === 0 ? file.getObject(component.m_PathID) : undefined
      if (found?.classID !== CLASS_MONOBEHAVIOUR) continue
      const name = await db.scriptName(file, found)
      if (name.startsWith('ConstructionSkin') || PART.test(name) || name.startsWith(TEST)) own.push({ name, id: found.pathID, data: await file.read(found) })
    }
    const around = [...above]
    for (const { name, id, data } of own) {
      if (name.startsWith('ConstructionSkin')) {
        isSkin = true
        colors ??= data.colorDatasetIdentifier || undefined
      } else if (PART.test(name)) {
        const guid = Number(data.onClient ?? 1) ? data.prefab?.guid : ''
        const part: SkinPart = { path: (guid && (await pathOf(guid))) || '', matrix: Array.from(matrix), tests: [] }
        if (name !== 'ConditionalModel') part.wallpaper = Number(data.softSide) ? 0 : 1
        places.set(id, parts.push(part) - 1)
        around.push(part)
      }
    }
    for (const { name, data } of own) {
      if (!name.startsWith(TEST)) continue
      const set = Object.fromEntries(Object.entries(data).filter(([key, x]) => !key.startsWith('m_') && ['number', 'bigint', 'boolean'].includes(typeof x)).map(([key, x]) => [key, Number(x)]))
      const test: PartTest = { kind: name.slice(TEST.length), way: [matrix[0], matrix[1], matrix[2]], set }
      if (data.reference) pointing.push([test, data.reference.m_PathID])
      for (const part of around) part.tests.push(test)
    }
    for (const child of transform.m_Children ?? []) {
      const next = child.m_FileID === 0 ? file.getObject(child.m_PathID) : undefined
      if (!next) continue
      const { m_LocalPosition, m_LocalRotation, m_LocalScale } = await file.read(next)
      await visit(next, mat4Multiply(matrix, mat4FromTRS(m_LocalPosition, m_LocalRotation, m_LocalScale)), around)
    }
  }

  await visit(root, mat4Identity(), [])
  for (const [test, id] of pointing) test.of = places.get(id)
  // Those of boats have no component that says what they are.
  return isSkin || parts.length ? { parts, ...(colors ? { colors } : {}) } : null
}
